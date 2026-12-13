import { describe, expect, it } from 'vitest';
import type { Track } from '../../src/types/media';
import {
  attachCollectionToTracks,
  compactTrackForRecentStorage,
  extractCollectionTracksForStorage,
  isMeaningfulAlbumName,
  isSamePlaybackCollection,
  resolveTrackCollection,
} from '../../src/utils/playbackCollection';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'trk-1',
    title: 'Midnight Signal',
    artist: 'The Analog Quartet',
    album: 'Nocturne Sessions',
    duration: 240,
    coverUrl: 'https://example.com/cover.jpg',
    palette: { primary: '#111111', secondary: '#222222', accent: '#ffffff' },
    source: 'local',
    format: 'FLAC',
    sampleRate: '96 kHz',
    bitDepth: '24-bit',
    isLossless: true,
    ...overrides,
  };
}

describe('playbackCollection', () => {
  it('filters generic album placeholders', () => {
    expect(isMeaningfulAlbumName('Unknown Album')).toBe(false);
    expect(isMeaningfulAlbumName('Single')).toBe(false);
    expect(isMeaningfulAlbumName('')).toBe(false);
    expect(isMeaningfulAlbumName('Kind of Blue')).toBe(true);
  });

  it('resolves live radio stations with show/presenter subtitle', () => {
    const radioTrack = makeTrack({
      id: 'radio-bbc-6',
      title: 'BBC Radio 6 Music',
      isLiveRadio: true,
      source: 'radio',
      liveShowName: 'New Music Fix',
      livePresenter: 'Deb Grant',
      radioStation: {
        stationuuid: 'uk-bbc-6music',
        name: 'BBC Radio 6 Music',
        url: 'https://example.com/6music.m3u8',
        urlResolved: 'https://example.com/6music.m3u8',
        homepage: 'https://bbc.co.uk',
        favicon: 'https://bbc.co.uk/logo.png',
        countrycode: 'GB',
        country: 'United Kingdom',
        tags: ['alternative'],
        codec: 'AAC',
        bitrate: 320,
        votes: 1000,
      },
    });

    const col = resolveTrackCollection(radioTrack);
    expect(col).not.toBeNull();
    expect(col?.key).toBe('radio:uk-bbc-6music');
    expect(col?.type).toBe('radio');
    expect(col?.subtitle).toBe('New Music Fix · Deb Grant');
  });

  it('groups featured-artist collaborations under the same album collection', () => {
    const t1 = makeTrack({ id: 't1', artist: 'Miles Davis', album: 'Kind of Blue' });
    const t2 = makeTrack({
      id: 't2',
      artist: 'Miles Davis feat. John Coltrane',
      album: 'Kind of Blue',
    });
    expect(isSamePlaybackCollection(t1, t2)).toBe(true);
  });

  it('returns null for standalone track without album or folder', () => {
    const standalone = makeTrack({ album: 'Single', folderName: undefined });
    expect(resolveTrackCollection(standalone)).toBeNull();
  });

  it('stamps explicit collection metadata onto tracks and compacts heavy fields for storage', () => {
    const tracks = attachCollectionToTracks([makeTrack({ lrcLyrics: '[00:01.00]Hello' })], {
      key: 'playlist:late-night',
      type: 'playlist',
      title: 'Late Night Vinyl',
      subtitle: 'Curated Selection',
    });

    const resolved = resolveTrackCollection(tracks[0]);
    expect(resolved?.key).toBe('playlist:late-night');
    expect(resolved?.title).toBe('Late Night Vinyl');

    const compacted = compactTrackForRecentStorage(tracks[0]);
    expect(compacted.lrcLyrics).toBe('');

    const extracted = extractCollectionTracksForStorage(tracks[0], [
      tracks[0],
      makeTrack({ id: 'blob-trk', objectUrl: 'blob:https://example.com/123', collectionKey: 'playlist:late-night', collectionType: 'playlist', collectionTitle: 'Late Night Vinyl' }),
    ]);
    expect(extracted).toHaveLength(1);
    expect(extracted?.[0].id).toBe('trk-1');
  });
});
