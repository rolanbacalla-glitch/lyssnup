import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { sanitizeRestoredQueue } from '../data/demoLibrary';
import { isDiagnosticsOwnerEmail } from '../services/diagnosticsAccess';
import { detectPreferredCountryCode } from '../services/localeService';
import { playbackTimeStore } from '../services/playbackTimeStore';
import type { PocketBaseRepository } from '../services/pocketbaseService';
import {
  getActiveSpotifySessionTokens,
  restoreSpotifySession,
  savePublicSpotifyClientId,
  spotifyService,
} from '../services/spotifyService';
import type {
  ListeningHistoryEntry,
  NavTab,
  PersistedPlaybackState,
  RadioStation,
  RecentPlaybackItem,
  SavedPlaylist,
  SpotifyUserProfile,
  StreamingProviderState,
  Track,
} from '../types/media';
import { resolveTrackCollection } from '../utils/playbackCollection';

export interface CloudAuthUser {
  id: string;
  email: string;
  name?: string;
  avatarUrl?: string;
}

export interface UseCloudSyncOptions {
  pbRef: MutableRefObject<PocketBaseRepository | null>;
  initialPlaybackRef: MutableRefObject<PersistedPlaybackState | null | undefined>;
  restoredQueue: Track[];
  restoredIndex: number;
  activeTab: NavTab;
  queue: Track[];
  currentIndex: number;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  countryCode: string;
  currentTrackRef: MutableRefObject<Track>;
  playbackRequestIdRef: MutableRefObject<number>;
  hasUserInitiatedPlaybackRef: MutableRefObject<boolean>;
  hasCompletedFirstRunRadioRef: MutableRefObject<boolean>;
  latestAudioVolRef: MutableRefObject<{ volume: number; muted: boolean }>;
  initialLocalSpotifyCheckedRef: MutableRefObject<boolean>;
  initialPocketBaseSpotifyCheckedRef: MutableRefObject<boolean>;
  spotifyRestorePromiseRef: MutableRefObject<Promise<void> | null>;
  setQueue: Dispatch<SetStateAction<Track[]>>;
  setVolume: Dispatch<SetStateAction<number>>;
  setMuted: Dispatch<SetStateAction<boolean>>;
  setCountryCode: Dispatch<SetStateAction<string>>;
  setStreamingProviders: Dispatch<SetStateAction<StreamingProviderState[]>>;
  setSpotifyAuthError: Dispatch<SetStateAction<string | null>>;
  setIsSpotifyRestoring: Dispatch<SetStateAction<boolean>>;
  setIsDiagnosticsOpen: Dispatch<SetStateAction<boolean>>;
  setHasOpenedDiagnostics: Dispatch<SetStateAction<boolean>>;
  applySpotifyConnectedUser: (user: SpotifyUserProfile | null) => void;
  loadAndPlayIndexRef: MutableRefObject<
    (
      nextIndex: number,
      nextQueue: Track[],
      autoPlay: boolean,
      seekStart?: number,
      options?: { isInitialRestore?: boolean; isInitialAutoplay?: boolean }
    ) => Promise<void>
  >;
  pocketbaseUrl: string;
  showToast: (msg: string) => void;
}

