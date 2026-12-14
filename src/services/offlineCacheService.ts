import type { Track } from '../types/media';

const OFFLINE_AUDIO_CACHE_NAME = 'verlune-offline-audio-v1';
const OFFLINE_PINS_STORAGE_KEY = 'verlune_offline_pins_v1';

export interface OfflineCacheStats {
  count: number;
  estimatedBytes: number;
}

export interface OfflineStorageOverview extends OfflineCacheStats {
  quotaBytes: number | null;
  usagePercent: number | null;
}

export interface PinnedOfflineTrackRecord {
  trackId: string;
  cacheKey: string;
  bytes: number;
  pinnedAt: string;
  track: Track;
}

export interface PinTrackResult {
  ok: boolean;
  bytes: number;
  error?: string;
}

/**
 * Formats a byte count into a concise human-readable storage label.
 */
export function formatOfflineBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

/**
 * Returns whether a track has a cacheable local or direct audio source.
 * Live radio streams and DRM Spotify Connect URIs cannot be pinned offline.
 */
export function canPinTrackOffline(track: Pick<Track, 'isLiveRadio' | 'source' | 'objectUrl' | 'streamUrl'>): boolean {
  if (
    track.isLiveRadio ||
    track.source === 'radio' ||
    track.source === 'spotify' ||
    track.source === 'mixcloud' ||
    track.source === 'soundcloud' ||
    track.source === 'youtube-music'
  ) {
    return false;
  }
  return Boolean(track.objectUrl || track.streamUrl);
}

/**
 * Builds a canonical http(s) Cache Storage request URL for a pinned track ID.
 * Using an origin-scoped URL lets Cache Storage persist local blob: files across reloads.
 */
export function buildOfflineTrackCacheKey(trackId: string): string {
  const origin =
    typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin.startsWith('http')
      ? window.location.origin
      : 'https://verlune.offline.local';
  return `${origin}/__verlune_offline__/track/${encodeURIComponent(trackId)}`;
}

/**
 * Checks whether the browser Cache API is available in the current environment.
 */
function isCacheStorageAvailable(): boolean {
  return typeof window !== 'undefined' && 'caches' in window;
}

/**
 * Opens the Verlune offline audio cache if Cache Storage is supported.
 */
async function openAudioCache(): Promise<Cache | null> {
  if (!isCacheStorageAvailable()) {
    return null;
  }

  return window.caches.open(OFFLINE_AUDIO_CACHE_NAME);
}

function readPinnedMetadataMap(): Record<string, PinnedOfflineTrackRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(OFFLINE_PINS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, PinnedOfflineTrackRecord>;
  } catch {
    return {};
  }
}

function writePinnedMetadataMap(map: Record<string, PinnedOfflineTrackRecord>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_PINS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota or private-browsing storage errors
  }
}

function stripEphemeralTrackFields(track: Track): Track {
  const sanitizedCover =
    track.coverUrl && track.coverUrl.startsWith('blob:') ? '' : track.coverUrl;
  return {
    ...track,
    objectUrl: undefined,
    coverUrl: sanitizedCover,
  };
}

/**
 * Lists all pinned offline track metadata records ordered by most recently pinned.
 */
export function getPinnedOfflineRecords(): PinnedOfflineTrackRecord[] {
  const map = readPinnedMetadataMap();
  return Object.values(map).sort(
    (a, b) => new Date(b.pinnedAt).getTime() - new Date(a.pinnedAt).getTime()
  );
}

/**
 * Fetches and stores an audio track in the offline cache by URL.
 * Returns true if the track was cached successfully, or false otherwise.
 */
