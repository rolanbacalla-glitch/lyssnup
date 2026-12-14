import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Compass,
  Loader2,
  Podcast,
  RefreshCw,
  Rss,
  Search,
} from 'lucide-react';
import {
  fetchPodcastFeed,
  loadSubscribedPodcasts,
  podcastEpisodeToTrack,
  saveSubscribedPodcasts,
  searchPodcasts,
  type PodcastEpisode,
  type PodcastFeedResponse,
  type PodcastShowSummary,
  type SpokenResumeEntry,
} from '../../services/spokenWordService';
import type { Track } from '../../types/media';
import { formatTime } from '../../utils/lrcParser';
import { EpisodeCard } from './EpisodeCard';
import {
  filterEpisodes,
  orderNewEpisodes,
  selectInProgressEpisodes,
  type EpisodeFilter,
  type FollowedEpisodeItem,
} from './spokenSelectors';

type PodcastSubView = 'new-episodes' | 'your-shows' | 'in-progress' | 'discover';

export interface PodcastsTabViewProps {
  currentTrack: Track;
  resumeMap: Record<string, SpokenResumeEntry>;
  downloadedIds: ReadonlySet<string>;
  downloadingIds: ReadonlySet<string>;
  onPlayTrack: (track: Track, seekStart?: number) => void;
  onAddToQueue: (track: Track) => void;
  onToggleDownloadTrack: (track: Track) => void;
  onTogglePlayedItem: (trackId: string, duration: number, currentlyCompleted: boolean) => void;
  showToast: (msg: string) => void;
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
}

const EPISODE_FILTERS: ReadonlyArray<{ id: EpisodeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'unplayed', label: 'Unplayed' },
  { id: 'downloaded', label: 'Downloaded' },
  { id: 'in-progress', label: 'In progress' },
];

