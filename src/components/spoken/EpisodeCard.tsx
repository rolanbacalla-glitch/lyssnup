import { memo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  Heart,
  ListPlus,
  Loader2,
  Play,
  Podcast,
  RotateCcw,
} from 'lucide-react';
import type {
  PodcastEpisode,
  PodcastShowSummary,
  SpokenResumeEntry,
} from '../../services/spokenWordService';
import {
  formatDateEnGb,
  formatDurationShort,
  formatTimeLeft,
  getResumeProgress,
} from './spokenSelectors';

export interface EpisodeCardProps {
  show: PodcastShowSummary;
  episode: PodcastEpisode;
  showTitleVisible?: boolean;
  isPlayingNow: boolean;
  resumeEntry?: SpokenResumeEntry;
  isDownloaded: boolean;
  isDownloading: boolean;
  isFavorite?: boolean;
  onPlay: () => void;
  onQueue: () => void;
  onToggleDownload: () => void;
  onTogglePlayed: () => void;
  onToggleFavorite?: () => void;
  onOpenShow?: () => void;
}

const SWIPE_REVEAL_WIDTH = 192;
const SWIPE_OPEN_THRESHOLD = 48;

export const EpisodeCard = memo(function EpisodeCard({
  show,
  episode,
  showTitleVisible = true,
  isPlayingNow,
  resumeEntry,
  isDownloaded,
  isDownloading,
  isFavorite = false,
  onPlay,
  onQueue,
  onToggleDownload,
  onTogglePlayed,
  onToggleFavorite,
  onOpenShow,
}: EpisodeCardProps) {
  const [swipeOffset, setSwipeOffset] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number; startOffset: number } | null>(null);
  const isHorizontalSwipeRef = useRef<boolean | null>(null);

  const progress = getResumeProgress(resumeEntry, episode.durationSeconds);
  const artwork = episode.imageUrl || show.artworkUrl;
  const dateLabel = formatDateEnGb(episode.pubDate);
  const durationLabel = formatDurationShort(episode.durationSeconds);

  const closeSwipe = () => setSwipeOffset(0);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      startOffset: swipeOffset,
    };
    isHorizontalSwipeRef.current = null;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (!start || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (isHorizontalSwipeRef.current === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      isHorizontalSwipeRef.current = Math.abs(dx) > Math.abs(dy) * 1.2;
    }

    if (!isHorizontalSwipeRef.current) return;

    const next = Math.max(-SWIPE_REVEAL_WIDTH, Math.min(0, start.startOffset + dx));
    setSwipeOffset(next);
  };

  const handleTouchEnd = () => {
    if (!touchStartRef.current) return;
    if (isHorizontalSwipeRef.current) {
      setSwipeOffset((prev) =>
        prev < -SWIPE_OPEN_THRESHOLD ? -SWIPE_REVEAL_WIDTH : 0
      );
    }
    touchStartRef.current = null;
    isHorizontalSwipeRef.current = null;
  };

  return (
    <article
      className={`relative overflow-hidden rounded-2xl border transition-colors ${
        isPlayingNow
          ? 'border-white/30 bg-white/[0.10]'
          : 'border-white/10 bg-black/25 hover:border-white/20'
      }`}
    >
      {/* Mobile swipe-revealed quick action tray */}
      <div
        className="sm:hidden absolute inset-y-0 right-0 flex items-stretch"
        style={{ width: SWIPE_REVEAL_WIDTH }}
        aria-hidden={swipeOffset === 0}
      >
        <button
          type="button"
          tabIndex={swipeOffset === 0 ? -1 : 0}
          onClick={() => {
            onQueue();
            closeSwipe();
          }}
          aria-label={`Add ${episode.title} to queue`}
          className="flex flex-1 min-h-[44px] flex-col items-center justify-center gap-1 bg-sky-500/85 text-white text-[11px] font-semibold active:bg-sky-500"
        >
          <ListPlus className="h-4 w-4" />
          <span>Queue</span>
        </button>

        <button
          type="button"
          tabIndex={swipeOffset === 0 ? -1 : 0}
          disabled={isDownloading}
          onClick={() => {
            onToggleDownload();
            closeSwipe();
          }}
          aria-label={
            isDownloaded
              ? `Remove download for ${episode.title}`
              : `Download ${episode.title}`
          }
          className="flex flex-1 min-h-[44px] flex-col items-center justify-center gap-1 bg-indigo-500/85 text-white text-[11px] font-semibold active:bg-indigo-500 disabled:opacity-60"
        >
          {isDownloading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : isDownloaded ? (
            <Check className="h-4 w-4" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          <span>{isDownloaded ? 'Saved' : 'Save'}</span>
        </button>

        <button
          type="button"
          tabIndex={swipeOffset === 0 ? -1 : 0}
          onClick={() => {
            onTogglePlayed();
            closeSwipe();
          }}
          aria-label={
            progress.isCompleted
              ? `Mark ${episode.title} as unplayed`
              : `Mark ${episode.title} as played`
          }
          className="flex flex-1 min-h-[44px] flex-col items-center justify-center gap-1 bg-emerald-600/90 text-white text-[11px] font-semibold active:bg-emerald-600"
        >
          {progress.isCompleted ? (
            <RotateCcw className="h-4 w-4" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          <span>{progress.isCompleted ? 'Unplayed' : 'Played'}</span>
        </button>
      </div>

      {/* Foreground card surface */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform: swipeOffset !== 0 ? `translateX(${swipeOffset}px)` : undefined,
        }}
        className="relative z-10 bg-[#111217]/95 sm:bg-transparent px-3.5 py-3.5 sm:px-4 sm:py-4 transition-transform duration-150 ease-out"
      >
        <div className="flex items-start gap-3.5">
          {/* Show artwork + Play button overlay */}
          <button
            type="button"
            onClick={onPlay}
            aria-label={`Play ${episode.title}`}
            className="group relative h-14 w-14 sm:h-16 sm:w-16 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-black/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            {artwork ? (
              <img
                src={artwork}
                alt={show.title}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Podcast className="h-6 w-6 text-white/40" />
              </div>
            )}
            <span className="hidden [@media(hover:hover)_and_(pointer:fine)]:flex absolute inset-0 items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#070709] shadow-md group-hover:scale-105 transition-transform">
                <Play className="h-4 w-4 fill-current translate-x-[1px]" />
              </span>
            </span>
          </button>

          {/* Episode details */}
          <div className="min-w-0 flex-1 space-y-1.5">
            {showTitleVisible && (
              <div className="flex items-center gap-2 min-w-0">
                {onOpenShow ? (
                  <button
                    type="button"
                    onClick={onOpenShow}
                    className="text-xs font-medium text-[#D1D5DB] hover:text-white truncate text-left"
                  >
                    {show.title}
                  </button>
                ) : (
                  <p className="text-xs font-medium text-[#D1D5DB] truncate">{show.title}</p>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={onPlay}
              className="block w-full text-left focus-visible:outline-none"
            >
              <h3 className="font-display text-sm sm:text-base font-semibold text-white line-clamp-2 leading-snug">
                {episode.title}
              </h3>
            </button>

            {episode.description && (
              <p className="text-xs text-[#9CA3AF] line-clamp-2">{episode.description}</p>
            )}

            {/* Metadata row: Date · Duration · Time left / Played · Download badge */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-tabular text-[11px] text-[#9CA3AF]">
              {dateLabel && <span>{dateLabel}</span>}
              {durationLabel && (
                <span>
                  {dateLabel ? '· ' : ''}
                  {durationLabel}
                </span>
              )}
              {progress.isCompleted ? (
                <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Played
                </span>
              ) : progress.isInProgress ? (
                <span className="text-amber-200 font-semibold">
                  · {formatTimeLeft(progress.remainingSeconds)}
                </span>
              ) : null}

              {isDownloading ? (
                <span className="inline-flex items-center gap-1 text-sky-300 font-medium">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Downloading…
                </span>
              ) : isDownloaded ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                  <Download className="h-2.5 w-2.5" />
                  Downloaded
                </span>
              ) : null}
            </div>

            {/* Progress bar when in progress */}
            {progress.isInProgress && (
              <div className="pt-0.5">
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-white/10"
                  role="progressbar"
                  aria-valuenow={progress.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${progress.percent}% listened`}
                >
                  <div
                    className="h-full rounded-full bg-amber-300 transition-all"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Accessible visible action buttons (>= 44x44pt tap targets) */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5">
          <button
            type="button"
            onClick={onPlay}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>
              {progress.isInProgress
                ? `Resume · ${formatTimeLeft(progress.remainingSeconds)}`
                : progress.isCompleted
                  ? 'Play again'
                  : 'Play'}
            </span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onQueue}
              aria-label={`Add ${episode.title} to queue`}
              title="Add to queue"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#D1D5DB] hover:bg-white/10 hover:text-white transition-colors"
            >
              <ListPlus className="h-4 w-4" />
            </button>

            <button
              type="button"
              disabled={isDownloading}
              onClick={onToggleDownload}
              aria-label={
                isDownloaded
                  ? `Remove download for ${episode.title}`
                  : `Download ${episode.title} for offline listening`
              }
              aria-pressed={isDownloaded}
              title={isDownloaded ? 'Remove download' : 'Download for offline listening'}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition-colors disabled:opacity-50 ${
                isDownloaded
                  ? 'text-emerald-300 hover:bg-emerald-500/15'
                  : 'text-[#D1D5DB] hover:bg-white/10 hover:text-white'
              }`}
            >
              {isDownloading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isDownloaded ? (
                <Check className="h-4 w-4" />
              ) : (
                <Download className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onTogglePlayed}
              aria-label={
                progress.isCompleted
                  ? `Mark ${episode.title} as unplayed`
                  : `Mark ${episode.title} as played`
              }
              aria-pressed={progress.isCompleted}
              title={progress.isCompleted ? 'Mark as unplayed' : 'Mark as played'}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition-colors ${
                progress.isCompleted
                  ? 'text-emerald-300 hover:bg-emerald-500/15'
                  : 'text-[#D1D5DB] hover:bg-white/10 hover:text-white'
              }`}
            >
              {progress.isCompleted ? (
                <RotateCcw className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
            </button>

            {onToggleFavorite && (
              <button
                type="button"
                onClick={onToggleFavorite}
                aria-label={
                  isFavorite
                    ? `Remove ${episode.title} from favourites`
                    : `Save ${episode.title} to favourites`
                }
                aria-pressed={isFavorite}
                title={isFavorite ? 'Remove from favourites' : 'Save to favourites'}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition-colors ${
                  isFavorite
                    ? 'text-rose-400 hover:bg-rose-500/15'
                    : 'text-[#D1D5DB] hover:bg-white/10 hover:text-white'
                }`}
              >
                <Heart className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
});