export function useCloudSync({
  pbRef,
  initialPlaybackRef,
  restoredQueue,
  restoredIndex,
  activeTab,
  queue,
  currentIndex,
  isPlaying,
  volume,
  muted,
  countryCode,
  currentTrackRef,
  playbackRequestIdRef,
  hasUserInitiatedPlaybackRef,
  hasCompletedFirstRunRadioRef,
  latestAudioVolRef,
  initialLocalSpotifyCheckedRef,
  initialPocketBaseSpotifyCheckedRef,
  spotifyRestorePromiseRef,
  setQueue,
  setVolume,
  setMuted,
  setCountryCode,
  setStreamingProviders,
  setSpotifyAuthError,
  setIsSpotifyRestoring,
  setIsDiagnosticsOpen,
  setHasOpenedDiagnostics,
  applySpotifyConnectedUser,
  loadAndPlayIndexRef,
  pocketbaseUrl,
  showToast,
}: UseCloudSyncOptions) {
  const initialPlayback = initialPlaybackRef.current;

  const [pocketbaseOnline, setPocketbaseOnline] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<CloudAuthUser | null>(
    () => pbRef.current?.getAuthenticatedUser() ?? null
  );
  const canAccessDiagnostics = isDiagnosticsOwnerEmail(authUser?.email);
  const [isOwnerPublicPreview, setIsOwnerPublicPreview] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [favoriteStations, setFavoriteStations] = useState<RadioStation[]>(
    () => pbRef.current?.getCachedFavoriteStations() ?? []
  );
  const [savedPlaylists, setSavedPlaylists] = useState<SavedPlaylist[]>([]);
  const [listeningHistory, setListeningHistory] = useState<ListeningHistoryEntry[]>([]);
  const [recentItems, setRecentItems] = useState<RecentPlaybackItem[]>(
    () => pbRef.current?.getCachedRecentPlayback() ?? []
  );

  useEffect(() => {
    if (!canAccessDiagnostics) {
      setIsDiagnosticsOpen(false);
      setHasOpenedDiagnostics(false);
      setIsOwnerPublicPreview(false);
    }
  }, [canAccessDiagnostics, setHasOpenedDiagnostics, setIsDiagnosticsOpen]);

  const latestSnapshotRef = useRef<PersistedPlaybackState>({
    queue: restoredQueue,
    currentIndex: restoredIndex,
    currentTime: initialPlayback?.currentTime ?? 0,
    volume: initialPlayback?.volume ?? 0.8,
    muted: initialPlayback?.muted ?? false,
    wasPlaying: false,
    countryCode,
    updatedAt: new Date().toISOString(),
  });

  useEffect(() => {
    latestSnapshotRef.current = {
      queue,
      currentIndex,
      currentTime: playbackTimeStore.getSnapshot(),
      volume,
      muted,
      wasPlaying: isPlaying,
      countryCode,
      updatedAt: new Date().toISOString(),
    };
  }, [queue, currentIndex, volume, muted, isPlaying, countryCode]);

  const hasCompletedRemoteRestoreRef = useRef(false);
  const pocketbaseSyncSeqRef = useRef(0);
  const lastAutoSyncedAuthKeyRef = useRef<string | null>(null);

  const syncPocketBase = useCallback(
    async (customUrl?: string, options?: { skipHealthCheck?: boolean }) => {
      const repo = pbRef.current;
      if (!repo) return;
      const syncSeq = ++pocketbaseSyncSeqRef.current;
      if (customUrl) {
        repo.setUrl(customUrl);
      }
      const startReqId = playbackRequestIdRef.current;
      const hadAuthBeforeSync = Boolean(repo.getAuthenticatedUser());
      const online =
        options?.skipHealthCheck && repo.getOnlineStatus()
          ? true
          : await repo.checkHealth();
      if (pocketbaseSyncSeqRef.current !== syncSeq) return;
      setPocketbaseOnline(online);

      const isAuthedNow = Boolean(repo.getAuthenticatedUser());
      const [favs, pls, hist, remotePlayback] = await Promise.all([
        repo.getFavoriteStations({ forceRemote: isAuthedNow }),
        repo.getPlaylists(),
        repo.getListeningHistory(),
        repo.getPlaybackState(),
      ]);
      if (pocketbaseSyncSeqRef.current !== syncSeq) return;

      const resolvedOnline = repo.getOnlineStatus();
      setPocketbaseOnline(resolvedOnline);
      setFavoriteStations(favs);
      setSavedPlaylists(pls);
      setListeningHistory(hist);

      const latestAuthUser = repo.getAuthenticatedUser();
      if (hadAuthBeforeSync && !latestAuthUser) {
        setAuthUser(null);
      }

      if (resolvedOnline && latestAuthUser) {
        const spotifyEpochAtStart = spotifyService.getAuthEpoch();
        const restoreTask = (async () => {
          try {
            const activeTokens = await getActiveSpotifySessionTokens();
            if (spotifyService.getAuthEpoch() !== spotifyEpochAtStart) {
              return;
            }
            if (!activeTokens && !spotifyService.hasSession()) {
              const savedSpotify = await repo.loadSpotifySession();
              if (
                spotifyService.getAuthEpoch() !== spotifyEpochAtStart ||
                spotifyService.hasSession()
              ) {
                return;
              }
              if (savedSpotify) {
                if (savedSpotify.clientId) {
                  savePublicSpotifyClientId(savedSpotify.clientId);
                  setStreamingProviders((prev) =>
                    prev.map((p) =>
                      p.id === 'spotify' && !p.clientId
                        ? { ...p, clientId: savedSpotify.clientId }
                        : p
                    )
                  );
                }
                const restored = await restoreSpotifySession(savedSpotify);
                if (spotifyService.getAuthEpoch() !== spotifyEpochAtStart) {
                  return;
                }
                if (restored) {
                  const restoredUser = await spotifyService.checkSession();
                  if (
                    restoredUser &&
                    spotifyService.getAuthEpoch() === spotifyEpochAtStart
                  ) {
                    setSpotifyAuthError(null);
                    applySpotifyConnectedUser(restoredUser);
                  }
                }
              }
            } else if (activeTokens && spotifyService.getAuthEpoch() === spotifyEpochAtStart) {
              await repo.saveSpotifySession(activeTokens);
            }
          } finally {
            initialPocketBaseSpotifyCheckedRef.current = true;
            if (initialLocalSpotifyCheckedRef.current) {
              setIsSpotifyRestoring(false);
            }
          }
        })();
        spotifyRestorePromiseRef.current = restoreTask;
        await restoreTask;
      } else {
        initialPocketBaseSpotifyCheckedRef.current = true;
        if (initialLocalSpotifyCheckedRef.current) {
          setIsSpotifyRestoring(false);
        }
      }

      if (pocketbaseSyncSeqRef.current !== syncSeq) return;

      if (
        !hasCompletedRemoteRestoreRef.current &&
        !hasCompletedFirstRunRadioRef.current &&
        resolvedOnline &&
        !hasUserInitiatedPlaybackRef.current &&
        playbackRequestIdRef.current === startReqId &&
        !latestSnapshotRef.current.wasPlaying &&
        remotePlayback &&
        (!initialPlaybackRef.current ||
          new Date(remotePlayback.updatedAt).getTime() >
            new Date(initialPlaybackRef.current.updatedAt).getTime())
      ) {
        hasCompletedRemoteRestoreRef.current = true;
        const sanitizedRemoteQueue = sanitizeRestoredQueue(remotePlayback.queue);
        const sanitizedRemoteIndex =
          sanitizedRemoteQueue.length > 0
            ? Math.min(Math.max(0, remotePlayback.currentIndex), sanitizedRemoteQueue.length - 1)
            : 0;
        initialPlaybackRef.current = {
          ...remotePlayback,
          queue: sanitizedRemoteQueue,
          currentIndex: sanitizedRemoteIndex,
        };
        const safeRemoteVol =
          Number.isFinite(remotePlayback.volume) && remotePlayback.volume > 0.05
            ? remotePlayback.volume
            : 0.8;
        latestAudioVolRef.current = {
          volume: safeRemoteVol,
          muted: false,
        };
        setQueue(sanitizedRemoteQueue);
        setVolume(safeRemoteVol);
        setMuted(false);
        if (remotePlayback.countryCode) {
          setCountryCode(remotePlayback.countryCode);
        }
        if (sanitizedRemoteQueue.length > 0) {
          void loadAndPlayIndexRef.current(
            sanitizedRemoteIndex,
            sanitizedRemoteQueue,
            false,
            remotePlayback.currentTime,
            { isInitialRestore: true }
          );
        }
      } else if (resolvedOnline) {
        hasCompletedRemoteRestoreRef.current = true;
      }
    },
    [
      applySpotifyConnectedUser,
      hasCompletedFirstRunRadioRef,
      hasUserInitiatedPlaybackRef,
      initialLocalSpotifyCheckedRef,
      initialPlaybackRef,
      initialPocketBaseSpotifyCheckedRef,
      latestAudioVolRef,
      loadAndPlayIndexRef,
      pbRef,
      playbackRequestIdRef,
      setCountryCode,
      setIsSpotifyRestoring,
      setMuted,
      setQueue,
      setSpotifyAuthError,
      setStreamingProviders,
      setVolume,
      spotifyRestorePromiseRef,
    ]
  );

  // Sync once on startup and whenever the signed-in account changes
  useEffect(() => {
    const authKey = authUser?.id ?? '__guest__';
    if (lastAutoSyncedAuthKeyRef.current === authKey) return;
    lastAutoSyncedAuthKeyRef.current = authKey;
    void syncPocketBase();
  }, [authUser?.id, syncPocketBase]);

  // If the user opens the Live Radio tab while signed in and remote favorites haven't synced yet, retry cleanly
  useEffect(() => {
    if (
      activeTab === 'live-radio' &&
      authUser?.id &&
      pbRef.current &&
      !pbRef.current.hasSyncedRemoteFavoritesForCurrentUser()
    ) {
      void syncPocketBase();
    }
  }, [activeTab, authUser?.id, pbRef, syncPocketBase]);

  // Persist structural playback changes immediately
  const initialStructKey = `${restoredQueue.map((t) => `${t.id}:${t.selectedQualityId ?? ''}`).join(',')}|${restoredIndex}|false|${initialPlayback?.volume ?? 0.8}|${initialPlayback?.muted ?? false}|${initialPlayback?.countryCode || detectPreferredCountryCode()}`;
  const lastSavedStructKeyRef = useRef<string>(initialStructKey);
  useEffect(() => {
    const structKey = `${queue.map((t) => `${t.id}:${t.selectedQualityId ?? ''}`).join(',')}|${currentIndex}|${isPlaying}|${volume}|${muted}|${countryCode}`;
    if (structKey === lastSavedStructKeyRef.current) return;
    lastSavedStructKeyRef.current = structKey;
    const snapshot: PersistedPlaybackState = {
      queue,
      currentIndex,
      currentTime: playbackTimeStore.getSnapshot(),
      volume,
      muted,
      wasPlaying: isPlaying,
      countryCode,
      updatedAt: new Date().toISOString(),
    };
    initialPlaybackRef.current = snapshot;
    void pbRef.current?.savePlaybackState(snapshot);
  }, [queue, currentIndex, isPlaying, volume, muted, countryCode, initialPlaybackRef, pbRef]);

  // Throttled progress persistence while playing without forcing 60fps App re-renders
  useEffect(() => {
    if (!isPlaying) return undefined;
    const timer = window.setInterval(() => {
      const active = currentTrackRef.current;
      const pos = playbackTimeStore.getSnapshot();
      pbRef.current?.savePlaybackStateLocal({
        ...latestSnapshotRef.current,
        currentTime: pos,
        updatedAt: new Date().toISOString(),
      });
      pbRef.current?.updateRecentProgress(active.id, pos, active);
      if (!active.isLiveRadio) {
        const activeCollection = resolveTrackCollection(active);
        setRecentItems((prev) =>
          prev.map((item) => {
            const matches =
              (activeCollection &&
                (item.collectionKey || resolveTrackCollection(item.track, item)?.key) ===
                  activeCollection.key) ||
              item.track.id === active.id;
            return matches
              ? {
                  ...item,
                  track: active,
                  progressSeconds: pos,
                }
              : item;
          })
        );
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [currentTrackRef, isPlaying, pbRef]);

  // Flush final playback source & position synchronously on shutdown / close / hide
  useEffect(() => {
    const flushState = () => {
      const pos = playbackTimeStore.getSnapshot();
      const snap = {
        ...latestSnapshotRef.current,
        currentTime: pos,
        updatedAt: new Date().toISOString(),
      };
      pbRef.current?.savePlaybackStateLocal(snap);
      const active = snap.queue[snap.currentIndex];
      if (active) {
        pbRef.current?.updateRecentProgress(active.id, pos, active);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushState();
      }
    };

    window.addEventListener('pagehide', flushState);
    window.addEventListener('beforeunload', flushState);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      flushState();
      window.removeEventListener('pagehide', flushState);
      window.removeEventListener('beforeunload', flushState);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [pbRef]);

  const handleGoogleSignIn = useCallback(() => {
    if (!pbRef.current) return;
    pbRef.current.setUrl(pocketbaseUrl);
    setAuthError(null);
    setIsSigningIn(true);
    void pbRef.current
      .signInWithGoogle()
      .then(async (user) => {
        lastAutoSyncedAuthKeyRef.current = user.id;
        setPocketbaseOnline(true);
        setAuthUser(user);
        showToast('Signed in with Google');
        await syncPocketBase(undefined, { skipHealthCheck: true });
      })
      .catch((err: unknown) => {
        setAuthError(
          err instanceof Error ? err.message : 'Unable to sign in with Google.'
        );
      })
      .finally(() => {
        setIsSigningIn(false);
      });
  }, [pbRef, pocketbaseUrl, showToast, syncPocketBase]);

  const handleSignOut = useCallback(() => {
    pbRef.current?.signOut();
    lastAutoSyncedAuthKeyRef.current = '__guest__';
    setAuthUser(null);
    setAuthError(null);
    showToast('Signed out');
  }, [pbRef, showToast]);

  const handleToggleFavoriteStation = useCallback(
    async (station: RadioStation) => {
      if (!pbRef.current) return;
      const updated = await pbRef.current.toggleFavoriteStation(station);
      setFavoriteStations(updated);
      const savedNow = updated.some((s) => s.stationuuid === station.stationuuid);
      showToast(
        savedNow ? `Saved "${station.name}" to favorites` : `Removed "${station.name}"`
      );
    },
    [pbRef, showToast]
  );

  const handleSaveQueueAsPlaylist = useCallback(
    async (name: string) => {
      if (!pbRef.current) return;
      const updated = await pbRef.current.savePlaylist(name, queue);
      setSavedPlaylists(updated);
      showToast(`Saved playlist "${name}" (${queue.length} tracks)`);
    },
    [pbRef, queue, showToast]
  );

  const handleDeletePlaylist = useCallback(
    async (id: string) => {
      if (!pbRef.current) return;
      const updated = await pbRef.current.deletePlaylist(id);
      setSavedPlaylists(updated);
      showToast('Playlist deleted');
    },
    [pbRef, showToast]
  );

  const handleRemoveRecentItem = useCallback(
    (collectionKeyOrTrackId: string) => {
      const updated = pbRef.current?.removeRecentPlayback(collectionKeyOrTrackId);
      if (updated) setRecentItems(updated);
    },
    [pbRef]
  );

  const handleTestPocketbase = useCallback(() => {
    void syncPocketBase(pocketbaseUrl).then(() => {
      showToast('PocketBase sync check completed');
    });
  }, [pocketbaseUrl, showToast, syncPocketBase]);

  return {
    pocketbaseOnline,
    authUser,
    canAccessDiagnostics,
    isOwnerPublicPreview,
    setIsOwnerPublicPreview,
    authError,
    isSigningIn,
    favoriteStations,
    savedPlaylists,
    listeningHistory,
    setListeningHistory,
    recentItems,
    setRecentItems,
    latestSnapshotRef,
    syncPocketBase,
    handleGoogleSignIn,
    handleSignOut,
    handleToggleFavoriteStation,
    handleSaveQueueAsPlaylist,
    handleDeletePlaylist,
    handleRemoveRecentItem,
    handleTestPocketbase,
  };
}
