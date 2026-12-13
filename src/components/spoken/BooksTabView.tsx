import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  FileAudio,
  Heart,
  Layers,
  Library,
  ListOrdered,
  Loader2,
  LogOut,
  Play,
  RefreshCw,
  Search,
  Server,
  User,
} from 'lucide-react';
import {
  audiobookChapterToTrack,
  connectAudiobookshelf,
  disconnectAudiobookshelf,
  fetchArchiveChapters,
  fetchAudiobookshelfItemDetails,
  fetchAudiobookshelfLibraryItems,
  fetchLibriVoxChapters,
  readAbsServerUrlHint,
  searchArchiveAudiobooks,
  searchLibriVoxAudiobooks,
  type AudiobookChapterItem,
  type AudiobookshelfSession,
  type AudiobookSummary,
  type SpokenResumeEntry,
} from '../../services/spokenWordService';
import type { Track } from '../../types/media';
import { findActiveChapter } from '../../utils/audiobookChapterParser';
import { formatTime } from '../../utils/lrcParser';
import { BookChaptersSheet, type SheetChapterItem } from './BookChaptersSheet';
import {
  filterBooks,
  formatDurationShort,
  formatTimeLeft,
  getBookResumeEntry,
  getResumeProgress,
  groupBooksByAuthor,
  groupBooksBySeries,
  isItemInProgress,
  selectContinueBook,
  type BookFilter,
  type UnifiedBookItem,
} from './spokenSelectors';

type BooksSubView = 'continue' | 'library' | 'authors' | 'series';
type PublicCatalogueSource = 'librivox' | 'archive';

export interface BooksTabViewProps {
  currentTrack: Track;
  catalogTracks: Track[];
  resumeMap: Record<string, SpokenResumeEntry>;
  downloadedIds: ReadonlySet<string>;
  absSession: AudiobookshelfSession | null;
  onAbsSessionChange: (session: AudiobookshelfSession | null) => void;
  onPlayTrack: (track: Track, seekStart?: number) => void;
  onPlayAlbum: (tracks: Track[], startIndex?: number) => void;
  onTriggerFilePicker: () => void;
  showToast: (msg: string) => void;
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
}

const BOOK_FILTERS: ReadonlyArray<{ id: BookFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'not-started', label: 'Not started' },
  { id: 'finished', label: 'Finished' },
  { id: 'downloaded', label: 'Downloaded' },
];

