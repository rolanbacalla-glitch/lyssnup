import { memo, useCallback, useEffect, useState } from 'react';
import {
  Heart,
  Link2,
  Loader2,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Video,
  X,
} from 'lucide-react';
import {
  fetchCuratedYouTube,
  isLikelyYouTubeUrl,
  resolveYouTubeUrl,
  searchYouTubeMusic,
  youtubeItemToTrack,
  type YouTubeCuratedFeedMeta,
  type YouTubeSourceItem,
} from '../../services/externalSourcesService';
import type { Track } from '../../types/media';

export interface YouTubeBrowserPanelProps {
  currentTrackId: string;
  onPlayTrack: (track: Track) => void;
  onPlayCollection: (tracks: Track[], startIndex?: number) => void;
  onAddToQueue: (track: Track) => void;
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
  onConfiguredChange?: (configured: boolean) => void;
  onShowToast?: (message: string) => void;
}

export const YouTubeBrowserPanel = memo(function YouTubeBrowserPanel({
  currentTrackId,
  onPlayTrack,
  onPlayCollection,
  onAddToQueue,
  isFavoriteTrack,
  onToggleFavoriteTrack,
  onConfiguredChange,
  onShowToast,
}: YouTubeBrowserPanelProps) {
  const [feeds, setFeeds] = useState<YouTubeCuratedFeedMeta[]>([
    { id: 'npr-tiny-desk', label: 'NPR Tiny Desk' },
  ]);
  const [activeFeed, setActiveFeed] = useState<string>('npr-tiny-desk');
  const [mode, setMode] = useState<'curated' | 'music' | 'video'>('curated');
  const [queryInput, setQueryInput] = useState('');
  const [items, setItems] = useState<YouTubeSourceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [sectionLabel, setSectionLabel] = useState('NPR Tiny Desk');

  const loadCurated = useCallback(
    async (feedId: string, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchCuratedYouTube(feedId, signal);
        setApiKeyConfigured(res.youtubeApiKeyConfigured);
        onConfiguredChange?.(res.youtubeApiKeyConfigured);
        if (res.feeds.length > 0) setFeeds(res.feeds);
        setActiveFeed(res.feedId);
        setItems(res.items);
        const feedLabel =
          res.feeds.find((f) => f.id === res.feedId)?.label || 'Curated Sessions';
        setSectionLabel(feedLabel);
        setMode('curated');
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setError(
          err instanceof Error ? err.message : 'Unable to load curated YouTube sessions'
        );
      } finally {
        setLoading(false);
      }
    },
    [onConfiguredChange]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadCurated('npr-tiny-desk', controller.signal);
    return () => controller.abort();
  }, [loadCurated]);

  const handleSubmit = useCallback(
    async (e?: React.FormEvent, overrideMode?: 'music' | 'video') => {
      e?.preventDefault();
      const trimmed = queryInput.trim();
      if (!trimmed) {
        void loadCurated(activeFeed);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        if (isLikelyYouTubeUrl(trimmed)) {
          const resolved = await resolveYouTubeUrl(trimmed);
          setItems(resolved.items);
          setSectionLabel(
            resolved.isPlaylist
              ? `Playlist (${resolved.items.length} tracks)`
              : 'Resolved YouTube Link'
          );
          setMode('music');
          onShowToast?.(
            resolved.isPlaylist
              ? `Loaded ${resolved.items.length} YouTube tracks`
              : 'Loaded YouTube track'
          );
        } else {
          const searchMode = overrideMode ?? (mode === 'video' ? 'video' : 'music');
          const res = await searchYouTubeMusic(trimmed, searchMode);
          setApiKeyConfigured(res.configured);
          onConfiguredChange?.(res.configured);
          setItems(res.items);
          setSectionLabel(
            searchMode === 'video'
              ? `Official Videos for "${trimmed}"`
              : `YouTube Music for "${trimmed}"`
          );
          setMode(searchMode);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'YouTube search failed');
      } finally {
        setLoading(false);
      }
    },
    [activeFeed, loadCurated, mode, onConfiguredChange, onShowToast, queryInput]
  );

  const handlePlayAll = useCallback(() => {
    if (items.length === 0) return;
    const tracks = items.map(youtubeItemToTrack);
    onPlayCollection(tracks, 0);
  }, [items, onPlayCollection]);

  return (
    <div className="space-y-5">
      {/* Header & Search / URL Resolver */}
      <div className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-semibold text-white">YouTube</h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  apiKeyConfigured
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-white/10 text-[#9CA3AF] border border-white/15'
                }`}
              >
                {apiKeyConfigured ? 'API Connected' : 'Curated & Links'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#9CA3AF]">
              Browse curated live sessions, search YouTube Music &amp; official videos, or paste any YouTube URL or playlist.
            </p>
          </div>

          {items.length > 0 && (
            <button
              type="button"
              onClick={handlePlayAll}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Play All ({items.length})
            </button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search YouTube Music, artists, or paste a YouTube URL / playlist…"
              className="w-full min-h-[42px] rounded-xl border border-white/12 bg-white/[0.05] pl-10 pr-9 text-sm text-white placeholder-[#9CA3AF] focus:border-white/40 focus:outline-none"
            />
            {queryInput && (
              <button
                type="button"
                aria-label="Clear YouTube search"
                onClick={() => {
                  setQueryInput('');
                  void loadCurated(activeFeed);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#9CA3AF] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMode('music');
                if (queryInput.trim()) void handleSubmit(undefined, 'music');
              }}
              className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors ${
                mode === 'music'
                  ? 'bg-white text-[#070709] font-semibold'
                  : 'border border-white/12 bg-white/[0.05] text-[#D1D5DB] hover:bg-white/[0.1]'
              }`}
            >
              <Music2 className="h-3.5 w-3.5" />
              Music
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('video');
                if (queryInput.trim()) void handleSubmit(undefined, 'video');
              }}
              className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors ${
                mode === 'video'
                  ? 'bg-white text-[#070709] font-semibold'
                  : 'border border-white/12 bg-white/[0.05] text-[#D1D5DB] hover:bg-white/[0.1]'
              }`}
            >
              <Video className="h-3.5 w-3.5" />
              Videos
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-semibold text-[#070709] hover:bg-white/90 disabled:opacity-50 transition-colors"
            >
              {isLikelyYouTubeUrl(queryInput.trim()) ? (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  Load
                </>
              ) : (
                'Search'
              )}
            </button>
          </div>
        </form>

        {/* Curated Feed Pills */}
        {feeds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {feeds.map((feed) => {
              const isSelected = mode === 'curated' && activeFeed === feed.id;
              return (
                <button
                  key={feed.id}
                  type="button"
                  onClick={() => {
                    setQueryInput('');
                    void loadCurated(feed.id);
                  }}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    isSelected
                      ? 'bg-white text-[#070709] font-semibold'
                      : 'border border-white/12 bg-white/[0.04] text-[#D1D5DB] hover:bg-white/[0.1] hover:text-white'
                  }`}
                >
                  {feed.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Results */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-white">{sectionLabel}</h3>
          <button
            type="button"
            onClick={() =>
              queryInput.trim() ? void handleSubmit() : void loadCurated(activeFeed)
            }
            className="inline-flex items-center gap-1.5 text-xs text-[#9CA3AF] hover:text-white transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="tvos-glass flex items-center justify-center gap-2.5 rounded-2xl py-12 text-sm text-[#9CA3AF]">
            <Loader2 className="h-4 w-4 animate-spin text-white" />
            Loading YouTube catalogue…
          </div>
        ) : error ? (
          <div className="tvos-glass rounded-2xl border border-red-500/25 bg-red-500/10 p-5 text-sm text-red-200">
            {error}
          </div>
        ) : items.length === 0 ? (
          <div className="tvos-glass rounded-2xl p-8 text-center text-sm text-[#9CA3AF]">
            No YouTube tracks found. Try another search or paste a YouTube URL.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {items.map((item) => {
              const track = youtubeItemToTrack(item);
              const isPlayingThis = currentTrackId === track.id;
              const isFav = isFavoriteTrack?.(track) ?? false;

              return (
                <div
                  key={item.id}
                  className={`tvos-glass group flex items-center gap-3 rounded-2xl p-3 transition-colors ${
                    isPlayingThis
                      ? 'border-white/40 bg-white/[0.1]'
                      : 'hover:border-white/25 hover:bg-white/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track)}
                    className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40"
                    aria-label={`Play ${item.title}`}
                  >
                    <img
                      src={track.coverUrl}
                      alt={item.title}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Play className="h-5 w-5 fill-white text-white" />
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track)}
                      className="block w-full text-left"
                    >
                      <p className="truncate text-sm font-semibold text-white">{item.title}</p>
                      <p className="truncate text-xs text-[#9CA3AF]">{item.artist}</p>
                    </button>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {onToggleFavoriteTrack && (
                      <button
                        type="button"
                        aria-label={isFav ? 'Remove from Favourites' : 'Save to Favourites'}
                        onClick={() => onToggleFavoriteTrack(track)}
                        className={`rounded-xl p-2 transition-colors ${
                          isFav
                            ? 'text-rose-400 hover:bg-white/10'
                            : 'text-[#9CA3AF] hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Add ${item.title} to queue`}
                      onClick={() => {
                        onAddToQueue(track);
                        onShowToast?.(`Added "${item.title}" to queue`);
                      }}
                      className="rounded-xl p-2 text-[#9CA3AF] hover:bg-white/10 hover:text-white transition-colors"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});
