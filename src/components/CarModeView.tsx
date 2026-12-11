import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  CarFront,
  Disc3,
  Heart,
  Pause,
  Play,
  Radio,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { usePlaybackTime } from '../services/playbackTimeStore';
import type { AudioSettings, Track } from '../types/media';
import { formatTime } from '../utils/lrcParser';

export interface CarModeViewProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track;
  theme?: AudioSettings['theme'];
  isPlaying: boolean;
  duration: number;
  muted: boolean;
  isFavourite: boolean;
  canSkipTracks: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSkipBackward: (seconds?: number) => void;
  onSkipForward: (seconds?: number) => void;
  onSeek: (seconds: number) => void;
  onToggleMute: () => void;
  onToggleFavourite?: () => void;
  onSurpriseStation?: () => void;
}

export const CarModeView: React.FC<CarModeViewProps> = ({
  isOpen,
  onClose,
  track,
  theme = 'default',
  isPlaying,
  duration,
  muted,
  isFavourite,
  canSkipTracks,
  onTogglePlay,
  onPrev,
  onNext,
  onSkipBackward,
  onSkipForward,
  onSeek,
  onToggleMute,
  onToggleFavourite,
  onSurpriseStation,
}) => {
  const currentTime = usePlaybackTime();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isLightTheme = theme === 'silver-hifi';
  const isRadio = Boolean(track.isLiveRadio || track.source === 'radio');

  const displayTitle = isRadio
    ? track.liveTrackTitle || track.liveShowName || track.radioStation?.name || track.title
    : track.title;
  const displaySubtitle = isRadio
    ? track.liveTrackArtist || track.radioStation?.name || track.artist
    : track.artist;
  const sourceLabel = isRadio
    ? track.radioStation?.name || 'Live Radio'
    : track.album || track.format || 'Audio';

  const safeDuration = !isRadio && duration > 0 ? duration : 0;
  const progressRatio =
    safeDuration > 0 ? Math.max(0, Math.min(1, currentTime / safeDuration)) : 0;

  const shellClass = isLightTheme
    ? 'bg-[#F3F4F6] text-[#09090B]'
    : 'bg-[#050507] text-[#FFFFFF]';
  const surfaceClass = isLightTheme
    ? 'bg-[#FFFFFF] border-[#D1D5DB] text-[#09090B] hover:bg-[#E5E7EB]'
    : 'bg-[#14151A] border-white/15 text-[#FFFFFF] hover:bg-[#1E2028]';
  const subtleTextClass = isLightTheme ? 'text-[#374151]' : 'text-[#D1D5DB]';
  const mutedTextClass = isLightTheme ? 'text-[#4B5563]' : 'text-[#9CA3AF]';
  const primaryButtonClass = isLightTheme
    ? 'bg-[#09090B] text-[#FFFFFF] hover:bg-[#1F2937]'
    : 'bg-[#FFFFFF] text-[#050507] hover:bg-[#E5E7EB]';
  const trackRailBg = isLightTheme ? 'bg-[#D1D5DB]' : 'bg-white/20';
  const trackRailFill = isLightTheme ? 'bg-[#09090B]' : 'bg-[#FFFFFF]';

  const handleProgressBarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isRadio || safeDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(ratio * safeDuration);
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Car Mode Driving Controls"
      className={`fixed inset-0 z-[95] flex flex-col justify-between overflow-hidden select-none ${shellClass}`}
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))',
      }}
    >
      {/* Top Bar — Glanceable status + oversized Exit button */}
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border ${
              isLightTheme
                ? 'bg-[#FFFFFF] border-[#D1D5DB] text-[#09090B]'
                : 'bg-[#14151A] border-white/15 text-[#FFFFFF]'
            }`}
          >
            <CarFront className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-lg sm:text-xl font-bold tracking-tight leading-tight">
              Car Mode
            </p>
            <p
              className={`flex items-center gap-1.5 text-xs sm:text-sm font-medium ${mutedTextClass}`}
            >
              <Sun className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Screen awake · Steering controls ready</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Exit Car Mode"
          className={`inline-flex min-h-[52px] items-center gap-2 rounded-2xl border px-5 text-base font-bold transition-transform active:scale-[0.97] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 ${
            isLightTheme
              ? 'bg-[#FFFFFF] border-[#9CA3AF] text-[#09090B] hover:bg-[#E5E7EB] focus-visible:ring-[#09090B]'
              : 'bg-[#181A20] border-white/25 text-[#FFFFFF] hover:bg-[#242730] focus-visible:ring-white'
          }`}
        >
          <X className="h-5 w-5" />
          <span>Exit</span>
        </button>
      </header>

      {/* Center Stage — High-contrast glanceable track / station readout */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center gap-6 py-4 min-h-0">
        <div className="flex flex-col sm:flex-row items-center sm:items-center gap-5 sm:gap-7">
          <div
            className={`h-28 w-28 sm:h-36 sm:w-36 shrink-0 overflow-hidden rounded-3xl border ${
              isLightTheme ? 'border-[#D1D5DB] bg-[#E5E7EB]' : 'border-white/15 bg-[#14151A]'
            }`}
          >
            {track.coverUrl ? (
              <img
                src={track.coverUrl}
                alt={displayTitle}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                {isRadio ? (
                  <Radio className={`h-12 w-12 ${mutedTextClass}`} />
                ) : (
                  <Disc3 className={`h-12 w-12 ${mutedTextClass}`} />
                )}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 text-center sm:text-left space-y-1.5">
            <p className={`text-sm sm:text-base font-semibold uppercase tracking-wider truncate ${mutedTextClass}`}>
              {isRadio ? `Live Radio · ${sourceLabel}` : sourceLabel}
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-[1.1] line-clamp-2">
              {displayTitle}
            </h1>
            <p className={`text-xl sm:text-2xl font-semibold truncate ${subtleTextClass}`}>
              {displaySubtitle}
            </p>
          </div>
        </div>

        {/* High-contrast Progress Bar or Live Broadcast Strip */}
        <div className="space-y-2.5">
          {isRadio ? (
            <div className="flex items-center justify-between font-mono-tabular text-sm sm:text-base font-semibold">
              <span className="uppercase tracking-wider">
                {isPlaying ? 'On Air' : 'Paused'}
              </span>
              <span className={mutedTextClass}>
                {track.qualityBadge || 'Live Stream'}
              </span>
            </div>
          ) : (
            <>
              <div
                role="slider"
                aria-label="Track progress"
                aria-valuemin={0}
                aria-valuemax={Math.round(safeDuration)}
                aria-valuenow={Math.round(currentTime)}
                tabIndex={0}
                onClick={handleProgressBarClick}
                className={`h-4 w-full cursor-pointer overflow-hidden rounded-full ${trackRailBg}`}
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-150 ${trackRailFill}`}
                  style={{ width: `${progressRatio * 100}%` }}
                />
              </div>
              <div
                className={`flex items-center justify-between font-mono-tabular text-base sm:text-lg font-bold ${subtleTextClass}`}
              >
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(safeDuration)}</span>
              </div>
            </>
          )}
        </div>
      </main>

      {/* Bottom Natural Thumb / Dashboard Zone — Oversized High-Contrast Controls */}
      <footer className="mx-auto w-full max-w-4xl space-y-3.5 shrink-0">
        {/* Primary Row: Prev / Play-Pause / Next */}
        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          {isRadio ? (
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              aria-pressed={muted}
              className={`flex h-24 sm:h-28 flex-col items-center justify-center gap-1.5 rounded-3xl border text-base sm:text-lg font-bold transition-transform active:scale-[0.97] ${surfaceClass}`}
            >
              {muted ? <VolumeX className="h-8 w-8" /> : <Volume2 className="h-8 w-8" />}
              <span>{muted ? 'Muted' : 'Sound'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onPrev}
              disabled={!canSkipTracks}
              aria-label="Previous track"
              className={`flex h-24 sm:h-28 flex-col items-center justify-center gap-1.5 rounded-3xl border text-base sm:text-lg font-bold transition-transform active:scale-[0.97] disabled:opacity-40 ${surfaceClass}`}
            >
              <SkipBack className="h-8 w-8 fill-current" />
              <span>Previous</span>
            </button>
          )}

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause playback' : 'Play'}
            className={`flex h-24 sm:h-28 flex-col items-center justify-center gap-1.5 rounded-3xl text-lg sm:text-xl font-extrabold shadow-xl transition-transform active:scale-[0.97] ${primaryButtonClass}`}
          >
            {isPlaying ? (
              <>
                <Pause className="h-10 w-10 fill-current" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-10 w-10 fill-current translate-x-[2px]" />
                <span>Play</span>
              </>
            )}
          </button>

          {isRadio ? (
            <button
              type="button"
              onClick={onSurpriseStation}
              disabled={!onSurpriseStation}
              aria-label="Next radio station"
              className={`flex h-24 sm:h-28 flex-col items-center justify-center gap-1.5 rounded-3xl border text-base sm:text-lg font-bold transition-transform active:scale-[0.97] disabled:opacity-40 ${surfaceClass}`}
            >
              <Shuffle className="h-8 w-8" />
              <span>Next Station</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onNext}
              disabled={!canSkipTracks}
              aria-label="Next track"
              className={`flex h-24 sm:h-28 flex-col items-center justify-center gap-1.5 rounded-3xl border text-base sm:text-lg font-bold transition-transform active:scale-[0.97] disabled:opacity-40 ${surfaceClass}`}
            >
              <SkipForward className="h-8 w-8 fill-current" />
              <span>Next</span>
            </button>
          )}
        </div>

        {/* Secondary Row: -15s / +30s / Mute / Favourite */}
        {isRadio ? (
          <div className="grid grid-cols-1 gap-3">
            {onToggleFavourite && (
              <button
                type="button"
                onClick={onToggleFavourite}
                aria-label={isFavourite ? 'Remove station from favourites' : 'Save station to favourites'}
                aria-pressed={isFavourite}
                className={`flex min-h-[64px] items-center justify-center gap-3 rounded-2xl border text-base sm:text-lg font-bold transition-transform active:scale-[0.98] ${
                  isFavourite
                    ? isLightTheme
                      ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                      : 'bg-rose-600 border-rose-500 text-white'
                    : surfaceClass
                }`}
              >
                <Heart className={`h-6 w-6 ${isFavourite ? 'fill-current' : ''}`} />
                <span>{isFavourite ? 'Saved Station' : 'Save Station'}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => onSkipBackward(15)}
              aria-label="Rewind 15 seconds"
              className={`flex min-h-[68px] items-center justify-center gap-2.5 rounded-2xl border font-mono-tabular text-lg font-bold transition-transform active:scale-[0.97] ${surfaceClass}`}
            >
              <RotateCcw className="h-6 w-6" />
              <span>-15s</span>
            </button>

            <button
              type="button"
              onClick={() => onSkipForward(30)}
              aria-label="Skip forward 30 seconds"
              className={`flex min-h-[68px] items-center justify-center gap-2.5 rounded-2xl border font-mono-tabular text-lg font-bold transition-transform active:scale-[0.97] ${surfaceClass}`}
            >
              <RotateCw className="h-6 w-6" />
              <span>+30s</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              aria-pressed={muted}
              className={`flex min-h-[68px] items-center justify-center gap-2.5 rounded-2xl border text-base sm:text-lg font-bold transition-transform active:scale-[0.97] ${surfaceClass}`}
            >
              {muted ? <VolumeX className="h-6 w-6" /> : <Volume2 className="h-6 w-6" />}
              <span>{muted ? 'Muted' : 'Mute'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleFavourite}
              disabled={!onToggleFavourite}
              aria-label={isFavourite ? 'Remove from favourites' : 'Save to favourites'}
              aria-pressed={isFavourite}
              className={`flex min-h-[68px] items-center justify-center gap-2.5 rounded-2xl border text-base sm:text-lg font-bold transition-transform active:scale-[0.97] disabled:opacity-40 ${
                isFavourite
                  ? isLightTheme
                    ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                    : 'bg-rose-600 border-rose-500 text-white'
                  : surfaceClass
              }`}
            >
              <Heart className={`h-6 w-6 ${isFavourite ? 'fill-current' : ''}`} />
              <span>{isFavourite ? 'Saved' : 'Save'}</span>
            </button>
          </div>
        )}
      </footer>
    </div>,
    document.body
  );
};
