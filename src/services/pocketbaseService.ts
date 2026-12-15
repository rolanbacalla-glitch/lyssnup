import PocketBase from 'pocketbase';
import { debugLogger, sanitizeUrlForLog } from './debugLogger';
import {
  isDiagnosticsOwnerEmail,
  setActiveDiagnosticsSession,
} from './diagnosticsAccess';
import {
  normalizeFeedbackStatus,
  type FeatureArea,
  type FeedbackStatus,
  type FeedbackSubmission,
  type SanitizedFeedbackContext,
} from './feedbackService';
import type { UserBridgeCredential } from './upnpBridgeCredentials';
import type {
  ListeningHistoryEntry,
  PersistedPlaybackState,
  RadioStation,
  RecentPlaybackItem,
  SavedPlaylist,
  Track,
  UPnPServer,
} from '../types/media';
import {
  isDemoAlbumArtworkUrl,
  isSynthesizedStationArtworkUrl,
  normalizePersistedRadioStation,
  normalizePersistedRadioTrack,
  resolveStationArtworkUrl,
} from '../utils/stationArtwork';
import {
  compactTrackForRecentStorage,
  extractCollectionTracksForStorage,
  resolveTrackCollection,
} from '../utils/playbackCollection';

const STORAGE_KEYS = {
  favorites: 'lyssnup_favorite_stations',
  playlists: 'lyssnup_playlists',
  upnpDevices: 'lyssnup_upnp_devices',
  history: 'lyssnup_listening_history',
  playbackState: 'lyssnup_playback_state',
  recentPlayback: 'lyssnup_recent_playback',
};

function isPersistentTrack(track: Track): boolean {
  return !(track.objectUrl && track.objectUrl.startsWith('blob:'));
}

