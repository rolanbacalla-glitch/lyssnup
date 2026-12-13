import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CarFront,
  Disc3,
  Heart,
  Pause,
  Play,
  Radio,
  Shuffle,
  SkipBack,
  SkipForward,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ProgressiveArtwork } from './ProgressiveArtwork';
import { buildCarModeFavourites, getStationPrimaryGenre } from './radio/radioShelves';
import { stationToTrack } from '../services/radioBrowserService';
import type {
  AudioSettings,
  RadioStation,
  StreamingQualityTier,
  Track,
} from '../types/media';
import {
  formatTechnicalSpecOnly,
  formatUnifiedTrackSignalLine,
} from '../utils/audioSpecFormatter';
import {
  normalizePersistedRadioStation,
  resolveStationProgressiveArtwork,
} from '../utils/stationArtwork';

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
  favoriteStations?: RadioStation[];
  preferredStreamingQuality?: StreamingQualityTier;
  onPlayStation?: (track: Track) => void;
}

type CarLayoutMode = 'portrait-compact' | 'portrait' | 'landscape-compact' | 'landscape-wide';
type CarModeSection = 'continue' | 'radio-favourites';

const FAVORITE_STATIONS_STORAGE_KEY = 'lyssnup_favorite_stations';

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

function readStoredFavouriteStations(): RadioStation[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(FAVORITE_STATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RadioStation => Boolean(item && typeof item === 'object' && item.stationuuid))
      .map((station) => normalizePersistedRadioStation(station));
  } catch {
    return [];
  }
}

