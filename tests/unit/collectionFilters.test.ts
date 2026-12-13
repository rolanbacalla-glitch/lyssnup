import { describe, expect, it } from 'vitest';
import type { Track, UPnPServer } from '../../src/types/media';
import { groupTracksIntoAlbums } from '../../src/utils/albumGrouping';
import {
  classifyAlbumQuality,
  classifyAudioQuality,
  countActiveCollectionFilters,
  filterCollectionTracks,
  formatAlbumQualityBadge,
  getAlbumSourceBadge,
  getAlphabetBucket,
  groupAlbumsByArtist,
  matchesQualityFilter,
  mergeCollectionTracks,
  selectCollectionAlbums,
  sortCollectionAlbums,
} from '../../src/components/collection/collectionFilters';

const DEFAULT_PALETTE = {
  primary: '#E5E7EB',
  secondary: '#111827',
  tertiary: '#9CA3AF',
  glow: 'rgba(229, 231, 235, 0.3)',
};

function makeTrack(overrides: Partial<Track> & { id: string }): Track {
  return {
    title: 'Untitled',
    artist: 'Test Artist',
    album: 'Test Album',
    duration: 240,
    coverUrl: 'https://example.com/cover.jpg',
    palette: DEFAULT_PALETTE,
    source: 'local',
    qualityBadge: 'FLAC',
    sampleRate: '44.1 kHz',
    bitDepth: '16-bit',
    format: 'FLAC',
    isLossless: true,
    bitrateKbps: 1000,
    lrcLyrics: '',
    ...overrides,
  };
}

