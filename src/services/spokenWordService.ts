import cobaltHorizonCover from '../assets/images/album_cobalt_horizon_1795936405558.webp';
import type { Track, TrackChapter } from '../types/media';

export interface PodcastShowSummary {
  id: string;
  title: string;
  author: string;
  feedUrl: string;
  artworkUrl: string;
  genre: string;
  episodeCount: number;
  subscribedAt?: string;
}

export interface PodcastEpisode {
  id: string;
  title: string;
  description: string;
  audioUrl: string;
  audioType: string;
  durationSeconds: number;
  pubDate: string;
  imageUrl: string;
  episodeNumber?: number;
  seasonNumber?: number;
}

export interface PodcastFeedResponse {
  title: string;
  author: string;
  description: string;
  imageUrl: string;
  feedUrl: string;
  episodes: PodcastEpisode[];
}

export interface AudiobookSummary {
  id: string;
  source: 'librivox' | 'archive' | 'audiobookshelf';
  externalId: string;
  title: string;
  author: string;
  narrator?: string;
  series?: string;
  seriesSequence?: string;
  description: string;
  language: string;
  durationSeconds: number;
  chapterCount: number;
  coverUrl: string;
  rssUrl?: string;
}

export interface AudiobookChapterItem {
  id: string;
  index: number;
  title: string;
  startTime: number;
  endTime: number;
  durationSeconds: number;
  audioUrl?: string;
}

export interface AudiobookshelfLibrary {
  id: string;
  name: string;
  mediaType: string;
}

export interface AudiobookshelfSession {
  sessionId: string;
  serverUrl: string;
  username: string;
  libraries: AudiobookshelfLibrary[];
}

export interface SpokenResumeEntry {
  trackId: string;
  currentTime: number;
  duration: number;
  completed: boolean;
  updatedAt: string;
}

const PODCAST_SUBS_KEY = 'verlune_podcast_subscriptions_v1';
const SPOKEN_RESUME_KEY = 'verlune_spoken_progress_v1';
const PLAYBACK_SPEED_KEY = 'verlune_spoken_playback_speed_v1';
const ABS_SERVER_HINT_KEY = 'verlune_abs_server_url_hint';

export const PLAYBACK_SPEED_STEPS = [0.8, 1.0, 1.15, 1.25, 1.5, 1.75, 2.0] as const;

export function readSavedPlaybackSpeed(): number {
  if (typeof window === 'undefined') return 1.0;
  try {
    const raw = window.localStorage.getItem(PLAYBACK_SPEED_KEY);
    const parsed = raw ? Number.parseFloat(raw) : NaN;
    if (Number.isFinite(parsed) && parsed >= 0.8 && parsed <= 2.0) {
      return Number(parsed.toFixed(2));
    }
  } catch {
    // Ignore storage errors
  }
  return 1.0;
}

export function savePlaybackSpeed(rate: number): void {
  if (typeof window === 'undefined') return;
  try {
    const clamped = Math.max(0.8, Math.min(2.0, Number(rate.toFixed(2))));
    window.localStorage.setItem(PLAYBACK_SPEED_KEY, String(clamped));
  } catch {
    // Ignore storage errors
  }
}

export function readAbsServerUrlHint(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(ABS_SERVER_HINT_KEY) || '';
  } catch {
    return '';
  }
}

export function saveAbsServerUrlHint(serverUrl: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (serverUrl.trim()) {
      window.localStorage.setItem(ABS_SERVER_HINT_KEY, serverUrl.trim());
    } else {
      window.localStorage.removeItem(ABS_SERVER_HINT_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadSubscribedPodcasts(): PodcastShowSummary[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PODCAST_SUBS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PodcastShowSummary[]) : [];
  } catch {
    return [];
  }
}

export function saveSubscribedPodcasts(shows: PodcastShowSummary[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PODCAST_SUBS_KEY, JSON.stringify(shows.slice(0, 80)));
  } catch {
    // Ignore storage errors
  }
}

export function loadSpokenResumeMap(): Record<string, SpokenResumeEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SPOKEN_RESUME_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SpokenResumeEntry>) : {};
  } catch {
    return {};
  }
}

export function saveSpokenResumeProgress(
  trackId: string,
  currentTime: number,
  duration: number
): Record<string, SpokenResumeEntry> {
  const map = loadSpokenResumeMap();
  if (!trackId || !Number.isFinite(currentTime) || currentTime < 0) {
    return map;
  }
  const safeDur = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const completed = safeDur > 30 && currentTime >= safeDur - 15;
  map[trackId] = {
    trackId,
    currentTime: completed ? 0 : Math.floor(currentTime),
    duration: Math.round(safeDur),
    completed,
    updatedAt: new Date().toISOString(),
  };

  // Prune to most recent 250 spoken-word items
  const entries = Object.values(map).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  const trimmed: Record<string, SpokenResumeEntry> = {};
  for (const entry of entries.slice(0, 250)) {
    trimmed[entry.trackId] = entry;
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SPOKEN_RESUME_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage errors
    }
  }
  return trimmed;
}