export const BooksTabView = memo(function BooksTabView({
  currentTrack,
  catalogTracks,
  resumeMap,
  downloadedIds,
  absSession,
  onAbsSessionChange,
  onPlayTrack,
  onPlayAlbum,
  onTriggerFilePicker,
  showToast,
  isFavoriteTrack,
  onToggleFavoriteTrack,
}: BooksTabViewProps) {
  const [subView, setSubView] = useState<BooksSubView>('continue');
  const [bookFilter, setBookFilter] = useState<BookFilter>('all');

  // Public domain catalogue (LibriVox / Internet Archive)
  const [catalogueSource, setCatalogueSource] = useState<PublicCatalogueSource>('librivox');
  const [bookQuery, setBookQuery] = useState('');
  const [catalogueBooks, setCatalogueBooks] = useState<AudiobookSummary[]>([]);
  const [isSearchingBooks, setIsSearchingBooks] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);

  // Selected book detail
  const [selectedBook, setSelectedBook] = useState<UnifiedBookItem | null>(null);
  const [selectedChapters, setSelectedChapters] = useState<AudiobookChapterItem[]>([]);
  const [selectedAbsStream, setSelectedAbsStream] = useState<{
    primaryStreamUrl: string;
    isSingleFileBook: boolean;
    durationSeconds: number;
    progress: { currentTime: number; isFinished: boolean };
  } | null>(null);
  const [isLoadingChapters, setIsLoadingChapters] = useState(false);

  // Chapters bottom sheet state
  const [chaptersSheetOpen, setChaptersSheetOpen] = useState(false);
  const [sheetBook, setSheetBook] = useState<UnifiedBookItem | null>(null);
  const [sheetChapters, setSheetChapters] = useState<AudiobookChapterItem[]>([]);
  const [sheetAbsStream, setSheetAbsStream] = useState<{
    primaryStreamUrl: string;
    isSingleFileBook: boolean;
    durationSeconds: number;
    progress: { currentTime: number; isFinished: boolean };
  } | null>(null);
  const [isLoadingSheetChapters, setIsLoadingSheetChapters] = useState(false);

  // Audiobookshelf connection state
  const [showAbsPanel, setShowAbsPanel] = useState(false);
  const [absServerInput, setAbsServerInput] = useState<string>(() => readAbsServerUrlHint());
  const [absTokenInput, setAbsTokenInput] = useState('');
  const [isConnectingAbs, setIsConnectingAbs] = useState(false);
  const [absError, setAbsError] = useState<string | null>(null);
  const [selectedAbsLibraryId, setSelectedAbsLibraryId] = useState<string>(
    absSession?.libraries[0]?.id ?? ''
  );
  const [absBooks, setAbsBooks] = useState<AudiobookSummary[]>([]);
  const [isLoadingAbsBooks, setIsLoadingAbsBooks] = useState(false);

  // Local .m4b / chaptered audiobooks from catalogTracks
  const localBooks = useMemo<UnifiedBookItem[]>(
    () =>
      catalogTracks
        .filter(
          (t) =>
            t.source === 'audiobook' ||
            t.format === 'M4B' ||
            Boolean(t.chapters && t.chapters.length > 0)
        )
        .map((t) => ({
          id: t.id,
          trackId: t.id,
          source: 'local',
          title: t.album && t.album !== t.title ? t.album : t.title,
          author: t.artist || 'Unknown author',
          coverUrl: t.coverUrl,
          durationSeconds: t.duration || 0,
          chapterCount: t.chapters?.length ?? 0,
          chapters: t.chapters,
          localTrack: t,
        })),
    [catalogTracks]
  );

  // Audiobookshelf items as UnifiedBookItem
  const absUnifiedBooks = useMemo<UnifiedBookItem[]>(
    () =>
      absBooks.map((b) => ({
        id: b.id,
        trackId: `abs-book-${b.externalId}`,
        source: 'audiobookshelf',
        title: b.title,
        author: b.author || 'Unknown author',
        narrator: b.narrator,
        series: b.series,
        seriesSequence: b.seriesSequence,
        description: b.description,
        coverUrl: b.coverUrl,
        durationSeconds: b.durationSeconds,
        chapterCount: b.chapterCount,
        summary: b,
      })),
    [absBooks]
  );

  // Public domain catalogue items as UnifiedBookItem
  const catalogueUnifiedBooks = useMemo<UnifiedBookItem[]>(
    () =>
      catalogueBooks.map((b) => ({
        id: b.id,
        trackId: b.id,
        source: b.source === 'archive' ? 'archive' : 'librivox',
        title: b.title,
        author: b.author || 'Unknown author',
        narrator: b.narrator,
        series: b.series,
        seriesSequence: b.seriesSequence,
        description: b.description,
        coverUrl: b.coverUrl,
        durationSeconds: b.durationSeconds,
        chapterCount: b.chapterCount,
        summary: b,
      })),
    [catalogueBooks]
  );

  // Combined personal library (local + Audiobookshelf)
  const personalBooks = useMemo(
    () => [...localBooks, ...absUnifiedBooks],
    [absUnifiedBooks, localBooks]
  );

  // All known books (for Continue, Authors, Series, and Library browsing)
  const allBooks = useMemo(() => {
    const seen = new Set<string>();
    const combined: UnifiedBookItem[] = [];
    for (const book of [...personalBooks, ...catalogueUnifiedBooks]) {
      if (seen.has(book.id)) continue;
      seen.add(book.id);
      combined.push(book);
    }
    return combined;
  }, [catalogueUnifiedBooks, personalBooks]);

  // Load Audiobookshelf library when connected
  const loadAbsLibrary = useCallback(
    async (session: AudiobookshelfSession, libraryId: string) => {
      if (!libraryId) return;
      setIsLoadingAbsBooks(true);
      setAbsError(null);
      try {
        const items = await fetchAudiobookshelfLibraryItems(session.sessionId, libraryId);
        setAbsBooks(items);
      } catch (err) {
        setAbsError(
          err instanceof Error ? err.message : 'Unable to load Audiobookshelf library.'
        );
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
    if (absSession && selectedAbsLibraryId) {
      void loadAbsLibrary(absSession, selectedAbsLibraryId);
    }
  }, [absSession, loadAbsLibrary, selectedAbsLibraryId]);

  // Load public domain catalogue
  const runCatalogueSearch = useCallback(
    async (source: PublicCatalogueSource, q: string) => {
      setIsSearchingBooks(true);
      setBookError(null);
      try {
        const books =
          source === 'librivox'
            ? await searchLibriVoxAudiobooks(q, 18)
            : await searchArchiveAudiobooks(q, 18);
        setCatalogueBooks(books);
      } catch (err) {
        setBookError(err instanceof Error ? err.message : 'Unable to load audiobooks.');
      } finally {
        setIsSearchingBooks(false);
      }
    },
    []
  );

  useEffect(() => {
    if (catalogueBooks.length === 0 && !isSearchingBooks) {
      void runCatalogueSearch(catalogueSource, '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogueSource]);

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
        setShowAbsPanel(false);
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
    setSelectedAbsLibraryId('');
    setShowAbsPanel(false);
    showToast('Disconnected from Audiobookshelf.');
  }, [absSession, onAbsSessionChange, showToast]);

  const loadBookChapters = useCallback(
    async (book: UnifiedBookItem) => {
      if (book.source === 'local') {
        const chapters: AudiobookChapterItem[] = (book.chapters ?? []).map((ch, idx) => ({
          id: ch.id,
          index: idx,
          title: ch.title,
          startTime: ch.startTime,
          endTime: ch.endTime ?? ch.startTime,
          durationSeconds: ch.durationSeconds ?? 0,
        }));
        return { chapters, absStream: null };
      }

      if (book.source === 'audiobookshelf' && absSession && book.summary) {
        const details = await fetchAudiobookshelfItemDetails(
          absSession.sessionId,
          book.summary.externalId
        );
        return {
          chapters: details.chapters,
          absStream: {
            primaryStreamUrl: details.primaryStreamUrl,
            isSingleFileBook: details.isSingleFileBook,
            durationSeconds: details.durationSeconds,
            progress: details.progress,
          },
        };
      }

      if (book.summary) {
        const res =
          book.source === 'librivox'
            ? await fetchLibriVoxChapters(book.summary.externalId)
            : await fetchArchiveChapters(book.summary.externalId);
        return { chapters: res.chapters, absStream: null };
      }

      return { chapters: [], absStream: null };
    },
    [absSession]
  );

  const handleOpenBookDetail = useCallback(
    async (book: UnifiedBookItem) => {
      setSelectedBook(book);
      setSelectedChapters([]);
      setSelectedAbsStream(null);
      setIsLoadingChapters(true);
      setBookError(null);
      try {
        const { chapters, absStream } = await loadBookChapters(book);
        setSelectedChapters(chapters);
        setSelectedAbsStream(absStream);
      } catch (err) {
        setBookError(
          err instanceof Error ? err.message : 'Unable to load audiobook chapters.'
        );
      } finally {
        setIsLoadingChapters(false);
      }
    },
    [loadBookChapters]
  );

  const handleOpenChaptersSheet = useCallback(
    async (book: UnifiedBookItem) => {
      setSheetBook(book);
      setChaptersSheetOpen(true);

      // Reuse already-loaded chapters if this is the selected book
      if (selectedBook?.id === book.id && selectedChapters.length > 0) {
        setSheetChapters(selectedChapters);
        setSheetAbsStream(selectedAbsStream);
        setIsLoadingSheetChapters(false);
        return;
      }

      setSheetChapters([]);
      setSheetAbsStream(null);
      setIsLoadingSheetChapters(true);
      try {
        const { chapters, absStream } = await loadBookChapters(book);
        setSheetChapters(chapters);
        setSheetAbsStream(absStream);
      } catch {
        setSheetChapters([]);
      } finally {
        setIsLoadingSheetChapters(false);
      }
    },
    [loadBookChapters, selectedAbsStream, selectedBook?.id, selectedChapters]
  );

  const playBookAtChapter = useCallback(
    (
      book: UnifiedBookItem,
      chapters: AudiobookChapterItem[],
      absStream: {
        primaryStreamUrl: string;
        isSingleFileBook: boolean;
        durationSeconds: number;
        progress: { currentTime: number; isFinished: boolean };
      } | null,
      chapterIndex?: number
    ) => {
      if (book.source === 'local' && book.localTrack) {
        const saved = resumeMap[book.localTrack.id];
        const startPos =
          typeof chapterIndex === 'number'
            ? chapters[chapterIndex]?.startTime ?? 0
            : saved && !saved.completed && saved.currentTime > 3
              ? saved.currentTime
              : 0;
        onPlayTrack(book.localTrack, startPos);
        if (startPos > 0 && typeof chapterIndex !== 'number') {
          showToast(`Resuming "${book.title}" at ${formatTime(startPos)}`);
        }
        return;
      }

      if (book.source === 'audiobookshelf' && book.summary && absStream) {
        if (absStream.isSingleFileBook && absStream.primaryStreamUrl) {
          const embeddedChapters = chapters.map((ch) => ({
            id: ch.id,
            title: ch.title,
            startTime: ch.startTime,
            endTime: ch.endTime,
            durationSeconds: ch.durationSeconds,
          }));
          const singleTrack = audiobookChapterToTrack(
            book.summary,
            {
              id: `abs-book-${book.summary.externalId}`,
              index: 0,
              title: book.title,
              startTime: 0,
              endTime: absStream.durationSeconds,
              durationSeconds: absStream.durationSeconds,
              audioUrl: absStream.primaryStreamUrl,
            },
            chapters.length || 1,
            embeddedChapters
          );
          const startPos =
            typeof chapterIndex === 'number'
              ? chapters[chapterIndex]?.startTime ?? 0
              : !absStream.progress.isFinished && absStream.progress.currentTime > 3
                ? absStream.progress.currentTime
                : 0;
          onPlayTrack(singleTrack, startPos);
          if (startPos > 0 && typeof chapterIndex !== 'number') {
            showToast(`Resuming "${book.title}" at ${formatTime(startPos)}`);
          }
          return;
        }
      }

      if (book.summary) {
        const chapterTracks = chapters
          .filter((ch) => Boolean(ch.audioUrl))
          .map((ch) => audiobookChapterToTrack(book.summary!, ch, chapters.length));
        if (chapterTracks.length === 0) {
          showToast('No playable audio chapters found for this title.');
          return;
        }
        const safeIdx = Math.max(0, Math.min(chapterTracks.length - 1, chapterIndex ?? 0));
        const target = chapterTracks[safeIdx];
        const saved = resumeMap[target.id];
        if (
          typeof chapterIndex !== 'number' &&
          saved &&
          !saved.completed &&
          saved.currentTime > 3 &&
          chapterTracks.length === 1
        ) {
          onPlayTrack(target, saved.currentTime);
          return;
        }
        onPlayAlbum(chapterTracks, safeIdx);
      }
    },
    [onPlayAlbum, onPlayTrack, resumeMap, showToast]
  );

  const handleContinueBookPlay = useCallback(
    async (book: UnifiedBookItem) => {
      if (book.source === 'local' && book.localTrack) {
        const saved = resumeMap[book.localTrack.id];
        const resumeAt = saved && !saved.completed && saved.currentTime > 3 ? saved.currentTime : 0;
        onPlayTrack(book.localTrack, resumeAt);
        if (resumeAt > 0) {
          showToast(`Resuming "${book.title}" at ${formatTime(resumeAt)}`);
        }
        return;
      }

      try {
        const { chapters, absStream } = await loadBookChapters(book);
        playBookAtChapter(book, chapters, absStream);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to start audiobook.');
      }
    },
    [loadBookChapters, onPlayTrack, playBookAtChapter, resumeMap, showToast]
  );

  // Derived data via pure selectors
  const continueBook = useMemo(
    () => selectContinueBook(allBooks, resumeMap, currentTrack.id),
    [allBooks, currentTrack.id, resumeMap]
  );

  const inProgressBooks = useMemo(
    () =>
      allBooks.filter((b) => {
        if (continueBook && b.id === continueBook.id) return false;
        return isItemInProgress(getBookResumeEntry(b, resumeMap));
      }),
    [allBooks, continueBook, resumeMap]
  );

  const filteredLibraryBooks = useMemo(
    () => filterBooks(allBooks, bookFilter, resumeMap, downloadedIds),
    [allBooks, bookFilter, downloadedIds, resumeMap]
  );

  const authorGroups = useMemo(() => groupBooksByAuthor(allBooks), [allBooks]);
  const seriesGroups = useMemo(() => groupBooksBySeries(allBooks), [allBooks]);

  const sheetChapterItems = useMemo<SheetChapterItem[]>(
    () =>
      sheetChapters.map((ch) => ({
        id: ch.id,
        title: ch.title,
        startTime: ch.startTime,
        durationSeconds: ch.durationSeconds,
      })),
    [sheetChapters]
  );

  const activeSheetChapterId = useMemo(() => {
    if (!sheetBook || currentTrack.id !== sheetBook.trackId) return null;
    const saved = resumeMap[sheetBook.trackId];
    const active = findActiveChapter(sheetBook.chapters, saved?.currentTime ?? 0);
    return active?.id ?? null;
  }, [currentTrack.id, resumeMap, sheetBook]);

  const renderBookCard = (book: UnifiedBookItem) => {
    const entry = getBookResumeEntry(book, resumeMap);
    const progress = getResumeProgress(entry, book.durationSeconds);

    return (
      <button
        key={book.id}
        type="button"
        onClick={() => void handleOpenBookDetail(book)}
        className="tvos-glass verlune-browse-card group flex flex-col rounded-2xl p-3 text-left transition-transform hover:scale-[1.015] active:scale-[0.985]"
      >
        <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-black/40">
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

          {progress.isInProgress && (
            <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/60">
              <div
                className="h-full bg-emerald-400"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          )}
        </div>

        <p className="mt-2.5 font-display text-sm sm:text-base font-bold text-white line-clamp-2">
          {book.title}
        </p>
        <p className="mt-0.5 text-xs text-[#9CA3AF] truncate">{book.author}</p>
        {book.narrator && (
          <p className="text-[11px] text-[#9CA3AF]/80 truncate">
            Narrated by {book.narrator}
          </p>
        )}

        <p className="mt-1.5 font-mono-tabular text-[11px] text-[#9CA3AF] truncate">
          {progress.isCompleted ? (
            <span className="text-emerald-300 font-semibold">Finished</span>
          ) : progress.isInProgress ? (
            <span className="text-amber-200 font-semibold">
              {progress.percent}% · {formatTimeLeft(progress.remainingSeconds)}
            </span>
          ) : (
            <>
              {book.chapterCount > 0 ? `${book.chapterCount} ch` : book.source}
              {book.durationSeconds > 0
                ? ` · ${formatDurationShort(book.durationSeconds)}`
                : ''}
            </>
          )}
        </p>
      </button>
    );
  };

  return (
    <div className="space-y-5">
      {/* Book Detail View */}
      {selectedBook ? (
        <section className="tvos-glass rounded-3xl border border-white/15 p-4 sm:p-7 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <button
              type="button"
              onClick={() => {
                setSelectedBook(null);
                setSelectedChapters([]);
                setSelectedAbsStream(null);
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Books</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleOpenChaptersSheet(selectedBook)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
              >
                <ListOrdered className="h-4 w-4" />
                <span>
                  Chapters{selectedChapters.length > 0 ? ` (${selectedChapters.length})` : ''}
                </span>
              </button>

              {onToggleFavoriteTrack && selectedBook.localTrack && (() => {
                const isFav = isFavoriteTrack?.(selectedBook.localTrack) ?? false;
                return (
                  <button
                    type="button"
                    onClick={() => onToggleFavoriteTrack(selectedBook.localTrack!)}
                    aria-label={
                      isFav
                        ? `Remove ${selectedBook.title} from favourites`
                        : `Save ${selectedBook.title} to favourites`
                    }
                    aria-pressed={isFav}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors ${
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
                onClick={() =>
                  playBookAtChapter(selectedBook, selectedChapters, selectedAbsStream)
                }
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 py-2 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>
                  {getResumeProgress(
                    getBookResumeEntry(selectedBook, resumeMap),
                    selectedBook.durationSeconds
                  ).isInProgress
                    ? 'Resume'
                    : 'Play'}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5">
            <div className="h-40 w-40 sm:h-48 sm:w-48 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/40">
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

            <div className="min-w-0 flex-1 text-center sm:text-left space-y-2">
              <p className="text-xs font-medium uppercase tracking-wider text-[#9CA3AF]">
                {selectedBook.source === 'local'
                  ? 'Local audiobook'
                  : selectedBook.source === 'audiobookshelf'
                    ? 'Audiobookshelf'
                    : selectedBook.source === 'librivox'
                      ? 'LibriVox'
                      : 'Internet Archive'}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
                {selectedBook.title}
              </h2>
              <p className="text-sm sm:text-base font-medium text-white/85">
                {selectedBook.author}
              </p>
              {selectedBook.narrator && (
                <p className="text-xs sm:text-sm text-[#9CA3AF]">
                  Narrated by {selectedBook.narrator}
                </p>
              )}
              {(() => {
                const progress = getResumeProgress(
                  getBookResumeEntry(selectedBook, resumeMap),
                  selectedBook.durationSeconds
                );
                return (
                  <div className="space-y-1.5 pt-1 max-w-md mx-auto sm:mx-0">
                    <div className="flex items-center justify-between text-xs font-mono-tabular text-[#D1D5DB]">
                      <span>
                        {progress.isCompleted
                          ? 'Finished'
                          : progress.isInProgress
                            ? `${progress.percent}% complete`
                            : formatDurationShort(selectedBook.durationSeconds) || 'Not started'}
                      </span>
                      {progress.isInProgress && (
                        <span className="text-amber-200">
                          {formatTimeLeft(progress.remainingSeconds)}
                        </span>
                      )}
                    </div>
                    {progress.isInProgress && (
                      <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-emerald-400"
                          style={{ width: `${progress.percent}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })()}
              {selectedBook.description && (
                <p className="text-xs sm:text-sm text-[#9CA3AF] line-clamp-3 max-w-3xl">
                  {selectedBook.description}
                </p>
              )}
            </div>
          </div>

          {bookError && (
            <p className="rounded-2xl bg-rose-500/15 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
              {bookError}
            </p>
          )}

          {/* Desktop inline chapters (mobile users also have the Chapters bottom sheet button above) */}
          <div className="hidden sm:block space-y-2">
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[#9CA3AF]">
              Chapters {selectedChapters.length > 0 ? `(${selectedChapters.length})` : ''}
            </h3>
            {isLoadingChapters ? (
              <div className="flex items-center justify-center gap-2.5 py-10 text-sm text-[#9CA3AF]">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>Loading audiobook chapters…</span>
              </div>
            ) : selectedChapters.length > 0 ? (
              <div className="divide-y divide-white/[0.08] rounded-2xl border border-white/10 bg-black/25 overflow-hidden">
                {selectedChapters.map((ch, idx) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() =>
                      playBookAtChapter(selectedBook, selectedChapters, selectedAbsStream, idx)
                    }
                    className="flex w-full min-h-[48px] items-center justify-between gap-3 px-4 py-3 text-left text-sm text-white/90 hover:bg-white/[0.06] transition-colors"
                  >
                    <span className="truncate">
                      {idx + 1}. {ch.title}
                    </span>
                    <span className="font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
                      {ch.startTime > 0
                        ? formatTime(ch.startTime)
                        : ch.durationSeconds > 0
                          ? formatTime(ch.durationSeconds)
                          : '0:00'}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-[#9CA3AF]">
                No playable chapter markers were found for this title.
              </p>
            )}
          </div>
        </section>
      ) : (
        <>
          {/* Books Secondary Navigation: Continue · Library · Authors · Series */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Books views"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full"
            >
              {(
                [
                  { id: 'continue', label: 'Continue' },
                  { id: 'library', label: 'Library' },
                  { id: 'authors', label: 'Authors' },
                  { id: 'series', label: 'Series' },
                ] as const
              ).map((item) => {
                const active = subView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSubView(item.id)}
                    className={`inline-flex min-h-[44px] items-center rounded-full border px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-[#070709] border-white'
                        : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onTriggerFilePicker}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.07] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
              >
                <FileAudio className="h-4 w-4" />
                <span>Import .m4b</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAbsPanel((prev) => !prev)}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  absSession
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/25'
                    : 'bg-white/[0.07] border-white/15 text-white hover:bg-white/15'
                }`}
              >
                <Server className="h-4 w-4" />
                <span>{absSession ? 'Audiobookshelf' : 'Connect server'}</span>
              </button>
            </div>
          </div>

          {/* Audiobookshelf Connect / Status Panel */}
          {showAbsPanel && (
            <div className="tvos-glass rounded-3xl border border-white/15 p-5 sm:p-6 space-y-4">
              {!absSession ? (
                <form onSubmit={(e) => void handleConnectAbs(e)} className="space-y-4">
                  <div className="space-y-1">
                    <h2 className="font-display text-lg font-bold text-white">
                      Connect self-hosted Audiobookshelf
                    </h2>
                    <p className="text-xs sm:text-sm text-[#9CA3AF]">
                      Stream your personal Audiobookshelf library with chapter markers and live progress sync.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-white/90">Server URL</span>
                      <input
                        type="url"
                        required
                        value={absServerInput}
                        onChange={(e) => setAbsServerInput(e.target.value)}
                        placeholder="https://abs.yourdomain.com"
                        className="w-full min-h-[44px] rounded-xl bg-black/30 border border-white/15 px-3.5 py-2 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-white/90">API token</span>
                      <input
                        type="password"
                        required
                        autoComplete="off"
                        value={absTokenInput}
                        onChange={(e) => setAbsTokenInput(e.target.value)}
                        placeholder="Paste token from Settings → Users"
                        className="w-full min-h-[44px] rounded-xl bg-black/30 border border-white/15 px-3.5 py-2 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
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
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors disabled:opacity-50"
                  >
                    {isConnectingAbs ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Library className="h-4 w-4" />
                    )}
                    <span>{isConnectingAbs ? 'Connecting…' : 'Connect Audiobookshelf'}</span>
                  </button>
                </form>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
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
                        disabled={isLoadingAbsBooks}
                        onClick={() => void loadAbsLibrary(absSession, selectedAbsLibraryId)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${isLoadingAbsBooks ? 'animate-spin' : ''}`}
                        />
                        <span>Refresh</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDisconnectAbs()}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/20"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Disconnect</span>
                      </button>
                    </div>
                  </div>

                  {absSession.libraries.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                      {absSession.libraries.map((lib) => (
                        <button
                          key={lib.id}
                          type="button"
                          onClick={() => setSelectedAbsLibraryId(lib.id)}
                          className={`inline-flex min-h-[44px] items-center rounded-full border px-4 py-2 text-xs font-semibold whitespace-nowrap ${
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
                </div>
              )}
            </div>
          )}

          {/* ==================== CONTINUE (DEFAULT) ==================== */}
          {subView === 'continue' && (
            <div className="space-y-6">
              {continueBook ? (
                (() => {
                  const progress = getResumeProgress(
                    getBookResumeEntry(continueBook, resumeMap),
                    continueBook.durationSeconds
                  );
                  return (
                    <section
                      aria-label="Continue listening"
                      className="tvos-glass rounded-3xl border border-white/20 p-5 sm:p-7"
                    >
                      <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300 mb-4">
                        Continue listening
                      </p>
                      <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5 sm:gap-7">
                        <button
                          type="button"
                          onClick={() => void handleOpenBookDetail(continueBook)}
                          className="h-44 w-44 sm:h-52 sm:w-52 shrink-0 overflow-hidden rounded-2xl border border-white/20 bg-black/40 shadow-2xl"
                        >
                          {continueBook.coverUrl ? (
                            <img
                              src={continueBook.coverUrl}
                              alt={continueBook.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <BookOpen className="h-14 w-14 text-white/40" />
                            </div>
                          )}
                        </button>

                        <div className="min-w-0 flex-1 w-full text-center sm:text-left space-y-3">
                          <div className="space-y-1">
                            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight">
                              {continueBook.title}
                            </h2>
                            <p className="text-sm sm:text-base font-medium text-white/85">
                              {continueBook.author}
                            </p>
                            {continueBook.narrator && (
                              <p className="text-xs sm:text-sm text-[#9CA3AF]">
                                Narrated by {continueBook.narrator}
                              </p>
                            )}
                          </div>

                          <div className="space-y-1.5 max-w-lg mx-auto sm:mx-0">
                            <div className="flex items-center justify-between font-mono-tabular text-xs sm:text-sm">
                              <span className="font-semibold text-white">
                                {progress.percent}% complete
                              </span>
                              <span className="text-amber-200 font-semibold">
                                {formatTimeLeft(progress.remainingSeconds)}
                              </span>
                            </div>
                            <div
                              className="h-2.5 w-full overflow-hidden rounded-full bg-white/10"
                              role="progressbar"
                              aria-valuenow={progress.percent}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`${progress.percent}% complete`}
                            >
                              <div
                                className="h-full rounded-full bg-emerald-400 transition-all"
                                style={{ width: `${progress.percent}%` }}
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 pt-1">
                            <button
                              type="button"
                              onClick={() => void handleContinueBookPlay(continueBook)}
                              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                            >
                              <Play className="h-4 w-4 fill-current" />
                              <span>Continue</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleOpenChaptersSheet(continueBook)}
                              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/15 transition-colors"
                            >
                              <ListOrdered className="h-4 w-4" />
                              <span>Chapters</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </section>
                  );
                })()
              ) : (
                <section className="tvos-glass rounded-3xl border border-white/15 p-8 sm:p-10 text-center space-y-4">
                  <BookOpen className="mx-auto h-10 w-10 text-[#9CA3AF]" />
                  <div className="space-y-1.5">
                    <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                      No audiobook in progress yet
                    </h2>
                    <p className="mx-auto max-w-md text-sm text-[#9CA3AF]">
                      Start a book from your library, import a local <span className="font-mono-tabular text-white">.m4b</span> file, or connect Audiobookshelf to pick up right where you left off.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSubView('library')}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                    >
                      <Library className="h-4 w-4" />
                      <span>Browse library</span>
                    </button>
                    <button
                      type="button"
                      onClick={onTriggerFilePicker}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-5 py-2.5 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors"
                    >
                      <FileAudio className="h-4 w-4" />
                      <span>Import .m4b</span>
                    </button>
                  </div>
                </section>
              )}

              {inProgressBooks.length > 0 && (
                <section className="space-y-3">
                  <h3 className="font-display text-base sm:text-lg font-bold text-white">
                    Also in progress
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
                    {inProgressBooks.map(renderBookCard)}
                  </div>
                </section>
              )}

              {allBooks.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base sm:text-lg font-bold text-white">
                      From your library &amp; catalogue
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSubView('library')}
                      className="inline-flex min-h-[44px] items-center px-3 text-xs font-semibold text-[#D1D5DB] hover:text-white"
                    >
                      See all
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
                    {allBooks.slice(0, 10).map(renderBookCard)}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* ==================== LIBRARY ==================== */}
          {subView === 'library' && (
            <div className="space-y-5">
              {/* Filters */}
              <div
                role="group"
                aria-label="Filter audiobooks"
                className="flex items-center gap-2 overflow-x-auto no-scrollbar"
              >
                {BOOK_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setBookFilter(f.id)}
                    aria-pressed={bookFilter === f.id}
                    className={`inline-flex min-h-[44px] items-center rounded-full border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      bookFilter === f.id
                        ? 'bg-white text-[#070709] border-white'
                        : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Public domain catalogue search */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {(
                    [
                      { id: 'librivox', label: 'LibriVox Classics' },
                      { id: 'archive', label: 'Internet Archive' },
                    ] as const
                  ).map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => {
                        setCatalogueSource(src.id);
                        void runCatalogueSearch(src.id, bookQuery);
                      }}
                      className={`inline-flex min-h-[44px] items-center rounded-full border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                        catalogueSource === src.id
                          ? 'bg-white/20 border-white/40 text-white'
                          : 'bg-white/[0.04] border-white/10 text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {src.label}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runCatalogueSearch(catalogueSource, bookQuery);
                  }}
                  className="relative flex-1 max-w-md"
                >
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
                  <input
                    type="search"
                    value={bookQuery}
                    onChange={(e) => setBookQuery(e.target.value)}
                    placeholder={`Search ${catalogueSource === 'librivox' ? 'LibriVox' : 'Internet Archive'} audiobooks…`}
                    aria-label="Search audiobooks"
                    className="w-full min-h-[44px] rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-24 py-2 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSearchingBooks}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] rounded-full bg-white px-4 py-1 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                  >
                    Search
                  </button>
                </form>
              </div>

              {bookError && (
                <p className="rounded-2xl bg-rose-500/15 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
                  {bookError}
                </p>
              )}

              {isSearchingBooks && filteredLibraryBooks.length === 0 ? (
                <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>Loading audiobooks…</span>
                </div>
              ) : filteredLibraryBooks.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
                  {filteredLibraryBooks.map(renderBookCard)}
                </div>
              ) : (
                <div className="tvos-glass rounded-3xl border border-white/15 p-8 text-center space-y-3">
                  <p className="text-sm font-medium text-white">
                    {bookFilter === 'all'
                      ? 'Your audiobook library is empty.'
                      : 'No audiobooks match this filter.'}
                  </p>
                  {bookFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setBookFilter('all')}
                      className="inline-flex min-h-[44px] items-center rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15"
                    >
                      Show all books
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ==================== AUTHORS ==================== */}
          {subView === 'authors' && (
            <div className="space-y-6">
              {authorGroups.length === 0 ? (
                <div className="tvos-glass rounded-3xl border border-white/15 p-8 sm:p-10 text-center space-y-3">
                  <User className="mx-auto h-10 w-10 text-[#9CA3AF]" />
                  <h2 className="font-display text-lg font-bold text-white">
                    No authors in your library yet
                  </h2>
                  <p className="mx-auto max-w-md text-sm text-[#9CA3AF]">
                    Import local audiobooks, connect Audiobookshelf, or browse the catalogue to organise books by author.
                  </p>
                </div>
              ) : (
                authorGroups.map((group) => (
                  <section key={group.name} className="space-y-3">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <h2 className="font-display text-base sm:text-lg font-bold text-white">
                        {group.name}
                      </h2>
                      <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                        {group.books.length} {group.books.length === 1 ? 'book' : 'books'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
                      {group.books.map(renderBookCard)}
                    </div>
                  </section>
                ))
              )}
            </div>
          )}

          {/* ==================== SERIES ==================== */}
          {subView === 'series' && (
            <div className="space-y-6">
              {seriesGroups.length === 0 ? (
                <div className="tvos-glass rounded-3xl border border-white/15 p-8 sm:p-10 text-center space-y-3">
                  <Layers className="mx-auto h-10 w-10 text-[#9CA3AF]" />
                  <h2 className="font-display text-lg font-bold text-white">
                    No series detected in your library yet
                  </h2>
                  <p className="mx-auto max-w-md text-sm text-[#9CA3AF]">
                    Books with series metadata or numbered titles (such as “Book 1” or “#1”) are automatically grouped here in reading order.
                  </p>
                </div>
              ) : (
                seriesGroups.map((group) => (
                  <section key={group.name} className="space-y-3">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <h2 className="font-display text-base sm:text-lg font-bold text-white">
                        {group.name}
                      </h2>
                      <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                        {group.books.length} {group.books.length === 1 ? 'book' : 'books'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
                      {group.books.map(renderBookCard)}
                    </div>
                  </section>
                ))
              )}
            </div>
          )}
        </>
      )}

      {/* Mobile Bottom Sheet / Desktop Dialog for Chapters */}
      <BookChaptersSheet
        open={chaptersSheetOpen}
        bookTitle={sheetBook?.title ?? ''}
        bookAuthor={sheetBook?.author}
        chapters={sheetChapterItems}
        activeChapterId={activeSheetChapterId}
        isLoading={isLoadingSheetChapters}
        onClose={() => setChaptersSheetOpen(false)}
        onSelectChapter={(_ch, idx) => {
          if (sheetBook) {
            playBookAtChapter(sheetBook, sheetChapters, sheetAbsStream, idx);
          }
        }}
      />
    </div>
  );
});
