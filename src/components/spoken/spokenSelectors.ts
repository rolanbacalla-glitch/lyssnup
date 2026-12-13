import type {
  AudiobookSummary,
  PodcastEpisode,
  PodcastShowSummary,
  SpokenResumeEntry,
} from '../../services/spokenWordService';
import type { Track, TrackChapter } from '../../types/media';

export type EpisodeFilter = 'all' | 'unplayed' | 'downloaded' | 'in-progress';
export type BookFilter = 'all' | 'in-progress' | 'not-started' | 'finished' | 'downloaded';

export interface FollowedEpisodeItem {
  show: PodcastShowSummary;
  episode: PodcastEpisode;
}

export interface ResumeProgressState {
  percent: number;
  currentTime: number;
  duration: number;
  remainingSeconds: number;
  isInProgress: boolean;
  isCompleted: boolean;
  isUnplayed: boolean;
}

export interface UnifiedBookItem {
  id: string;
  trackId: string;
  source: 'local' | 'audiobookshelf' | 'librivox' | 'archive';
  title: string;
  author: string;
  narrator?: string;
  series?: string;
  seriesSequence?: string;
  description?: string;
  coverUrl: string;
  durationSeconds: number;
  chapterCount: number;
  chapters?: TrackChapter[];
  /** Present for local .m4b / local audiobook tracks */
  localTrack?: Track;
  /** Present for remote/Audiobookshelf/LibriVox/Archive summaries */
  summary?: AudiobookSummary;
  /** Optional server-side progress (e.g. Audiobookshelf) */
  externalProgress?: {
    currentTime: number;
    isFinished: boolean;
    updatedAt?: string;
  };
}

export interface BookGroup {
  name: string;
  books: UnifiedBookItem[];
}

const IN_PROGRESS_THRESHOLD_SECONDS = 3;

/**
 * Computes normalised progress state for a spoken-word item (podcast episode or audiobook).
 */
export function getResumeProgress(
  entry: SpokenResumeEntry | undefined,
  fallbackDuration = 0
): ResumeProgressState {
  const safeFallback =
    Number.isFinite(fallbackDuration) && fallbackDuration > 0 ? fallbackDuration : 0;
  const entryDur =
    entry && Number.isFinite(entry.duration) && entry.duration > 0 ? entry.duration : 0;
  const duration = Math.max(entryDur, safeFallback);

  if (!entry) {
    return {
      percent: 0,
      currentTime: 0,
      duration,
      remainingSeconds: duration,
      isInProgress: false,
      isCompleted: false,
      isUnplayed: true,
    };
  }

  if (entry.completed) {
    return {
      percent: 100,
      currentTime: duration,
      duration,
      remainingSeconds: 0,
      isInProgress: false,
      isCompleted: true,
      isUnplayed: false,
    };
  }

  const currentTime =
    Number.isFinite(entry.currentTime) && entry.currentTime > 0 ? entry.currentTime : 0;
  const isInProgress = currentTime > IN_PROGRESS_THRESHOLD_SECONDS;
  const remainingSeconds = duration > 0 ? Math.max(0, Math.round(duration - currentTime)) : 0;
  const percent =
    duration > 0 ? Math.min(99, Math.max(0, Math.round((currentTime / duration) * 100))) : 0;

  return {
    percent: isInProgress ? Math.max(1, percent) : 0,
    currentTime,
    duration,
    remainingSeconds,
    isInProgress,
    isCompleted: false,
    isUnplayed: !isInProgress,
  };
}

/**
 * Returns true if the spoken-word item is partway through (started and not completed).
 */
export function isItemInProgress(entry: SpokenResumeEntry | undefined): boolean {
  if (!entry || entry.completed) return false;
  return Number.isFinite(entry.currentTime) && entry.currentTime > IN_PROGRESS_THRESHOLD_SECONDS;
}

/**
 * Formats remaining playback time in concise British-friendly prose (e.g. "24 min left", "1h 12m left").
 */
export function formatTimeLeft(remainingSeconds: number): string {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) {
    return '0 min left';
  }
  const rounded = Math.round(remainingSeconds);
  if (rounded < 60) {
    return '< 1 min left';
  }
  const totalMinutes = Math.round(rounded / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes} min left`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
}

/**
 * Formats a total duration concisely (e.g. "45s", "42 min", "1h 05m").
 */
export function formatDurationShort(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '';
  const rounded = Math.round(totalSeconds);
  if (rounded < 60) {
    return `${rounded}s`;
  }
  const totalMinutes = Math.round(rounded / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${String(mins).padStart(2, '0')}m` : `${hours}h`;
}