export function getSpokenResumeSeconds(trackId: string): number {
  const entry = loadSpokenResumeMap()[trackId];
  if (!entry || entry.completed) return 0;
  return entry.currentTime > 3 ? entry.currentTime : 0;
}

export function setSpokenItemCompleted(
  trackId: string,
  completed: boolean,
  duration = 0
): Record<string, SpokenResumeEntry> {
  const map = loadSpokenResumeMap();
  if (!trackId) return map;

  const existing = map[trackId];
  const safeDur =
    Number.isFinite(duration) && duration > 0
      ? Math.round(duration)
      : existing?.duration ?? 0;

  if (completed) {
    map[trackId] = {
      trackId,
      currentTime: 0,
      duration: safeDur,
      completed: true,
      updatedAt: new Date().toISOString(),
    };
  } else {
    delete map[trackId];
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SPOKEN_RESUME_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage errors
    }
  }
  return map;
}

export function buildProxiedSpokenAudioUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('/api/')) return rawUrl;
  return `/api/spoken/audio?url=${encodeURIComponent(rawUrl)}`;
}

export async function searchPodcasts(query: string, limit = 20): Promise<PodcastShowSummary[]> {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  params.set('limit', String(limit));

  const res = await fetch(`/api/podcasts/search?${params.toString()}`);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Podcast search failed');
  }
  const data = (await res.json()) as { podcasts?: PodcastShowSummary[] };
  return data.podcasts ?? [];
}

export async function fetchPodcastFeed(feedUrl: string): Promise<PodcastFeedResponse> {
  const res = await fetch(`/api/podcasts/feed?url=${encodeURIComponent(feedUrl)}`);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Unable to load podcast episodes');
  }
  return (await res.json()) as PodcastFeedResponse;
}

export async function searchLibriVoxAudiobooks(query: string, limit = 18): Promise<AudiobookSummary[]> {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  params.set('limit', String(limit));

  const res = await fetch(`/api/audiobooks/librivox?${params.toString()}`);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'LibriVox search failed');
  }
  const data = (await res.json()) as { books?: AudiobookSummary[] };
  return data.books ?? [];
}

export async function fetchLibriVoxChapters(bookId: string): Promise<{
  title: string;
  author: string;
  coverUrl: string;
  chapters: AudiobookChapterItem[];
}> {
  const res = await fetch(`/api/audiobooks/librivox/${encodeURIComponent(bookId)}/chapters`);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Unable to load LibriVox chapters');
  }
  return (await res.json()) as {
    title: string;
    author: string;
    coverUrl: string;
    chapters: AudiobookChapterItem[];
  };
}

export async function searchArchiveAudiobooks(query: string, limit = 18): Promise<AudiobookSummary[]> {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  params.set('limit', String(limit));

  const res = await fetch(`/api/audiobooks/archive?${params.toString()}`);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Internet Archive search failed');
  }
  const data = (await res.json()) as { books?: AudiobookSummary[] };
  return data.books ?? [];
}

export async function fetchArchiveChapters(identifier: string): Promise<{
  title: string;
  author: string;
  coverUrl: string;
  chapters: AudiobookChapterItem[];
}> {
  const res = await fetch(`/api/audiobooks/archive/${encodeURIComponent(identifier)}/chapters`);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Unable to load Internet Archive chapters');
  }
  return (await res.json()) as {
    title: string;
    author: string;
    coverUrl: string;
    chapters: AudiobookChapterItem[];
  };
}

export async function connectAudiobookshelf(
  serverUrl: string,
  token: string
): Promise<AudiobookshelfSession> {
  const res = await fetch('/api/audiobookshelf/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ serverUrl, token }),
  });
  const data = (await res.json().catch(() => ({}))) as AudiobookshelfSession & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to connect to Audiobookshelf server.');
  }
  saveAbsServerUrlHint(data.serverUrl);
  return data;
}

export async function disconnectAudiobookshelf(sessionId: string): Promise<void> {
  await fetch('/api/audiobookshelf/session', {
    method: 'DELETE',
    headers: { 'X-ABS-Session': sessionId },
  }).catch(() => undefined);
}