function sanitizePlaybackState(state: PersistedPlaybackState): PersistedPlaybackState | null {
  if (!Array.isArray(state.queue) || state.queue.length === 0) return null;

  const activeTrack = state.queue[state.currentIndex];
  const filteredQueue: Track[] = [];
  let mappedIndex = 0;

  state.queue.forEach((track, idx) => {
    if (!isPersistentTrack(track)) return;
    if (idx === state.currentIndex) {
      mappedIndex = filteredQueue.length;
    } else if (idx < state.currentIndex && (!activeTrack || !isPersistentTrack(activeTrack))) {
      mappedIndex = filteredQueue.length;
    }
    filteredQueue.push(normalizePersistedRadioTrack(track));
  });

  if (filteredQueue.length === 0) return null;

  const clampedIndex = Math.max(0, Math.min(filteredQueue.length - 1, mappedIndex));
  const targetTrack = filteredQueue[clampedIndex];
  const safeTime = targetTrack.isLiveRadio
    ? 0
    : Math.max(0, Math.min(targetTrack.duration || 0, Number(state.currentTime) || 0));

  return {
    queue: filteredQueue,
    currentIndex: clampedIndex,
    currentTime: safeTime,
    volume: Number.isFinite(state.volume) ? Math.max(0, Math.min(1, state.volume)) : 0.8,
    muted: Boolean(state.muted),
    wasPlaying: Boolean(state.wasPlaying),
    countryCode: state.countryCode,
    updatedAt: state.updatedAt || new Date().toISOString(),
  };
}

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocal<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    debugLogger.warn('storage', 'PocketBaseRepository', `localStorage write failed for "${key}"`, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function dedupeFavoriteStations(stations: RadioStation[]): RadioStation[] {
  const seenUuids = new Set<string>();
  const seenUrls = new Set<string>();
  const result: RadioStation[] = [];
  for (const s of stations) {
    const uuid = s.stationuuid?.trim();
    const urlKey = (s.urlResolved || s.url || '').trim().toLowerCase();
    if ((uuid && seenUuids.has(uuid)) || (urlKey && seenUrls.has(urlKey))) {
      continue;
    }
    if (uuid) seenUuids.add(uuid);
    if (urlKey) seenUrls.add(urlKey);
    result.push(s);
  }
  result.sort((a, b) =>
    (a.name || '').trim().localeCompare((b.name || '').trim(), undefined, {
      sensitivity: 'base',
      numeric: true,
    })
  );
  return result;
}

export class PocketBaseRepository {
  private pb: PocketBase;
  private url: string;
  private isOnline = false;
  private healthEpoch = 0;
  private healthCheckPromise: Promise<boolean> | null = null;
  private favoritesSyncPromise: Promise<RadioStation[]> | null = null;
  private favoritesSupportsCreatedSort = true;
  private lastRemoteFavoritesSyncedUserId: string | null = null;

  constructor(initialUrl?: string) {
    this.url =
      initialUrl ||
      import.meta.env.VITE_POCKETBASE_URL ||
      'https://pb.verlune.stream';
    this.pb = new PocketBase(this.url);
    this.pb.autoCancellation(false);
  }

  getUrl(): string {
    return this.url;
  }

  getOnlineStatus(): boolean {
    return this.isOnline;
  }

  hasSyncedRemoteFavoritesForCurrentUser(): boolean {
    const user = this.getAuthenticatedUser();
    if (!user) return false;
    return this.lastRemoteFavoritesSyncedUserId === user.id;
  }

  private markOnline(): void {
    this.isOnline = true;
    this.healthEpoch += 1;
  }

  setUrl(nextUrl: string): void {
    const clean = nextUrl.trim() || 'https://pb.verlune.stream';
    if (clean === this.url) return;
    this.url = clean;
    this.pb = new PocketBase(clean);
    this.pb.autoCancellation(false);
    this.isOnline = false;
    this.healthEpoch += 1;
    this.healthCheckPromise = null;
    this.favoritesSyncPromise = null;
    this.favoritesSupportsCreatedSort = true;
    this.lastRemoteFavoritesSyncedUserId = null;
  }

  async checkHealth(timeoutMs = 5000): Promise<boolean> {
    if (this.healthCheckPromise) {
      return this.healthCheckPromise;
    }

    const startEpoch = this.healthEpoch;
    const run = (async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
      try {
        await this.pb.health.check({ signal: controller.signal });
        this.markOnline();
        debugLogger.implementation('PocketBase', `Connected to ${sanitizeUrlForLog(this.url)}`);
        return true;
      } catch (err) {
        // Never overwrite a fresher online state (e.g. from a completed Google OAuth sign-in)
        if (this.healthEpoch === startEpoch) {
          this.isOnline = false;
        }
        debugLogger.warn(
          'integration',
          'PocketBase',
          `PocketBase health check failed at ${sanitizeUrlForLog(this.url)}; using localStorage fallback`,
          {
            error: err instanceof Error ? err.message : String(err),
          }
        );
        return this.isOnline;
      } finally {
        window.clearTimeout(timeout);
      }
    })();

    this.healthCheckPromise = run;
    try {
      return await run;
    } finally {
      if (this.healthCheckPromise === run) {
        this.healthCheckPromise = null;
      }
    }
  }

  private normalizeRecentPlaybackList(items: RecentPlaybackItem[]): {
    normalized: RecentPlaybackItem[];
    changed: boolean;
  } {
    const seenKeys = new Set<string>();
    const normalized: RecentPlaybackItem[] = [];
    let changed = false;

    for (const rawItem of items) {
      if (!rawItem?.track || !isPersistentTrack(rawItem.track)) {
        changed = true;
        continue;
      }

      const normalizedTrack = normalizePersistedRadioTrack(rawItem.track);
      const collection = resolveTrackCollection(normalizedTrack, rawItem);
      if (!collection) {
        // Drop standalone tracks that do not belong to an album, playlist, artist mix, folder, UPnP album, or radio station.
        changed = true;
        continue;
      }

      if (seenKeys.has(collection.key)) {
        // Collapse legacy duplicates belonging to the same collection into the most recent entry.
        changed = true;
        continue;
      }
      seenKeys.add(collection.key);

      const cleanTracks = Array.isArray(rawItem.collectionTracks)
        ? rawItem.collectionTracks.filter(isPersistentTrack)
        : undefined;

      const nextItem: RecentPlaybackItem = {
        ...rawItem,
        track: normalizedTrack,
        collectionKey: collection.key,
        collectionType: collection.type,
        collectionTitle: collection.title,
        collectionSubtitle: collection.subtitle,
        collectionCoverUrl: collection.coverUrl || normalizedTrack.coverUrl,
        collectionTrackCount:
          collection.trackCount ?? (cleanTracks && cleanTracks.length > 0 ? cleanTracks.length : undefined),
        collectionTracks: cleanTracks && cleanTracks.length > 0 ? cleanTracks : undefined,
      };

      if (
        rawItem.collectionKey !== nextItem.collectionKey ||
        rawItem.collectionType !== nextItem.collectionType ||
        rawItem.collectionTitle !== nextItem.collectionTitle
      ) {
        changed = true;
      }

      normalized.push(nextItem);
    }

    return { normalized: normalized.slice(0, 12), changed };
  }

  // --- recent_playback ("Listening to last" — Collections & Stations Only) ---
  getCachedRecentPlayback(): RecentPlaybackItem[] {
    const items = readLocal<RecentPlaybackItem[]>(STORAGE_KEYS.recentPlayback, []);
    if (!Array.isArray(items)) return [];
    const { normalized, changed } = this.normalizeRecentPlaybackList(items);
    if (changed) {
      writeLocal(STORAGE_KEYS.recentPlayback, normalized);
    }
    return normalized;
  }

  recordRecentPlayback(
    track: Track,
    progressSeconds = 0,
    sourceQueue?: Track[]
  ): RecentPlaybackItem[] {
    const current = this.getCachedRecentPlayback();
    if (!isPersistentTrack(track)) {
      return current;
    }

    const collection = resolveTrackCollection(track);
    if (!collection) {
      // Never record raw standalone tracks without a collection.
      return current;
    }

    const cleanProgress = track.isLiveRadio
      ? 0
      : Math.max(0, Math.min(track.duration || 0, progressSeconds));

    const existing = current.find(
      (item) =>
        (item.collectionKey || resolveTrackCollection(item.track, item)?.key) === collection.key
    );

    const nextCollectionTracks =
      extractCollectionTracksForStorage(track, sourceQueue) ?? existing?.collectionTracks;

    const nextItem: RecentPlaybackItem = {
      track: compactTrackForRecentStorage(track),
      playedAt: new Date().toISOString(),
      progressSeconds: cleanProgress,
      collectionKey: collection.key,
      collectionType: collection.type,
      collectionTitle: collection.title,
      collectionSubtitle: collection.subtitle || existing?.collectionSubtitle,
      collectionCoverUrl:
        collection.coverUrl || existing?.collectionCoverUrl || track.coverUrl,
      collectionTrackCount:
        collection.trackCount ??
        nextCollectionTracks?.length ??
        existing?.collectionTrackCount,
      collectionTracks: nextCollectionTracks,
    };

    const deduped = current.filter(
      (item) =>
        (item.collectionKey || resolveTrackCollection(item.track, item)?.key) !== collection.key
    );
    const updated = [nextItem, ...deduped].slice(0, 12);
    writeLocal(STORAGE_KEYS.recentPlayback, updated);
    return updated;
  }

  updateRecentProgress(trackId: string, progressSeconds: number, trackPatch?: Track): void {
    const current = this.getCachedRecentPlayback();
    const patchCollection = trackPatch ? resolveTrackCollection(trackPatch) : null;
    const idx = current.findIndex((item) => {
      if (patchCollection) {
        const itemKey = item.collectionKey || resolveTrackCollection(item.track, item)?.key;
        if (itemKey === patchCollection.key) return true;
      }
      return item.track.id === trackId;
    });
    if (idx < 0) return;

    const item = current[idx];
    const nextTrack =
      trackPatch && isPersistentTrack(trackPatch)
        ? compactTrackForRecentStorage(trackPatch)
        : item.track;
    const cleanProgress = nextTrack.isLiveRadio
      ? 0
      : Math.max(0, Math.min(nextTrack.duration || 0, progressSeconds));
    const nextCollection = resolveTrackCollection(nextTrack, item);

    const updated = current.map((entry, i) =>
      i === idx
        ? {
            ...entry,
            track: nextTrack,
            progressSeconds: cleanProgress,
            collectionKey: nextCollection?.key || entry.collectionKey,
            collectionType: nextCollection?.type || entry.collectionType,
            collectionTitle: nextCollection?.title || entry.collectionTitle,
            collectionSubtitle: nextCollection?.subtitle || entry.collectionSubtitle,
            collectionCoverUrl:
              entry.collectionCoverUrl || nextCollection?.coverUrl || nextTrack.coverUrl,
          }
        : entry
    );
    writeLocal(STORAGE_KEYS.recentPlayback, updated);
  }

  removeRecentPlayback(keyOrTrackId: string): RecentPlaybackItem[] {
    const current = this.getCachedRecentPlayback();
    const updated = current.filter((item) => {
      const itemKey = item.collectionKey || resolveTrackCollection(item.track, item)?.key;
      return itemKey !== keyOrTrackId && item.track.id !== keyOrTrackId;
    });
    writeLocal(STORAGE_KEYS.recentPlayback, updated);
    return updated;
  }

  // --- playback_state ---
  getCachedPlaybackState(): PersistedPlaybackState | null {
    const raw = readLocal<PersistedPlaybackState | null>(STORAGE_KEYS.playbackState, null);
    if (!raw) return null;
    return sanitizePlaybackState(raw);
  }

  async getPlaybackState(): Promise<PersistedPlaybackState | null> {
    const local = this.getCachedPlaybackState();
    if (!this.isOnline) return local;
    try {
      const list = await this.pb.collection('playback_state').getList(1, 1, {
        sort: '-updated',
      }).catch(() => this.pb.collection('playback_state').getList(1, 1));
      if (list.items.length === 0) return local;
      const r = list.items[0];
      const remote = sanitizePlaybackState({
        queue: Array.isArray(r.queue) ? (r.queue as Track[]) : [],
        currentIndex: Number(r.current_index ?? 0),
        currentTime: Number(r.current_time ?? 0),
        volume: Number(r.volume ?? 0.8),
        muted: Boolean(r.muted),
        wasPlaying: Boolean(r.was_playing),
        countryCode: r.country_code ? String(r.country_code) : undefined,
        updatedAt: String(r.updated_at || r.updated || new Date().toISOString()),
      });
      if (!remote) return local;
      if (local && new Date(local.updatedAt).getTime() >= new Date(remote.updatedAt).getTime()) {
        return local;
      }
      writeLocal(STORAGE_KEYS.playbackState, remote);
      return remote;
    } catch {
      return local;
    }
  }

  savePlaybackStateLocal(state: PersistedPlaybackState): PersistedPlaybackState | null {
    const active = state.queue[state.currentIndex];
    if (active && !isPersistentTrack(active)) {
      // Preserve last persistent source (e.g., radio station / streaming / catalog track)
      // rather than overwriting it with an ephemeral blob: URL that dies on restart.
      return this.getCachedPlaybackState();
    }
    const sanitized = sanitizePlaybackState(state);
    if (!sanitized) return null;
    writeLocal(STORAGE_KEYS.playbackState, sanitized);
    return sanitized;
  }

  async savePlaybackState(state: PersistedPlaybackState): Promise<void> {
    const sanitized = this.savePlaybackStateLocal(state);
    if (!sanitized || !this.isOnline) return;
    const user = this.getAuthenticatedUser();
    if (!user) return;
    try {
      const payload = {
        user: user.id,
        state_key: 'default',
        queue: sanitized.queue,
        current_index: sanitized.currentIndex,
        current_time: sanitized.currentTime,
        volume: sanitized.volume,
        muted: sanitized.muted,
        was_playing: sanitized.wasPlaying,
        country_code: sanitized.countryCode ?? '',
        updated_at: sanitized.updatedAt,
      };
      const existing = await this.pb.collection('playback_state').getList(1, 1, {
        filter: this.pb.filter('state_key = {:key} && user = {:user}', {
          key: 'default',
          user: user.id,
        }),
      });
      if (existing.items.length > 0) {
        await this.pb.collection('playback_state').update(existing.items[0].id, payload);
      } else {
        await this.pb.collection('playback_state').create(payload);
      }
    } catch {
      // Local playback state already persisted
    }
  }

  // --- favorite_stations ---
  getCachedFavoriteStations(): RadioStation[] {
    return dedupeFavoriteStations(
      readLocal<RadioStation[]>(STORAGE_KEYS.favorites, []).map(normalizePersistedRadioStation)
    );
  }

  private getErrorStatus(err: unknown): number {
    if (err && typeof err === 'object' && 'status' in err) {
      const status = Number((err as { status?: unknown }).status);
      return Number.isFinite(status) ? status : 0;
    }
    return 0;
  }

  private async fetchRemoteFavoriteRecords(userId: string): Promise<Record<string, unknown>[]> {
    const filter = `user="${userId}"`;
    if (this.favoritesSupportsCreatedSort) {
      try {
        return await this.pb.collection('favorite_stations').getFullList({
          filter,
          sort: '-created',
        });
      } catch (err) {
        if (this.getErrorStatus(err) === 400) {
          this.favoritesSupportsCreatedSort = false;
        }
        // Fall through to unsorted filtered query
      }
    }

    try {
      return await this.pb.collection('favorite_stations').getFullList({ filter });
    } catch (err) {
      // If the server rejects the explicit filter expression with HTTP 400, rely on the
      // collection's listRule and filter client-side so we never expose other users' records.
      if (this.getErrorStatus(err) === 400) {
        const allAllowed = await this.pb.collection('favorite_stations').getFullList();
        return allAllowed.filter((r) => !r.user || String(r.user) === userId);
      }
      throw err;
    }
  }

  async getFavoriteStations(options?: { forceRemote?: boolean }): Promise<RadioStation[]> {
    const local = this.getCachedFavoriteStations();
    const user = this.getAuthenticatedUser();
    if (!user) return local;
    if (!this.isOnline && !options?.forceRemote) return local;

    if (this.favoritesSyncPromise) {
      return this.favoritesSyncPromise;
    }

    const syncTask = (async (): Promise<RadioStation[]> => {
      let records: Record<string, unknown>[] | null = null;
      let lastErr: unknown = null;

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          records = await this.fetchRemoteFavoriteRecords(user.id);
          break;
        } catch (err) {
          lastErr = err;
          const status = this.getErrorStatus(err);
          // On 401/403 try refreshing the auth token once before retrying
          if ((status === 401 || status === 403) && attempt === 0) {
            const refreshed = await this.refreshAuth();
            if (!refreshed) break;
          } else if (attempt === 0) {
            await new Promise((resolve) => window.setTimeout(resolve, 450));
          }
        }
      }

      if (!records) {
        console.warn('[PocketBase] getFavoriteStations failed:', lastErr);
        debugLogger.warn('integration', 'PocketBase', 'getFavoriteStations failed; keeping cached stations', {
          error: lastErr instanceof Error ? lastErr.message : String(lastErr),
        });
        return dedupeFavoriteStations(local);
      }

      this.markOnline();
      this.lastRemoteFavoritesSyncedUserId = user.id;

      const mapped = records.map((r) =>
        normalizePersistedRadioStation({
          stationuuid: String(r.stationuuid || r.id),
          name: String(r.name || 'Radio Station'),
          url: String(r.url || ''),
          urlResolved: String(r.url_resolved || r.url || ''),
          homepage: String(r.homepage || ''),
          favicon: String(r.favicon || ''),
          countrycode: String(r.countrycode || 'GB'),
          country: String(r.country || 'United Kingdom'),
          tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
          codec: String(r.codec || 'MP3'),
          bitrate: Number(r.bitrate || 128),
          votes: Number(r.votes || 0),
          bbcServiceId: r.bbc_service_id ? String(r.bbc_service_id) : undefined,
        })
      );

      // Push any locally saved favourites that aren't in PocketBase yet (capped to protect quota)
      const remoteIds = new Set(mapped.map((s) => s.stationuuid));
      const missingRemote = local.filter((s) => !remoteIds.has(s.stationuuid)).slice(0, 100);
      if (missingRemote.length > 0) {
        await Promise.allSettled(
          missingRemote.map((station) =>
            this.pb.collection('favorite_stations').create({
              user: user.id,
              stationuuid: station.stationuuid,
              name: station.name,
              url: station.url,
              url_resolved: station.urlResolved,
              homepage: station.homepage,
              favicon: station.favicon,
              countrycode: station.countrycode,
              country: station.country,
              tags: station.tags,
              codec: station.codec,
              bitrate: station.bitrate,
              votes: station.votes,
              bbc_service_id: station.bbcServiceId ?? '',
            })
          )
        );
      }

      const merged = dedupeFavoriteStations([...missingRemote, ...mapped]);
      writeLocal(STORAGE_KEYS.favorites, merged);
      return merged;
    })();

    this.favoritesSyncPromise = syncTask;
    try {
      return await syncTask;
    } finally {
      if (this.favoritesSyncPromise === syncTask) {
        this.favoritesSyncPromise = null;
      }
    }
  }

  async toggleFavoriteStation(station: RadioStation): Promise<RadioStation[]> {
    const current = dedupeFavoriteStations(readLocal<RadioStation[]>(STORAGE_KEYS.favorites, []));
    const targetUrl = (station.urlResolved || station.url || '').trim().toLowerCase();
    const exists = current.some(
      (s) =>
        s.stationuuid === station.stationuuid ||
        (targetUrl && (s.urlResolved || s.url || '').trim().toLowerCase() === targetUrl)
    );
    const updated = exists
      ? current.filter(
          (s) =>
            s.stationuuid !== station.stationuuid &&
            (!targetUrl || (s.urlResolved || s.url || '').trim().toLowerCase() !== targetUrl)
        )
      : dedupeFavoriteStations([station, ...current]);
    writeLocal(STORAGE_KEYS.favorites, updated);

    const user = this.getAuthenticatedUser();
    if (this.isOnline && user) {
      try {
        if (exists) {
          const existing = await this.pb
            .collection('favorite_stations')
            .getFirstListItem(
              this.pb.filter('stationuuid = {:uuid} && user = {:user}', {
                uuid: station.stationuuid,
                user: user.id,
              })
            );
          await this.pb.collection('favorite_stations').delete(existing.id);
        } else {
          await this.pb.collection('favorite_stations').create({
            user: user.id,
            stationuuid: station.stationuuid,
            name: station.name,
            url: station.url,
            url_resolved: station.urlResolved,
            homepage: station.homepage,
            favicon: station.favicon,
            countrycode: station.countrycode,
            country: station.country,
            tags: station.tags,
            codec: station.codec,
            bitrate: station.bitrate,
            votes: station.votes,
            bbc_service_id: station.bbcServiceId ?? '',
          });
        }
      } catch (err) {
        console.warn('[PocketBase] toggleFavoriteStation sync failed:', err);
      }
    }

    return updated;
  }

  // --- playlists ---
  async getPlaylists(): Promise<SavedPlaylist[]> {
    const local = readLocal<SavedPlaylist[]>(STORAGE_KEYS.playlists, []);
    if (!this.isOnline) return local;
    try {
      const records = await this.pb.collection('playlists').getFullList({ sort: '-created' }).catch(() =>
        this.pb.collection('playlists').getFullList()
      );
      const mapped: SavedPlaylist[] = records.map((r) => ({
        id: r.id,
        name: String(r.name || 'Untitled Mix'),
        tracks: Array.isArray(r.tracks) ? (r.tracks as Track[]) : [],
        createdAt: String(r.created || new Date().toISOString()),
      }));
      writeLocal(STORAGE_KEYS.playlists, mapped);
      return mapped;
    } catch {
      return local;
    }
  }

  async savePlaylist(name: string, tracks: Track[]): Promise<SavedPlaylist[]> {
    const newItem: SavedPlaylist = {
      id: `pl-${Date.now()}`,
      name: name.trim() || 'Spatial Mix',
      tracks,
      createdAt: new Date().toISOString(),
    };
    const current = readLocal<SavedPlaylist[]>(STORAGE_KEYS.playlists, []);
    const updated = [newItem, ...current];
    writeLocal(STORAGE_KEYS.playlists, updated);

    const user = this.getAuthenticatedUser();
    if (this.isOnline && user) {
      try {
        await this.pb.collection('playlists').create({
          user: user.id,
          name: newItem.name,
          tracks: newItem.tracks,
        });
      } catch {
        // Fallback already persisted locally
      }
    }

    return updated;
  }

  async deletePlaylist(id: string): Promise<SavedPlaylist[]> {
    const current = readLocal<SavedPlaylist[]>(STORAGE_KEYS.playlists, []);
    const updated = current.filter((p) => p.id !== id);
    writeLocal(STORAGE_KEYS.playlists, updated);

    if (this.isOnline) {
      try {
        await this.pb.collection('playlists').delete(id);
      } catch {
        // Ignore if local-only ID
      }
    }

    return updated;
  }

  // --- upnp_devices ---
  async syncUpnpDevices(servers: UPnPServer[]): Promise<void> {
    writeLocal(STORAGE_KEYS.upnpDevices, servers);
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user) return;
    try {
      for (const s of servers.slice(0, 25)) {
        const existing = await this.pb.collection('upnp_devices').getList(1, 1, {
          filter: this.pb.filter('device_id = {:deviceId} && user = {:user}', {
            deviceId: s.id,
            user: user.id,
          }),
        });
        if (existing.items.length === 0) {
          await this.pb.collection('upnp_devices').create({
            user: user.id,
            device_id: s.id,
            name: s.name,
            model: s.model,
            ip_address: s.ipAddress,
            status: s.status,
          });
        }
      }
    } catch {
      // Offline fallback active
    }
  }

  // --- listening_history ---
  async getListeningHistory(): Promise<ListeningHistoryEntry[]> {
    const normalizeHist = (entry: ListeningHistoryEntry): ListeningHistoryEntry => {
      if (
        entry.source === 'radio' &&
        (!entry.coverUrl ||
          isDemoAlbumArtworkUrl(entry.coverUrl) ||
          isSynthesizedStationArtworkUrl(entry.coverUrl) ||
          entry.coverUrl.startsWith('http://'))
      ) {
        const inferredUuid = entry.trackId?.startsWith('radio-')
          ? entry.trackId.slice('radio-'.length)
          : undefined;
        return {
          ...entry,
          coverUrl: resolveStationArtworkUrl({
            favicon:
              isDemoAlbumArtworkUrl(entry.coverUrl) ||
              isSynthesizedStationArtworkUrl(entry.coverUrl)
                ? ''
                : entry.coverUrl,
            name: entry.title,
            stationuuid: inferredUuid,
          }),
        };
      }
      return entry;
    };
    const local = readLocal<ListeningHistoryEntry[]>(STORAGE_KEYS.history, []).map(normalizeHist);
    if (!this.isOnline) return local;
    try {
      const records = await this.pb.collection('listening_history').getList(1, 30, {
        sort: '-created',
      }).catch(() => this.pb.collection('listening_history').getList(1, 30));
      const mapped: ListeningHistoryEntry[] = records.items.map((r) =>
        normalizeHist({
          id: r.id,
          trackId: String(r.track_id || ''),
          title: String(r.title || ''),
          artist: String(r.artist || ''),
          album: String(r.album || ''),
          source: (r.source || 'local') as ListeningHistoryEntry['source'],
          coverUrl: String(r.cover_url || ''),
          playedAt: String(r.played_at || r.created || new Date().toISOString()),
        })
      );
      writeLocal(STORAGE_KEYS.history, mapped);
      return mapped;
    } catch {
      return local;
    }
  }

  async recordHistory(track: Track): Promise<ListeningHistoryEntry[]> {
    const entry: ListeningHistoryEntry = {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      trackId: track.id,
      title: track.liveTrackTitle || track.title,
      artist: track.liveTrackArtist || track.artist,
      album: track.album,
      source: track.source,
      coverUrl: track.coverUrl,
      playedAt: new Date().toISOString(),
    };

    const current = readLocal<ListeningHistoryEntry[]>(STORAGE_KEYS.history, []);
    const deduped = current.filter(
      (item, idx) => !(idx === 0 && item.trackId === entry.trackId && item.title === entry.title)
    );
    const updated = [entry, ...deduped].slice(0, 30);
    writeLocal(STORAGE_KEYS.history, updated);

    const user = this.getAuthenticatedUser();
    if (this.isOnline && user) {
      try {
        await this.pb.collection('listening_history').create({
          user: user.id,
          track_id: entry.trackId,
          title: entry.title,
          artist: entry.artist,
          album: entry.album,
          source: entry.source,
          cover_url: entry.coverUrl,
          played_at: entry.playedAt,
        });
      } catch {
        // Local fallback active
      }
    }

    return updated;
  }

  private getAllowedGoogleEmails(): string[] {
    const raw = String(import.meta.env.VITE_ALLOWED_GOOGLE_EMAILS || '').trim();
    if (!raw || raw === '*') return [];
    return raw
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
  }

  private isEmailAllowed(email?: string | null): boolean {
    if (!email || !email.includes('@')) return false;
    const allowed = this.getAllowedGoogleEmails();
    // Public signup readiness: when VITE_ALLOWED_GOOGLE_EMAILS is unset/empty (or '*'),
    // allow any verified Google OAuth account. Populate it with comma-separated emails
    // only when running an invite-only closed beta. Owner-only tools remain strictly gated
    // by isDiagnosticsOwnerEmail() regardless of this setting.
    if (allowed.length === 0) return true;
    return allowed.includes(email.trim().toLowerCase());
  }

  getAuthToken(): string | null {
    if (!this.pb.authStore.isValid || !this.pb.authStore.token) {
      return null;
    }
    return this.pb.authStore.token;
  }

  getAuthenticatedUser(): { id: string; email: string; name?: string; avatarUrl?: string } | null {
    if (!this.pb.authStore.isValid) {
      setActiveDiagnosticsSession(null);
      return null;
    }
    const model = this.pb.authStore.record as Record<string, unknown> | null;
    if (!model) {
      setActiveDiagnosticsSession(null);
      return null;
    }
    const email = typeof model.email === 'string' ? model.email : '';
    if (!this.isEmailAllowed(email)) {
      this.pb.authStore.clear();
      setActiveDiagnosticsSession(null);
      return null;
    }
    setActiveDiagnosticsSession(
      this.pb.authStore.token ? { token: this.pb.authStore.token, email } : null
    );
    const avatar = typeof model.avatar === 'string' && model.avatar
      ? this.pb.files.getURL(model as { id: string; collectionId: string; collectionName: string }, model.avatar)
      : undefined;
    return {
      id: String(model.id || ''),
      email,
      name: typeof model.name === 'string' ? model.name : undefined,
      avatarUrl: avatar,
    };
  }

  async refreshAuth(): Promise<{ id: string; email: string; name?: string; avatarUrl?: string } | null> {
    if (!this.pb.authStore.token) {
      return null;
    }
    try {
      await this.pb.collection('users').authRefresh();
      this.markOnline();
      return this.getAuthenticatedUser();
    } catch (err) {
      const status = this.getErrorStatus(err);
      if (status === 401 || status === 403) {
        this.pb.authStore.clear();
        this.lastRemoteFavoritesSyncedUserId = null;
        setActiveDiagnosticsSession(null);
        return null;
      }
      // Transient network error — keep existing locally-valid session intact
      return this.getAuthenticatedUser();
    }
  }

  async signInWithGoogle(): Promise<{ id: string; email: string; name?: string; avatarUrl?: string }> {
    const authData = await this.pb.collection('users').authWithOAuth2({
      provider: 'google',
    });
    const email =
      (typeof authData.record?.email === 'string' && authData.record.email) ||
      (typeof authData.meta?.email === 'string' && authData.meta.email) ||
      '';
    if (!this.isEmailAllowed(email)) {
      const recordId = authData.record?.id;
      if (recordId) {
        try {
          await this.pb.collection('users').delete(recordId);
        } catch {
          // Ignore cleanup errors if delete rule is restricted
        }
      }
      this.pb.authStore.clear();
      this.lastRemoteFavoritesSyncedUserId = null;
      setActiveDiagnosticsSession(null);
      throw new Error('Access is restricted to approved accounts.');
    }
    const user = this.getAuthenticatedUser();
    if (!user) {
      setActiveDiagnosticsSession(null);
      throw new Error('Access is restricted to approved accounts.');
    }
    // We just completed a live PocketBase OAuth2 round-trip, so PocketBase is reachable.
    this.markOnline();
    this.lastRemoteFavoritesSyncedUserId = null;
    return user;
  }

  signOut(): void {
    this.pb.authStore.clear();
    this.lastRemoteFavoritesSyncedUserId = null;
    setActiveDiagnosticsSession(null);
  }

  async saveSpotifySession(session: {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    clientId?: string;
  }): Promise<void> {
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user) return;
    try {
      const existing = await this.pb.collection('spotify_connections').getList(1, 1, {
        filter: this.pb.filter('user = {:user}', { user: user.id }),
      });
      const payload: Record<string, unknown> = {
        user: user.id,
        access_token: session.accessToken,
        refresh_token: session.refreshToken,
        expires_at: session.expiresAt,
        updated_at: new Date().toISOString(),
      };
      if (session.clientId) {
        payload.client_id = session.clientId;
      }
      if (existing.items.length > 0) {
        await this.pb.collection('spotify_connections').update(existing.items[0].id, payload);
      } else {
        await this.pb.collection('spotify_connections').create(payload);
      }
      debugLogger.implementation('PocketBase', 'Saved Spotify session to authenticated user profile');
    } catch (err) {
      debugLogger.warn('integration', 'PocketBase', 'Unable to save Spotify credentials to PocketBase (ensure spotify_connections collection exists)', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async loadSpotifySession(): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    clientId?: string;
  } | null> {
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user) return null;
    try {
      const existing = await this.pb.collection('spotify_connections').getList(1, 1, {
        filter: this.pb.filter('user = {:user}', { user: user.id }),
      });
      if (existing.items.length === 0) return null;
      const item = existing.items[0];
      if (!item.access_token || !item.refresh_token) return null;
      return {
        accessToken: String(item.access_token),
        refreshToken: String(item.refresh_token),
        expiresAt: Number(item.expires_at) || 0,
        clientId: typeof item.client_id === 'string' && item.client_id.trim()
          ? item.client_id.trim()
          : undefined,
      };
    } catch (err) {
      debugLogger.warn('integration', 'PocketBase', 'Unable to load Spotify credentials from PocketBase', {
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }

  async clearSpotifySession(): Promise<void> {
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user) return;
    try {
      const existing = await this.pb.collection('spotify_connections').getList(1, 1, {
        filter: this.pb.filter('user = {:user}', { user: user.id }),
      });
      if (existing.items.length > 0) {
        await this.pb.collection('spotify_connections').delete(existing.items[0].id);
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  async saveUserPreferences(prefs: {
    upnpBridgeUrl?: string;
    upnpBridgeMode?: 'demo' | 'live';
    mixcloudUsername?: string;
    absServerUrl?: string;
    scrobbleConfig?: Record<string, unknown> | null;
    customEndpoints?: unknown[];
  }): Promise<void> {
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user) return;
    try {
      const existing = await this.pb.collection('user_preferences').getList(1, 1, {
        filter: this.pb.filter('user = {:user}', { user: user.id }),
      });
      const current = existing.items[0];
      const existingData =
        current && typeof current.preferences === 'object' && current.preferences !== null
          ? (current.preferences as Record<string, unknown>)
          : {};
      const mergedData: Record<string, unknown> = { ...existingData };
      if (prefs.mixcloudUsername !== undefined) mergedData.mixcloudUsername = prefs.mixcloudUsername;
      if (prefs.absServerUrl !== undefined) mergedData.absServerUrl = prefs.absServerUrl;
      if (prefs.scrobbleConfig !== undefined) mergedData.scrobbleConfig = prefs.scrobbleConfig;
      if (prefs.customEndpoints !== undefined) mergedData.customEndpoints = prefs.customEndpoints;

      const payload: Record<string, unknown> = {
        user: user.id,
        upnp_bridge_url:
          prefs.upnpBridgeUrl !== undefined
            ? prefs.upnpBridgeUrl
            : typeof current?.upnp_bridge_url === 'string'
              ? current.upnp_bridge_url
              : '',
        upnp_bridge_mode:
          prefs.upnpBridgeMode !== undefined
            ? prefs.upnpBridgeMode
            : typeof current?.upnp_bridge_mode === 'string'
              ? current.upnp_bridge_mode
              : 'demo',
        preferences: mergedData,
        updated_at: new Date().toISOString(),
      };

      if (current) {
        await this.pb.collection('user_preferences').update(current.id, payload);
      } else {
        await this.pb.collection('user_preferences').create(payload);
      }
      debugLogger.implementation('PocketBase', 'Saved user preferences to authenticated Google profile');
    } catch (err) {
      debugLogger.warn('integration', 'PocketBase', 'Unable to save user preferences to PocketBase', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async loadUserPreferences(): Promise<{
    upnpBridgeUrl?: string;
    upnpBridgeMode?: 'demo' | 'live';
    mixcloudUsername?: string;
    absServerUrl?: string;
    scrobbleConfig?: Record<string, unknown> | null;
    customEndpoints?: unknown[];
  } | null> {
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user) return null;
    try {
      const existing = await this.pb.collection('user_preferences').getList(1, 1, {
        filter: this.pb.filter('user = {:user}', { user: user.id }),
      });
      if (existing.items.length === 0) return null;
      const item = existing.items[0];
      const data =
        typeof item.preferences === 'object' && item.preferences !== null
          ? (item.preferences as Record<string, unknown>)
          : {};
      return {
        upnpBridgeUrl:
          typeof item.upnp_bridge_url === 'string' && item.upnp_bridge_url.trim()
            ? item.upnp_bridge_url.trim()
            : undefined,
        upnpBridgeMode:
          item.upnp_bridge_mode === 'live' || item.upnp_bridge_mode === 'demo'
            ? item.upnp_bridge_mode
            : undefined,
        mixcloudUsername:
          typeof data.mixcloudUsername === 'string' ? data.mixcloudUsername : undefined,
        absServerUrl: typeof data.absServerUrl === 'string' ? data.absServerUrl : undefined,
        scrobbleConfig:
          typeof data.scrobbleConfig === 'object' && data.scrobbleConfig !== null
            ? (data.scrobbleConfig as Record<string, unknown>)
            : undefined,
        customEndpoints: Array.isArray(data.customEndpoints) ? data.customEndpoints : undefined,
      };
    } catch (err) {
      debugLogger.warn('integration', 'PocketBase', 'Unable to load user preferences from PocketBase', {
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }

  async saveBridgeCredential(credential: UserBridgeCredential): Promise<void> {
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user || !credential.endpointKey || !credential.token) return;
    try {
      const existing = await this.pb.collection('upnp_bridge_credentials').getList(1, 1, {
        filter: this.pb.filter('user = {:user} && endpoint_key = {:endpointKey}', {
          user: user.id,
          endpointKey: credential.endpointKey,
        }),
      });
      const payload = {
        user: user.id,
        endpoint_key: credential.endpointKey,
        origin_key: credential.originKey,
        clean_url: credential.cleanUrl,
        bridge_token: credential.token,
        param_name: credential.paramName || 'token',
        updated_at: credential.updatedAt || new Date().toISOString(),
      };
      if (existing.items.length > 0) {
        await this.pb.collection('upnp_bridge_credentials').update(existing.items[0].id, payload);
      } else {
        await this.pb.collection('upnp_bridge_credentials').create(payload);
      }
    } catch {
      // Graceful fallback when upnp_bridge_credentials collection is not provisioned yet
    }
  }

  async loadBridgeCredentials(): Promise<UserBridgeCredential[]> {
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user) return [];
    try {
      const records = await this.pb.collection('upnp_bridge_credentials').getFullList({
        filter: this.pb.filter('user = {:user}', { user: user.id }),
      });
      return records
        .filter((r) => typeof r.endpoint_key === 'string' && typeof r.bridge_token === 'string' && r.bridge_token)
        .map((r) => ({
          endpointKey: String(r.endpoint_key),
          originKey: typeof r.origin_key === 'string' && r.origin_key ? r.origin_key : String(r.endpoint_key),
          cleanUrl: typeof r.clean_url === 'string' && r.clean_url ? r.clean_url : String(r.endpoint_key),
          token: String(r.bridge_token),
          paramName: typeof r.param_name === 'string' && r.param_name ? r.param_name : 'token',
          source: 'synced' as const,
          updatedAt: typeof r.updated_at === 'string' && r.updated_at ? r.updated_at : new Date().toISOString(),
        }));
    } catch {
      return [];
    }
  }

  async submitFeedback(submission: {
    referenceId: string;
    kind: 'bug' | 'feature';
    title: string;
    details: string;
    area: string;
    severity?: string;
    contactEmail?: string;
    context?: Record<string, unknown>;
    createdAt: string;
  }): Promise<boolean> {
    if (!this.isOnline) return false;
    try {
      const user = this.getAuthenticatedUser();
      await this.pb.collection('user_feedback').create({
        user: user?.id ?? '',
        reference_id: submission.referenceId,
        kind: submission.kind,
        title: submission.title,
        details: submission.details,
        area: submission.area,
        severity: submission.severity ?? '',
        contact_email: submission.contactEmail ?? user?.email ?? '',
        context: submission.context ?? null,
        submitted_at: submission.createdAt,
        status: 'open',
        owner_note: '',
      });
      return true;
    } catch {
      // Graceful fallback when user_feedback collection is not provisioned yet
      return false;
    }
  }

  async listOwnerFeedback(): Promise<{
    items: FeedbackSubmission[];
    available: boolean;
  }> {
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user || !isDiagnosticsOwnerEmail(user.email)) {
      return { items: [], available: false };
    }
    try {
      const records = await this.pb
        .collection('user_feedback')
        .getFullList({ sort: '-created' })
        .catch(() => this.pb.collection('user_feedback').getFullList());

      const items: FeedbackSubmission[] = records
        .filter((r) => typeof r.reference_id === 'string' && typeof r.title === 'string')
        .map((r) => ({
          id: r.id,
          remoteId: r.id,
          referenceId: String(r.reference_id),
          kind: r.kind === 'feature' ? 'feature' : 'bug',
          title: String(r.title || ''),
          details: String(r.details || ''),
          area: (typeof r.area === 'string' ? r.area : 'other') as FeatureArea,
          severity:
            r.kind === 'bug' &&
            (r.severity === 'minor' || r.severity === 'playback' || r.severity === 'blocking')
              ? r.severity
              : undefined,
          contactEmail:
            typeof r.contact_email === 'string' && r.contact_email
              ? r.contact_email
              : undefined,
          context:
            r.context && typeof r.context === 'object'
              ? (r.context as SanitizedFeedbackContext)
              : undefined,
          createdAt: String(r.submitted_at || r.created || new Date().toISOString()),
          syncedToCloud: true,
          status: normalizeFeedbackStatus(r.status),
          ownerNote:
            typeof r.owner_note === 'string' && r.owner_note ? r.owner_note : undefined,
          origin: 'pocketbase' as const,
        }));
      return { items, available: true };
    } catch {
      return { items: [], available: false };
    }
  }

  async updateOwnerFeedback(
    recordId: string,
    patch: { status?: FeedbackStatus; ownerNote?: string }
  ): Promise<boolean> {
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user || !isDiagnosticsOwnerEmail(user.email) || !recordId) {
      return false;
    }
    try {
      const payload: Record<string, unknown> = {};
      if (patch.status) payload.status = normalizeFeedbackStatus(patch.status);
      if (patch.ownerNote !== undefined) payload.owner_note = patch.ownerNote.slice(0, 1000);
      await this.pb.collection('user_feedback').update(recordId, payload);
      return true;
    } catch {
      return false;
    }
  }

  async deleteOwnerFeedback(recordId: string): Promise<boolean> {
    const user = this.getAuthenticatedUser();
    if (!this.isOnline || !user || !isDiagnosticsOwnerEmail(user.email) || !recordId) {
      return false;
    }
    try {
      await this.pb.collection('user_feedback').delete(recordId);
      return true;
    } catch {
      return false;
    }
  }
}
