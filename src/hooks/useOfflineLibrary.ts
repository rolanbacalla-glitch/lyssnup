import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  canPinTrackOffline,
  clearAllOfflineCache,
  formatOfflineBytes,
  getOfflineStorageOverview,
  getPinnedOfflineRecords,
  pinTrackOffline,
  resolveOfflineTrackObjectUrl,
  unpinTrackOffline,
  type OfflineStorageOverview,
  type PinnedOfflineTrackRecord,
} from '../services/offlineCacheService';
import type { Track } from '../types/media';

export interface UseOfflineLibraryOptions {
  showToast: (msg: string) => void;
}

export function useOfflineLibrary({ showToast }: UseOfflineLibraryOptions) {
  const [pinnedRecords, setPinnedRecords] = useState<PinnedOfflineTrackRecord[]>(() =>
    getPinnedOfflineRecords()
  );
  const [pinningTrackIds, setPinningTrackIds] = useState<string[]>([]);
  const [storageOverview, setStorageOverview] = useState<OfflineStorageOverview>({
    count: 0,
    estimatedBytes: 0,
    quotaBytes: null,
    usagePercent: null,
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  // Cache resolved offline Blob URLs per track ID for the lifetime of the session
  const resolvedBlobUrlMapRef = useRef<Map<string, string>>(new Map());

  const refreshOfflineState = useCallback(async () => {
    const records = getPinnedOfflineRecords();
    setPinnedRecords(records);
    const overview = await getOfflineStorageOverview();
    setStorageOverview(overview);
  }, []);

  useEffect(() => {
    void refreshOfflineState();
  }, [refreshOfflineState]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const blobMap = resolvedBlobUrlMapRef.current;
    return () => {
      for (const url of blobMap.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoke errors
        }
      }
      blobMap.clear();
    };
  }, []);

  const pinnedTrackIds = useMemo(
    () => new Set(pinnedRecords.map((rec) => rec.trackId)),
    [pinnedRecords]
  );

  const pinningTrackIdSet = useMemo(() => new Set(pinningTrackIds), [pinningTrackIds]);

  const handleTogglePinTrack = useCallback(
    async (track: Track) => {
      if (pinnedTrackIds.has(track.id)) {
        const existingBlob = resolvedBlobUrlMapRef.current.get(track.id);
        if (existingBlob) {
          URL.revokeObjectURL(existingBlob);
          resolvedBlobUrlMapRef.current.delete(track.id);
        }
        await unpinTrackOffline(track.id);
        await refreshOfflineState();
        showToast(`Removed "${track.title}" from offline storage.`);
        return;
      }

      if (!canPinTrackOffline(track)) {
        showToast('Only local files and direct audio streams can be saved offline.');
        return;
      }

      setPinningTrackIds((prev) => (prev.includes(track.id) ? prev : [...prev, track.id]));
      try {
        const result = await pinTrackOffline(track);
        await refreshOfflineState();
        if (result.ok) {
          showToast(
            `Pinned "${track.title}" for offline playback (${formatOfflineBytes(result.bytes)}).`
          );
        } else {
          showToast(result.error || 'Unable to save track for offline playback.');
        }
      } finally {
        setPinningTrackIds((prev) => prev.filter((id) => id !== track.id));
      }
    },
    [pinnedTrackIds, refreshOfflineState, showToast]
  );

  const handlePinAlbum = useCallback(
    async (albumTracks: Track[]) => {
      const pinnable = albumTracks.filter((t) => canPinTrackOffline(t));
      if (pinnable.length === 0) {
        showToast('No offline-cacheable tracks found in this album.');
        return;
      }

      const allAlreadyPinned = pinnable.every((t) => pinnedTrackIds.has(t.id));
      if (allAlreadyPinned) {
        for (const t of pinnable) {
          const existingBlob = resolvedBlobUrlMapRef.current.get(t.id);
          if (existingBlob) {
            URL.revokeObjectURL(existingBlob);
            resolvedBlobUrlMapRef.current.delete(t.id);
          }
          await unpinTrackOffline(t.id);
        }
        await refreshOfflineState();
        showToast(`Removed ${pinnable.length} tracks from offline storage.`);
        return;
      }

      const toPin = pinnable.filter((t) => !pinnedTrackIds.has(t.id));
      setPinningTrackIds((prev) => [
        ...prev,
        ...toPin.map((t) => t.id).filter((id) => !prev.includes(id)),
      ]);

      let savedCount = 0;
      let totalBytes = 0;
      try {
        for (const track of toPin) {
          const res = await pinTrackOffline(track);
          if (res.ok) {
            savedCount += 1;
            totalBytes += res.bytes;
          }
        }
        await refreshOfflineState();
        if (savedCount > 0) {
          showToast(
            `Saved ${savedCount} ${savedCount === 1 ? 'track' : 'tracks'} offline (${formatOfflineBytes(totalBytes)}).`
          );
        } else {
          showToast('Unable to save album tracks offline.');
        }
      } finally {
        const doneIds = new Set(toPin.map((t) => t.id));
        setPinningTrackIds((prev) => prev.filter((id) => !doneIds.has(id)));
      }
    },
    [pinnedTrackIds, refreshOfflineState, showToast]
  );

  const handleClearOfflineCache = useCallback(async () => {
    for (const url of resolvedBlobUrlMapRef.current.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore
      }
    }
    resolvedBlobUrlMapRef.current.clear();
    await clearAllOfflineCache();
    await refreshOfflineState();
    showToast('Cleared all offline cached audio.');
  }, [refreshOfflineState, showToast]);

  /**
   * Transparently resolves a cached offline Blob URL for a track when:
   * - the user is offline, OR
   * - the track was pinned and its ephemeral session objectUrl was lost after reload.
   */
  const resolvePlayableOfflineTrack = useCallback(async (track: Track): Promise<Track> => {
    if (
      track.isLiveRadio ||
      track.source === 'radio' ||
      track.source === 'spotify' ||
      track.source === 'mixcloud' ||
      track.source === 'soundcloud' ||
      track.source === 'youtube-music'
    ) {
      return track;
    }

    const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
    const needsCachedBlob = offlineNow || !track.objectUrl;
    if (!needsCachedBlob) {
      return track;
    }

    const existingResolved = resolvedBlobUrlMapRef.current.get(track.id);
    if (existingResolved) {
      return { ...track, objectUrl: existingResolved };
    }

    const blobUrl = await resolveOfflineTrackObjectUrl(track);
    if (!blobUrl) {
      return track;
    }

    resolvedBlobUrlMapRef.current.set(track.id, blobUrl);
    return {
      ...track,
      objectUrl: blobUrl,
    };
  }, []);

  return {
    pinnedRecords,
    pinnedTrackIds,
    pinningTrackIds: pinningTrackIdSet,
    storageOverview,
    isOnline,
    refreshOfflineState,
    handleTogglePinTrack,
    handlePinAlbum,
    handleClearOfflineCache,
    resolvePlayableOfflineTrack,
  };
}