export async function cacheAudioTrack(url: string): Promise<boolean> {
  if (!url) {
    return false;
  }

  try {
    const cache = await openAudioCache();
    if (!cache) {
      return false;
    }

    await cache.add(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes a cached audio track by URL.
 * Returns true if a matching entry was deleted, or false otherwise.
 */
export async function removeCachedAudioTrack(url: string): Promise<boolean> {
  if (!url) {
    return false;
  }

  try {
    const cache = await openAudioCache();
    if (!cache) {
      return false;
    }

    return await cache.delete(url);
  } catch {
    return false;
  }
}

/**
 * Checks whether an audio track URL is currently stored in the offline cache.
 */
export async function isAudioTrackCached(url: string): Promise<boolean> {
  if (!url) {
    return false;
  }

  try {
    const cache = await openAudioCache();
    if (!cache) {
      return false;
    }

    const match = await cache.match(url);
    return match !== undefined;
  } catch {
    return false;
  }
}

/**
 * Lists all audio track URLs currently stored in the offline cache.
 */
export async function listCachedAudioUrls(): Promise<string[]> {
  try {
    const cache = await openAudioCache();
    if (!cache) {
      return [];
    }

    const requests = await cache.keys();
    return requests.map((request) => request.url);
  } catch {
    return [];
  }
}

/**
 * Pins a Track (local blob: file or direct HTTPS audio stream) into Cache Storage
 * and records its metadata so it remains playable offline and after page reloads.
 */
export async function pinTrackOffline(track: Track): Promise<PinTrackResult> {
  if (!canPinTrackOffline(track)) {
    return {
      ok: false,
      bytes: 0,
      error: 'Only local audio files and direct audio streams can be pinned offline.',
    };
  }

  const sourceUrl = track.objectUrl || track.streamUrl;
  if (!sourceUrl) {
    return { ok: false, bytes: 0, error: 'Track audio source is unavailable.' };
  }

  try {
    const cache = await openAudioCache();
    if (!cache) {
      return {
        ok: false,
        bytes: 0,
        error: 'Offline Cache Storage is unavailable in this browser context.',
      };
    }

    const response = await fetch(sourceUrl);
    if (!response.ok) {
      return {
        ok: false,
        bytes: 0,
        error: `Failed to read audio payload (HTTP ${response.status}).`,
      };
    }

    const blob = await response.blob();
    if (blob.size <= 0) {
      return { ok: false, bytes: 0, error: 'Audio payload was empty.' };
    }

    const cacheKey = buildOfflineTrackCacheKey(track.id);
    const contentType =
      blob.type || response.headers.get('content-type') || 'audio/mpeg';

    const cachedResponse = new Response(blob, {
      status: 200,
      statusText: 'OK',
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(blob.size),
        'X-Verlune-Track-Id': track.id,
      },
    });

    await cache.put(new Request(cacheKey), cachedResponse);

    const map = readPinnedMetadataMap();
    map[track.id] = {
      trackId: track.id,
      cacheKey,
      bytes: blob.size,
      pinnedAt: new Date().toISOString(),
      track: stripEphemeralTrackFields(track),
    };
    writePinnedMetadataMap(map);

    return { ok: true, bytes: blob.size };
  } catch (err) {
    return {
      ok: false,
      bytes: 0,
      error: err instanceof Error ? err.message : 'Unable to cache track for offline playback.',
    };
  }
}

/**
 * Unpins a track from Cache Storage and removes its offline metadata record.
 */
export async function unpinTrackOffline(trackId: string): Promise<boolean> {
  if (!trackId) return false;
  const map = readPinnedMetadataMap();
  const existing = map[trackId];
  const cacheKey = existing?.cacheKey || buildOfflineTrackCacheKey(trackId);

  let deleted = false;
  try {
    const cache = await openAudioCache();
    if (cache) {
      deleted = await cache.delete(cacheKey);
      if (!deleted && existing?.track.streamUrl) {
        deleted = await cache.delete(existing.track.streamUrl);
      }
    }
  } catch {
    // Still clean up metadata record below
  }

  if (existing) {
    delete map[trackId];
    writePinnedMetadataMap(map);
    return true;
  }
  return deleted;
}

/**
 * Resolves a cached track from Cache Storage into a playable local Blob Object URL.
 * Returns null if the track is not present in offline Cache Storage.
 */
export async function resolveOfflineTrackObjectUrl(
  track: Pick<Track, 'id' | 'streamUrl'>
): Promise<string | null> {
  try {
    const cache = await openAudioCache();
    if (!cache) return null;

    const map = readPinnedMetadataMap();
    const record = map[track.id];
    const primaryKey = record?.cacheKey || buildOfflineTrackCacheKey(track.id);

    let match = await cache.match(primaryKey);
    if (!match && track.streamUrl) {
      match = await cache.match(track.streamUrl);
    }
    if (!match) return null;

    const blob = await match.blob();
    if (blob.size <= 0) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

/**
 * Removes all cached offline tracks and resets the metadata index.
 */
export async function clearAllOfflineCache(): Promise<void> {
  if (isCacheStorageAvailable()) {
    try {
      await window.caches.delete(OFFLINE_AUDIO_CACHE_NAME);
    } catch {
      // Ignore deletion errors
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(OFFLINE_PINS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

/**
 * Reconciles metadata records against actual entries in Cache Storage and
 * returns the number of cached tracks and estimated total size in bytes.
 */
export async function getOfflineCacheStats(): Promise<OfflineCacheStats> {
  try {
    const cache = await openAudioCache();
    if (!cache) {
      return { count: 0, estimatedBytes: 0 };
    }

    const requests = await cache.keys();
    let estimatedBytes = 0;

    for (const request of requests) {
      const response = await cache.match(request);
      if (!response) {
        continue;
      }

      const contentLength = response.headers.get('content-length');
      if (contentLength) {
        const parsed = Number.parseInt(contentLength, 10);
        if (Number.isFinite(parsed) && parsed > 0) {
          estimatedBytes += parsed;
          continue;
        }
      }

      // Fall back to reading the blob size when Content-Length is unavailable.
      const blob = await response.clone().blob();
      estimatedBytes += blob.size;
    }

    return {
      count: requests.length,
      estimatedBytes,
    };
  } catch {
    return { count: 0, estimatedBytes: 0 };
  }
}

/**
 * Returns offline audio cache stats paired with browser StorageManager quota when available.
 */
export async function getOfflineStorageOverview(): Promise<OfflineStorageOverview> {
  const stats = await getOfflineCacheStats();
  let quotaBytes: number | null = null;
  let usagePercent: number | null = null;

  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const estimate = await navigator.storage.estimate();
      if (typeof estimate.quota === 'number' && estimate.quota > 0) {
        quotaBytes = estimate.quota;
        usagePercent = Math.min(100, Number(((stats.estimatedBytes / quotaBytes) * 100).toFixed(2)));
      }
    } catch {
      // Quota estimate unavailable
    }
  }

  return {
    ...stats,
    quotaBytes,
    usagePercent,
  };
}