export const PodcastsTabView = memo(function PodcastsTabView({
  currentTrack,
  resumeMap,
  downloadedIds,
  downloadingIds,
  onPlayTrack,
  onAddToQueue,
  onToggleDownloadTrack,
  onTogglePlayedItem,
  showToast,
  isFavoriteTrack,
  onToggleFavoriteTrack,
}: PodcastsTabViewProps) {
  const [subView, setSubView] = useState<PodcastSubView>('new-episodes');
  const [episodeFilter, setEpisodeFilter] = useState<EpisodeFilter>('all');

  const [subscriptions, setSubscriptions] = useState<PodcastShowSummary[]>(() =>
    loadSubscribedPodcasts()
  );
  const [feedCache, setFeedCache] = useState<Record<string, PodcastFeedResponse>>({});
  const [isLoadingNewFeed, setIsLoadingNewFeed] = useState(false);

  const [podcastQuery, setPodcastQuery] = useState('');
  const [rssUrlInput, setRssUrlInput] = useState('');
  const [showRssInput, setShowRssInput] = useState(false);
  const [podcastResults, setPodcastResults] = useState<PodcastShowSummary[]>([]);
  const [isSearchingPodcasts, setIsSearchingPodcasts] = useState(false);

  const [selectedShow, setSelectedShow] = useState<PodcastShowSummary | null>(null);
  const [selectedFeed, setSelectedFeed] = useState<PodcastFeedResponse | null>(null);
  const [isLoadingFeed, setIsLoadingFeed] = useState(false);
  const [podcastError, setPodcastError] = useState<string | null>(null);

  const fetchedUrlsRef = useRef<Set<string>>(new Set());

  const refreshFollowedFeeds = useCallback(
    async (shows: PodcastShowSummary[], force = false) => {
      if (shows.length === 0) return;
      const targets = force
        ? shows
        : shows.filter((s) => !fetchedUrlsRef.current.has(s.feedUrl));
      if (targets.length === 0) return;

      setIsLoadingNewFeed(true);
      setPodcastError(null);
      try {
        const results = await Promise.allSettled(
          targets.map(async (show) => {
            const feed = await fetchPodcastFeed(show.feedUrl);
            return { feedUrl: show.feedUrl, feed };
          })
        );

        const nextEntries: Record<string, PodcastFeedResponse> = {};
        for (const res of results) {
          if (res.status === 'fulfilled') {
            fetchedUrlsRef.current.add(res.value.feedUrl);
            nextEntries[res.value.feedUrl] = res.value.feed;
          }
        }
        if (Object.keys(nextEntries).length > 0) {
          setFeedCache((prev) => ({ ...prev, ...nextEntries }));
        }
      } finally {
        setIsLoadingNewFeed(false);
      }
    },
    []
  );

  useEffect(() => {
    if (
      (subView === 'new-episodes' || subView === 'in-progress') &&
      subscriptions.length > 0
    ) {
      void refreshFollowedFeeds(subscriptions, false);
    }
  }, [refreshFollowedFeeds, subView, subscriptions]);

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
    if (subView === 'discover' && podcastResults.length === 0 && !isSearchingPodcasts) {
      void runPodcastSearch('');
    }
  }, [isSearchingPodcasts, podcastResults.length, runPodcastSearch, subView]);

  const isFollowed = useCallback(
    (feedUrl: string) => subscriptions.some((s) => s.feedUrl === feedUrl),
    [subscriptions]
  );

  const handleToggleFollow = useCallback(
    (show: PodcastShowSummary) => {
      setSubscriptions((prev) => {
        const exists = prev.some((s) => s.feedUrl === show.feedUrl);
        const next = exists
          ? prev.filter((s) => s.feedUrl !== show.feedUrl)
          : [{ ...show, subscribedAt: new Date().toISOString() }, ...prev];
        saveSubscribedPodcasts(next);
        showToast(exists ? `Unfollowed "${show.title}".` : `Following "${show.title}".`);
        return next;
      });
    },
    [showToast]
  );

  const handleOpenShow = useCallback(
    async (show: PodcastShowSummary) => {
      setSelectedShow(show);
      setPodcastError(null);
      const cached = feedCache[show.feedUrl];
      if (cached) {
        setSelectedFeed(cached);
        setIsLoadingFeed(false);
        return;
      }

      setSelectedFeed(null);
      setIsLoadingFeed(true);
      try {
        const feed = await fetchPodcastFeed(show.feedUrl);
        fetchedUrlsRef.current.add(show.feedUrl);
        setFeedCache((prev) => ({ ...prev, [show.feedUrl]: feed }));
        setSelectedFeed(feed);
      } catch (err) {
        setPodcastError(err instanceof Error ? err.message : 'Unable to load podcast episodes.');
      } finally {
        setIsLoadingFeed(false);
      }
    },
    [feedCache]
  );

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
        genre: 'RSS feed',
        episodeCount: feed.episodes.length,
      };
      fetchedUrlsRef.current.add(feed.feedUrl);
      setFeedCache((prev) => ({ ...prev, [feed.feedUrl]: feed }));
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

  // Aggregated episodes from all followed shows, newest first
  const allFollowedEpisodes = useMemo<FollowedEpisodeItem[]>(() => {
    const items: FollowedEpisodeItem[] = [];
    for (const show of subscriptions) {
      const feed = feedCache[show.feedUrl];
      if (!feed) continue;
      for (const episode of feed.episodes) {
        items.push({ show, episode });
      }
    }
    return orderNewEpisodes(items);
  }, [feedCache, subscriptions]);

  const filteredNewEpisodes = useMemo(
    () => filterEpisodes(allFollowedEpisodes, episodeFilter, resumeMap, downloadedIds),
    [allFollowedEpisodes, downloadedIds, episodeFilter, resumeMap]
  );

  const inProgressEpisodes = useMemo(
    () => selectInProgressEpisodes(allFollowedEpisodes, resumeMap),
    [allFollowedEpisodes, resumeMap]
  );

  const showDetailEpisodes = useMemo<FollowedEpisodeItem[]>(() => {
    if (!selectedShow || !selectedFeed) return [];
    const items = selectedFeed.episodes.map((episode) => ({ show: selectedShow, episode }));
    return filterEpisodes(items, episodeFilter, resumeMap, downloadedIds);
  }, [downloadedIds, episodeFilter, resumeMap, selectedFeed, selectedShow]);

  const renderEpisodeList = (
    items: FollowedEpisodeItem[],
    showTitleVisible: boolean
  ) => (
    <div className="space-y-2.5">
      {items.map(({ show, episode }) => {
        const epTrack = podcastEpisodeToTrack(show, episode);
        const entry = resumeMap[episode.id];
        return (
          <EpisodeCard
            key={`${show.feedUrl}:${episode.id}`}
            show={show}
            episode={episode}
            showTitleVisible={showTitleVisible}
            isPlayingNow={currentTrack.id === episode.id}
            resumeEntry={entry}
            isDownloaded={downloadedIds.has(episode.id)}
            isDownloading={downloadingIds.has(episode.id)}
            isFavorite={isFavoriteTrack?.(epTrack) ?? false}
            onPlay={() => handlePlayEpisode(show, episode)}
            onQueue={() => onAddToQueue(epTrack)}
            onToggleDownload={() => onToggleDownloadTrack(epTrack)}
            onTogglePlayed={() =>
              onTogglePlayedItem(episode.id, episode.durationSeconds, Boolean(entry?.completed))
            }
            onToggleFavorite={
              onToggleFavoriteTrack ? () => onToggleFavoriteTrack(epTrack) : undefined
            }
            onOpenShow={showTitleVisible ? () => void handleOpenShow(show) : undefined}
          />
        );
      })}
    </div>
  );

  if (selectedShow) {
    const following = isFollowed(selectedShow.feedUrl);
    return (
      <section className="tvos-glass rounded-3xl border border-white/15 p-4 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <button
            type="button"
            onClick={() => {
              setSelectedShow(null);
              setSelectedFeed(null);
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Podcasts</span>
          </button>

          <button
            type="button"
            onClick={() => handleToggleFollow(selectedShow)}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              following
                ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/30'
                : 'bg-white text-[#070709] hover:bg-white/90'
            }`}
          >
            {following ? (
              <>
                <BookmarkCheck className="h-4 w-4" />
                <span>Following</span>
              </>
            ) : (
              <>
                <Bookmark className="h-4 w-4" />
                <span>Follow show</span>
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

        {/* Episode Filters */}
        <div
          role="group"
          aria-label="Filter episodes"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
        >
          {EPISODE_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setEpisodeFilter(f.id)}
              aria-pressed={episodeFilter === f.id}
              className={`inline-flex min-h-[44px] items-center rounded-full border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                episodeFilter === f.id
                  ? 'bg-white text-[#070709] border-white'
                  : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {podcastError && (
          <p className="rounded-2xl bg-rose-500/15 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
            {podcastError}
          </p>
        )}

        {isLoadingFeed ? (
          <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span>Loading RSS episodes…</span>
          </div>
        ) : showDetailEpisodes.length > 0 ? (
          renderEpisodeList(showDetailEpisodes, false)
        ) : (
          <div className="py-10 text-center space-y-3">
            <p className="text-sm text-[#9CA3AF]">
              {selectedFeed && selectedFeed.episodes.length > 0
                ? 'No episodes match this filter.'
                : 'No playable audio episodes found in this RSS feed.'}
            </p>
            {episodeFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setEpisodeFilter('all')}
                className="inline-flex min-h-[44px] items-center rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15"
              >
                Show all episodes
              </button>
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Podcasts Secondary Navigation: New episodes · Your shows · In progress · Discover */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Podcast views"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full"
        >
          {(
            [
              { id: 'new-episodes', label: 'New episodes' },
              {
                id: 'your-shows',
                label:
                  subscriptions.length > 0
                    ? `Your shows (${subscriptions.length})`
                    : 'Your shows',
              },
              {
                id: 'in-progress',
                label:
                  inProgressEpisodes.length > 0
                    ? `In progress (${inProgressEpisodes.length})`
                    : 'In progress',
              },
              { id: 'discover', label: 'Discover' },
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
          {subView === 'new-episodes' && subscriptions.length > 0 && (
            <button
              type="button"
              disabled={isLoadingNewFeed}
              onClick={() => void refreshFollowedFeeds(subscriptions, true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.07] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isLoadingNewFeed ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowRssInput((prev) => !prev)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.07] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
          >
            <Rss className="h-4 w-4" />
            <span>Add RSS URL</span>
          </button>
        </div>
      </div>

      {/* Direct RSS URL drawer */}
      {showRssInput && (
        <div className="tvos-glass rounded-2xl border border-white/15 p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <input
            type="url"
            value={rssUrlInput}
            onChange={(e) => setRssUrlInput(e.target.value)}
            placeholder="https://feeds.example.com/podcast.xml"
            aria-label="Podcast RSS feed URL"
            className="flex-1 min-h-[44px] rounded-xl bg-black/30 border border-white/15 px-3.5 py-2 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleLoadDirectRss()}
            disabled={isLoadingFeed || !rssUrlInput.trim()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {isLoadingFeed ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Rss className="h-4 w-4" />
            )}
            <span>Load RSS feed</span>
          </button>
        </div>
      )}

      {podcastError && (
        <p className="rounded-2xl bg-rose-500/15 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
          {podcastError}
        </p>
      )}

      {/* ==================== NEW EPISODES (DEFAULT) ==================== */}
      {subView === 'new-episodes' && (
        <div className="space-y-4">
          {subscriptions.length === 0 ? (
            <div className="tvos-glass rounded-3xl border border-white/15 p-8 sm:p-10 text-center space-y-4">
              <Podcast className="mx-auto h-10 w-10 text-[#9CA3AF]" />
              <div className="space-y-1.5">
                <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                  Follow a show to see new episodes here
                </h2>
                <p className="mx-auto max-w-md text-sm text-[#9CA3AF]">
                  Your newest episodes from followed podcasts will appear here in chronological order, ready to play, queue, or save offline.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setSubView('discover')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                >
                  <Compass className="h-4 w-4" />
                  <span>Discover podcasts</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowRssInput(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-5 py-2.5 text-xs sm:text-sm font-medium text-white hover:bg-white/15 transition-colors"
                >
                  <Rss className="h-4 w-4" />
                  <span>Add RSS URL</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Filter pills */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Filter new episodes"
                  className="flex items-center gap-2 overflow-x-auto no-scrollbar"
                >
                  {EPISODE_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setEpisodeFilter(f.id)}
                      aria-pressed={episodeFilter === f.id}
                      className={`inline-flex min-h-[44px] items-center rounded-full border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        episodeFilter === f.id
                          ? 'bg-white text-[#070709] border-white'
                          : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <p className="hidden sm:block font-mono-tabular text-xs text-[#9CA3AF]">
                  {filteredNewEpisodes.length}{' '}
                  {filteredNewEpisodes.length === 1 ? 'episode' : 'episodes'}
                </p>
              </div>

              <p className="sm:hidden text-[11px] text-[#9CA3AF]">
                Swipe an episode left for queue, save, or mark as played.
              </p>

              {isLoadingNewFeed && allFollowedEpisodes.length === 0 ? (
                <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>Checking your followed shows for new episodes…</span>
                </div>
              ) : filteredNewEpisodes.length > 0 ? (
                renderEpisodeList(filteredNewEpisodes.slice(0, 60), true)
              ) : (
                <div className="tvos-glass rounded-3xl border border-white/15 p-8 text-center space-y-3">
                  <p className="text-sm font-medium text-white">
                    {episodeFilter === 'downloaded'
                      ? 'No downloaded episodes yet.'
                      : episodeFilter === 'in-progress'
                        ? 'No episodes in progress right now.'
                        : episodeFilter === 'unplayed'
                          ? 'You are all caught up — no unplayed episodes.'
                          : 'No episodes available from your followed shows yet.'}
                  </p>
                  {episodeFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setEpisodeFilter('all')}
                      className="inline-flex min-h-[44px] items-center rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15"
                    >
                      Show all episodes
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== YOUR SHOWS ==================== */}
      {subView === 'your-shows' && (
        <section className="space-y-4">
          {subscriptions.length === 0 ? (
            <div className="tvos-glass rounded-3xl border border-white/15 p-8 sm:p-10 text-center space-y-3">
              <Podcast className="mx-auto h-10 w-10 text-[#9CA3AF]" />
              <h2 className="font-display text-lg font-bold text-white">
                You are not following any shows yet
              </h2>
              <p className="mx-auto max-w-md text-sm text-[#9CA3AF]">
                Follow podcasts in Discover or paste an RSS feed URL to build your listening list.
              </p>
              <button
                type="button"
                onClick={() => setSubView('discover')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors"
              >
                <Compass className="h-4 w-4" />
                <span>Browse Discover</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
              {subscriptions.map((show) => (
                <button
                  key={show.feedUrl}
                  type="button"
                  onClick={() => void handleOpenShow(show)}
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
          )}
        </section>
      )}

      {/* ==================== IN PROGRESS ==================== */}
      {subView === 'in-progress' && (
        <section className="space-y-4">
          {inProgressEpisodes.length === 0 ? (
            <div className="tvos-glass rounded-3xl border border-white/15 p-8 sm:p-10 text-center space-y-3">
              <Podcast className="mx-auto h-10 w-10 text-[#9CA3AF]" />
              <h2 className="font-display text-lg font-bold text-white">
                No episodes in progress
              </h2>
              <p className="mx-auto max-w-md text-sm text-[#9CA3AF]">
                Episodes you pause partway through will appear here so you can pick up right where you left off.
              </p>
            </div>
          ) : (
            renderEpisodeList(inProgressEpisodes, true)
          )}
        </section>
      )}

      {/* ==================== DISCOVER ==================== */}
      {subView === 'discover' && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runPodcastSearch(podcastQuery);
            }}
            className="relative"
          >
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="search"
              value={podcastQuery}
              onChange={(e) => setPodcastQuery(e.target.value)}
              placeholder="Search podcasts by show name, presenter, or topic…"
              aria-label="Search podcasts"
              className="w-full min-h-[44px] rounded-full bg-white/[0.06] border border-white/15 pl-10 pr-24 py-2.5 text-sm text-white placeholder-[#9CA3AF] focus:border-white/35 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isSearchingPodcasts}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors disabled:opacity-60"
            >
              {isSearchingPodcasts ? 'Searching…' : 'Search'}
            </button>
          </form>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base sm:text-lg font-bold text-white">
                {podcastQuery.trim()
                  ? `Search results for “${podcastQuery.trim()}”`
                  : 'Discover podcasts'}
              </h2>
              <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                {podcastResults.length} shows
              </span>
            </div>

            {isSearchingPodcasts ? (
              <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>Searching podcast directory…</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
                {podcastResults.map((show) => {
                  const following = isFollowed(show.feedUrl);
                  return (
                    <div
                      key={show.id}
                      className="tvos-glass verlune-browse-card group flex flex-col rounded-2xl p-3 transition-transform hover:scale-[1.015]"
                    >
                      <button
                        type="button"
                        onClick={() => void handleOpenShow(show)}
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
                        <span className="text-[11px] text-[#9CA3AF] truncate">{show.genre}</span>
                        <button
                          type="button"
                          onClick={() => handleToggleFollow(show)}
                          aria-label={
                            following ? `Unfollow ${show.title}` : `Follow ${show.title}`
                          }
                          aria-pressed={following}
                          className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full transition-colors ${
                            following
                              ? 'text-emerald-300 hover:bg-emerald-500/15'
                              : 'text-[#9CA3AF] hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {following ? (
                            <BookmarkCheck className="h-4 w-4" />
                          ) : (
                            <Bookmark className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
});
