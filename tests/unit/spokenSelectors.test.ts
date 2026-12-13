import { describe, expect, it } from 'vitest';
import {
  extractSeriesInfo,
  filterBooks,
  filterEpisodes,
  formatDateEnGb,
  formatDurationShort,
  formatTimeLeft,
  getResumeProgress,
  groupBooksByAuthor,
  groupBooksBySeries,
  isItemInProgress,
  orderNewEpisodes,
  selectContinueBook,
  selectInProgressEpisodes,
  type FollowedEpisodeItem,
  type UnifiedBookItem,
} from '../../src/components/spoken/spokenSelectors';
import type {
  PodcastEpisode,
  PodcastShowSummary,
  SpokenResumeEntry,
} from '../../src/services/spokenWordService';

function makeShow(id: string, title = `Show ${id}`): PodcastShowSummary {
  return {
    id,
    title,
    author: 'BBC Sounds',
    feedUrl: `https://feeds.example.com/${id}.xml`,
    artworkUrl: `https://cdn.example.com/${id}.jpg`,
    genre: 'Documentary',
    episodeCount: 10,
  };
}

function makeEpisode(
  id: string,
  pubDate: string,
  durationSeconds = 1800
): PodcastEpisode {
  return {
    id,
    title: `Episode ${id}`,
    description: 'Episode summary',
    audioUrl: `https://cdn.example.com/${id}.mp3`,
    audioType: 'audio/mpeg',
    durationSeconds,
    pubDate,
    imageUrl: '',
  };
}

function makeBook(overrides: Partial<UnifiedBookItem> & { id: string }): UnifiedBookItem {
  return {
    trackId: overrides.trackId ?? overrides.id,
    source: 'local',
    title: `Book ${overrides.id}`,
    author: 'Jane Austen',
    coverUrl: '',
    durationSeconds: 36000,
    chapterCount: 12,
    ...overrides,
  };
}

describe('spokenSelectors — time & date formatting', () => {
  it('formats remaining time concisely', () => {
    expect(formatTimeLeft(0)).toBe('0 min left');
    expect(formatTimeLeft(-10)).toBe('0 min left');
    expect(formatTimeLeft(45)).toBe('< 1 min left');
    expect(formatTimeLeft(60)).toBe('1 min left');
    expect(formatTimeLeft(24 * 60)).toBe('24 min left');
    expect(formatTimeLeft(3600)).toBe('1h left');
    expect(formatTimeLeft(3600 + 12 * 60)).toBe('1h 12m left');
    expect(formatTimeLeft(4 * 3600 + 5 * 60)).toBe('4h 5m left');
  });

  it('formats total durations concisely', () => {
    expect(formatDurationShort(0)).toBe('');
    expect(formatDurationShort(42)).toBe('42s');
    expect(formatDurationShort(42 * 60)).toBe('42 min');
    expect(formatDurationShort(3600)).toBe('1h');
    expect(formatDurationShort(3600 + 5 * 60)).toBe('1h 05m');
  });

  it('formats dates in en-GB format and handles invalid dates', () => {
    expect(formatDateEnGb('')).toBe('');
    expect(formatDateEnGb('not-a-date')).toBe('');
    expect(formatDateEnGb('2024-12-10T12:00:00Z')).toBe('10 Dec 2024');
  });
});

