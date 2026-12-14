import { describe, expect, it } from 'vitest';
import {
  buildContinueListeningItems,
  buildRecentlyAddedAlbums,
  findMixResumeProgress,
  formatLongDuration,
  formatTimeRemaining,
} from '../../src/components/home/homeData';
import type { RecentPlaybackItem, Track } from '../../src/types/media';

function makeTrack(overrides: Partial<Track>): Track {
  return {
    id: overrides.id || 't-1',
    title: overrides.title || 'Track',
    artist: overrides.artist || 'Artist',
    album: overrides.album || 'Album',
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

describe('homeData', () => {
  it('formats long durations and time remaining cleanly', () => {
    expect(formatLongDuration(7140)).toBe('1h 59m');
    expect(formatLongDuration(3600)).toBe('1h');
    expect(formatLongDuration(1800)).toBe('30m');
    expect(formatTimeRemaining(1800, 5400)).toBe('1h left');
    expect(formatTimeRemaining(600, 3000)).toBe('40m left');
  });

  it('mixes album, radio, podcast, and audiobook at the front of Continue listening', () => {
    const recentItems: RecentPlaybackItem[] = [
      {
        track: makeTrack({ id: 'alb-1', album: 'Album A', artist: 'Artist A', source: 'local' }),
        playedAt: '2026-12-13T17:00:00Z',
        progressSeconds: 120,
      },
      {
        track: makeTrack({ id: 'alb-2', album: 'Album B', artist: 'Artist B', source: 'local' }),
        playedAt: '2026-12-13T16:50:00Z',
        progressSeconds: 60,
      },
      {
        track: makeTrack({
          id: 'radio-1',
          title: 'BBC Radio 6 Music',
          source: 'radio',
          isLiveRadio: true,
          radioStation: {
            stationuuid: 'uk-bbc-6music',
            name: 'BBC Radio 6 Music',
            url: 'https://example.com',
            urlResolved: 'https://example.com',
            homepage: '',
            favicon: '',
            countrycode: 'GB',
            country: 'United Kingdom',
            tags: ['alternative'],
            codec: 'AAC',
            bitrate: 320,
            votes: 100,
          },
        }),
        playedAt: '2026-12-13T16:40:00Z',
        progressSeconds: 0,
      },
      {
        track: makeTrack({
          id: 'pod-1',
          title: 'Episode 42',
          artist: 'Host',
          podcastShowTitle: 'Sound Design Weekly',
          source: 'podcast',
          duration: 3600,
        }),
        playedAt: '2026-12-13T15:00:00Z',
        progressSeconds: 1800,
      },
      {
        track: makeTrack({
          id: 'book-1',
          title: 'Chapter 3',
          artist: 'Ursula K. Le Guin',
          source: 'audiobook',
          duration: 7200,
        }),
        playedAt: '2026-12-13T14:00:00Z',
        progressSeconds: 3600,
      },
    ];

    const items = buildContinueListeningItems(recentItems);
    const firstFourKinds = items.slice(0, 4).map((e) => e.kind);
    expect(firstFourKinds).toEqual(['album', 'radio', 'podcast', 'audiobook']);
    expect(items[2].progressPercent).toBe(50);
    expect(items[2].timeLeftLabel).toBe('30m left');
  });

  it('builds recently added albums with newest tracks first', () => {
    const tracks = [
      makeTrack({ id: '1', album: 'Older Album', artist: 'Artist A' }),
      makeTrack({ id: '2', album: 'Newest Album', artist: 'Artist B' }),
      makeTrack({ id: '3', album: 'Newest Album', artist: 'Artist B' }),
    ];
    const albums = buildRecentlyAddedAlbums(tracks);
    expect(albums.map((a) => a.title)).toEqual(['Newest Album', 'Older Album']);
    expect(albums[0].trackCount).toBe(2);
  });

  it('finds resume progress for Mixcloud and SoundCloud mixes', () => {
    const recentItems: RecentPlaybackItem[] = [
      {
        track: makeTrack({
          id: 'mix-1',
          source: 'mixcloud',
          mixcloudKey: '/dj/late-night-mix/',
          duration: 7200,
        }),
        playedAt: '2026-12-13T17:00:00Z',
        progressSeconds: 3600,
      },
    ];
    const resume = findMixResumeProgress('mix-1', '/dj/late-night-mix/', 7200, recentItems);
    expect(resume).not.toBeNull();
    expect(resume?.percent).toBe(50);
    expect(resume?.remainingLabel).toBe('1h left');
  });
});