describe('collectionFilters', () => {
  describe('classifyAudioQuality & matchesQualityFilter', () => {
    it('classifies 24-bit / 96 kHz FLAC as hi-res', () => {
      const track = makeTrack({
        id: 't1',
        format: 'FLAC',
        bitDepth: '24-bit',
        sampleRate: '96 kHz',
        isLossless: true,
      });
      expect(classifyAudioQuality(track)).toBe('hi-res');
      expect(matchesQualityFilter('hi-res', 'hi-res')).toBe(true);
      expect(matchesQualityFilter('hi-res', 'lossless')).toBe(true);
      expect(matchesQualityFilter('hi-res', 'lossy')).toBe(false);
    });

    it('classifies 16-bit / 44.1 kHz FLAC as lossless (not hi-res)', () => {
      const track = makeTrack({
        id: 't2',
        format: 'FLAC',
        bitDepth: '16-bit',
        sampleRate: '44.1 kHz',
        isLossless: true,
      });
      expect(classifyAudioQuality(track)).toBe('lossless');
      expect(matchesQualityFilter('lossless', 'hi-res')).toBe(false);
      expect(matchesQualityFilter('lossless', 'lossless')).toBe(true);
      expect(matchesQualityFilter('lossless', 'lossy')).toBe(false);
    });

    it('classifies 320 kbps MP3 as lossy', () => {
      const track = makeTrack({
        id: 't3',
        format: 'MP3',
        bitDepth: '320 kbps',
        sampleRate: '44.1 kHz',
        bitrateKbps: 320,
        isLossless: false,
      });
      expect(classifyAudioQuality(track)).toBe('lossy');
      expect(matchesQualityFilter('lossy', 'lossy')).toBe(true);
      expect(matchesQualityFilter('lossy', 'lossless')).toBe(false);
    });

    it('classifies DSD as hi-res', () => {
      const track = makeTrack({
        id: 't4',
        format: 'DSD',
        bitDepth: '1-bit',
        sampleRate: '2.8 MHz',
        isLossless: true,
      });
      expect(classifyAudioQuality(track)).toBe('hi-res');
    });
  });

  describe('formatAlbumQualityBadge', () => {
    it('formats hi-res FLAC as "24/96 FLAC"', () => {
      const [album] = groupTracksIntoAlbums([
        makeTrack({
          id: 'hr1',
          album: 'Blue in Green',
          format: 'FLAC',
          bitDepth: '24-bit',
          sampleRate: '96 kHz',
          isLossless: true,
        }),
      ]);
      expect(formatAlbumQualityBadge(album)).toBe('24/96 FLAC');
      expect(classifyAlbumQuality(album)).toBe('hi-res');
    });

    it('formats CD-quality FLAC as "16/44.1 FLAC"', () => {
      const [album] = groupTracksIntoAlbums([
        makeTrack({
          id: 'cd1',
          album: 'Kind of Blue',
          format: 'FLAC',
          bitDepth: '16-bit',
          sampleRate: '44.1 kHz',
          isLossless: true,
        }),
      ]);
      expect(formatAlbumQualityBadge(album)).toBe('16/44.1 FLAC');
    });

    it('formats lossy MP3 with bitrate as "320k MP3"', () => {
      const [album] = groupTracksIntoAlbums([
        makeTrack({
          id: 'mp1',
          album: 'Discovery',
          format: 'MP3',
          bitDepth: '320 kbps',
          sampleRate: '44.1 kHz',
          bitrateKbps: 320,
          isLossless: false,
        }),
      ]);
      expect(formatAlbumQualityBadge(album)).toBe('320k MP3');
    });
  });

  describe('getAlbumSourceBadge', () => {
    it('returns null for purely local albums', () => {
      const [album] = groupTracksIntoAlbums([makeTrack({ id: 'l1', source: 'local' })]);
      expect(getAlbumSourceBadge(album)).toBeNull();
    });

    it('returns a streaming badge with brand for Spotify albums', () => {
      const [album] = groupTracksIntoAlbums([
        makeTrack({ id: 's1', source: 'spotify', format: 'AAC', isLossless: false }),
      ]);
      expect(getAlbumSourceBadge(album)).toEqual({
        label: 'Spotify',
        brand: 'spotify',
        isStreaming: true,
      });
    });

    it('returns a network server badge using upnpServerName for network albums', () => {
      const [album] = groupTracksIntoAlbums([
        makeTrack({ id: 'u1', source: 'upnp', upnpServerName: 'Living Room NAS' }),
      ]);
      expect(getAlbumSourceBadge(album)).toEqual({
        label: 'Living Room NAS',
        isStreaming: false,
        isNetwork: true,
      });
    });
  });

  describe('filterCollectionTracks & mergeCollectionTracks', () => {
    const localHiRes = makeTrack({
      id: 'local-hr',
      title: 'Opening',
      artist: 'Max Richter',
      album: 'Sleep',
      source: 'local',
      format: 'FLAC',
      bitDepth: '24-bit',
      sampleRate: '96 kHz',
      isLossless: true,
    });
    const spotifyTrack = makeTrack({
      id: 'sp-1',
      title: 'Teardrop',
      artist: 'Massive Attack',
      album: 'Mezzanine',
      source: 'spotify',
      format: 'AAC',
      bitDepth: '256 kbps',
      sampleRate: '44.1 kHz',
      bitrateKbps: 256,
      isLossless: false,
    });
    const nasTrack = makeTrack({
      id: 'nas-1',
      title: 'Everything In Its Right Place',
      artist: 'Radiohead',
      album: 'Kid A',
      source: 'upnp',
      upnpServerName: 'Synology NAS',
      format: 'FLAC',
      bitDepth: '16-bit',
      sampleRate: '44.1 kHz',
      isLossless: true,
    });
    const servers: UPnPServer[] = [
      {
        id: 'srv-synology',
        name: 'Synology NAS',
        model: 'DS920+',
        manufacturer: 'Synology',
        ipAddress: '192.168.1.50',
        status: 'online',
        containers: [
          { id: 'c1', title: 'Kid A', itemCount: 1, tracks: [nasTrack] },
        ],
      },
    ];

    it('merges catalog tracks with UPnP server tracks without duplicates', () => {
      const merged = mergeCollectionTracks([localHiRes, spotifyTrack], servers);
      expect(merged.map((t) => t.id)).toEqual(['local-hr', 'sp-1', 'nas-1']);
    });

    it('filters by specific network server id', () => {
      const merged = mergeCollectionTracks([localHiRes, spotifyTrack], servers);
      const result = filterCollectionTracks(
        merged,
        { location: 'server:srv-synology', quality: 'all', downloadedOnly: false, query: '' },
        { upnpServers: servers }
      );
      expect(result.map((t) => t.id)).toEqual(['nas-1']);
    });

    it('filters by streaming location', () => {
      const merged = mergeCollectionTracks([localHiRes, spotifyTrack], servers);
      const result = filterCollectionTracks(
        merged,
        { location: 'streaming', quality: 'all', downloadedOnly: false, query: '' },
        { upnpServers: servers }
      );
      expect(result.map((t) => t.id)).toEqual(['sp-1']);
    });

    it('filters by quality (hi-res, lossless, lossy)', () => {
      const merged = mergeCollectionTracks([localHiRes, spotifyTrack], servers);
      expect(
        filterCollectionTracks(merged, { location: 'all', quality: 'hi-res', downloadedOnly: false, query: '' }).map(
          (t) => t.id
        )
      ).toEqual(['local-hr']);
      expect(
        filterCollectionTracks(merged, { location: 'all', quality: 'lossless', downloadedOnly: false, query: '' }).map(
          (t) => t.id
        )
      ).toEqual(['local-hr', 'nas-1']);
      expect(
        filterCollectionTracks(merged, { location: 'all', quality: 'lossy', downloadedOnly: false, query: '' }).map(
          (t) => t.id
        )
      ).toEqual(['sp-1']);
    });

    it('filters by downloaded (offline) status including pinned network tracks and local tracks', () => {
      const merged = mergeCollectionTracks([localHiRes, spotifyTrack], servers);
      const result = filterCollectionTracks(
        merged,
        { location: 'all', quality: 'all', downloadedOnly: true, query: '' },
        { upnpServers: servers, pinnedIds: new Set(['nas-1']) }
      );
      expect(result.map((t) => t.id)).toEqual(['local-hr', 'nas-1']);
    });
  });

  describe('sortCollectionAlbums, groupAlbumsByArtist & alphabet buckets', () => {
    const tOld = makeTrack({
      id: 'old',
      album: 'Zebra Suite',
      artist: 'The Verve',
      publishedAt: '2024-01-01T00:00:00Z',
    });
    const tMid = makeTrack({
      id: 'mid',
      album: 'Abbey Road',
      artist: 'The Beatles',
      publishedAt: '2024-06-01T00:00:00Z',
    });
    const tNew = makeTrack({
      id: 'new',
      album: 'Midnight Marauders',
      artist: 'A Tribe Called Quest',
      publishedAt: '2025-02-01T00:00:00Z',
    });

    it('defaults to recently-added order (newest first)', () => {
      const raw = groupTracksIntoAlbums([tOld, tMid, tNew]);
      const sorted = sortCollectionAlbums(raw, 'recently-added', [tOld, tMid, tNew]);
      expect(sorted.map((a) => a.album)).toEqual([
        'Midnight Marauders',
        'Abbey Road',
        'Zebra Suite',
      ]);
    });

    it('sorts A-Z ignoring leading articles', () => {
      const tThe = makeTrack({ id: 'the', album: 'The Bends', artist: 'Radiohead' });
      const raw = groupTracksIntoAlbums([tOld, tMid, tThe]);
      const sorted = sortCollectionAlbums(raw, 'a-z', [tOld, tMid, tThe]);
      expect(sorted.map((a) => a.album)).toEqual(['Abbey Road', 'The Bends', 'Zebra Suite']);
    });

    it('groups albums by artist and ignores leading articles in A-Z order', () => {
      const raw = groupTracksIntoAlbums([tOld, tMid, tNew]);
      const artists = groupAlbumsByArtist(raw, 'a-z');
      expect(artists.map((a) => a.name)).toEqual([
        'The Beatles',
        'A Tribe Called Quest',
        'The Verve',
      ]);
    });

    it('computes alphabet scrubber buckets', () => {
      expect(getAlphabetBucket('The Dark Side of the Moon')).toBe('D');
      expect(getAlphabetBucket('A Moon Shaped Pool')).toBe('M');
      expect(getAlphabetBucket('10,000 Days')).toBe('#');
    });

    it('counts active filters accurately', () => {
      expect(
        countActiveCollectionFilters({ location: 'all', quality: 'all', downloadedOnly: false })
      ).toBe(0);
      expect(
        countActiveCollectionFilters({ location: 'local', quality: 'hi-res', downloadedOnly: true })
      ).toBe(3);
    });

    it('runs the full selectCollectionAlbums pipeline', () => {
      const { albums, artists } = selectCollectionAlbums(
        [tOld, tMid, tNew],
        {
          location: 'all',
          quality: 'all',
          downloadedOnly: false,
          sort: 'recently-added',
          query: '',
        }
      );
      expect(albums).toHaveLength(3);
      expect(albums[0]?.album).toBe('Midnight Marauders');
      expect(artists).toHaveLength(3);
    });
  });
});
