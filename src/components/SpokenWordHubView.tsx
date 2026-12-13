import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  CheckCircle2,
  FileAudio,
  Headphones,
  Heart,
  Library,
  Loader2,
  LogOut,
  Play,
  Plus,
  Podcast,
  RefreshCw,
  Rss,
  Search,
  Server,
} from 'lucide-react';
import type { SleepTimerMode } from '../hooks/useSleepTimer';
import {
  audiobookChapterToTrack,
  connectAudiobookshelf,
  disconnectAudiobookshelf,
  fetchArchiveChapters,
  fetchAudiobookshelfItemDetails,
  fetchAudiobookshelfLibraryItems,
  fetchLibriVoxChapters,
  fetchPodcastFeed,
  loadSpokenResumeMap,
  loadSubscribedPodcasts,
  podcastEpisodeToTrack,
  readAbsServerUrlHint,
  saveSubscribedPodcasts,
  searchArchiveAudiobooks,
  searchLibriVoxAudiobooks,
  searchPodcasts,
  type AudiobookChapterItem,
  type AudiobookshelfSession,
  type AudiobookSummary,
  type PodcastEpisode,
  type PodcastFeedResponse,
  type PodcastShowSummary,
  type SpokenResumeEntry,
} from '../services/spokenWordService';
import type { Track } from '../types/media';
import { formatTime } from '../utils/lrcParser';
import { SpokenWordControlBar } from './SpokenWordControlBar';

export interface SpokenWordHubViewProps {
  currentTrack: Track;
  catalogTracks: Track[];
  playbackSpeed: number;
  sleepTimerMode: SleepTimerMode;
  sleepTimerLabel: string | null;
  absSession: AudiobookshelfSession | null;
  onAbsSessionChange: (session: AudiobookshelfSession | null) => void;
  onChangePlaybackSpeed: (rate: number) => void;
  onSkipBackward: (seconds?: number) => void;
  onSkipForward: (seconds?: number) => void;
  onSeek: (seconds: number) => void;
  onSetSleepTimerMinutes: (minutes: number) => void;
  onSetSleepTimerEndOfTrack: () => void;
  onCancelSleepTimer: () => void;
  onPlayTrack: (track: Track, seekStart?: number) => void;
  onPlayAlbum: (tracks: Track[], startIndex?: number) => void;
  onAddToQueue: (track: Track) => void;
  onTriggerFilePicker: () => void;
  showToast: (msg: string) => void;
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
}

type SpokenSection = 'podcasts' | 'audiobooks' | 'audiobookshelf';
type AudiobookCatalogSource = 'librivox' | 'archive' | 'local';