export const CarModeView: React.FC<CarModeViewProps> = ({
  isOpen,
  onClose,
  track,
  theme = 'default',
  isPlaying,
  muted,
  isFavourite,
  canSkipTracks,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleMute,
  onToggleFavourite,
  onSurpriseStation,
  favoriteStations,
  preferredStreamingQuality = 'best',
  onPlayStation,
}) => {
  const [layoutMode, setLayoutMode] = useState<CarLayoutMode>(() => resolveCarLayoutMode());
  const [activeSection, setActiveSection] = useState<CarModeSection>('continue');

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

  const resolvedFavourites = useMemo(() => {
    const source =
      favoriteStations && favoriteStations.length > 0
        ? favoriteStations
        : readStoredFavouriteStations();
    return buildCarModeFavourites(source, 6);
  }, [favoriteStations, isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isLightTheme = theme === 'silver-hifi';
  const isRadio = Boolean(track.isLiveRadio || track.source === 'radio');
  const isLandscapeCompact = layoutMode === 'landscape-compact';
  const isPortraitCompact = layoutMode === 'portrait-compact';

  const displayTitle = isRadio
    ? track.liveTrackTitle || track.liveShowName || track.radioStation?.name || track.title
    : track.title;
  const displaySubtitle = isRadio
    ? track.liveTrackArtist || track.radioStation?.name || track.artist
    : track.artist;
  const sourceLabel = isRadio
    ? track.radioStation?.name || 'Live radio'
    : track.album || track.format || 'Audio';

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

  const primaryTileHeight = isLandscapeCompact
    ? 'min-h-[84px]'
    : isPortraitCompact
      ? 'min-h-[88px]'
      : 'min-h-[104px] sm:min-h-[116px]';

  const handleTapFavouriteStation = (station: RadioStation) => {
    if (onPlayStation) {
      onPlayStation(stationToTrack(station, preferredStreamingQuality));
      setActiveSection('continue');
      return;
    }
    if (onSurpriseStation) {
      onSurpriseStation();
      setActiveSection('continue');
    }
  };

  const continueTileBlock = (
    <div className="flex flex-1 flex-col justify-between gap-4 sm:gap-5 min-h-0">
      {/* Large Home-style Continue card */}
      <div
        className={`flex flex-1 flex-col justify-center gap-4 rounded-3xl border p-5 sm:p-7 ${surfaceClass}`}
      >
        <div className="flex items-center gap-4 sm:gap-6 min-w-0">
          <div
            className={`shrink-0 overflow-hidden border ${
              isLandscapeCompact || isPortraitCompact
                ? 'h-20 w-20 rounded-2xl'
                : 'h-24 w-24 sm:h-32 sm:w-32 rounded-3xl'
            } ${isLightTheme ? 'border-[#D1D5DB] bg-[#E5E7EB]' : 'border-white/15 bg-[#0C0D11]'}`}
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
                  <Radio className={`h-10 w-10 ${mutedTextClass}`} />
                ) : (
                  <Disc3 className={`h-10 w-10 ${mutedTextClass}`} />
                )}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5 text-left">
            <p
              className={`font-semibold uppercase tracking-wider truncate ${mutedTextClass} text-xs sm:text-sm`}
            >
              {isRadio
                ? `Live · ${sourceLabel}`
                : `Continue · ${sourceLabel}`}
            </p>
            <h1
              className={`font-display font-bold tracking-tight leading-[1.1] line-clamp-2 ${
                isLandscapeCompact || isPortraitCompact
                  ? 'text-2xl sm:text-3xl'
                  : 'text-3xl sm:text-4xl'
              }`}
            >
              {displayTitle}
            </h1>
            <p className={`font-semibold truncate ${subtleTextClass} text-base sm:text-xl`}>
              {displaySubtitle}
            </p>
            {isRadio && (
              <p className={`font-mono-tabular text-xs sm:text-sm font-semibold ${mutedTextClass} truncate`}>
                {isPlaying ? 'On air' : 'Paused'} ·{' '}
                {formatTechnicalSpecOnly(track) ||
                  formatUnifiedTrackSignalLine(track) ||
                  'Live stream'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Oversized Primary Driving Tiles */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4 shrink-0">
        {isRadio ? (
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={muted}
            className={`flex ${primaryTileHeight} flex-col items-center justify-center gap-1.5 rounded-3xl border text-base sm:text-lg font-bold transition-transform motion-reduce:transition-none active:scale-[0.97] ${surfaceClass}`}
          >
            {muted ? (
              <VolumeX className="h-7 w-7 sm:h-8 sm:w-8" />
            ) : (
              <Volume2 className="h-7 w-7 sm:h-8 sm:w-8" />
            )}
            <span>{muted ? 'Muted' : 'Sound'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onPrev}
            disabled={!canSkipTracks}
            aria-label="Previous track"
            className={`flex ${primaryTileHeight} flex-col items-center justify-center gap-1.5 rounded-3xl border text-base sm:text-lg font-bold transition-transform motion-reduce:transition-none active:scale-[0.97] disabled:opacity-40 ${surfaceClass}`}
          >
            <SkipBack className="h-7 w-7 sm:h-8 sm:w-8 fill-current" />
            <span>Previous</span>
          </button>
        )}

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause playback' : 'Play'}
          className={`flex ${primaryTileHeight} flex-col items-center justify-center gap-1.5 rounded-3xl text-lg sm:text-xl font-extrabold shadow-xl transition-transform motion-reduce:transition-none active:scale-[0.97] ${primaryButtonClass}`}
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
            className={`flex ${primaryTileHeight} flex-col items-center justify-center gap-1.5 rounded-3xl border text-base sm:text-lg font-bold transition-transform motion-reduce:transition-none active:scale-[0.97] disabled:opacity-40 ${surfaceClass}`}
          >
            <Shuffle className="h-7 w-7 sm:h-8 sm:w-8" />
            <span>Next station</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onNext}
            disabled={!canSkipTracks}
            aria-label="Next track"
            className={`flex ${primaryTileHeight} flex-col items-center justify-center gap-1.5 rounded-3xl border text-base sm:text-lg font-bold transition-transform motion-reduce:transition-none active:scale-[0.97] disabled:opacity-40 ${surfaceClass}`}
          >
            <SkipForward className="h-7 w-7 sm:h-8 sm:w-8 fill-current" />
            <span>Next</span>
          </button>
        )}
      </div>
    </div>
  );

  const radioFavouritesTileBlock = (
    <div className="flex flex-1 flex-col gap-3.5 min-h-0 overflow-y-auto no-scrollbar">
      {resolvedFavourites.length > 0 ? (
        <div
          className={`grid gap-3 sm:gap-4 ${
            isLandscapeCompact ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-3'
          }`}
        >
          {resolvedFavourites.map((station) => {
            const isStationActive =
              track.id === `radio-${station.stationuuid}` ||
              track.radioStation?.stationuuid === station.stationuuid;
            const artwork = resolveStationProgressiveArtwork({
              name: station.name,
              stationuuid: station.stationuuid,
              favicon: station.favicon,
              homepage: station.homepage,
              countrycode: station.countrycode,
              tags: station.tags,
            });
            return (
              <button
                key={station.stationuuid}
                type="button"
                onClick={() => handleTapFavouriteStation(station)}
                aria-label={`Play ${station.name}`}
                aria-pressed={isStationActive}
                className={`flex min-h-[108px] sm:min-h-[124px] items-center gap-3.5 rounded-3xl border p-4 text-left transition-transform motion-reduce:transition-none active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 ${
                  isStationActive
                    ? isLightTheme
                      ? 'bg-[#09090B] border-[#09090B] text-white'
                      : 'bg-rose-600/25 border-rose-400 text-white'
                    : surfaceClass
                }`}
              >
                <ProgressiveArtwork
                  src={artwork.highResUrl}
                  lowResSrc={artwork.lowResUrl}
                  fallbackSvg={artwork.fallbackSvg}
                  alt={station.name}
                  shape="rounded"
                  className="h-16 w-16 sm:h-20 sm:w-20 shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  {isStationActive && (
                    <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] font-bold uppercase tracking-wider text-rose-300">
                      <span className="h-2 w-2 rounded-full bg-rose-400" />
                      <span>On air</span>
                    </span>
                  )}
                  <p className="font-display text-base sm:text-lg font-bold leading-snug line-clamp-2">
                    {station.name}
                  </p>
                  <p
                    className={`text-xs sm:text-sm truncate ${
                      isStationActive ? 'text-white/80' : mutedTextClass
                    }`}
                  >
                    {getStationPrimaryGenre(station)}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div
          className={`flex flex-1 flex-col items-center justify-center gap-4 rounded-3xl border p-6 text-center ${surfaceClass}`}
        >
          <Radio className={`h-12 w-12 ${mutedTextClass}`} />
          <div className="space-y-1">
            <p className="font-display text-xl sm:text-2xl font-bold">
              No radio favourites yet
            </p>
            <p className={`text-sm sm:text-base ${mutedTextClass}`}>
              Save stations in Radio for one-tap driving presets.
            </p>
          </div>
          {onSurpriseStation && (
            <button
              type="button"
              onClick={() => {
                onSurpriseStation();
                setActiveSection('continue');
              }}
              className={`inline-flex min-h-[60px] items-center gap-2.5 rounded-3xl px-6 text-lg font-bold transition-transform motion-reduce:transition-none active:scale-[0.97] ${primaryButtonClass}`}
            >
              <Shuffle className="h-6 w-6" />
              <span>Play a live station</span>
            </button>
          )}
        </div>
      )}
    </div>
  );

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Car Mode"
      data-layout-mode={layoutMode}
      className={`fixed inset-0 z-[95] flex flex-col justify-between gap-4 overflow-hidden select-none ${shellClass}`}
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
      {/* Top Bar — Glanceable status, Save & oversized Exit */}
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div
            className={`flex shrink-0 items-center justify-center border ${
              isLandscapeCompact ? 'h-11 w-11 rounded-xl' : 'h-12 w-12 rounded-2xl'
            } ${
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
            <p className={`flex items-center gap-1.5 text-xs sm:text-sm font-medium ${mutedTextClass}`}>
              <Sun className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Large tiles · One level deep</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onToggleFavourite && (
            <button
              type="button"
              onClick={onToggleFavourite}
              aria-label={isFavourite ? 'Remove from favourites' : 'Save to favourites'}
              aria-pressed={isFavourite}
              className={`inline-flex h-12 w-12 sm:h-[52px] sm:w-[52px] items-center justify-center rounded-2xl border transition-transform motion-reduce:transition-none active:scale-[0.97] shrink-0 focus-visible:outline-none focus-visible:ring-2 ${
                isFavourite
                  ? isLightTheme
                    ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                    : 'bg-rose-600 border-rose-500 text-white'
                  : surfaceClass
              }`}
            >
              <Heart className="h-6 w-6" fill={isFavourite ? 'currentColor' : 'none'} />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Car Mode"
            className={`inline-flex min-h-[48px] sm:min-h-[52px] items-center gap-2 rounded-2xl border px-5 text-base font-bold transition-transform motion-reduce:transition-none active:scale-[0.97] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 ${surfaceClass}`}
          >
            <X className="h-5 w-5" />
            <span>Exit</span>
          </button>
        </div>
      </header>

      {/* Top-level 2-tile switcher: Continue | Radio favourites (max one level deep) */}
      <nav
        aria-label="Car Mode sections"
        className="mx-auto grid w-full max-w-5xl grid-cols-2 gap-3 shrink-0"
      >
        <button
          type="button"
          onClick={() => setActiveSection('continue')}
          aria-pressed={activeSection === 'continue'}
          className={`flex min-h-[56px] sm:min-h-[64px] items-center justify-center gap-2.5 rounded-2xl border text-base sm:text-lg font-bold transition-transform motion-reduce:transition-none active:scale-[0.98] ${
            activeSection === 'continue' ? primaryButtonClass : surfaceClass
          }`}
        >
          <Play className="h-5 w-5 fill-current" />
          <span>Continue</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('radio-favourites')}
          aria-pressed={activeSection === 'radio-favourites'}
          className={`flex min-h-[56px] sm:min-h-[64px] items-center justify-center gap-2.5 rounded-2xl border text-base sm:text-lg font-bold transition-transform motion-reduce:transition-none active:scale-[0.98] ${
            activeSection === 'radio-favourites' ? primaryButtonClass : surfaceClass
          }`}
        >
          <Radio className="h-5 w-5" />
          <span>
            Radio favourites
            {resolvedFavourites.length > 0 ? ` (${resolvedFavourites.length})` : ''}
          </span>
        </button>
      </nav>

      {/* Main Content Area — single level, large tiles */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col min-h-0">
        {activeSection === 'continue' ? continueTileBlock : radioFavouritesTileBlock}
      </main>
    </div>,
    document.body
  );
};
