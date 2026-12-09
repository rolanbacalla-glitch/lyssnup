import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'framer-motion';
import {
  ChevronDown,
  Disc3,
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
  Speaker,
} from 'lucide-react';
import type { GoogleCastStatus } from '../services/googleCastService';
import type { AudioSettings, ColorPalette, OutputDevice, OutputProtocolType, Track } from '../types/media';
import { generateStationBrandArtwork } from '../utils/stationArtwork';
import { AmbientMeshBackground } from './AmbientMeshBackground';
import { RoonOutputSelectorPopover } from './RoonOutputSelectorPopover';
import { TrackProgressScrubber } from './TrackProgressScrubber';
import { VolumeKnobPopover } from './VolumeKnobPopover';

interface MobileNowPlayingViewProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track;
  palette?: ColorPalette;
  luminance?: number;
  theme?: AudioSettings['theme'];
  isPlaying: boolean;
  currentTime?: number;
  duration: number;
  volume?: number;
  muted?: boolean;
  shuffle?: boolean;
  repeat?: 'off' | 'all' | 'one';
  isFavourite?: boolean;
  outputDevices?: OutputDevice[];
  activeOutputId?: string;
  isScanningOutputs?: boolean;
  castStatus?: GoogleCastStatus;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek?: (seconds: number) => void;
  onVolumeChange?: (volume: number) => void;
  onToggleMute?: () => void;
  onToggleShuffle?: () => void;
  onCycleRepeat?: () => void;
  onToggleFavourite?: () => void;
  onOpenLyrics?: () => void;
  onOpenQueue?: () => void;
  onOpenOutput?: () => void;
  onOpenMore?: () => void;
  onTriggerGoogleCast?: () => void;
  onDisconnectGoogleCast?: () => void;
  onSelectOutput?: (id: string) => void;
  onScanOutputs?: (requestBrowserPrompt?: boolean) => void;
  onRefreshSpotifyDevices?: () => Promise<void> | void;
  onAddCustomOutput?: (params: {
    name: string;
    protocol: OutputProtocolType;
    ipAddress: string;
    port?: number;
    maxResolution?: string;
  }) => void;
  onRemoveCustomOutput?: (id: string) => void;
}

