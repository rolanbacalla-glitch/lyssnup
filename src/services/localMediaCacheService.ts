import type { AnalyzedAudioMetadata } from '../utils/audioFileAnalyzer';

export const LOCAL_MEDIA_CACHE_DB_NAME = 'verlune-local-media-cache-v1';
const LOCAL_MEDIA_CACHE_DB_VERSION = 1;
const TRACKS_STORE_NAME = 'tracks';
const ARTWORK_STORE_NAME = 'artwork';
const FOLDER_INDEX_NAME = 'by_folder';

export interface TrackFingerprint {
  size: number;
  lastModified: number;
}

export interface CachedLocalTrackEntry {
  folderId: string;
  relativePath: string;
  size: number;
  lastModified: number;
  metadata: AnalyzedAudioMetadata;
  artworkKey?: string;
  cachedAt?: number;
}

interface StoredLocalTrackRecord extends CachedLocalTrackEntry {
  cacheKey: string;
}

interface StoredArtworkRecord {
  artworkKey: string;
  blob: Blob;
  updatedAt: number;
}

export function buildTrackCacheKey(folderId: string, relativePath: string): string {
  return `${folderId}::${relativePath}`;
}

export function isFingerprintMatch(
  cached: TrackFingerprint | undefined,
  current: TrackFingerprint
): boolean {
  if (!cached) return false;
  return cached.size === current.size && cached.lastModified === current.lastModified;
}

export function buildFingerprintsMap(
  cachedTracks: Map<string, CachedLocalTrackEntry>
): Record<string, TrackFingerprint> {
  const fingerprints: Record<string, TrackFingerprint> = {};
  for (const [relativePath, entry] of cachedTracks.entries()) {
    fingerprints[relativePath] = {
      size: entry.size,
      lastModified: entry.lastModified,
    };
  }
  return fingerprints;
}

function getIndexedDb(): IDBFactory | null {
  if (typeof globalThis === 'undefined' || typeof globalThis.indexedDB === 'undefined') {
    return null;
  }
  return globalThis.indexedDB;
}

function openMediaCacheDb(): Promise<IDBDatabase | null> {
  const idb = getIndexedDb();
  if (!idb) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = idb.open(LOCAL_MEDIA_CACHE_DB_NAME, LOCAL_MEDIA_CACHE_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(TRACKS_STORE_NAME)) {
          const trackStore = db.createObjectStore(TRACKS_STORE_NAME, {
            keyPath: 'cacheKey',
          });
          trackStore.createIndex(FOLDER_INDEX_NAME, 'folderId', { unique: false });
        }
        if (!db.objectStoreNames.contains(ARTWORK_STORE_NAME)) {
          db.createObjectStore(ARTWORK_STORE_NAME, {
            keyPath: 'artworkKey',
          });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Loads all cached track entries for a given folder, keyed by `relativePath`.
 */
export async function getCachedTracksForFolder(
  folderId: string
): Promise<Map<string, CachedLocalTrackEntry>> {
  const results = new Map<string, CachedLocalTrackEntry>();
  if (!folderId) return results;

  const db = await openMediaCacheDb();
  if (!db) return results;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TRACKS_STORE_NAME, 'readonly');
      const store = tx.objectStore(TRACKS_STORE_NAME);
      const index = store.index(FOLDER_INDEX_NAME);
      const request = index.getAll(IDBKeyRange.only(folderId));

      request.onsuccess = () => {
        const records = (request.result as StoredLocalTrackRecord[] | undefined) ?? [];
        for (const rec of records) {
          results.set(rec.relativePath, {
            folderId: rec.folderId,
            relativePath: rec.relativePath,
            size: rec.size,
            lastModified: rec.lastModified,
            metadata: rec.metadata,
            artworkKey: rec.artworkKey,
            cachedAt: rec.cachedAt,
          });
        }
        resolve(results);
      };
      request.onerror = () => resolve(results);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
      resolve(results);
    }
  });
}

/**
 * Persists a batch of parsed track entries for a folder in a single IndexedDB transaction.
 */
