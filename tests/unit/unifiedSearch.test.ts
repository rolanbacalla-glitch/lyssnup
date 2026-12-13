import { describe, expect, it } from 'vitest';
import {
  getSourceBadgeMeta,
  mergeAndGroupSearchResults,
  normalizeSearchText,
  scoreSearchMatch,
  searchLocalCatalog,
  type UnifiedSearchItem,
} from '../../src/services/unifiedSearch';
import type { Track, UPnPServer } from '../../src/types/media';

function makeTrack(overrides: Partial<Track>): Track {
  return {
    id: overrides.id || 't-1',
    title: overrides.title || 'Track One',
    artist: overrides.artist || 'Artist One',
    album: overrides.album || 'Album One',
    duration: overrides.duration ?? 240,
    coverUrl: overrides.coverUrl || '',
    palette: {
      primary: '#6366f1',
      secondary: '#8b5cf6',
      tertiary: '#0f172a',
      glow: 'rgba(99,102,241,0.35)',
    },
    source: overrides.source || 'local',
    qualityBadge: overrides.qualityBadge || '24/96 FLAC',
    sampleRate: '96 kHz',
    bitDepth: '24-bit',
    format: 'FLAC',
    lrcLyrics: '',
    ...overrides,
  };
}

describe('unifiedSearch', () => {
  it('normalises accents, whitespace, and case', () => {
    expect(normalizeSearchText('  Sigur   Rós  ')).toBe('sigur ros');
    expect(normalizeSearchText('Björk')).toBe('bjork');
  });

  it('ranks exact title matches above prefix, substring, and subtitle matches', () => {
    const exact = scoreSearchMatch('radiohead', { title: 'Radiohead' });
    const prefix = scoreSearchMatch('radiohead', { title: 'Radiohead Live' });
    const substring = scoreSearchMatch('radiohead', { title: 'Best of Radiohead' });
    const subtitle = scoreSearchMatch('radiohead', { title: 'Paranoid Android', subtitle: 'Radiohead' });

    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(substring);
    expect(substring).toBeGreaterThan(subtitle);
    expect(subtitle).toBeGreaterThan(0);
  });

  it('supports multi-token queries across title and subtitle', () => {
    const score = scoreSearchMatch('bbc 6 music', {
      title: 'BBC Radio 6 Music',
      subtitle: 'United Kingdom',
    });
    expect(score).toBeGreaterThan(50);
  });

  it('searches local tracks and UPnP servers and preserves source labels', () => {
    const localTrack = makeTrack({
      id: 'local-1',
      title: 'Everything In Its Right Place',
      artist: 'Radiohead',
      album: 'Kid A',
      source: 'local',
    });

    const nasTrack = makeTrack({
      id: 'upnp-1',
      title: 'Idioteque',
      artist: 'Radiohead',
      album: 'Kid A',
      source: 'upnp',
      upnpServerName: 'Living Room NAS',
    });

    const servers: UPnPServer[] = [
      {
        id: 'srv-1',
        name: 'Living Room NAS',
        model: 'Synology',
        manufacturer: 'Synology',
        ipAddress: '192.168.1.50',
        status: 'online',
        containers: [{ id: 'c-1', title: 'Albums', itemCount: 1, tracks: [nasTrack] }],
      },
    ];

    const results = searchLocalCatalog('Kid A', [localTrack], servers);
    const albums = results.filter((item) => item.category === 'albums');
    expect(albums).toHaveLength(2);
    expect(albums.map((a) => a.sourceLabel).sort()).toEqual(['Living Room NAS', 'This device']);
  });

  it('groups results strictly by content type in canonical order, mixing providers per group', () => {
    const items: UnifiedSearchItem[] = [
      {
        id: 'mix-1',
        category: 'mixes',
        source: 'mixcloud',
        sourceLabel: 'Mixcloud',
        title: 'Ambient Late Night',
        subtitle: 'DJ Calm',
        score: 80,
      },
      {
        id: 'album-spotify',
        category: 'albums',
        source: 'spotify',
        sourceLabel: 'Spotify',
        title: 'Ambient 1: Music for Airports',
        subtitle: 'Brian Eno',
        score: 90,
      },
      {
        id: 'album-local',
        category: 'albums',
        source: 'local',
        sourceLabel: 'This device',
        title: 'Ambient 1: Music for Airports',
        subtitle: 'Brian Eno',
        score: 90,
      },
      {
        id: 'station-1',
        category: 'stations',
        source: 'radio',
        sourceLabel: 'Live Radio',
        title: 'Ambient Sleeping Pill',
        subtitle: 'ambient · 128 kbps',
        score: 85,
      },
      {
        id: 'book-1',
        category: 'books',
        source: 'audiobook',
        sourceLabel: 'LibriVox',
        title: 'Ambient Tales',
        subtitle: 'Jane Doe',
        score: 70,
      },
      {
        id: 'ep-1',
        category: 'episodes',
        source: 'podcast',
        sourceLabel: 'Podcast',
        title: 'Ambient Sound Design',
        subtitle: 'Tape Op Podcast',
        score: 75,
      },
    ];

    const groups = mergeAndGroupSearchResults('ambient', items);
    expect(groups.map((g) => g.category)).toEqual([
      'albums',
      'stations',
      'episodes',
      'books',
      'mixes',
    ]);

    // Local album ties with Spotify on score (90) and ranks ahead by local source priority
    expect(groups[0].items.map((i) => i.source)).toEqual(['local', 'spotify']);
  });

  it('deduplicates identical items from the same source and keeps the highest score', () => {
    const items: UnifiedSearchItem[] = [
      {
        id: 'a1',
        category: 'tracks',
        source: 'spotify',
        sourceLabel: 'Spotify',
        title: 'Teardrop',
        subtitle: 'Massive Attack',
        score: 60,
      },
      {
        id: 'a2',
        category: 'tracks',
        source: 'spotify',
        sourceLabel: 'Spotify',
        title: 'Teardrop',
        subtitle: 'Massive Attack',
        score: 95,
      },
    ];

    const groups = mergeAndGroupSearchResults('teardrop', items);
    expect(groups).toHaveLength(1);
    expect(groups[0].items).toHaveLength(1);
    expect(groups[0].items[0].score).toBe(95);
  });

  it('returns human-readable British English source badge metadata', () => {
    expect(getSourceBadgeMeta('local').label).toBe('This device');
    expect(getSourceBadgeMeta('upnp', 'Studio NAS').label).toBe('Studio NAS');
    expect(getSourceBadgeMeta('radio').label).toBe('Live Radio');
    expect(getSourceBadgeMeta('mixcloud').label).toBe('Mixcloud');
  });
});