describe('spokenSelectors — in-progress detection & resume progress', () => {
  it('detects in-progress items using the >3s non-completed threshold', () => {
    expect(isItemInProgress(undefined)).toBe(false);
    expect(
      isItemInProgress({
        trackId: 'ep-1',
        currentTime: 3,
        duration: 1800,
        completed: false,
        updatedAt: '2025-01-01T10:00:00Z',
      })
    ).toBe(false);
    expect(
      isItemInProgress({
        trackId: 'ep-1',
        currentTime: 4,
        duration: 1800,
        completed: false,
        updatedAt: '2025-01-01T10:00:00Z',
      })
    ).toBe(true);
    expect(
      isItemInProgress({
        trackId: 'ep-1',
        currentTime: 900,
        duration: 1800,
        completed: true,
        updatedAt: '2025-01-01T10:00:00Z',
      })
    ).toBe(false);
  });

  it('computes percentage and remaining time accurately', () => {
    const unplayed = getResumeProgress(undefined, 1800);
    expect(unplayed).toMatchObject({
      percent: 0,
      remainingSeconds: 1800,
      isInProgress: false,
      isCompleted: false,
      isUnplayed: true,
    });

    const partial = getResumeProgress(
      {
        trackId: 'ep-2',
        currentTime: 600,
        duration: 1800,
        completed: false,
        updatedAt: '2025-01-01T10:00:00Z',
      },
      1800
    );
    expect(partial).toMatchObject({
      percent: 33,
      remainingSeconds: 1200,
      isInProgress: true,
      isCompleted: false,
      isUnplayed: false,
    });

    const done = getResumeProgress(
      {
        trackId: 'ep-3',
        currentTime: 0,
        duration: 1800,
        completed: true,
        updatedAt: '2025-01-01T10:00:00Z',
      },
      1800
    );
    expect(done).toMatchObject({
      percent: 100,
      remainingSeconds: 0,
      isInProgress: false,
      isCompleted: true,
      isUnplayed: false,
    });
  });
});

describe('spokenSelectors — podcast episode ordering & filtering', () => {
  const showA = makeShow('a', 'In Our Time');
  const showB = makeShow('b', 'The Rest Is History');

  const items: FollowedEpisodeItem[] = [
    { show: showA, episode: makeEpisode('ep-old', '2024-11-01T08:00:00Z', 2700) },
    { show: showB, episode: makeEpisode('ep-newest', '2025-01-15T09:00:00Z', 3000) },
    { show: showA, episode: makeEpisode('ep-nodate', '', 1500) },
    { show: showB, episode: makeEpisode('ep-mid', '2024-12-20T12:00:00Z', 2400) },
  ];

  const resumeMap: Record<string, SpokenResumeEntry> = {
    'ep-old': {
      trackId: 'ep-old',
      currentTime: 0,
      duration: 2700,
      completed: true,
      updatedAt: '2025-01-10T10:00:00Z',
    },
    'ep-mid': {
      trackId: 'ep-mid',
      currentTime: 600,
      duration: 2400,
      completed: false,
      updatedAt: '2025-01-14T18:00:00Z',
    },
    'ep-newest': {
      trackId: 'ep-newest',
      currentTime: 120,
      duration: 3000,
      completed: false,
      updatedAt: '2025-01-16T08:00:00Z',
    },
  };

  it('orders followed episodes newest first with undated items last', () => {
    const ordered = orderNewEpisodes(items);
    expect(ordered.map((i) => i.episode.id)).toEqual([
      'ep-newest',
      'ep-mid',
      'ep-old',
      'ep-nodate',
    ]);
  });

  it('filters episodes by unplayed, in-progress, and downloaded', () => {
    const ordered = orderNewEpisodes(items);
    const downloaded = new Set(['ep-old', 'ep-newest']);

    expect(filterEpisodes(ordered, 'all', resumeMap, downloaded)).toHaveLength(4);
    expect(
      filterEpisodes(ordered, 'unplayed', resumeMap, downloaded).map((i) => i.episode.id)
    ).toEqual(['ep-newest', 'ep-mid', 'ep-nodate']);
    expect(
      filterEpisodes(ordered, 'in-progress', resumeMap, downloaded).map((i) => i.episode.id)
    ).toEqual(['ep-newest', 'ep-mid']);
    expect(
      filterEpisodes(ordered, 'downloaded', resumeMap, downloaded).map((i) => i.episode.id)
    ).toEqual(['ep-newest', 'ep-old']);
  });

  it('selects in-progress episodes sorted by most recently updated', () => {
    const inProgress = selectInProgressEpisodes(items, resumeMap);
    expect(inProgress.map((i) => i.episode.id)).toEqual(['ep-newest', 'ep-mid']);
  });
});