export async function fetchAudiobookshelfLibraryItems(
  sessionId: string,
  libraryId: string
): Promise<AudiobookSummary[]> {
  const res = await fetch(
    `/api/audiobookshelf/libraries/${encodeURIComponent(libraryId)}/items`,
    {
      headers: { 'X-ABS-Session': sessionId },
    }
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Unable to load Audiobookshelf library');
  }
  const data = (await res.json()) as { books?: AudiobookSummary[] };
  return data.books ?? [];
}

export async function fetchAudiobookshelfItemDetails(
  sessionId: string,
  itemId: string
): Promise<{
  id: string;
  title: string;
  author: string;
  durationSeconds: number;
  coverUrl: string;
  primaryStreamUrl: string;
  isSingleFileBook: boolean;
  chapters: AudiobookChapterItem[];
  progress: { currentTime: number; isFinished: boolean };
}> {
  const res = await fetch(`/api/audiobookshelf/items/${encodeURIComponent(itemId)}`, {
    headers: { 'X-ABS-Session': sessionId },
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Unable to load Audiobookshelf book details');
  }
  return (await res.json()) as {
    id: string;
    title: string;
    author: string;
    durationSeconds: number;
    coverUrl: string;
    primaryStreamUrl: string;
    isSingleFileBook: boolean;
    chapters: AudiobookChapterItem[];
    progress: { currentTime: number; isFinished: boolean };
  };
}

export async function syncAudiobookshelfProgress(
  sessionId: string,
  itemId: string,
  currentTime: number,
  duration: number
): Promise<boolean> {
  try {
    const res = await fetch(`/api/audiobookshelf/progress/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-ABS-Session': sessionId,
      },
      body: JSON.stringify({ currentTime, duration }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function podcastEpisodeToTrack(
  show: Pick<PodcastShowSummary, 'title' | 'author' | 'feedUrl' | 'artworkUrl'>,
  episode: PodcastEpisode
): Track {
  return {
    id: episode.id,
    title: episode.title,
    artist: show.author || show.title,
    album: show.title,
    duration: episode.durationSeconds || 0,
    coverUrl: episode.imageUrl || show.artworkUrl || cobaltHorizonCover,
    palette: {
      primary: '#f59e0b',
      secondary: '#111827',
      tertiary: '#38bdf8',
      glow: 'rgba(245, 158, 11, 0.36)',
    },
    source: 'podcast',
    isSpokenWord: true,
    qualityBadge: 'Podcast RSS',
    sampleRate: '44.1 kHz',
    bitDepth: '16-bit',
    format: episode.audioType?.includes('mp4') ? 'M4A' : 'MP3',
    lrcLyrics: '',
    streamUrl: buildProxiedSpokenAudioUrl(episode.audioUrl),
    podcastFeedUrl: show.feedUrl,
    podcastShowTitle: show.title,
    episodeDescription: episode.description,
    publishedAt: episode.pubDate,
    collectionKey: `podcast:${show.feedUrl}`,
    collectionType: 'podcast',
    collectionTitle: show.title,
    collectionSubtitle: show.author,
    collectionCoverUrl: show.artworkUrl || episode.imageUrl || cobaltHorizonCover,
  };
}

export function audiobookChapterToTrack(
  book: Pick<AudiobookSummary, 'id' | 'title' | 'author' | 'coverUrl' | 'source' | 'externalId'>,
  chapter: AudiobookChapterItem,
  totalChapters: number,
  embeddedChapters?: TrackChapter[]
): Track {
  return {
    id: chapter.id,
    title: chapter.title,
    artist: book.author,
    album: book.title,
    duration: chapter.durationSeconds || 0,
    coverUrl: book.coverUrl || cobaltHorizonCover,
    palette: {
      primary: '#10b981',
      secondary: '#0f172a',
      tertiary: '#f59e0b',
      glow: 'rgba(16, 185, 129, 0.34)',
    },
    source: 'audiobook',
    isSpokenWord: true,
    audiobookProvider: book.source,
    audiobookshelfItemId: book.source === 'audiobookshelf' ? book.externalId : undefined,
    qualityBadge:
      book.source === 'audiobookshelf'
        ? 'Audiobookshelf'
        : book.source === 'librivox'
          ? 'LibriVox'
          : 'Internet Archive',
    sampleRate: '44.1 kHz',
    bitDepth: '16-bit',
    format: 'AUDIOBOOK',
    lrcLyrics: '',
    streamUrl: chapter.audioUrl ? buildProxiedSpokenAudioUrl(chapter.audioUrl) : undefined,
    trackNumber: chapter.index + 1,
    chapters: embeddedChapters,
    collectionKey: `audiobook:${book.id}`,
    collectionType: 'audiobook',
    collectionTitle: book.title,
    collectionSubtitle: book.author,
    collectionCoverUrl: book.coverUrl || cobaltHorizonCover,
    collectionTrackCount: totalChapters,
  };
}
