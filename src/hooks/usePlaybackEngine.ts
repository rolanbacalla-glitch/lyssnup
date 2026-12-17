import {
  useCallback,
  useEffect,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { PlaybackManager } from '../audio/PlaybackManager';
import { IDLE_EMPTY_TRACK_ID, OUTPUT_DEVICES } from '../data/demoLibrary';
import { isMobileOrTabletDevice } from './useMobileWakeLock';
import { airPlayController } from '../services/airPlayService';
import { connectionStatusStore } from '../services/connectionStatusStore';
import type { GoogleCastManager } from '../services/googleCastService';
import { playbackTimeStore } from '../services/playbackTimeStore';
import type { PocketBaseRepository } from '../services/pocketbaseService';
import type {
  ListeningHistoryEntry,
  OutputDevice,
  PersistedPlaybackState,
  RecentPlaybackItem,
  Track,
} from '../types/media';

export interface UsePlaybackEngineOptions {
  managerRef: MutableRefObject<PlaybackManager | null>;
  pbRef: MutableRefObject<PocketBaseRepository | null>;
  castManagerRef: MutableRefObject<GoogleCastManager | null>;
  playbackRequestIdRef: MutableRefObject<number>;
  hasUserInitiatedPlaybackRef: MutableRefObject<boolean>;
  pendingAutoplayUnlockRef: MutableRefObject<Track | null>;
  latestAudioVolRef: MutableRefObject<{ volume: number; muted: boolean }>;
  latestSnapshotRef: MutableRefObject<PersistedPlaybackState>;
  activeOutputIdRef: MutableRefObject<string>;
  allOutputDevicesRef: MutableRefObject<OutputDevice[]>;
  handleNextRef: MutableRefObject<() => void>;
  queue: Track[];
  currentIndex: number;
  currentTrack: Track;
  isPlaying: boolean;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  canAccessDiagnostics: boolean;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  setActiveOutputId: Dispatch<SetStateAction<string>>;
  setLeadInPendingSync: (pending: boolean) => void;
  setRecentItems: Dispatch<SetStateAction<RecentPlaybackItem[]>>;
  setListeningHistory: Dispatch<SetStateAction<ListeningHistoryEntry[]>>;
  setIsDiagnosticsOpen: Dispatch<SetStateAction<boolean>>;
  setIsShortcutsOpen: Dispatch<SetStateAction<boolean>>;
  setIsCommandPaletteOpen: Dispatch<SetStateAction<boolean>>;
  setIsSidebarExpanded: Dispatch<SetStateAction<boolean>>;
  setIsKioskOpen: Dispatch<SetStateAction<boolean>>;
  setIsQueueOpen: Dispatch<SetStateAction<boolean>>;
  getLanCastDevice: (outputId: string, devices: OutputDevice[]) => OutputDevice | null;
  applyOutputVolume: (targetVol: number, targetMuted: boolean, immediateNetwork?: boolean) => void;
  loadAndPlayIndex: (
    nextIndex: number,
    nextQueue: Track[],
    autoPlay: boolean,
    seekStart?: number,
    options?: { isInitialRestore?: boolean; isInitialAutoplay?: boolean }
  ) => Promise<void>;
  showToast: (msg: string) => void;
}

export function usePlaybackEngine({
  managerRef,
  pbRef,
  castManagerRef,
  playbackRequestIdRef,
  hasUserInitiatedPlaybackRef,
  pendingAutoplayUnlockRef,
  latestAudioVolRef,
  latestSnapshotRef,
  activeOutputIdRef,
  allOutputDevicesRef,
  handleNextRef,
  queue,
  currentIndex,
  currentTrack,
  isPlaying,
  duration,
  volume,
  muted,
  shuffle,
  repeat,
  canAccessDiagnostics,
  setIsPlaying,
  setActiveOutputId,
  setLeadInPendingSync,
  setRecentItems,
  setListeningHistory,
  setIsDiagnosticsOpen,
  setIsShortcutsOpen,
  setIsCommandPaletteOpen,
  setIsSidebarExpanded,
  setIsKioskOpen,
  setIsQueueOpen,
  getLanCastDevice,
  applyOutputVolume,
  loadAndPlayIndex,
  showToast,
}: UsePlaybackEngineOptions) {
  // If browser autoplay policy blocked first-load audio, unlock immediately on the first user interaction
  useEffect(() => {
    const unlockPendingAutoplay = () => {
      if (document.querySelector('[data-verlune-homepage="true"]')) return;
      const pending = pendingAutoplayUnlockRef.current;
      if (!pending) return;
      pendingAutoplayUnlockRef.current = null;
      if (hasUserInitiatedPlaybackRef.current) return;
      const snap = latestSnapshotRef.current;
      if (snap.wasPlaying) return;
      const active = snap.queue[snap.currentIndex];
      if (!active || active.id !== pending.id) return;
      const needsWebAudio = Boolean(
        !active.isLiveRadio && !active.objectUrl && !active.streamUrl && active.source === 'local'
      );
      managerRef.current?.prepareForUserGesture(active.source, needsWebAudio);
      void loadAndPlayIndex(snap.currentIndex, snap.queue, true, 0);
    };
    window.addEventListener('pointerdown', unlockPendingAutoplay, { passive: true });
    window.addEventListener('keydown', unlockPendingAutoplay);
    return () => {
      window.removeEventListener('pointerdown', unlockPendingAutoplay);
      window.removeEventListener('keydown', unlockPendingAutoplay);
    };
  }, [
    hasUserInitiatedPlaybackRef,
    latestSnapshotRef,
    loadAndPlayIndex,
    managerRef,
    pendingAutoplayUnlockRef,
  ]);

  const handleNext = useCallback(() => {
    if (queue.length === 0 || currentTrack.isLiveRadio) return;

    if (
      currentTrack.source === 'spotify' &&
      currentTrack.spotifyContextUri &&
      queue.length === 1
    ) {
      void managerRef.current?.spotifyAdapter.nextTrack().catch((err) => {
        showToast(
          err instanceof Error ? err.message : 'Unable to skip to next Spotify track'
        );
      });
      return;
    }

    if (
      currentTrack.source === 'soundcloud' &&
      queue.length === 1 &&
      managerRef.current?.soundcloudAdapter.nextSound()
    ) {
      return;
    }

    if (repeat === 'one' && !currentTrack.isLiveRadio) {
      void loadAndPlayIndex(currentIndex, queue, true);
      return;
    }

    if (shuffle && queue.length > 1) {
      let randIdx = currentIndex;
      while (randIdx === currentIndex) {
        randIdx = Math.floor(Math.random() * queue.length);
      }
      void loadAndPlayIndex(randIdx, queue, true);
      return;
    }

    if (currentIndex + 1 < queue.length) {
      void loadAndPlayIndex(currentIndex + 1, queue, true);
    } else if (repeat === 'all') {
      void loadAndPlayIndex(0, queue, true);
    } else {
      setIsPlaying(false);
    }
  }, [
    currentIndex,
    currentTrack.isLiveRadio,
    currentTrack.source,
    currentTrack.spotifyContextUri,
    loadAndPlayIndex,
    managerRef,
    queue,
    repeat,
    setIsPlaying,
    showToast,
    shuffle,
  ]);

  useEffect(() => {
    handleNextRef.current = handleNext;
  }, [handleNext, handleNextRef]);

  const handlePrev = useCallback(() => {
    if (currentTrack.isLiveRadio) return;
    if (playbackTimeStore.getSnapshot() > 3) {
      managerRef.current?.seek(0);
      playbackTimeStore.reset(0);
      return;
    }
    if (
      currentTrack.source === 'spotify' &&
      currentTrack.spotifyContextUri &&
      queue.length === 1
    ) {
      void managerRef.current?.spotifyAdapter.previousTrack().catch((err) => {
        showToast(
          err instanceof Error ? err.message : 'Unable to return to previous Spotify track'
        );
      });
      return;
    }
    if (
      currentTrack.source === 'soundcloud' &&
      queue.length === 1 &&
      managerRef.current?.soundcloudAdapter.prevSound()
    ) {
      return;
    }
    const prevIdx = currentIndex > 0 ? currentIndex - 1 : queue.length - 1;
    void loadAndPlayIndex(prevIdx, queue, isPlaying);
  }, [
    currentIndex,
    currentTrack.isLiveRadio,
    currentTrack.source,
    currentTrack.spotifyContextUri,
    isPlaying,
    loadAndPlayIndex,
    managerRef,
    queue,
    showToast,
  ]);

  const handleTogglePlay = useCallback(async () => {
    const manager = managerRef.current;
    if (!manager) return;
    const castMgr = castManagerRef.current;
    const isWidgetOrDrm =
      currentTrack.source === 'spotify' ||
      currentTrack.source === 'mixcloud' ||
      currentTrack.source === 'soundcloud' ||
      currentTrack.source === 'youtube-music';
    const rawCasting = Boolean(castMgr?.getStatus().isConnected);
    if (rawCasting && isWidgetOrDrm && castMgr) {
      castMgr.disconnectSession(true);
      setActiveOutputId((prev) =>
        prev === 'google-cast-active-session' ? OUTPUT_DEVICES[0].id : prev
      );
      manager.setVolume(
        latestAudioVolRef.current.volume,
        latestAudioVolRef.current.muted
      );
    }
    const isCasting = !isWidgetOrDrm && Boolean(castMgr?.getStatus().isConnected);
    const lanCastDev = !isWidgetOrDrm
      ? getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)
      : null;
    const shouldMuteLocal =
      (isCasting && !castMgr?.isUsingFallbackRemotePlayback()) ||
      Boolean(lanCastDev) ||
      airPlayController.getStatus().isActive;

    if (isPlaying) {
      playbackRequestIdRef.current += 1;
      manager.pause();
      if (isCasting) {
        castMgr?.pauseRemote();
      }
      if (lanCastDev?.ipAddress) {
        void fetch('/api/cast/stop', { method: 'POST' }).catch(() => undefined);
      }
      manager.setVolume(
        latestAudioVolRef.current.volume,
        shouldMuteLocal ? true : latestAudioVolRef.current.muted
      );
      setLeadInPendingSync(false);
      setIsPlaying(false);
    } else {
      if (queue.length === 0 || currentTrack.id === IDLE_EMPTY_TRACK_ID) {
        showToast('Choose a radio station, Spotify track, or local file to start listening');
        return;
      }
      hasUserInitiatedPlaybackRef.current = true;
      pendingAutoplayUnlockRef.current = null;
      if (
        !shouldMuteLocal &&
        (latestAudioVolRef.current.muted || latestAudioVolRef.current.volume <= 0.01)
      ) {
        const audibleVol =
          latestAudioVolRef.current.volume > 0.05 ? latestAudioVolRef.current.volume : 0.8;
        applyOutputVolume(audibleVol, false, true);
      }
      const needsWebAudio = Boolean(
        !currentTrack.isLiveRadio &&
          !currentTrack.objectUrl &&
          !currentTrack.streamUrl &&
          currentTrack.source === 'local'
      );
      manager.prepareForUserGesture(currentTrack.source, needsWebAudio);
      const startPos = playbackTimeStore.getSnapshot();
      if (!manager.isTrackLoaded(currentTrack) || currentTrack.isLiveRadio) {
        await loadAndPlayIndex(currentIndex, queue, true, currentTrack.isLiveRadio ? 0 : startPos);
        return;
      }
      const requestId = ++playbackRequestIdRef.current;
      try {
        if (isCasting && castMgr) {
          if (castMgr.getStatus().activeCastTrackId !== currentTrack.id) {
            void castMgr.loadAndCastTrack(currentTrack, {
              startTime: currentTrack.isLiveRadio ? 0 : startPos,
              autoPlay: true,
            });
          } else {
            castMgr.playRemote();
          }
        } else if (
          lanCastDev?.ipAddress &&
          currentTrack.streamUrl &&
          (currentTrack.streamUrl.startsWith('http://') ||
            currentTrack.streamUrl.startsWith('https://'))
        ) {
          void fetch('/api/cast/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              host: lanCastDev.ipAddress,
              port: lanCastDev.port || 8009,
              contentUrl: currentTrack.streamUrl,
              title: currentTrack.title,
              artist: currentTrack.artist,
              album: currentTrack.album,
              coverUrl: currentTrack.coverUrl,
              streamType: currentTrack.isLiveRadio ? 'LIVE' : 'BUFFERED',
              currentTime: currentTrack.isLiveRadio ? 0 : startPos,
            }),
          }).catch(() => undefined);
        }
        setIsPlaying(true);
        setLeadInPendingSync(true);
        const usesLocalFileMedia = Boolean(
          !currentTrack.isLiveRadio && (currentTrack.objectUrl || currentTrack.streamUrl)
        );
        const skipMutedLeadIn =
          currentTrack.isLiveRadio || (!isWidgetOrDrm && isMobileOrTabletDevice());
        if (skipMutedLeadIn) {
          manager.setVolume(
            latestAudioVolRef.current.volume,
            shouldMuteLocal ? true : latestAudioVolRef.current.muted
          );
          await manager.play();
          if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
            setLeadInPendingSync(false);
            return;
          }
          const liveCastMgr = castManagerRef.current;
          const muteAfterPlay =
            (Boolean(liveCastMgr?.getStatus().isConnected) &&
              !liveCastMgr?.isUsingFallbackRemotePlayback()) ||
            Boolean(getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)) ||
            airPlayController.getStatus().isActive;
          manager.setVolume(
            latestAudioVolRef.current.volume,
            muteAfterPlay ? true : latestAudioVolRef.current.muted
          );
          setLeadInPendingSync(false);
        } else if (usesLocalFileMedia) {
          const leadInStart = performance.now();
          manager.setVolume(latestAudioVolRef.current.volume, true);
          await manager.play();
          if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
            setLeadInPendingSync(false);
            return;
          }
          const remainingMs = Math.max(0, 700 - (performance.now() - leadInStart));
          if (remainingMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, remainingMs));
          }
          if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
            setLeadInPendingSync(false);
            return;
          }
          const liveCastMgr = castManagerRef.current;
          const muteAfterLeadIn =
            (Boolean(liveCastMgr?.getStatus().isConnected) &&
              !liveCastMgr?.isUsingFallbackRemotePlayback()) ||
            Boolean(getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)) ||
            airPlayController.getStatus().isActive;
          manager.setVolume(
            latestAudioVolRef.current.volume,
            muteAfterLeadIn ? true : latestAudioVolRef.current.muted
          );
          setLeadInPendingSync(false);
        } else if (
          currentTrack.source === 'spotify' ||
          currentTrack.source === 'mixcloud' ||
          currentTrack.source === 'soundcloud' ||
          currentTrack.source === 'youtube-music'
        ) {
          await manager.play();
          setLeadInPendingSync(false);
        } else {
          await new Promise((resolve) => setTimeout(resolve, 700));
          if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) {
            setLeadInPendingSync(false);
            return;
          }
          await manager.play();
          setLeadInPendingSync(false);
        }
        if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) return;
        setLeadInPendingSync(false);
        const phaseAfterPlay = connectionStatusStore.getSnapshot().activePhase;
        const isPlaybackBlockedOrFailed =
          phaseAfterPlay === 'audio-blocked' ||
          phaseAfterPlay === 'error' ||
          phaseAfterPlay === 'no-credentials' ||
          phaseAfterPlay === 'auth-expired' ||
          phaseAfterPlay === 'no-device';
        setIsPlaying(!isPlaybackBlockedOrFailed);
        if (!isPlaybackBlockedOrFailed) {
          const updatedRecent = pbRef.current?.recordRecentPlayback(
            currentTrack,
            playbackTimeStore.getSnapshot(),
            queue
          );
          if (updatedRecent) setRecentItems(updatedRecent);
          const updatedHist = await pbRef.current?.recordHistory(currentTrack);
          if (updatedHist) setListeningHistory(updatedHist);
        }
      } catch (err) {
        if (playbackRequestIdRef.current !== requestId || managerRef.current !== manager) return;
        const liveCastMgr = castManagerRef.current;
        const muteOnErr =
          (Boolean(liveCastMgr?.getStatus().isConnected) &&
            !liveCastMgr?.isUsingFallbackRemotePlayback()) ||
          Boolean(getLanCastDevice(activeOutputIdRef.current, allOutputDevicesRef.current)) ||
          airPlayController.getStatus().isActive;
        manager.setVolume(
          latestAudioVolRef.current.volume,
          muteOnErr ? true : latestAudioVolRef.current.muted
        );
        setLeadInPendingSync(false);
        setIsPlaying(false);
        showToast(
          err instanceof Error && err.message
            ? err.message
            : 'Click Play again to unlock browser audio playback.'
        );
      }
    }
  }, [
    activeOutputIdRef,
    allOutputDevicesRef,
    applyOutputVolume,
    castManagerRef,
    currentIndex,
    currentTrack,
    getLanCastDevice,
    hasUserInitiatedPlaybackRef,
    isPlaying,
    latestAudioVolRef,
    loadAndPlayIndex,
    managerRef,
    pbRef,
    pendingAutoplayUnlockRef,
    playbackRequestIdRef,
    queue,
    setActiveOutputId,
    setIsPlaying,
    setLeadInPendingSync,
    setListeningHistory,
    setRecentItems,
    showToast,
  ]);

  const handleSeek = useCallback(
    (seconds: number) => {
      managerRef.current?.seek(seconds);
      if (castManagerRef.current?.getStatus().isConnected) {
        castManagerRef.current.seekRemote(seconds);
      }
      playbackTimeStore.reset(seconds);
    },
    [castManagerRef, managerRef]
  );

  const handleSkipBackward = useCallback(
    (offsetSeconds = 15) => {
      if (currentTrack.isLiveRadio) return;
      const step = Number.isFinite(offsetSeconds) && offsetSeconds > 0 ? offsetSeconds : 15;
      const target = Math.max(0, playbackTimeStore.getSnapshot() - step);
      handleSeek(target);
    },
    [currentTrack.isLiveRadio, handleSeek]
  );

  const handleSkipForward = useCallback(
    (offsetSeconds = 30) => {
      if (currentTrack.isLiveRadio) return;
      const step = Number.isFinite(offsetSeconds) && offsetSeconds > 0 ? offsetSeconds : 30;
      const maxTime = duration > 0 ? duration : playbackTimeStore.getSnapshot() + step;
      const target = Math.min(maxTime, playbackTimeStore.getSnapshot() + step);
      handleSeek(target);
    },
    [currentTrack.isLiveRadio, duration, handleSeek]
  );

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, nextVol));
      applyOutputVolume(clamped, clamped === 0, false);
    },
    [applyOutputVolume]
  );

  const handleToggleMute = useCallback(() => {
    const nextMuted = !muted;
    const nextVol = !nextMuted && volume <= 0.005 ? 0.15 : volume;
    applyOutputVolume(nextVol, nextMuted, true);
  }, [applyOutputVolume, muted, volume]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Hardware media & volume keys (especially important when WASAPI Exclusive
      // bypasses the Windows audio mixer or SMTC is not focused)
      if (e.key === 'MediaPlayPause') {
        e.preventDefault();
        void handleTogglePlay();
        return;
      }
      if (e.key === 'MediaTrackNext' && !currentTrack.isLiveRadio) {
        e.preventDefault();
        handleNext();
        return;
      }
      if (e.key === 'MediaTrackPrevious' && !currentTrack.isLiveRadio) {
        e.preventDefault();
        handlePrev();
        return;
      }
      if (e.key === 'MediaStop') {
        e.preventDefault();
        if (isPlaying) {
          void handleTogglePlay();
        }
        return;
      }
      if (e.key === 'AudioVolumeUp') {
        e.preventDefault();
        handleVolumeChange(Math.min(1, Number((volume + 0.05).toFixed(2))));
        return;
      }
      if (e.key === 'AudioVolumeDown') {
        e.preventDefault();
        handleVolumeChange(Math.max(0, Number((volume - 0.05).toFixed(2))));
        return;
      }
      if (e.key === 'AudioVolumeMute') {
        e.preventDefault();
        handleToggleMute();
        return;
      }

      if (document.querySelector('[data-verlune-homepage="true"]')) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        if (!canAccessDiagnostics) return;
        e.preventDefault();
        setIsDiagnosticsOpen((prev) => !prev);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsShortcutsOpen(false);
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarExpanded((prev) => {
          const next = !prev;
          try {
            window.localStorage.setItem('lyssnup_sidebar_expanded', String(next));
          } catch {
            // Ignore storage errors
          }
          return next;
        });
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.code === 'ArrowRight' && !currentTrack.isLiveRadio) {
        e.preventDefault();
        handleSeek(Math.min(duration, playbackTimeStore.getSnapshot() + 5));
      } else if (e.code === 'ArrowLeft' && !currentTrack.isLiveRadio) {
        e.preventDefault();
        handleSeek(Math.max(0, playbackTimeStore.getSnapshot() - 5));
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        handleVolumeChange(Math.min(1, Number((volume + 0.06).toFixed(2))));
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        handleVolumeChange(Math.max(0, Number((volume - 0.06).toFixed(2))));
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        handleToggleMute();
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'n' &&
        !currentTrack.isLiveRadio
      ) {
        e.preventDefault();
        handleNext();
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'p' &&
        !currentTrack.isLiveRadio
      ) {
        e.preventDefault();
        handlePrev();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setIsKioskOpen((prev) => !prev);
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'q' &&
        !currentTrack.isLiveRadio &&
        currentTrack.source !== 'radio'
      ) {
        setIsQueueOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canAccessDiagnostics,
    currentTrack.isLiveRadio,
    currentTrack.source,
    duration,
    handleNext,
    handlePrev,
    handleSeek,
    handleToggleMute,
    handleTogglePlay,
    handleVolumeChange,
    isPlaying,
    setIsCommandPaletteOpen,
    setIsDiagnosticsOpen,
    setIsKioskOpen,
    setIsQueueOpen,
    setIsShortcutsOpen,
    setIsSidebarExpanded,
    volume,
  ]);

  // OS MediaSession Song-First Synchronization
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const stationName = currentTrack.radioStation?.name || currentTrack.title;
    const title = currentTrack.isLiveRadio
      ? currentTrack.liveTrackTitle || currentTrack.liveShowName || stationName
      : currentTrack.title;
    const artist = currentTrack.isLiveRadio
      ? currentTrack.liveTrackArtist || currentTrack.livePresenter || stationName
      : currentTrack.artist;
    const album = currentTrack.isLiveRadio
      ? currentTrack.liveTrackTitle || currentTrack.liveShowName
        ? currentTrack.liveTrackAlbum
          ? `${stationName} · ${currentTrack.liveTrackAlbum}`
          : stationName
        : 'Live Radio'
      : currentTrack.album;

    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title,
        artist,
        album,
        artwork: currentTrack.coverUrl ? [{ src: currentTrack.coverUrl }] : [],
      });
    }
    ms.playbackState = isPlaying ? 'playing' : 'paused';
  }, [
    currentTrack.album,
    currentTrack.artist,
    currentTrack.coverUrl,
    currentTrack.isLiveRadio,
    currentTrack.livePresenter,
    currentTrack.liveShowName,
    currentTrack.liveTrackAlbum,
    currentTrack.liveTrackArtist,
    currentTrack.liveTrackTitle,
    currentTrack.radioStation?.name,
    currentTrack.title,
    isPlaying,
  ]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const trySetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported MediaSessionAction in this browser
      }
    };
    trySetHandler('play', () => {
      if (!isPlaying) void handleTogglePlay();
    });
    trySetHandler('pause', () => {
      if (isPlaying) void handleTogglePlay();
    });
    trySetHandler('previoustrack', currentTrack.isLiveRadio ? null : handlePrev);
    trySetHandler('nexttrack', currentTrack.isLiveRadio ? null : handleNext);
    trySetHandler(
      'seekbackward',
      currentTrack.isLiveRadio
        ? null
        : (details) => {
            const offset =
              typeof details.seekOffset === 'number' && details.seekOffset > 0
                ? details.seekOffset
                : 15;
            handleSkipBackward(offset);
          }
    );
    trySetHandler(
      'seekforward',
      currentTrack.isLiveRadio
        ? null
        : (details) => {
            const offset =
              typeof details.seekOffset === 'number' && details.seekOffset > 0
                ? details.seekOffset
                : 30;
            handleSkipForward(offset);
          }
    );
    trySetHandler(
      'seekto',
      currentTrack.isLiveRadio
        ? null
        : (details) => {
            if (typeof details.seekTime === 'number') {
              handleSeek(details.seekTime);
            }
          }
    );
    return () => {
      trySetHandler('play', null);
      trySetHandler('pause', null);
      trySetHandler('previoustrack', null);
      trySetHandler('nexttrack', null);
      trySetHandler('seekbackward', null);
      trySetHandler('seekforward', null);
      trySetHandler('seekto', null);
    };
  }, [
    currentTrack.isLiveRadio,
    handleNext,
    handlePrev,
    handleSeek,
    handleSkipBackward,
    handleSkipForward,
    handleTogglePlay,
    isPlaying,
  ]);

  return {
    handleNext,
    handlePrev,
    handleTogglePlay,
    handleSeek,
    handleSkipBackward,
    handleSkipForward,
    handleVolumeChange,
    handleToggleMute,
  };
}