describe('spokenSelectors — audiobooks continue, filtering, authors & series', () => {
  const book1 = makeBook({
    id: 'b1',
    title: 'Dune (Dune Chronicles, Book 1)',
    author: 'Frank Herbert',
    narrator: 'Scott Brick',
    source: 'audiobookshelf',
    durationSeconds: 75600,
  });
  const book2 = makeBook({
    id: 'b2',
    title: 'Dune Messiah (Dune Chronicles, Book 2)',
    author: 'Frank Herbert',
    source: 'local',
    durationSeconds: 32400,
  });
  const book3 = makeBook({
    id: 'b3',
    title: 'Pride and Prejudice',
    author: 'Jane Austen',
    source: 'librivox',
    durationSeconds: 41000,
  });

  const resumeMap: Record<string, SpokenResumeEntry> = {
    b1: {
      trackId: 'b1',
      currentTime: 18000,
      duration: 75600,
      completed: false,
      updatedAt: '2025-01-12T10:00:00Z',
    },
    b2: {
      trackId: 'b2',
      currentTime: 5000,
      duration: 32400,
      completed: false,
      updatedAt: '2025-01-18T14:00:00Z',
    },
    b3: {
      trackId: 'b3',
      currentTime: 0,
      duration: 41000,
      completed: true,
      updatedAt: '2025-01-19T09:00:00Z',
    },
  };

  it('selects the most recently updated in-progress book for Continue, preferring currentTrackId', () => {
    const books = [book1, book2, book3];
    expect(selectContinueBook(books, resumeMap)?.id).toBe('b2');
    expect(selectContinueBook(books, resumeMap, 'b1')?.id).toBe('b1');
    // Completed currentTrackId falls back to most recent in-progress
    expect(selectContinueBook(books, resumeMap, 'b3')?.id).toBe('b2');
    expect(selectContinueBook([book3], resumeMap)).toBeNull();
  });

  it('filters books by in-progress, not-started, finished, and downloaded', () => {
    const book4 = makeBook({
      id: 'b4',
      title: 'Emma',
      author: 'Jane Austen',
      source: 'archive',
    });
    const books = [book1, book2, book3, book4];
    const downloaded = new Set(['b1']);

    expect(filterBooks(books, 'in-progress', resumeMap, downloaded).map((b) => b.id)).toEqual([
      'b1',
      'b2',
    ]);
    expect(filterBooks(books, 'not-started', resumeMap, downloaded).map((b) => b.id)).toEqual([
      'b4',
    ]);
    expect(filterBooks(books, 'finished', resumeMap, downloaded).map((b) => b.id)).toEqual(['b3']);
    // Local books count as downloaded alongside explicitly pinned offline ids
    expect(filterBooks(books, 'downloaded', resumeMap, downloaded).map((b) => b.id)).toEqual([
      'b1',
      'b2',
    ]);
  });

  it('extracts series info from explicit fields and common title patterns', () => {
    expect(extractSeriesInfo('Anything', 'The Culture', '3')).toEqual({
      seriesName: 'The Culture',
      sequence: '3',
    });
    expect(extractSeriesInfo('Dune (Dune Chronicles, Book 1)')).toEqual({
      seriesName: 'Dune Chronicles',
      sequence: '1',
    });
    expect(extractSeriesInfo('Foundation, Book 2')).toEqual({
      seriesName: 'Foundation',
      sequence: '2',
    });
    expect(extractSeriesInfo('Discworld #4: Mort')).toEqual({
      seriesName: 'Discworld',
      sequence: '4',
    });
    expect(extractSeriesInfo('Pride and Prejudice')).toBeNull();
  });

  it('groups books by author and by series in sequence order', () => {
    const authorGroups = groupBooksByAuthor([book3, book2, book1]);
    expect(authorGroups.map((g) => g.name)).toEqual(['Frank Herbert', 'Jane Austen']);
    expect(authorGroups[0].books).toHaveLength(2);

    const seriesGroups = groupBooksBySeries([book2, book3, book1]);
    expect(seriesGroups).toHaveLength(1);
    expect(seriesGroups[0].name).toBe('Dune Chronicles');
    expect(seriesGroups[0].books.map((b) => b.id)).toEqual(['b1', 'b2']);
  });
});
