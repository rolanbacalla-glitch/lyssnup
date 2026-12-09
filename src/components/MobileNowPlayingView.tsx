import React, { useEffect } from 'react';
import {
  Cast,
  ChevronDown,
  Heart,
  ListMusic,
  MessageSquareQuote,
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { Track } from '../types/media';

interface MobileNowPlayingViewProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  shuffle?: boolean;
  repeat?: 'off' | 'all' | 'one';
  isFavourite?: boolean;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek?: (seconds: number) => void;
  onToggleShuffle?: () => void;
  onCycleRepeat?: () => void;
  onToggleFavourite?: () => void;
  onOpenLyrics?: () => void;
  onOpenQueue?: () => void;
  onOpenOutput?: () => void;
  onOpenMore?: () => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const MobileNowPlayingView: React.FC<MobileNowPlayingViewProps> = ({
  isOpen,
  onClose,
  track,
  isPlaying,
  currentTime,
  duration,
  shuffle = false,
  repeat = 'off',
  isFavourite = false,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavourite,
  onOpenLyrics,
  onOpenQueue,
  onOpenOutput,
  onOpenMore,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isRadioStation = Boolean(track.isLiveRadio || track.source === 'radio');
  const title = isRadioStation
    ? track.liveTrackTitle || track.liveShowName || track.radioStation?.name || track.title
    : track.title;
  const subtitle = isRadioStation
    ? track.liveTrackArtist || track.radioStation?.name || track.artist
    : track.artist;

  const safeDuration = duration > 0 ? duration : 0;
  const remaining = Math.max(0, safeDuration - currentTime);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-[#0c0e14] text-white sm:hidden"
      style={{
        paddingTop: 'calc(0.75rem + env(safe-area-inset-top, 0px))',
        paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
      }}
    >
      {/* Ambient adaptive backdrop */}
      {track.coverUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 scale-125 opacity-35 blur-3xl"
          style={{
            backgroundImage: `url(${track.coverUrl})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/30 via-black/45 to-black/80"
      />

      {/* Top Handle & Dismiss */}
      <div className="relative z-10 flex items-center justify-between px-5">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Now Playing"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-white/80 hover:bg-white/10 active:scale-95"
        >
          <ChevronDown className="h-6 w-6" />
        </button>
        <div className="h-1 w-10 rounded-full bg-white/25" />
        <div className="h-11 w-11" />
      </div>

      {/* Centred 1:1 Artwork */}
      <div className="relative z-10 flex flex-1 items-center justify-center px-7 py-4">
        <div className="aspect-square w-full max-w-[320px] overflow-hidden rounded-2xl border border-white/10 bg-white/5 shadow-2xl">
          {track.coverUrl ? (
            <img
              src={track.coverUrl}
              alt={title}
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/30">
              No Artwork
            </div>
          )}
        </div>
      </div>

      {/* Metadata, Scrubber, Transport & Quiet Bottom Bar */}
      <div className="relative z-10 space-y-5 px-6">
        {/* 2-Line Title/Artist + Heart */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold tracking-tight text-white">
              {title}
            </h2>
            <p className="truncate text-sm text-white/65">{subtitle}</p>
          </div>
          {onToggleFavourite && (
            <button
              type="button"
              onClick={onToggleFavourite}
              aria-label={isFavourite ? 'Remove from favourites' : 'Add to favourites'}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/10 active:scale-95"
            >
              <Heart
                className={`h-5 w-5 ${isFavourite ? 'fill-rose-400 text-rose-400' : ''}`}
              />
            </button>
          )}
        </div>

        {/* Scrubber */}
        {isRadioStation ? (
          track.radioStation?.name ? (
            <div className="flex items-center justify-between gap-3 text-xs font-medium text-white/60">
              <span className="truncate">{track.radioStation.name}</span>
              {track.format && (
                <span className="font-mono-tabular text-[11px] text-white/45 shrink-0">
                  {track.format}
                  {track.bitrateKbps ? ` · ${track.bitrateKbps} kbps` : ''}
                </span>
              )}
            </div>
          ) : null
        ) : (
          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={safeDuration || 1}
              step={1}
              value={Math.min(currentTime, safeDuration || 1)}
              onChange={(e) => onSeek?.(parseFloat(e.target.value))}
              aria-label="Seek track position"
              className="w-full accent-white"
            />
            <div className="flex justify-between font-mono-tabular text-[11px] text-white/55">
              <span>{formatTime(currentTime)}</span>
              <span>-{formatTime(remaining)}</span>
            </div>
          </div>
        )}

        {/* 5-Button Thumb-Zone Transport */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label="Toggle shuffle"
            className={`inline-flex h-11 w-11 items-center justify-center rounded-full active:scale-95 ${
              shuffle ? 'text-white' : 'text-white/50'
            }`}
          >
            <Shuffle className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous track"
            className="inline-flex h-12 w-12 items-center justify-center rounded-full text-white hover:bg-white/10 active:scale-95"
          >
            <SkipBack className="h-6 w-6 fill-current" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-white text-black shadow-lg active:scale-95"
          >
            {isPlaying ? (
              <Pause className="h-7 w-7 fill-current" />
            ) : (
              <Play className="h-7 w-7 translate-x-0.5 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className="inline-flex h-12 w-12 items-center justify-center rounded-full text-white hover:bg-white/10 active:scale-95"
          >
            <SkipForward className="h-6 w-6 fill-current" />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label={`Repeat: ${repeat}`}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-full active:scale-95 ${
              repeat !== 'off' ? 'text-white' : 'text-white/50'
            }`}
          >
            <Repeat className="h-5 w-5" />
          </button>
        </div>

        {/* Quiet 4-Icon Bottom Bar */}
        <div className="flex items-center justify-around pt-1 text-white/60">
          <button
            type="button"
            onClick={onOpenLyrics}
            aria-label="Lyrics"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10 hover:text-white"
          >
            <MessageSquareQuote className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onOpenOutput}
            aria-label="Output device"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10 hover:text-white"
          >
            <Cast className="h-5 w-5" />
          </button>
          {!isRadioStation && (
            <button
              type="button"
              onClick={onOpenQueue}
              aria-label="Queue"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10 hover:text-white"
            >
              <ListMusic className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenMore}
            aria-label="More options"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10 hover:text-white"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