/**
 * Formats a published date string using British English conventions (e.g. "10 Dec 2024").
 */
export function formatDateEnGb(raw: string): string {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function parseTimestampMs(raw: string | undefined): number {
  if (!raw) return -Infinity;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? -Infinity : ms;
}

/**
 * Orders followed podcast episodes newest first by pubDate.
 * Items with missing or unparseable dates are placed at the end with deterministic ordering.
 */
export function orderNewEpisodes(items: FollowedEpisodeItem[]): FollowedEpisodeItem[] {
  return [...items].sort((a, b) => {
    const aTime = parseTimestampMs(a.episode.pubDate);
    const bTime = parseTimestampMs(b.episode.pubDate);
    if (aTime !== bTime) {
      return bTime - aTime;
    }
    return a.episode.id.localeCompare(b.episode.id);
  });
}

/**
 * Filters a list of episodes by Unplayed, Downloaded, In progress, or All.
 */
export function filterEpisodes(
  items: FollowedEpisodeItem[],
  filter: EpisodeFilter,
  resumeMap: Record<string, SpokenResumeEntry>,
  downloadedIds: ReadonlySet<string>
): FollowedEpisodeItem[] {
  if (filter === 'all') return items;

  return items.filter(({ episode }) => {
    const entry = resumeMap[episode.id];
    const progress = getResumeProgress(entry, episode.durationSeconds);

    switch (filter) {
      case 'unplayed':
        return !progress.isCompleted;
      case 'in-progress':
        return progress.isInProgress;
      case 'downloaded':
        return downloadedIds.has(episode.id);
      default:
        return true;
    }
  });
}

/**
 * Selects episodes that are currently in progress, ordered by most recently listened first.
 */
export function selectInProgressEpisodes(
  items: FollowedEpisodeItem[],
  resumeMap: Record<string, SpokenResumeEntry>
): FollowedEpisodeItem[] {
  return items
    .filter(({ episode }) => isItemInProgress(resumeMap[episode.id]))
    .sort((a, b) => {
      const aUpdated = parseTimestampMs(resumeMap[a.episode.id]?.updatedAt);
      const bUpdated = parseTimestampMs(resumeMap[b.episode.id]?.updatedAt);
      if (aUpdated !== bUpdated) return bUpdated - aUpdated;
      return orderNewEpisodes([a, b])[0].episode.id === a.episode.id ? -1 : 1;
    });
}

/**
 * Resolves the effective SpokenResumeEntry for a UnifiedBookItem, merging local resumeMap
 * and optional external server progress (such as Audiobookshelf).
 */
export function getBookResumeEntry(
  book: UnifiedBookItem,
  resumeMap: Record<string, SpokenResumeEntry>
): SpokenResumeEntry | undefined {
  const local = resumeMap[book.trackId] ?? resumeMap[book.id];
  if (local) return local;
  if (book.externalProgress) {
    return {
      trackId: book.trackId,
      currentTime: book.externalProgress.currentTime,
      duration: book.durationSeconds,
      completed: book.externalProgress.isFinished,
      updatedAt: book.externalProgress.updatedAt ?? new Date(0).toISOString(),
    };
  }
  return undefined;
}

/**
 * Selects the single best audiobook to feature in the large "Continue" hero card.
 * Prefers the currently playing audiobook if it is in the list; otherwise picks the
 * most recently updated in-progress book.
 */
export function selectContinueBook(
  books: UnifiedBookItem[],
  resumeMap: Record<string, SpokenResumeEntry>,
  currentTrackId?: string
): UnifiedBookItem | null {
  if (books.length === 0) return null;

  if (currentTrackId) {
    const active = books.find(
      (b) => b.trackId === currentTrackId || b.id === currentTrackId
    );
    if (active) {
      const entry = getBookResumeEntry(active, resumeMap);
      if (!entry?.completed) {
        return active;
      }
    }
  }

  let bestBook: UnifiedBookItem | null = null;
  let bestUpdated = -Infinity;

  for (const book of books) {
    const entry = getBookResumeEntry(book, resumeMap);
    if (!isItemInProgress(entry)) continue;
    const updated = parseTimestampMs(entry?.updatedAt);
    if (updated > bestUpdated) {
      bestUpdated = updated;
      bestBook = book;
    }
  }

  return bestBook;
}

/**
 * Filters audiobooks by In progress, Not started, Finished, Downloaded, or All.
 */
export function filterBooks(
  books: UnifiedBookItem[],
  filter: BookFilter,
  resumeMap: Record<string, SpokenResumeEntry>,
  downloadedIds: ReadonlySet<string>
): UnifiedBookItem[] {
  if (filter === 'all') return books;

  return books.filter((book) => {
    const entry = getBookResumeEntry(book, resumeMap);
    const progress = getResumeProgress(entry, book.durationSeconds);

    switch (filter) {
      case 'in-progress':
        return progress.isInProgress;
      case 'not-started':
        return progress.isUnplayed;
      case 'finished':
        return progress.isCompleted;
      case 'downloaded':
        return book.source === 'local' || downloadedIds.has(book.trackId) || downloadedIds.has(book.id);
      default:
        return true;
    }
  });
}

/**
 * Extracts series name and optional book sequence number from explicit metadata or common title patterns.
 * Examples:
 * - "Dune (Dune Chronicles, Book 1)" -> { seriesName: "Dune Chronicles", sequence: "1" }
 * - "Foundation, Book 2" -> { seriesName: "Foundation", sequence: "2" }
 * - "Discworld #4: Mort" -> { seriesName: "Discworld", sequence: "4" }
 */
export function extractSeriesInfo(
  title: string,
  explicitSeries?: string,
  explicitSequence?: string
): { seriesName: string; sequence?: string } | null {
  if (explicitSeries && explicitSeries.trim()) {
    return {
      seriesName: explicitSeries.trim(),
      sequence: explicitSequence?.trim() || undefined,
    };
  }

  const trimmed = title.trim();
  if (!trimmed) return null;

  // Pattern 1: "Title (Series Name, Book 1)" or "Title (Series Name #2)"
  const parenMatch = trimmed.match(
    /\(([^()]+?)(?:,\s*|\s+)(?:Book|Vol\.?|Volume|Part|#)\s*(\d+(?:\.\d+)?)\)\s*$/i
  );
  if (parenMatch) {
    const seriesName = parenMatch[1].replace(/[,\s]+$/, '').trim();
    if (seriesName) {
      return { seriesName, sequence: parenMatch[2] };
    }
  }

  // Pattern 2: "Series Name, Book 1" or "Series Name: Book 2"
  const suffixMatch = trimmed.match(
    /^(.+?)(?:,|:|-)\s*(?:Book|Vol\.?|Volume|Part)\s*(\d+(?:\.\d+)?)\b/i
  );
  if (suffixMatch) {
    const seriesName = suffixMatch[1].trim();
    if (seriesName) {
      return { seriesName, sequence: suffixMatch[2] };
    }
  }

  // Pattern 3: "Series Name #3: Subtitle" or "Series Name #3"
  const hashMatch = trimmed.match(/^(.+?)\s*#(\d+(?:\.\d+)?)\b/);
  if (hashMatch) {
    const seriesName = hashMatch[1].trim();
    if (seriesName) {
      return { seriesName, sequence: hashMatch[2] };
    }
  }

  return null;
}

/**
 * Groups books alphabetically by author name.
 */
export function groupBooksByAuthor(books: UnifiedBookItem[]): BookGroup[] {
  const map = new Map<string, UnifiedBookItem[]>();
  for (const book of books) {
    const author = book.author?.trim() || 'Unknown author';
    const existing = map.get(author);
    if (existing) {
      existing.push(book);
    } else {
      map.set(author, [book]);
    }
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b, 'en-GB', { sensitivity: 'base' }))
    .map(([name, groupBooks]) => ({
      name,
      books: [...groupBooks].sort((a, b) =>
        a.title.localeCompare(b.title, 'en-GB', { sensitivity: 'base' })
      ),
    }));
}

/**
 * Groups books that belong to a series, sorted alphabetically by series name
 * and numerically by sequence within each series.
 */
export function groupBooksBySeries(books: UnifiedBookItem[]): BookGroup[] {
  const map = new Map<string, Array<{ book: UnifiedBookItem; seqNum: number }>>();

  for (const book of books) {
    const info = extractSeriesInfo(book.title, book.series, book.seriesSequence);
    if (!info) continue;
    const seqNum = info.sequence ? Number.parseFloat(info.sequence) : Number.POSITIVE_INFINITY;
    const entry = { book, seqNum: Number.isFinite(seqNum) ? seqNum : Number.POSITIVE_INFINITY };
    const existing = map.get(info.seriesName);
    if (existing) {
      existing.push(entry);
    } else {
      map.set(info.seriesName, [entry]);
    }
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b, 'en-GB', { sensitivity: 'base' }))
    .map(([name, entries]) => ({
      name,
      books: entries
        .sort((a, b) =>
          a.seqNum !== b.seqNum
            ? a.seqNum - b.seqNum
            : a.book.title.localeCompare(b.book.title, 'en-GB', { sensitivity: 'base' })
        )
        .map((e) => e.book),
    }));
}
