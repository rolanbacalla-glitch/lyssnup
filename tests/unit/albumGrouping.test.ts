import { describe, expect, it } from 'vitest';
import type { Track } from '../../src/types/media';
import { groupTracksIntoAlbums, sortAlbumTracks } from '../../src/utils/albumGrouping';

function makeLocalTrack(overrides: Partial<Track>): Track {
  return {
    id: 'trk-default',
    title: 'Untitled',
    artist: 'Artist A',
    album: 'Studio Master',
    duration: 200,
    coverUrl: 'https://example.com/art.jpg',
    palette: { primary: '#101014', secondary: '#1a1a22', accent: '#60a5fa' },
    source: 'local',
    format: 'FLAC',
    sampleRate: '96 kHz',
    bitDepth: '24-bit',
    bitrateKbps: 2800,
    isLossless: true,
    ...overrides,
  };
}

describe('albumGrouping', () => {
  it('sorts tracks by disc number, track number, and numeric title order', () => {
    const sorted = sortAlbumTracks([
      makeLocalTrack({ id: 'd2t1', discNumber: 2, trackNumber: 1, title: 'Bonus 1' }),
      makeLocalTrack({ id: 'd1t10', discNumber: 1, trackNumber: 10, title: 'Track 10' }),
      makeLocalTrack({ id: 'd1t2', discNumber: 1, trackNumber: 2, title: 'Track 2' }),
    ]);

    expect(sorted.map((t) => t.id)).toEqual(['d1t2', 'd1t10', 'd2t1']);
  });

  it('groups local tracks into albums, skips live radio, and aggregates lossless stats', () => {
    const tracks: Track[] = [
      makeLocalTrack({
        id: 'a1',
        title: 'Opening',
        album: 'Blue Horizon',
        artist: 'Nils Frahm',
        trackNumber: 1,
        duration: 180,
        bitrateKbps: 2400,
      }),
      makeLocalTrack({
        id: 'a2',
        title: 'Closing',
        album: 'Blue Horizon',
        artist: 'Nils Frahm',
        trackNumber: 2,
        duration: 240,
        bitrateKbps: 2600,
        artworkUpgraded: true,
        coverUrl: 'https://example.com/highres.jpg',
      }),
      makeLocalTrack({
        id: 'radio-skip',
        title: 'Live Station',
        album: 'Live Radio',
        isLiveRadio: true,
        source: 'radio',
      }),
    ];

    const albums = groupTracksIntoAlbums(tracks);
    expect(albums).toHaveLength(1);
    expect(albums[0].album).toBe('Blue Horizon');
    expect(albums[0].artist).toBe('Nils Frahm');
    expect(albums[0].tracks).toHaveLength(2);
    expect(albums[0].totalDuration).toBe(420);
    expect(albums[0].avgBitrateKbps).toBe(2500);
    expect(albums[0].isLossless).toBe(true);
    expect(albums[0].coverUrl).toBe('https://example.com/highres.jpg');
  });
});
