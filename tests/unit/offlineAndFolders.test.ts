import { describe, expect, it } from 'vitest';
import { isRelevantLibraryFile } from '../../src/services/localFolderHandleService';
import {
  buildOfflineTrackCacheKey,
  canPinTrackOffline,
  formatOfflineBytes,
} from '../../src/services/offlineCacheService';

describe('offlineCacheService helpers', () => {
  it('formats byte sizes cleanly across B, KB, MB, and GB', () => {
    expect(formatOfflineBytes(0)).toBe('0 B');
    expect(formatOfflineBytes(-5)).toBe('0 B');
    expect(formatOfflineBytes(512)).toBe('512 B');
    expect(formatOfflineBytes(1536)).toBe('1.5 KB');
    expect(formatOfflineBytes(420 * 1024)).toBe('420 KB');
    expect(formatOfflineBytes(14.8 * 1024 * 1024)).toBe('14.8 MB');
    expect(formatOfflineBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB');
  });

  it('determines offline pinnability accurately by source and media URL', () => {
    expect(
      canPinTrackOffline({
        isLiveRadio: false,
        source: 'local',
        objectUrl: 'blob:https://example.com/123',
        streamUrl: undefined,
      })
    ).toBe(true);

    expect(
      canPinTrackOffline({
        isLiveRadio: false,
        source: 'upnp',
        objectUrl: undefined,
        streamUrl: 'https://nas.local/track.flac',
      })
    ).toBe(true);

    expect(
      canPinTrackOffline({
        isLiveRadio: true,
        source: 'radio',
        objectUrl: undefined,
        streamUrl: 'https://radio.example.com/stream',
      })
    ).toBe(false);

    expect(
      canPinTrackOffline({
        isLiveRadio: false,
        source: 'spotify',
        objectUrl: undefined,
        streamUrl: undefined,
      })
    ).toBe(false);

    expect(
      canPinTrackOffline({
        isLiveRadio: false,
        source: 'local',
        objectUrl: undefined,
        streamUrl: undefined,
      })
    ).toBe(false);
  });

  it('builds a valid origin-scoped cache key URL with encoded track IDs', () => {
    const key = buildOfflineTrackCacheKey('local/track 01?foo=bar');
    expect(key).toMatch(/^https?:\/\/.+\/__verlune_offline__\/track\/local%2Ftrack%2001%3Ffoo%3Dbar$/);
  });
});

describe('localFolderHandleService helpers', () => {
  it('accepts supported audio files, playlists, and cover artwork while skipping hidden/system files', () => {
    expect(isRelevantLibraryFile('01 - Track.flac')).toBe(true);
    expect(isRelevantLibraryFile('album.mp3')).toBe(true);
    expect(isRelevantLibraryFile('master.dsf')).toBe(true);
    expect(isRelevantLibraryFile('cover.jpg')).toBe(true);
    expect(isRelevantLibraryFile('playlist.m3u8')).toBe(true);
    expect(isRelevantLibraryFile('.DS_Store')).toBe(false);
    expect(isRelevantLibraryFile('notes.txt')).toBe(false);
    expect(isRelevantLibraryFile('')).toBe(false);
  });
});
