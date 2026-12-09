const OFFLINE_AUDIO_CACHE_NAME = 'verlune-offline-audio-v1';

export interface OfflineCacheStats {
    count: number;
    estimatedBytes: number;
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

/**
 * Fetches and stores an audio track in the offline cache.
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
 * Returns the number of cached tracks and an estimated total size in bytes.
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