export const MobileNowPlayingView: React.FC<MobileNowPlayingViewProps> = ({
  isOpen,
  onClose,
  track,
  palette,
  luminance,
  theme = 'default',
  isPlaying,
  currentTime,
  duration,
  volume = 0.8,
  muted = false,
  shuffle = false,
  repeat = 'off',
  isFavourite = false,
  outputDevices = [],
  activeOutputId = 'browser-webaudio',
  isScanningOutputs = false,
  castStatus,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavourite,
  onOpenLyrics,
  onOpenQueue,
  onOpenOutput,
  onOpenMore,
  onTriggerGoogleCast,
  onDisconnectGoogleCast,
  onSelectOutput,
  onScanOutputs,
  onRefreshSpotifyDevices,
  onAddCustomOutput,
  onRemoveCustomOutput,
}) => {
  const [showOutputMenu, setShowOutputMenu] = useState(false);
  const outputButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setShowOutputMenu(false);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showOutputMenu) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, showOutputMenu]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    let locked = false;
    let prevHtmlOverflow = '';
    let prevBodyOverflow = '';

    const applyLock = (shouldLock: boolean) => {
      if (shouldLock && !locked) {
        prevHtmlOverflow = document.documentElement.style.overflow;
        prevBodyOverflow = document.body.style.overflow;
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        locked = true;
      } else if (!shouldLock && locked) {
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
        locked = false;
      }
    };

    applyLock(mq.matches);
    const handleMediaChange = (e: MediaQueryListEvent) => applyLock(e.matches);
    mq.addEventListener('change', handleMediaChange);
    return () => {
      mq.removeEventListener('change', handleMediaChange);
      applyLock(false);
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isRadioStation = Boolean(track.isLiveRadio || track.source === 'radio');
  const title = isRadioStation
    ? track.liveTrackTitle || track.liveShowName || track.radioStation?.name || track.title
    : track.title;
  const subtitle = isRadioStation
    ? track.liveTrackArtist || track.radioStation?.name || track.artist
    : track.artist;

  const safeDuration = duration > 0 ? duration : 0;

  const isExternalOutputActive =
    showOutputMenu ||
    Boolean(castStatus?.isConnected) ||
    (activeOutputId !== 'browser-webaudio' && activeOutputId !== 'google-cast-active-session');

  const handleOpenSpeakerOutput = () => {
    if (onSelectOutput) {
      setShowOutputMenu((prev) => !prev);
      return;
    }
    onOpenOutput?.();
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
      className="verlune-mobile-np-shell fixed inset-0 h-dvh w-full z-[45] flex flex-col justify-between overflow-hidden overscroll-none sm:hidden"
      style={{
        paddingTop: 'calc(0.75rem + env(safe-area-inset-top, 0px))',
        paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
      }}
    >
      {/* Unified theme-aware ambient fluid mesh backdrop (WebGL + 2D fallback) */}
      <AmbientMeshBackground
        variant="mobile-sheet"
        coverUrl={track.coverUrl}
        palette={palette ?? track.palette}
        luminance={luminance}
        theme={theme}
        isPlaying={isPlaying}
      />
      <div
        aria-hidden="true"
        className="verlune-mobile-np-scrim pointer-events-none absolute inset-0"
      />

      {/* Top Handle & Dismiss */}
      <div className="relative z-10 flex items-center justify-between px-5 shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Now Playing"
          data-tap-feedback="true"
          className="verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full text-[#D1D5DB] hover:text-white active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        >
          <ChevronDown className="h-6 w-6" />
        </button>
        <div aria-hidden="true" className="verlune-mobile-np-handle h-1 w-10 rounded-full" />
        <div className="h-11 w-11" />
      </div>

      {/* Centred 1:1 Artwork */}
      <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center px-7 py-3">
        <div className="verlune-mobile-np-artwork aspect-square w-[min(100%,320px,38dvh)] overflow-hidden rounded-2xl">
          {track.coverUrl ? (
            <img
              src={track.coverUrl}
              alt={title}
              onError={(e) => {
                if (
                  !isRadioStation ||
                  e.currentTarget.dataset.fallbackFor === track.coverUrl
                ) {
                  return;
                }
                e.currentTarget.dataset.fallbackFor = track.coverUrl;
                e.currentTarget.src = generateStationBrandArtwork(
                  track.radioStation?.name || track.title,
                  track.radioStation?.countrycode || track.countryCode,
                  track.radioStation?.tags
                );
              }}
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div
              className="flex h-full w-full items-center justify-center"
              style={{
                background: `linear-gradient(135deg, ${track.palette?.primary ?? '#6366f1'}, ${track.palette?.secondary ?? '#a855f7'})`,
              }}
            >
              <Disc3 className="h-16 w-16" style={{ color: 'rgba(255, 255, 255, 0.55)' }} />
            </div>
          )}
        </div>
      </div>

      {/* Metadata, Scrubber, Transport & Quiet Bottom Utility Row */}
      <div className="relative z-10 shrink-0 space-y-5 px-6">
        {/* 2-Line Title/Artist + Heart */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold tracking-tight text-white">
              {title}
            </h2>
            <p className="truncate text-sm font-medium text-[#D1D5DB]">{subtitle}</p>
          </div>
          {onToggleFavourite && (
            <button
              type="button"
              onClick={onToggleFavourite}
              aria-label={isFavourite ? 'Remove from favourites' : 'Add to favourites'}
              aria-pressed={isFavourite}
              data-tap-feedback="true"
              className={`verlune-dock-plain-icon inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                isFavourite
                  ? 'verlune-plain-heart-active text-rose-400'
                  : 'text-[#D1D5DB] hover:text-white'
              }`}
            >
              <Heart className={`h-5 w-5 ${isFavourite ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>

        {/* Theme-Native Scrubber or Unboxed Radio Station Line */}
        {isRadioStation ? (
          track.radioStation?.name ? (
            <div className="flex items-center justify-between gap-3 text-xs font-medium text-[#D1D5DB]">
              <span className="truncate">{track.radioStation.name}</span>
              {track.format && (
                <span className="font-mono-tabular text-[11px] text-[#9CA3AF] shrink-0">
                  {track.format}
                  {track.bitrateKbps ? ` · ${track.bitrateKbps} kbps` : ''}
                </span>
              )}
            </div>
          ) : null
        ) : (
          <TrackProgressScrubber
            duration={safeDuration}
            fallbackDuration={track.duration}
            externalTime={currentTime}
            onSeek={onSeek ?? (() => {})}
            variant="hero"
          />
        )}

        {/* 5-Button Thumb-Zone Transport */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            disabled={isRadioStation}
            aria-disabled={isRadioStation}
            aria-pressed={!isRadioStation && shuffle}
            onClick={() => {
              if (!isRadioStation) onToggleShuffle?.();
            }}
            aria-label="Toggle shuffle"
            data-tap-feedback={isRadioStation ? undefined : 'true'}
            className={`verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isRadioStation
                ? 'verlune-dock-plain-icon-disabled text-white/30 cursor-not-allowed'
                : shuffle
                  ? 'verlune-dock-plain-icon-active text-white active:scale-95'
                  : 'text-[#9CA3AF] hover:text-white active:scale-95'
            }`}
          >
            <Shuffle className="h-5 w-5" />
          </button>

          <button
            type="button"
            disabled={isRadioStation}
            aria-disabled={isRadioStation}
            onClick={() => {
              if (!isRadioStation) onPrev();
            }}
            aria-label="Previous track"
            data-tap-feedback={isRadioStation ? undefined : 'true'}
            className={`verlune-dock-plain-icon inline-flex h-12 w-12 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isRadioStation
                ? 'verlune-dock-plain-icon-disabled text-white/30 cursor-not-allowed'
                : 'text-[#E5E7EB] hover:text-white active:scale-95'
            }`}
          >
            <SkipBack
              className={`h-6 w-6 ${
                isRadioStation ? 'fill-none stroke-current stroke-[1.65]' : 'fill-current'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            data-playing={isPlaying ? 'true' : 'false'}
            aria-label={isPlaying ? (isRadioStation ? 'Stop radio stream' : 'Pause') : 'Play'}
            className="verlune-mobile-np-play inline-flex h-16 w-16 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg transition-[transform,box-shadow] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            {isPlaying ? (
              <Pause className="h-7 w-7 fill-current" />
            ) : (
              <Play className="h-7 w-7 translate-x-0.5 fill-current" />
            )}
          </button>

          <button
            type="button"
            disabled={isRadioStation}
            aria-disabled={isRadioStation}
            onClick={() => {
              if (!isRadioStation) onNext();
            }}
            aria-label="Next track"
            data-tap-feedback={isRadioStation ? undefined : 'true'}
            className={`verlune-dock-plain-icon inline-flex h-12 w-12 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isRadioStation
                ? 'verlune-dock-plain-icon-disabled text-white/30 cursor-not-allowed'
                : 'text-[#E5E7EB] hover:text-white active:scale-95'
            }`}
          >
            <SkipForward
              className={`h-6 w-6 ${
                isRadioStation ? 'fill-none stroke-current stroke-[1.65]' : 'fill-current'
              }`}
            />
          </button>

          <button
            type="button"
            disabled={isRadioStation}
            aria-disabled={isRadioStation}
            aria-pressed={!isRadioStation && repeat !== 'off'}
            onClick={() => {
              if (!isRadioStation) onCycleRepeat?.();
            }}
            aria-label={`Repeat: ${repeat}`}
            data-tap-feedback={isRadioStation ? undefined : 'true'}
            className={`verlune-dock-plain-icon relative inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isRadioStation
                ? 'verlune-dock-plain-icon-disabled text-white/30 cursor-not-allowed'
                : repeat !== 'off'
                  ? 'verlune-dock-plain-icon-active text-white active:scale-95'
                  : 'text-[#9CA3AF] hover:text-white active:scale-95'
            }`}
          >
            <Repeat className="h-5 w-5" />
            {!isRadioStation && repeat === 'one' && (
              <span className="absolute bottom-2 text-[9px] font-bold">1</span>
            )}
          </button>
        </div>

        {/* Quiet Bottom Utility Row: Volume + Speaker (+ Queue/Lyrics only when supported) */}
        <div className="mx-auto flex max-w-xs items-center justify-around pt-1">
          {onVolumeChange && onToggleMute && (
            <VolumeKnobPopover
              volume={volume}
              muted={muted}
              onVolumeChange={onVolumeChange}
              onToggleMute={onToggleMute}
              align="center"
              variant="plain"
              buttonClassName="min-h-11 min-w-11 justify-center px-2.5 text-xs"
            />
          )}

          {(onSelectOutput || onOpenOutput) && (
            <button
              ref={outputButtonRef}
              type="button"
              onClick={handleOpenSpeakerOutput}
              aria-label="Audio output zones and DAC routing"
              aria-expanded={showOutputMenu}
              data-tap-feedback="true"
              className={`verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                isExternalOutputActive
                  ? 'verlune-dock-plain-icon-active text-white'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <Speaker className="h-5 w-5" />
            </button>
          )}

          {!isRadioStation && onOpenQueue && (
            <button
              type="button"
              onClick={onOpenQueue}
              aria-label="Queue"
              data-tap-feedback="true"
              className="verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <ListMusic className="h-5 w-5" />
            </button>
          )}

          {onOpenLyrics && (
            <button
              type="button"
              onClick={onOpenLyrics}
              aria-label="Lyrics"
              data-tap-feedback="true"
              className="verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <MessageSquareQuote className="h-5 w-5" />
            </button>
          )}

          {onOpenMore && (
            <button
              type="button"
              onClick={onOpenMore}
              aria-label="More options"
              data-tap-feedback="true"
              className="verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      <AnimatePresence>
        {showOutputMenu && onSelectOutput && (
          <RoonOutputSelectorPopover
            outputDevices={outputDevices}
            activeOutputId={activeOutputId}
            currentTrack={track}
            isScanning={isScanningOutputs}
            castStatus={castStatus}
            onTriggerGoogleCast={onTriggerGoogleCast}
            onDisconnectGoogleCast={onDisconnectGoogleCast}
            onSelectOutput={onSelectOutput}
            onScanDevices={onScanOutputs}
            onRefreshSpotifyDevices={onRefreshSpotifyDevices}
            onAddCustomEndpoint={onAddCustomOutput}
            onRemoveCustomEndpoint={onRemoveCustomOutput}
            onClose={() => setShowOutputMenu(false)}
            anchorRef={outputButtonRef}
            preferredPlacement="auto"
          />
        )}
      </AnimatePresence>
    </div>,
    document.body
  );
};
