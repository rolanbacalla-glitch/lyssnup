import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CarFront,
  Disc3,
  Gauge,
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
import {
  formatTechnicalSpecOnly,
  formatUnifiedTrackSignalLine,
} from '../utils/audioSpecFormatter';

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
  playbackSpeed?: number;
  onCyclePlaybackSpeed?: () => void;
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

type CarLayoutMode = 'portrait-compact' | 'portrait' | 'landscape-compact' | 'landscape-wide';

function resolveCarLayoutMode(): CarLayoutMode {
  if (typeof window === 'undefined') return 'portrait';
  const w = window.visualViewport?.width || window.innerWidth;
  const h = window.visualViewport?.height || window.innerHeight;
  const isLandscape = w > h;
  if (isLandscape) {
    return h <= 560 ? 'landscape-compact' : 'landscape-wide';
  }
  return h < 740 ? 'portrait-compact' : 'portrait';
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
  playbackSpeed = 1,
  onCyclePlaybackSpeed,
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
  const [layoutMode, setLayoutMode] = useState<CarLayoutMode>(() => resolveCarLayoutMode());

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const syncLayout = () => setLayoutMode(resolveCarLayoutMode());
    syncLayout();
    window.addEventListener('resize', syncLayout, { passive: true });
    window.addEventListener('orientationchange', syncLayout, { passive: true });
    window.visualViewport?.addEventListener('resize', syncLayout, { passive: true });
    return () => {
      window.removeEventListener('resize', syncLayout);
      window.removeEventListener('orientationchange', syncLayout);
      window.visualViewport?.removeEventListener('resize', syncLayout);
    };
  }, [isOpen]);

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
  const isSpokenWord =
    track.source === 'podcast' || track.source === 'audiobook' || Boolean(track.isSpokenWord);
  const isLandscapeCompact = layoutMode === 'landscape-compact';
  const isPortraitCompact = layoutMode === 'portrait-compact';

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

  const formattedSpeed = `${playbackSpeed.toFixed(playbackSpeed % 1 === 0 ? 1 : 2).replace(/0$/, '')}×`;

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

  const trackReadoutBlock = (
    <>
      <div
        className={`flex ${
          isLandscapeCompact
            ? 'flex-row items-center gap-4 text-left'
            : 'flex-col sm:flex-row items-center sm:items-center gap-3.5 sm:gap-7'
        }`}
      >
        <div
          className={`shrink-0 overflow-hidden border ${
            isLandscapeCompact
              ? 'h-20 w-20 rounded-2xl'
              : isPortraitCompact
                ? 'h-20 w-20 rounded-2xl'
                : 'h-28 w-28 sm:h-36 sm:w-36 rounded-3xl'
          } ${isLightTheme ? 'border-[#D1D5DB] bg-[#E5E7EB]' : 'border-white/15 bg-[#14151A]'}`}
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
                <Radio
                  className={`${
                    isLandscapeCompact || isPortraitCompact ? 'h-8 w-8' : 'h-12 w-12'
                  } ${mutedTextClass}`}
                />
              ) : (
                <Disc3
                  className={`${
                    isLandscapeCompact || isPortraitCompact ? 'h-8 w-8' : 'h-12 w-12'
                  } ${mutedTextClass}`}
                />
              )}
            </div>
          )}
        </div>

        <div
          className={`min-w-0 flex-1 space-y-1 ${
            isLandscapeCompact ? 'text-left' : 'text-center sm:text-left sm:space-y-1.5'
          }`}
        >
          <p
            className={`font-semibold uppercase tracking-wider truncate ${mutedTextClass} ${
              isLandscapeCompact || isPortraitCompact ? 'text-xs' : 'text-sm sm:text-base'
            }`}
          >
            {isRadio ? `Live Radio · ${sourceLabel}` : sourceLabel}
          </p>
          <h1
            className={`font-display font-bold tracking-tight leading-[1.1] line-clamp-2 ${
              isLandscapeCompact
                ? 'text-2xl sm:text-3xl'
                : isPortraitCompact
                  ? 'text-2xl'
                  : 'text-3xl sm:text-5xl'
            }`}
          >
            {displayTitle}
          </h1>
          <p
            className={`font-semibold truncate ${subtleTextClass} ${
              isLandscapeCompact || isPortraitCompact ? 'text-base sm:text-lg' : 'text-xl sm:text-2xl'
            }`}
          >
            {displaySubtitle}
          </p>
        </div>
      </div>

      {/* High-contrast Progress Bar or Live Broadcast Strip */}
      <div className={isLandscapeCompact || isPortraitCompact ? 'space-y-1.5' : 'space-y-2.5'}>
        {isRadio ? (
          <div className="flex items-center justify-between font-mono-tabular text-sm sm:text-base font-semibold">
            <span className="uppercase tracking-wider">
              {isPlaying ? 'On Air' : 'Paused'}
            </span>
            <span className={mutedTextClass}>
              {formatTechnicalSpecOnly(track) ||
                formatUnifiedTrackSignalLine(track) ||
                'Live Stream'}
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
              className={`flex items-center justify-between font-mono-tabular font-bold ${subtleTextClass} ${
                isLandscapeCompact || isPortraitCompact ? 'text-sm' : 'text-base sm:text-lg'
              }`}
            >
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(safeDuration)}</span>
            </div>
          </>
        )}
      </div>
    </>
  );

  const primaryHeightClass = isLandscapeCompact
    ? 'h-20 sm:h-24'
    : isPortraitCompact
      ? 'h-20'
      : 'h-24 sm:h-28';

  const secondaryMinHeightClass =
    isLandscapeCompact || isPortraitCompact ? 'min-h-[56px]' : 'min-h-[68px]';

  const controlsPadBlock = (
    <>
      {/* Primary Row: Prev / Play-Pause / Next */}
      <div className={`grid grid-cols-3 ${isLandscapeCompact ? 'gap-2.5' : 'gap-3 sm:gap-4'}`}>
        {isRadio ? (
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={muted}
            className={`flex ${primaryHeightClass} flex-col items-center justify-center gap-1 rounded-3xl border text-sm sm:text-lg font-bold transition-transform active:scale-[0.97] ${surfaceClass}`}
          >
            {muted ? <VolumeX className="h-7 w-7 sm:h-8 sm:w-8" /> : <Volume2 className="h-7 w-7 sm:h-8 sm:w-8" />}
            <span>{muted ? 'Muted' : 'Sound'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onPrev}
            disabled={!canSkipTracks}
            aria-label="Previous track"
            className={`flex ${primaryHeightClass} flex-col items-center justify-center gap-1 rounded-3xl border text-sm sm:text-lg font-bold transition-transform active:scale-[0.97] disabled:opacity-40 ${surfaceClass}`}
          >
            <SkipBack className="h-7 w-7 sm:h-8 sm:w-8 fill-current" />
            <span>Previous</span>
          </button>
        )}

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause playback' : 'Play'}
          className={`flex ${primaryHeightClass} flex-col items-center justify-center gap-1 rounded-3xl text-base sm:text-xl font-extrabold shadow-xl transition-transform active:scale-[0.97] ${primaryButtonClass}`}
        >
          {isPlaying ? (
            <>
              <Pause className="h-8 w-8 sm:h-10 sm:w-10 fill-current" />
              <span>Pause</span>
            </>
          ) : (
            <>
              <Play className="h-8 w-8 sm:h-10 sm:w-10 fill-current translate-x-[2px]" />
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
            className={`flex ${primaryHeightClass} flex-col items-center justify-center gap-1 rounded-3xl border text-sm sm:text-lg font-bold transition-transform active:scale-[0.97] disabled:opacity-40 ${surfaceClass}`}
          >
            <Shuffle className="h-7 w-7 sm:h-8 sm:w-8" />
            <span>Next Station</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onNext}
            disabled={!canSkipTracks}
            aria-label="Next track"
            className={`flex ${primaryHeightClass} flex-col items-center justify-center gap-1 rounded-3xl border text-sm sm:text-lg font-bold transition-transform active:scale-[0.97] disabled:opacity-40 ${surfaceClass}`}
          >
            <SkipForward className="h-7 w-7 sm:h-8 sm:w-8 fill-current" />
            <span>Next</span>
          </button>
        )}
      </div>

      {/* Secondary Row: Radio Save OR -15s / +30s / Mute (+ Spoken-word Speed when applicable) */}
      {isRadio ? (
        onToggleFavourite && (
          <div className="grid grid-cols-1 gap-2.5">
            <button
              type="button"
              onClick={onToggleFavourite}
              aria-label={isFavourite ? 'Remove station from favourites' : 'Save station to favourites'}
              aria-pressed={isFavourite}
              className={`flex ${secondaryMinHeightClass} items-center justify-center gap-3 rounded-2xl border text-base sm:text-lg font-bold transition-transform active:scale-[0.98] ${
                isFavourite
                  ? isLightTheme
                    ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                    : 'bg-rose-600 border-rose-500 text-white'
                  : surfaceClass
              }`}
            >
              <Heart className={`h-5 w-5 sm:h-6 sm:w-6 ${isFavourite ? 'fill-current' : ''}`} />
              <span>{isFavourite ? 'Saved Station' : 'Save Station'}</span>
            </button>
          </div>
        )
      ) : (
        <div
          className={`grid gap-2.5 ${
            isSpokenWord && onCyclePlaybackSpeed
              ? isLandscapeCompact
                ? 'grid-cols-4'
                : 'grid-cols-2 sm:grid-cols-4'
              : 'grid-cols-3 sm:grid-cols-3'
          }`}
        >
          <button
            type="button"
            onClick={() => onSkipBackward(15)}
            aria-label="Rewind 15 seconds"
            className={`flex ${secondaryMinHeightClass} items-center justify-center gap-2 rounded-2xl border font-mono-tabular text-base sm:text-lg font-bold transition-transform active:scale-[0.97] ${surfaceClass}`}
          >
            <RotateCcw className="h-5 w-5 sm:h-6 sm:w-6" />
            <span>-15s</span>
          </button>

          <button
            type="button"
            onClick={() => onSkipForward(30)}
            aria-label="Skip forward 30 seconds"
            className={`flex ${secondaryMinHeightClass} items-center justify-center gap-2 rounded-2xl border font-mono-tabular text-base sm:text-lg font-bold transition-transform active:scale-[0.97] ${surfaceClass}`}
          >
            <RotateCw className="h-5 w-5 sm:h-6 sm:w-6" />
            <span>+30s</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={muted}
            className={`flex ${secondaryMinHeightClass} items-center justify-center gap-2 rounded-2xl border text-base sm:text-lg font-bold transition-transform active:scale-[0.97] ${surfaceClass}`}
          >
            {muted ? <VolumeX className="h-5 w-5 sm:h-6 sm:w-6" /> : <Volume2 className="h-5 w-5 sm:h-6 sm:w-6" />}
            <span>{muted ? 'Muted' : 'Mute'}</span>
          </button>

          {isSpokenWord && onCyclePlaybackSpeed && (
            <button
              type="button"
              onClick={onCyclePlaybackSpeed}
              aria-label={`Playback speed ${formattedSpeed}, tap to cycle`}
              className={`flex ${secondaryMinHeightClass} items-center justify-center gap-2 rounded-2xl border font-mono-tabular text-base sm:text-lg font-bold transition-transform active:scale-[0.97] ${
                playbackSpeed !== 1 ? primaryButtonClass : surfaceClass
              }`}
            >
              <Gauge className="h-5 w-5 sm:h-6 sm:w-6" />
              <span>{formattedSpeed}</span>
            </button>
          )}
        </div>
      )}
    </>
  );

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Car Mode Driving Controls"
      data-layout-mode={layoutMode}
      className={`fixed inset-0 z-[95] flex flex-col justify-between overflow-hidden select-none ${shellClass}`}
      style={{
        paddingTop: isLandscapeCompact
          ? 'max(0.625rem, env(safe-area-inset-top, 0px))'
          : 'max(0.875rem, env(safe-area-inset-top, 0px))',
        paddingBottom: isLandscapeCompact
          ? 'max(0.75rem, env(safe-area-inset-bottom, 0px))'
          : 'max(1rem, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))',
      }}
    >
      {/* Top Bar — Glanceable status + oversized Exit button */}
      <header
        className={`mx-auto flex w-full items-center justify-between gap-3 shrink-0 ${
          isLandscapeCompact ? 'max-w-5xl' : 'max-w-4xl'
        }`}
      >
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div
            className={`flex shrink-0 items-center justify-center border ${
              isLandscapeCompact ? 'h-10 w-10 rounded-xl' : 'h-11 w-11 sm:h-12 sm:w-12 rounded-2xl'
            } ${
              isLightTheme
                ? 'bg-[#FFFFFF] border-[#D1D5DB] text-[#09090B]'
                : 'bg-[#14151A] border-white/15 text-[#FFFFFF]'
            }`}
          >
            <CarFront className={isLandscapeCompact ? 'h-5 w-5' : 'h-6 w-6'} />
          </div>
          <div className="min-w-0">
            <p
              className={`font-display font-bold tracking-tight leading-tight ${
                isLandscapeCompact ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'
              }`}
            >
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

        <div className="flex items-center gap-2 shrink-0">
          {!isRadio && onToggleFavourite && (
            <button
              type="button"
              onClick={onToggleFavourite}
              aria-label={isFavourite ? 'Remove from favourites' : 'Save to favourites'}
              aria-pressed={isFavourite}
              className={`inline-flex items-center justify-center rounded-2xl border transition-transform active:scale-[0.97] shrink-0 focus-visible:outline-none focus-visible:ring-2 ${
                isLandscapeCompact ? 'h-11 w-11' : 'h-12 w-12 sm:h-[52px] sm:w-[52px]'
              } ${
                isFavourite
                  ? isLightTheme
                    ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                    : 'bg-rose-600 border-rose-500 text-white'
                  : isLightTheme
                    ? 'bg-[#FFFFFF] border-[#9CA3AF] text-[#09090B] hover:bg-[#E5E7EB] focus-visible:ring-[#09090B]'
                    : 'bg-[#181A20] border-white/25 text-[#FFFFFF] hover:bg-[#242730] focus-visible:ring-white'
              }`}
            >
              <Heart className={isLandscapeCompact ? 'h-5 w-5' : 'h-5 w-5 sm:h-6 sm:w-6'} fill={isFavourite ? 'currentColor' : 'none'} />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Car Mode"
            className={`inline-flex items-center gap-2 rounded-2xl border font-bold transition-transform active:scale-[0.97] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 ${
              isLandscapeCompact ? 'min-h-[44px] px-4 text-sm' : 'min-h-[48px] sm:min-h-[52px] px-5 text-base'
            } ${
              isLightTheme
                ? 'bg-[#FFFFFF] border-[#9CA3AF] text-[#09090B] hover:bg-[#E5E7EB] focus-visible:ring-[#09090B]'
                : 'bg-[#181A20] border-white/25 text-[#FFFFFF] hover:bg-[#242730] focus-visible:ring-white'
            }`}
          >
            <X className={isLandscapeCompact ? 'h-4 w-4' : 'h-5 w-5'} />
            <span>Exit</span>
          </button>
        </div>
      </header>

      {isLandscapeCompact ? (
        /* Landscape Two-Column Dashboard Split: Left Info + Scrubber | Right Driving Control Pad */
        <div className="mx-auto grid w-full max-w-5xl flex-1 min-h-0 grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-center gap-5 py-2">
          <main className="flex min-w-0 flex-col justify-center gap-4 min-h-0">
            {trackReadoutBlock}
          </main>
          <footer className="flex min-w-0 flex-col justify-center gap-2.5 shrink-0">
            {controlsPadBlock}
          </footer>
        </div>
      ) : (
        /* Portrait & Spacious Tablet Stacked Layout */
        <>
          <main
            className={`mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center min-h-0 overflow-y-auto no-scrollbar ${
              isPortraitCompact ? 'gap-3.5 py-2' : 'gap-6 py-4'
            }`}
          >
            {trackReadoutBlock}
          </main>

          <footer
            className={`mx-auto w-full max-w-4xl shrink-0 ${
              isPortraitCompact ? 'space-y-2.5' : 'space-y-3.5'
            }`}
          >
            {controlsPadBlock}
          </footer>
        </>
      )}
    </div>,
    document.body
  );
};