export async function putCachedTracksBatch(
  folderId: string,
  entries: CachedLocalTrackEntry[]
): Promise<void> {
  if (!folderId || entries.length === 0) return;

  const db = await openMediaCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TRACKS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(TRACKS_STORE_NAME);
      const now = Date.now();

      for (const entry of entries) {
        const record: StoredLocalTrackRecord = {
          cacheKey: buildTrackCacheKey(folderId, entry.relativePath),
          folderId,
          relativePath: entry.relativePath,
          size: entry.size,
          lastModified: entry.lastModified,
          metadata: entry.metadata,
          artworkKey: entry.artworkKey,
          cachedAt: entry.cachedAt ?? now,
        };
        store.put(record);
      }

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Removes cached track records for a folder whose relative paths are no longer present.
 */
export async function pruneMissingPaths(
  folderId: string,
  activePaths: Set<string>
): Promise<void> {
  if (!folderId) return;

  const db = await openMediaCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TRACKS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(TRACKS_STORE_NAME);
      const index = store.index(FOLDER_INDEX_NAME);
      const cursorRequest = index.openCursor(IDBKeyRange.only(folderId));

      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        const record = cursor.value as StoredLocalTrackRecord;
        if (!activePaths.has(record.relativePath)) {
          cursor.delete();
        }
        cursor.continue();
      };

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Clears all cached track metadata for a specific folder.
 */
export async function clearFolderCache(folderId: string): Promise<void> {
  if (!folderId) return;

  const db = await openMediaCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TRACKS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(TRACKS_STORE_NAME);
      const index = store.index(FOLDER_INDEX_NAME);
      const cursorRequest = index.openKeyCursor(IDBKeyRange.only(folderId));

      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        store.delete(cursor.primaryKey);
        cursor.continue();
      };

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Downscales an album artwork blob to fit within `maxDimension x maxDimension`
 * using `OffscreenCanvas` when available. Encodes as WebP with JPEG fallback.
 */
export async function downscaleArtworkBlob(
  blob: Blob,
  maxDimension = 512,
  quality = 0.85
): Promise<Blob> {
  if (
    typeof OffscreenCanvas === 'undefined' ||
    typeof createImageBitmap !== 'function' ||
    maxDimension <= 0
  ) {
    return blob;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    if (width <= 0 || height <= 0) {
      return blob;
    }

    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = new OffscreenCanvas(targetWidth, targetHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return blob;
    }

    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

    try {
      const webpBlob = await canvas.convertToBlob({ type: 'image/webp', quality });
      if (webpBlob && webpBlob.size > 0) {
        return webpBlob;
      }
    } catch {
      // Fall through to JPEG encoding
    }

    try {
      const jpegBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
      if (jpegBlob && jpegBlob.size > 0) {
        return jpegBlob;
      }
    } catch {
      // Fall through to original blob
    }

    return blob;
  } catch {
    return blob;
  } finally {
    bitmap?.close();
  }
}

/**
 * Retrieves a deduplicated album artwork blob by its key.
 */
export async function getCachedArtworkBlob(key: string): Promise<Blob | null> {
  if (!key) return null;

  const db = await openMediaCacheDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(ARTWORK_STORE_NAME, 'readonly');
      const store = tx.objectStore(ARTWORK_STORE_NAME);
      const request = store.get(key);

      request.onsuccess = () => {
        const record = request.result as StoredArtworkRecord | undefined;
        resolve(record?.blob ?? null);
      };
      request.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

/**
 * Stores a deduplicated album artwork blob (downscaled to max 512x512 when supported).
 */
export async function putCachedArtworkBlob(key: string, blob: Blob): Promise<void> {
  if (!key || !blob) return;

  const processedBlob = await downscaleArtworkBlob(blob, 512);
  const db = await openMediaCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(ARTWORK_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ARTWORK_STORE_NAME);
      const record: StoredArtworkRecord = {
        artworkKey: key,
        blob: processedBlob,
        updatedAt: Date.now(),
      };
      store.put(record);

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