function formatPublishedDate(raw: string): string {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export const SpokenWordHubView = memo(function SpokenWordHubView({
  currentTrack,
  catalogTracks,
  playbackSpeed,
  sleepTimerMode,
  sleepTimerLabel,
  absSession,
  onAbsSessionChange,
  onChangePlaybackSpeed,
  onSkipBackward,
  onSkipForward,
  onSeek,
  onSetSleepTimerMinutes,
  onSetSleepTimerEndOfTrack,
  onCancelSleepTimer,
  onPlayTrack,
  onPlayAlbum,
  onAddToQueue,
  onTriggerFilePicker,
  showToast,
  isFavoriteTrack,
  onToggleFavoriteTrack,
}: SpokenWordHubViewProps) {
  const [section, setSection] = useState<SpokenSection>('podcasts');

  // Resume map refreshed on mount & track changes
  const [resumeMap, setResumeMap] = useState<Record<string, SpokenResumeEntry>>(() =>
    loadSpokenResumeMap()
  );

  useEffect(() => {
    setResumeMap(loadSpokenResumeMap());
  }, [currentTrack.id, section]);

  // --- Podcasts state ---
  const [subscriptions, setSubscriptions] = useState<PodcastShowSummary[]>(() =>
    loadSubscribedPodcasts()
  );
  const [podcastQuery, setPodcastQuery] = useState('');
  const [rssUrlInput, setRssUrlInput] = useState('');
  const [showRssInput, setShowRssInput] = useState(false);
  const [podcastResults, setPodcastResults] = useState<PodcastShowSummary[]>([]);
  const [isSearchingPodcasts, setIsSearchingPodcasts] = useState(false);
  const [selectedShow, setSelectedShow] = useState<PodcastShowSummary | null>(null);
  const [selectedFeed, setSelectedFeed] = useState<PodcastFeedResponse | null>(null);
  const [isLoadingFeed, setIsLoadingFeed] = useState(false);
  const [podcastError, setPodcastError] = useState<string | null>(null);

  // --- Audiobooks state (LibriVox, Internet Archive, Local .m4b) ---
  const [bookSource, setBookSource] = useState<AudiobookCatalogSource>('librivox');
  const [bookQuery, setBookQuery] = useState('');
  const [bookResults, setBookResults] = useState<AudiobookSummary[]>([]);
  const [isSearchingBooks, setIsSearchingBooks] = useState(false);
  const [selectedBook, setSelectedBook] = useState<AudiobookSummary | null>(null);
  const [bookChapters, setBookChapters] = useState<AudiobookChapterItem[]>([]);
  const [isLoadingChapters, setIsLoadingChapters] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);

  // --- Self-hosted Audiobookshelf state ---
  const [absServerInput, setAbsServerInput] = useState<string>(() => readAbsServerUrlHint());
  const [absTokenInput, setAbsTokenInput] = useState<string>('');
  const [isConnectingAbs, setIsConnectingAbs] = useState(false);
  const [absError, setAbsError] = useState<string | null>(null);
  const [selectedAbsLibraryId, setSelectedAbsLibraryId] = useState<string>(
    absSession?.libraries[0]?.id ?? ''
  );
  const [absBooks, setAbsBooks] = useState<AudiobookSummary[]>([]);
  const [isLoadingAbsBooks, setIsLoadingAbsBooks] = useState(false);
  const [selectedAbsBook, setSelectedAbsBook] = useState<{
    book: AudiobookSummary;
    primaryStreamUrl: string;
    isSingleFileBook: boolean;
    durationSeconds: number;
    chapters: AudiobookChapterItem[];
    progress: { currentTime: number; isFinished: boolean };
  } | null>(null);
  const [isLoadingAbsItem, setIsLoadingAbsItem] = useState(false);

  const localAudiobooks = useMemo(
    () =>
      catalogTracks.filter(
        (t) =>
          t.source === 'audiobook' ||
          t.format === 'M4B' ||
          Boolean(t.chapters && t.chapters.length > 0)
      ),
    [catalogTracks]
  );

  // Load featured podcasts on initial open
  const runPodcastSearch = useCallback(async (q: string) => {
    setIsSearchingPodcasts(true);
    setPodcastError(null);
    try {
      const results = await searchPodcasts(q, 18);
      setPodcastResults(results);
    } catch (err) {
      setPodcastError(err instanceof Error ? err.message : 'Unable to search podcasts.');
    } finally {
      setIsSearchingPodcasts(false);
    }
  }, []);

  useEffect(() => {
    if (section === 'podcasts' && podcastResults.length === 0 && !isSearchingPodcasts) {
      void runPodcastSearch('');
    }
  }, [isSearchingPodcasts, podcastResults.length, runPodcastSearch, section]);

  const handleOpenPodcastShow = useCallback(async (show: PodcastShowSummary) => {
    setSelectedShow(show);
    setSelectedFeed(null);
    setIsLoadingFeed(true);
    setPodcastError(null);
    try {
      const feed = await fetchPodcastFeed(show.feedUrl);
      setSelectedFeed(feed);
    } catch (err) {
      setPodcastError(err instanceof Error ? err.message : 'Unable to load podcast episodes.');
    } finally {
      setIsLoadingFeed(false);
    }
  }, []);

  const handleLoadDirectRss = useCallback(async () => {
    const trimmed = rssUrlInput.trim();
    if (!trimmed) return;
    setIsLoadingFeed(true);
    setPodcastError(null);
    try {
      const feed = await fetchPodcastFeed(trimmed);
      const show: PodcastShowSummary = {
        id: `rss-${encodeURIComponent(trimmed).slice(0, 24)}`,
        title: feed.title,
        author: feed.author,
        feedUrl: feed.feedUrl,
        artworkUrl: feed.imageUrl,
        genre: 'RSS Feed',
        episodeCount: feed.episodes.length,
      };
      setSelectedShow(show);
      setSelectedFeed(feed);
      setShowRssInput(false);
      setRssUrlInput('');
    } catch (err) {
      setPodcastError(err instanceof Error ? err.message : 'Invalid or unreachable RSS feed URL.');
    } finally {
      setIsLoadingFeed(false);
    }
  }, [rssUrlInput]);

  const isSubscribed = useCallback(
    (feedUrl: string) => subscriptions.some((s) => s.feedUrl === feedUrl),
    [subscriptions]
  );

  const handleToggleSubscribe = useCallback(
    (show: PodcastShowSummary) => {
      setSubscriptions((prev) => {
        const exists = prev.some((s) => s.feedUrl === show.feedUrl);
        const next = exists
          ? prev.filter((s) => s.feedUrl !== show.feedUrl)
          : [{ ...show, subscribedAt: new Date().toISOString() }, ...prev];
        saveSubscribedPodcasts(next);
        showToast(exists ? `Unsubscribed from "${show.title}".` : `Subscribed to "${show.title}".`);
        return next;
      });
    },
    [showToast]
  );

  const handlePlayEpisode = useCallback(
    (show: PodcastShowSummary, episode: PodcastEpisode) => {
      const track = podcastEpisodeToTrack(show, episode);
      const saved = resumeMap[track.id];
      const resumeAt = saved && !saved.completed && saved.currentTime > 3 ? saved.currentTime : 0;
      onPlayTrack(track, resumeAt);
      if (resumeAt > 0) {
        showToast(`Resuming "${episode.title}" at ${formatTime(resumeAt)}`);
      }
    },
    [onPlayTrack, resumeMap, showToast]
  );

  // Load Audiobooks (LibriVox / Internet Archive)
  const runAudiobookSearch = useCallback(
    async (source: AudiobookCatalogSource, q: string) => {
      if (source === 'local') return;
      setIsSearchingBooks(true);
      setBookError(null);
      try {
        const books =
          source === 'librivox'
            ? await searchLibriVoxAudiobooks(q, 18)
            : await searchArchiveAudiobooks(q, 18);
        setBookResults(books);
      } catch (err) {
        setBookError(err instanceof Error ? err.message : 'Unable to load audiobooks.');
      } finally {
        setIsSearchingBooks(false);
      }
    },
    []
  );

  useEffect(() => {
    if (section === 'audiobooks' && bookSource !== 'local') {
      void runAudiobookSearch(bookSource, bookQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, bookSource]);

  const handleOpenAudiobook = useCallback(async (book: AudiobookSummary) => {
    setSelectedBook(book);
    setBookChapters([]);
    setIsLoadingChapters(true);
    setBookError(null);
    try {
      const res =
        book.source === 'librivox'
          ? await fetchLibriVoxChapters(book.externalId)
          : await fetchArchiveChapters(book.externalId);
      setBookChapters(res.chapters);
    } catch (err) {
      setBookError(err instanceof Error ? err.message : 'Unable to load audiobook chapters.');
    } finally {
      setIsLoadingChapters(false);
    }
  }, []);

  const handlePlayAudiobookFromChapter = useCallback(
    (book: AudiobookSummary, chapters: AudiobookChapterItem[], startIdx: number) => {
      const chapterTracks = chapters
        .filter((ch) => Boolean(ch.audioUrl))
        .map((ch) => audiobookChapterToTrack(book, ch, chapters.length));
      if (chapterTracks.length === 0) {
        showToast('No playable audio chapters found for this title.');
        return;
      }
      const safeIdx = Math.max(0, Math.min(chapterTracks.length - 1, startIdx));
      const target = chapterTracks[safeIdx];
      const saved = resumeMap[target.id];
      if (saved && !saved.completed && saved.currentTime > 3 && chapterTracks.length === 1) {
        onPlayTrack(target, saved.currentTime);
        return;
      }
      onPlayAlbum(chapterTracks, safeIdx);
    },
    [onPlayAlbum, onPlayTrack, resumeMap, showToast]
  );

  // Audiobookshelf Handlers
  const loadAbsLibrary = useCallback(
    async (session: AudiobookshelfSession, libraryId: string) => {
      if (!libraryId) return;
      setIsLoadingAbsBooks(true);
      setAbsError(null);
      try {
        const items = await fetchAudiobookshelfLibraryItems(session.sessionId, libraryId);
        setAbsBooks(items);
      } catch (err) {
        setAbsError(err instanceof Error ? err.message : 'Unable to load Audiobookshelf library.');
      } finally {
        setIsLoadingAbsBooks(false);
      }
    },
    []
  );

  useEffect(() => {
    if (absSession && !selectedAbsLibraryId && absSession.libraries[0]) {
      setSelectedAbsLibraryId(absSession.libraries[0].id);
    }
  }, [absSession, selectedAbsLibraryId]);

  useEffect(() => {
    if (section === 'audiobookshelf' && absSession && selectedAbsLibraryId) {
      void loadAbsLibrary(absSession, selectedAbsLibraryId);
    }
  }, [absSession, loadAbsLibrary, section, selectedAbsLibraryId]);

  const handleConnectAbs = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!absServerInput.trim() || !absTokenInput.trim()) return;
      setIsConnectingAbs(true);
      setAbsError(null);
      try {
        const session = await connectAudiobookshelf(absServerInput, absTokenInput);
        setAbsTokenInput('');
        onAbsSessionChange(session);
        const firstLib = session.libraries[0]?.id ?? '';
        setSelectedAbsLibraryId(firstLib);
        showToast(`Connected to Audiobookshelf as ${session.username}.`);
      } catch (err) {
        setAbsError(err instanceof Error ? err.message : 'Unable to connect to Audiobookshelf.');
      } finally {
        setIsConnectingAbs(false);
      }
    },
    [absServerInput, absTokenInput, onAbsSessionChange, showToast]
  );

  const handleDisconnectAbs = useCallback(async () => {
    if (absSession) {
      await disconnectAudiobookshelf(absSession.sessionId);
    }
    onAbsSessionChange(null);
    setAbsBooks([]);
    setSelectedAbsBook(null);
    setSelectedAbsLibraryId('');
    showToast('Disconnected from Audiobookshelf.');
  }, [absSession, onAbsSessionChange, showToast]);

  const handleOpenAbsBook = useCallback(
    async (book: AudiobookSummary) => {
      if (!absSession) return;
      setIsLoadingAbsItem(true);
      setAbsError(null);
      try {
        const details = await fetchAudiobookshelfItemDetails(absSession.sessionId, book.externalId);
        setSelectedAbsBook({
          book,
          primaryStreamUrl: details.primaryStreamUrl,
          isSingleFileBook: details.isSingleFileBook,
          durationSeconds: details.durationSeconds,
          chapters: details.chapters,
          progress: details.progress,
        });
      } catch (err) {
        setAbsError(err instanceof Error ? err.message : 'Unable to load audiobook chapters.');
      } finally {
        setIsLoadingAbsItem(false);
      }
    },
    [absSession]
  );

  const handlePlayAbsBook = useCallback(
    (startChapterIdx?: number, resumeSeconds?: number) => {
      if (!selectedAbsBook) return;
      const { book, primaryStreamUrl, isSingleFileBook, durationSeconds, chapters, progress } =
        selectedAbsBook;

      if (isSingleFileBook && primaryStreamUrl) {
        const embeddedChapters = chapters.map((ch) => ({
          id: ch.id,
          title: ch.title,
          startTime: ch.startTime,
          endTime: ch.endTime,
          durationSeconds: ch.durationSeconds,
        }));
        const singleTrack = audiobookChapterToTrack(
          book,
          {
            id: `abs-book-${book.externalId}`,
            index: 0,
            title: book.title,
            startTime: 0,
            endTime: durationSeconds,
            durationSeconds,
            audioUrl: primaryStreamUrl,
          },
          chapters.length || 1,
          embeddedChapters
        );
        const startPos =
          typeof startChapterIdx === 'number'
            ? chapters[startChapterIdx]?.startTime ?? 0
            : typeof resumeSeconds === 'number'
              ? resumeSeconds
              : !progress.isFinished && progress.currentTime > 3
                ? progress.currentTime
                : 0;
        onPlayTrack(singleTrack, startPos);
        if (startPos > 0) {
          showToast(`Resuming "${book.title}" at ${formatTime(startPos)}`);
        }
        return;
      }

      handlePlayAudiobookFromChapter(book, chapters, startChapterIdx ?? 0);
    },
    [handlePlayAudiobookFromChapter, onPlayTrack, selectedAbsBook, showToast]
  );

  const isPlayingSpokenWord =
    currentTrack.source === 'podcast' ||
    currentTrack.source === 'audiobook' ||
    Boolean(currentTrack.isSpokenWord);

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-5 sm:pt-6 pb-10 sm:pb-12 space-y-6">
      {/* Header + Section Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[-0.02em] text-white text-balance">
            Podcasts &amp; Audiobooks
          </h1>
          <p className="hidden sm:block mt-1 max-w-2xl text-sm text-[#9CA3AF]">
            Search and subscribe to RSS podcasts, explore chaptered LibriVox &amp; Internet Archive books, or sync your self-hosted Audiobookshelf library.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Spoken word sections"
          className="flex items-center gap-1.5 rounded-full bg-white/[0.05] border border-white/12 p-1 w-fit overflow-x-auto max-w-full no-scrollbar"
        >
          {(
            [
              { id: 'podcasts', label: 'Podcasts', icon: Podcast },
              { id: 'audiobooks', label: 'Audiobooks', icon: BookOpen },
              { id: 'audiobookshelf', label: 'Audiobookshelf', icon: Server },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(tab.id)}
                className={`inline-flex min-h-[38px] items-center gap-2 rounded-full px-4 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-[#070709]'
                    : 'text-[#D1D5DB] hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Spoken Word Controls Strip (Speed, -15s/+30s, Sleep Timer, Chapters) */}
      <div className="relative z-20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 tvos-glass rounded-2xl border border-white/15 px-4 py-3">
        <div className="min-w-0 flex items-center gap-3">
          <Headphones className="h-4 w-4 shrink-0 text-white/80" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">
              {isPlayingSpokenWord ? currentTrack.title : 'Spoken Word Playback'}
            </p>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              {isPlayingSpokenWord
                ? `${currentTrack.album} · ${currentTrack.artist}`
                : 'Speed applies only to podcasts & audiobooks · Sleep timer works everywhere'}
            </p>
          </div>
        </div>

        <SpokenWordControlBar
          compact
          alwaysShowSpeed
          menuDirection="down"
          currentTrack={currentTrack}
          playbackSpeed={playbackSpeed}
          onChangePlaybackSpeed={onChangePlaybackSpeed}
          onSkipBackward={onSkipBackward}
          onSkipForward={onSkipForward}
          onSeek={onSeek}
          sleepTimerMode={sleepTimerMode}
          sleepTimerLabel={sleepTimerLabel}
          onSetSleepTimerMinutes={onSetSleepTimerMinutes}
          onSetSleepTimerEndOfTrack={onSetSleepTimerEndOfTrack}
          onCancelSleepTimer={onCancelSleepTimer}
        />
      </div>

      {/* ==================== PODCASTS HUB ==================== */}
      {section === 'podcasts' && (
        <div className="space-y-6">
          {selectedShow ? (
            <section className="tvos-glass rounded-3xl border border-white/15 p-5 sm:p-7 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedShow(null);
                    setSelectedFeed(null);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Podcasts</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleSubscribe(selectedShow)}
                  className={`inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                    isSubscribed(selectedShow.feedUrl)
                      ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/30'
                      : 'bg-white text-[#070709] hover:bg-white/90'
                  }`}
                >
                  {isSubscribed(selectedShow.feedUrl) ? (
                    <>
                      <BookmarkCheck className="h-4 w-4" />
                      <span>Subscribed</span>
                    </>
                  ) : (
                    <>
                      <Bookmark className="h-4 w-4" />
                      <span>Subscribe</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5">
                <div className="h-36 w-36 sm:h-44 sm:w-44 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/40">
                  {selectedFeed?.imageUrl || selectedShow.artworkUrl ? (
                    <img
                      src={selectedFeed?.imageUrl || selectedShow.artworkUrl}
                      alt={selectedShow.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <Podcast className="h-12 w-12 text-white/40" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 text-center sm:text-left space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wider text-[#9CA3AF]">
                    {selectedShow.genre || 'Podcast'}
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                    {selectedFeed?.title || selectedShow.title}
                  </h2>
                  <p className="text-sm sm:text-base font-medium text-white/80">
                    {selectedFeed?.author || selectedShow.author}
                  </p>
                  {selectedFeed?.description && (
                    <p className="text-xs sm:text-sm text-[#9CA3AF] line-clamp-3 max-w-3xl">
                      {selectedFeed.description}
                    </p>
                  )}
                </div>
              </div>

              {podcastError && (
                <p className="rounded-2xl bg-rose-500/15 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
                  {podcastError}
                </p>
              )}

              {isLoadingFeed ? (
                <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>Loading RSS episodes...</span>
                </div>
              ) : selectedFeed && selectedFeed.episodes.length > 0 ? (
                <div className="divide-y divide-white/[0.08] rounded-2xl border border-white/10 bg-black/25 overflow-hidden">
                  {selectedFeed.episodes.map((ep) => {
                    const isPlayingNow = currentTrack.id === ep.id;
                    const progress = resumeMap[ep.id];
                    const hasResume = Boolean(
                      progress && !progress.completed && progress.currentTime > 3
                    );
                    const pct =
                      progress && progress.duration > 0
                        ? Math.min(100, Math.round((progress.currentTime / progress.duration) * 100))
                        : 0;

                    return (
                      <div
                        key={ep.id}
                        className={`flex items-start sm:items-center gap-3.5 px-4 py-3.5 transition-colors ${
                          isPlayingNow ? 'bg-white/[0.10]' : 'hover:bg-white/[0.05]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handlePlayEpisode(selectedShow, ep)}
                          aria-label={`Play ${ep.title}`}
                          className="mt-0.5 sm:mt-0 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] hover:scale-105 transition-transform"
                        >
                          <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                        </button>

                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="font-display text-sm sm:text-base font-semibold text-white line-clamp-2">
                            {ep.title}
                          </p>
                          {ep.description && (
                            <p className="text-xs text-[#9CA3AF] line-clamp-2">
                              {ep.description}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-tabular text-[11px] text-[#9CA3AF]">
                            {ep.pubDate && <span>{formatPublishedDate(ep.pubDate)}</span>}
                            {ep.durationSeconds > 0 && (
                              <span>· {formatTime(ep.durationSeconds)}</span>
                            )}
                            {progress?.completed ? (
                              <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                                <CheckCircle2 className="h-3 w-3" />
                                Played
                              </span>
                            ) : hasResume ? (
                              <span className="text-amber-200 font-medium">
                                · Resume at {formatTime(progress.currentTime)} ({pct}%)
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {onToggleFavoriteTrack && (() => {
                          const epTrack = podcastEpisodeToTrack(selectedShow, ep);
                          const isFav = isFavoriteTrack?.(epTrack) ?? false;
                          return (
                            <button
                              type="button"
                              onClick={() => onToggleFavoriteTrack(epTrack)}
                              aria-label={
                                isFav
                                  ? `Remove ${ep.title} from favourites`
                                  : `Save ${ep.title} to favourites`
                              }
                              aria-pressed={isFav}
                              title={isFav ? 'Remove from favourites' : 'Save episode to favourites'}
                              className={`verlune-dock-plain-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                                isFav
                                  ? 'text-rose-400 hover:text-rose-300'
                                  : 'text-[#9CA3AF] hover:text-white'
                              }`}
                            >
                              <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                          );
                        })()}

                        <button
                          type="button"
                          onClick={() => onAddToQueue(podcastEpisodeToTrack(selectedShow, ep))}
                          aria-label={`Add ${ep.title} to queue`}
                          title="Add episode to Up Next queue"
                          className="verlune-dock-plain-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white transition-colors"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-8 text-center text-sm text-[#9CA3AF]">
                  No playable audio episodes found in this RSS feed.
                </p>
              )}
            </section>
          ) : (
            <>
              {/* Search & Direct RSS Toolbar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runPodcastSearch(podcastQuery);
                  }}
                  className="relative flex-1"
                >
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
                  <input
                    type="search"
                    value={podcastQuery}
                    onChange={(e) => setPodcastQuery(e.target.value)}
                    placeholder="Search podcasts by show name, host, or topic..."
                    className="w-full rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-24 py-2.5 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSearchingPodcasts}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors disabled:opacity-60"
                  >
                    {isSearchingPodcasts ? 'Searching...' : 'Search'}
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() => setShowRssInput((prev) => !prev)}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full bg-white/[0.07] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
                >
                  <Rss className="h-4 w-4" />
                  <span>Add RSS URL</span>
                </button>
              </div>

              {showRssInput && (
                <div className="tvos-glass rounded-2xl border border-white/15 p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    type="url"
                    value={rssUrlInput}
                    onChange={(e) => setRssUrlInput(e.target.value)}
                    placeholder="https://feeds.example.com/podcast.xml"
                    className="flex-1 rounded-xl bg-black/30 border border-white/15 px-3.5 py-2 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleLoadDirectRss()}
                    disabled={isLoadingFeed || !rssUrlInput.trim()}
                    className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    {isLoadingFeed ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rss className="h-4 w-4" />}
                    <span>Load RSS Feed</span>
                  </button>
                </div>
              )}

              {podcastError && (
                <p className="rounded-2xl bg-rose-500/15 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
                  {podcastError}
                </p>
              )}

              {/* Subscribed Podcasts */}
              {subscriptions.length > 0 && (
                <section className="space-y-3">
                  <h2 className="font-display text-base sm:text-lg font-bold text-white">
                    Subscribed Shows ({subscriptions.length})
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
                    {subscriptions.map((show) => (
                      <button
                        key={show.feedUrl}
                        type="button"
                        onClick={() => void handleOpenPodcastShow(show)}
                        className="tvos-glass verlune-browse-card group flex flex-col rounded-2xl p-3 text-left transition-transform hover:scale-[1.02] active:scale-[0.98]"
                      >
                        <div className="aspect-square w-full overflow-hidden rounded-xl bg-black/40">
                          {show.artworkUrl ? (
                            <img
                              src={show.artworkUrl}
                              alt={show.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <Podcast className="h-8 w-8 text-white/40" />
                            </div>
                          )}
                        </div>
                        <p className="mt-2.5 font-display text-sm font-bold text-white truncate">
                          {show.title}
                        </p>
                        <p className="text-xs text-[#9CA3AF] truncate">{show.author}</p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* Discover Podcasts Grid */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base sm:text-lg font-bold text-white">
                    {podcastQuery.trim()
                      ? `Search Results for “${podcastQuery.trim()}”`
                      : 'Discover Podcasts'}
                  </h2>
                  <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                    {podcastResults.length} shows
                  </span>
                </div>

                {isSearchingPodcasts ? (
                  <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>Searching podcast directory...</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
                    {podcastResults.map((show) => (
                      <div
                        key={show.id}
                        className="tvos-glass verlune-browse-card group flex flex-col rounded-2xl p-3 transition-transform hover:scale-[1.015]"
                      >
                        <button
                          type="button"
                          onClick={() => void handleOpenPodcastShow(show)}
                          className="text-left focus-visible:outline-none"
                        >
                          <div className="aspect-square w-full overflow-hidden rounded-xl bg-black/40">
                            {show.artworkUrl ? (
                              <img
                                src={show.artworkUrl}
                                alt={show.title}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center">
                                <Podcast className="h-10 w-10 text-white/40" />
                              </div>
                            )}
                          </div>
                          <p className="mt-2.5 font-display text-sm sm:text-base font-bold text-white truncate">
                            {show.title}
                          </p>
                          <p className="text-xs text-[#9CA3AF] truncate">{show.author}</p>
                        </button>

                        <div className="mt-2 flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-[#9CA3AF] truncate">
                            {show.genre}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleSubscribe(show)}
                            aria-label={
                              isSubscribed(show.feedUrl)
                                ? `Unsubscribe from ${show.title}`
                                : `Subscribe to ${show.title}`
                            }
                            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                              isSubscribed(show.feedUrl)
                                ? 'text-emerald-300 hover:text-emerald-200'
                                : 'text-[#9CA3AF] hover:text-white'
                            }`}
                          >
                            {isSubscribed(show.feedUrl) ? (
                              <BookmarkCheck className="h-4 w-4" />
                            ) : (
                              <Bookmark className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* ==================== AUDIOBOOKS (LIBRIVOX, ARCHIVE, LOCAL M4B) ==================== */}
      {section === 'audiobooks' && (
        <div className="space-y-6">
          {/* Source Selector & Search */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'librivox', label: 'LibriVox Classics' },
                  { id: 'archive', label: 'Internet Archive' },
                  { id: 'local', label: `Local M4B / Books (${localAudiobooks.length})` },
                ] as const
              ).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => {
                    setBookSource(src.id);
                    setSelectedBook(null);
                  }}
                  className={`inline-flex min-h-[38px] items-center rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    bookSource === src.id
                      ? 'bg-white text-[#070709] border-white'
                      : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            {bookSource !== 'local' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setSelectedBook(null);
                  void runAudiobookSearch(bookSource, bookQuery);
                }}
                className="relative flex-1 max-w-md"
              >
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
                <input
                  type="search"
                  value={bookQuery}
                  onChange={(e) => setBookQuery(e.target.value)}
                  placeholder={`Search ${bookSource === 'librivox' ? 'LibriVox' : 'Internet Archive'} audiobooks...`}
                  className="w-full rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-24 py-2 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isSearchingBooks}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-white px-3.5 py-1 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                >
                  Search
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={onTriggerFilePicker}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap w-fit"
              >
                <FileAudio className="h-4 w-4" />
                <span>Import .m4b / .mp3 Audiobook</span>
              </button>
            )}
          </div>

          {bookError && (
            <p className="rounded-2xl bg-rose-500/15 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
              {bookError}
            </p>
          )}

          {bookSource === 'local' ? (
            localAudiobooks.length === 0 ? (
              <div className="tvos-glass rounded-3xl border border-white/15 p-10 text-center space-y-3">
                <BookOpen className="mx-auto h-10 w-10 text-[#9CA3AF]" />
                <h2 className="font-display text-lg font-bold text-white">
                  No Local .m4b Audiobooks Imported Yet
                </h2>
                <p className="mx-auto max-w-md text-sm text-[#9CA3AF]">
                  Import any DRM-free <span className="font-mono-tabular text-white">.m4b</span> or chaptered audiobook file from your computer to browse embedded chapters, resume where you left off, and adjust narration speed.
                </p>
                <button
                  type="button"
                  onClick={onTriggerFilePicker}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                >
                  <FileAudio className="h-4 w-4" />
                  <span>Choose .m4b Audiobook File</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {localAudiobooks.map((bookTrack) => {
                  const chapters = bookTrack.chapters ?? [];
                  const saved = resumeMap[bookTrack.id];
                  const resumeAt = saved && !saved.completed && saved.currentTime > 3 ? saved.currentTime : 0;

                  return (
                    <div
                      key={bookTrack.id}
                      className="tvos-glass rounded-3xl border border-white/15 p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-center gap-4 min-w-0">
                          <img
                            src={bookTrack.coverUrl}
                            alt={bookTrack.title}
                            className="h-16 w-16 shrink-0 rounded-2xl object-cover border border-white/15"
                          />
                          <div className="min-w-0">
                            <h3 className="font-display text-base sm:text-lg font-bold text-white truncate">
                              {bookTrack.title}
                            </h3>
                            <p className="text-xs sm:text-sm text-[#9CA3AF] truncate">
                              {bookTrack.artist} · {formatTime(bookTrack.duration)}
                              {chapters.length > 0 ? ` · ${chapters.length} chapters` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {onToggleFavoriteTrack && (() => {
                            const isFav = isFavoriteTrack?.(bookTrack) ?? false;
                            return (
                              <button
                                type="button"
                                onClick={() => onToggleFavoriteTrack(bookTrack)}
                                aria-label={
                                  isFav
                                    ? `Remove ${bookTrack.title} from favourites`
                                    : `Save ${bookTrack.title} to favourites`
                                }
                                aria-pressed={isFav}
                                className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                                  isFav
                                    ? 'border-rose-400/40 bg-rose-500/20 text-rose-400'
                                    : 'border-white/15 bg-white/[0.06] text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                                }`}
                              >
                                <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                              </button>
                            );
                          })()}

                          <button
                            type="button"
                            onClick={() => onPlayTrack(bookTrack, resumeAt)}
                            className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                            <span>
                              {resumeAt > 0 ? `Resume (${formatTime(resumeAt)})` : 'Play Audiobook'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {chapters.length > 0 && (
                        <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/10 bg-black/25 max-h-60 overflow-y-auto">
                          {chapters.map((ch, idx) => (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => onPlayTrack(bookTrack, ch.startTime)}
                              className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs text-white/90 hover:bg-white/[0.06] transition-colors"
                            >
                              <span className="truncate">
                                {idx + 1}. {ch.title}
                              </span>
                              <span className="font-mono-tabular text-[#9CA3AF] shrink-0">
                                {formatTime(ch.startTime)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : selectedBook ? (
            <section className="tvos-glass rounded-3xl border border-white/15 p-5 sm:p-7 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBook(null);
                    setBookChapters([]);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Audiobooks</span>
                </button>

                {bookChapters.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handlePlayAudiobookFromChapter(selectedBook, bookChapters, 0)}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white px-5 py-2 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Play from Chapter 1</span>
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5">
                <div className="h-36 w-36 sm:h-44 sm:w-44 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/40">
                  {selectedBook.coverUrl ? (
                    <img
                      src={selectedBook.coverUrl}
                      alt={selectedBook.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <BookOpen className="h-12 w-12 text-white/40" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 text-center sm:text-left space-y-1.5">
                  <p className="text-xs font-medium uppercase tracking-wider text-[#9CA3AF]">
                    {selectedBook.source === 'librivox' ? 'LibriVox Public Domain' : 'Internet Archive'}
                    {selectedBook.language ? ` · ${selectedBook.language}` : ''}
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                    {selectedBook.title}
                  </h2>
                  <p className="text-sm sm:text-base font-medium text-white/80">
                    {selectedBook.author}
                  </p>
                  {selectedBook.description && (
                    <p className="text-xs sm:text-sm text-[#9CA3AF] line-clamp-3 max-w-3xl">
                      {selectedBook.description}
                    </p>
                  )}
                </div>
              </div>

              {isLoadingChapters ? (
                <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>Loading audiobook chapters...</span>
                </div>
              ) : bookChapters.length > 0 ? (
                <div className="divide-y divide-white/[0.08] rounded-2xl border border-white/10 bg-black/25 overflow-hidden">
                  {bookChapters.map((ch, idx) => {
                    const isPlayingNow = currentTrack.id === ch.id;
                    return (
                      <div
                        key={ch.id}
                        className={`flex items-center gap-3.5 px-4 py-3 transition-colors ${
                          isPlayingNow ? 'bg-white/[0.10]' : 'hover:bg-white/[0.05]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handlePlayAudiobookFromChapter(selectedBook, bookChapters, idx)}
                          aria-label={`Play ${ch.title}`}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] hover:bg-white hover:text-[#070709] text-xs font-mono-tabular text-[#D1D5DB] transition-colors"
                        >
                          <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handlePlayAudiobookFromChapter(selectedBook, bookChapters, idx)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="text-sm font-semibold text-white truncate">{ch.title}</p>
                          <p className="font-mono-tabular text-xs text-[#9CA3AF]">
                            Chapter {idx + 1}
                          </p>
                        </button>

                        {ch.durationSeconds > 0 && (
                          <span className="font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
                            {formatTime(ch.durationSeconds)}
                          </span>
                        )}

                        {onToggleFavoriteTrack && ch.audioUrl && (() => {
                          const chapterTrack = audiobookChapterToTrack(
                            selectedBook,
                            ch,
                            bookChapters.length
                          );
                          const isFav = isFavoriteTrack?.(chapterTrack) ?? false;
                          return (
                            <button
                              type="button"
                              onClick={() => onToggleFavoriteTrack(chapterTrack)}
                              aria-label={
                                isFav
                                  ? `Remove ${ch.title} from favourites`
                                  : `Save ${ch.title} to favourites`
                              }
                              aria-pressed={isFav}
                              className={`verlune-dock-plain-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                                isFav
                                  ? 'text-rose-400 hover:text-rose-300'
                                  : 'text-[#9CA3AF] hover:text-white'
                              }`}
                            >
                              <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-8 text-center text-sm text-[#9CA3AF]">
                  No playable chapter tracks were returned for this title.
                </p>
              )}
            </section>
          ) : isSearchingBooks ? (
            <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>Loading audiobooks...</span>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
              {bookResults.map((book) => (
                <button
                  key={book.id}
                  type="button"
                  onClick={() => void handleOpenAudiobook(book)}
                  className="tvos-glass verlune-browse-card group flex flex-col rounded-2xl p-3 text-left transition-transform hover:scale-[1.015] active:scale-[0.985]"
                >
                  <div className="aspect-square w-full overflow-hidden rounded-xl bg-black/40">
                    {book.coverUrl ? (
                      <img
                        src={book.coverUrl}
                        alt={book.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <BookOpen className="h-10 w-10 text-white/40" />
                      </div>
                    )}
                  </div>
                  <p className="mt-2.5 font-display text-sm sm:text-base font-bold text-white line-clamp-2">
                    {book.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[#9CA3AF] truncate">{book.author}</p>
                  <p className="mt-1 font-mono-tabular text-[11px] text-[#9CA3AF] truncate">
                    {book.chapterCount > 0 ? `${book.chapterCount} ch` : book.language}
                    {book.durationSeconds > 0 ? ` · ${formatTime(book.durationSeconds)}` : ''}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== SELF-HOSTED AUDIOBOOKSHELF ==================== */}
      {section === 'audiobookshelf' && (
        <div className="space-y-6">
          {!absSession ? (
            <form
              onSubmit={(e) => void handleConnectAbs(e)}
              className="tvos-glass mx-auto max-w-xl rounded-3xl border border-white/15 p-6 sm:p-8 space-y-5"
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <Server className="h-5 w-5 text-white" />
                  <h2 className="font-display text-xl font-bold text-white">
                    Connect Self-Hosted Audiobookshelf
                  </h2>
                </div>
                <p className="text-xs sm:text-sm text-[#9CA3AF]">
                  Stream your personal Audiobookshelf library with full chapter markers and automatic progress sync. Your API token stays in server memory for this session only and is never saved to browser storage.
                </p>
              </div>

              <div className="space-y-3.5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-white/90">Server URL</span>
                  <input
                    type="url"
                    required
                    value={absServerInput}
                    onChange={(e) => setAbsServerInput(e.target.value)}
                    placeholder="https://abs.yourdomain.com"
                    className="w-full rounded-xl bg-black/30 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-white/90">
                    Audiobookshelf API Token
                  </span>
                  <input
                    type="password"
                    required
                    autoComplete="off"
                    value={absTokenInput}
                    onChange={(e) => setAbsTokenInput(e.target.value)}
                    placeholder="Paste token from Audiobookshelf Settings → Users"
                    className="w-full rounded-xl bg-black/30 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
                  />
                </label>
              </div>

              {absError && (
                <p className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3.5 py-2.5 text-xs text-rose-200">
                  {absError}
                </p>
              )}

              <button
                type="submit"
                disabled={isConnectingAbs || !absServerInput.trim() || !absTokenInput.trim()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors disabled:opacity-50"
              >
                {isConnectingAbs ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Library className="h-4 w-4" />
                )}
                <span>{isConnectingAbs ? 'Connecting...' : 'Connect Audiobookshelf'}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Connected Header */}
              <div className="tvos-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">
                    Audiobookshelf · {absSession.username}
                  </p>
                  <p className="font-mono-tabular text-xs text-[#9CA3AF] truncate">
                    {absSession.serverUrl} · Live progress sync active
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadAbsLibrary(absSession, selectedAbsLibraryId)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDisconnectAbs()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 transition-colors"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Disconnect</span>
                  </button>
                </div>
              </div>

              {/* Library Picker */}
              {absSession.libraries.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  {absSession.libraries.map((lib) => (
                    <button
                      key={lib.id}
                      type="button"
                      onClick={() => {
                        setSelectedAbsLibraryId(lib.id);
                        setSelectedAbsBook(null);
                      }}
                      className={`inline-flex min-h-[36px] items-center rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                        selectedAbsLibraryId === lib.id
                          ? 'bg-white text-[#070709] border-white'
                          : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:text-white'
                      }`}
                    >
                      {lib.name}
                    </button>
                  ))}
                </div>
              )}

              {absError && (
                <p className="rounded-2xl bg-rose-500/15 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
                  {absError}
                </p>
              )}

              {isLoadingAbsItem ? (
                <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>Loading book chapters and progress...</span>
                </div>
              ) : selectedAbsBook ? (
                <section className="tvos-glass rounded-3xl border border-white/15 p-5 sm:p-7 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                    <button
                      type="button"
                      onClick={() => setSelectedAbsBook(null)}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      <span>Back to Library</span>
                    </button>

                    <div className="flex items-center gap-2">
                      {onToggleFavoriteTrack && selectedAbsBook.primaryStreamUrl && (() => {
                        const absTrack = audiobookChapterToTrack(
                          selectedAbsBook.book,
                          {
                            id: `abs-book-${selectedAbsBook.book.externalId}`,
                            index: 0,
                            title: selectedAbsBook.book.title,
                            startTime: 0,
                            endTime: selectedAbsBook.durationSeconds,
                            durationSeconds: selectedAbsBook.durationSeconds,
                            audioUrl: selectedAbsBook.primaryStreamUrl,
                          },
                          selectedAbsBook.chapters.length || 1
                        );
                        const isFav = isFavoriteTrack?.(absTrack) ?? false;
                        return (
                          <button
                            type="button"
                            onClick={() => onToggleFavoriteTrack(absTrack)}
                            aria-label={
                              isFav
                                ? `Remove ${selectedAbsBook.book.title} from favourites`
                                : `Save ${selectedAbsBook.book.title} to favourites`
                            }
                            aria-pressed={isFav}
                            className={`flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                              isFav
                                ? 'border-rose-400/40 bg-rose-500/20 text-rose-400'
                                : 'border-white/15 bg-white/[0.08] text-white hover:bg-white/15'
                            }`}
                          >
                            <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                          </button>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={() => handlePlayAbsBook()}
                        className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white px-5 py-2 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 whitespace-nowrap"
                      >
                        <Play className="h-4 w-4 fill-current" />
                        <span>
                          {selectedAbsBook.progress.currentTime > 3 &&
                          !selectedAbsBook.progress.isFinished
                            ? `Resume (${formatTime(selectedAbsBook.progress.currentTime)})`
                            : 'Play Audiobook'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5">
                    <img
                      src={selectedAbsBook.book.coverUrl}
                      alt={selectedAbsBook.book.title}
                      className="h-36 w-36 sm:h-44 sm:w-44 shrink-0 rounded-2xl object-cover border border-white/15 bg-black/40"
                    />
                    <div className="min-w-0 flex-1 text-center sm:text-left space-y-1.5">
                      <h3 className="font-display text-2xl sm:text-3xl font-bold text-white">
                        {selectedAbsBook.book.title}
                      </h3>
                      <p className="text-sm sm:text-base font-medium text-white/80">
                        {selectedAbsBook.book.author}
                      </p>
                      <p className="font-mono-tabular text-xs text-[#9CA3AF]">
                        {selectedAbsBook.chapters.length} chapters ·{' '}
                        {formatTime(selectedAbsBook.durationSeconds)}
                      </p>
                    </div>
                  </div>

                  <div className="divide-y divide-white/[0.08] rounded-2xl border border-white/10 bg-black/25 overflow-hidden">
                    {selectedAbsBook.chapters.map((ch, idx) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => handlePlayAbsBook(idx)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs sm:text-sm text-white/90 hover:bg-white/[0.06] transition-colors"
                      >
                        <span className="truncate">
                          {idx + 1}. {ch.title}
                        </span>
                        <span className="font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
                          {formatTime(ch.startTime)}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ) : isLoadingAbsBooks ? (
                <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>Loading your Audiobookshelf library...</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
                  {absBooks.map((book) => (
                    <button
                      key={book.id}
                      type="button"
                      onClick={() => void handleOpenAbsBook(book)}
                      className="tvos-glass verlune-browse-card group flex flex-col rounded-2xl p-3 text-left transition-transform hover:scale-[1.015]"
                    >
                      <div className="aspect-square w-full overflow-hidden rounded-xl bg-black/40">
                        <img
                          src={book.coverUrl}
                          alt={book.title}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <p className="mt-2.5 font-display text-sm font-bold text-white line-clamp-2">
                        {book.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[#9CA3AF] truncate">{book.author}</p>
                      <p className="mt-1 font-mono-tabular text-[11px] text-[#9CA3AF]">
                        {book.chapterCount > 0 ? `${book.chapterCount} ch · ` : ''}
                        {formatTime(book.durationSeconds)}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
