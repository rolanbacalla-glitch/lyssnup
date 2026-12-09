import { memo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { VolumeKnobPopover } from './VolumeKnobPopover';
import {
  Cast,
  Check,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Speaker,
} from 'lucide-react';
import type { GoogleCastStatus } from '../services/googleCastService';
import { usePlaybackTime } from '../services/playbackTimeStore';
import type {
  OutputDevice,
  OutputProtocolType,
  StreamingQualityTier,
  Track,
} from '../types/media';
import { formatTime } from '../utils/lrcParser';
import { generateStationBrandArtwork, resolveStationProgressiveArtwork } from '../utils/stationArtwork';
import { ProgressiveArtwork } from './ProgressiveArtwork';
import { RoonOutputSelectorPopover } from './RoonOutputSelectorPopover';

interface BottomControlDockProps {
  currentTrack: Track;
  isPlaying: boolean;
  currentTime?: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  queueCount: number;
  isQueueOpen: boolean;
  isSidebarExpanded: boolean;
  outputDevices: OutputDevice[];
  activeOutputId: string;
  isScanningOutputs?: boolean;
  castStatus?: GoogleCastStatus;
  onTriggerGoogleCast?: () => void;
  onDisconnectGoogleCast?: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleQueue: () => void;
  onSelectOutput: (id: string) => void;
  onScanOutputs?: (requestBrowserPrompt?: boolean) => void;
  onAddCustomOutput?: (params: {
    name: string;
    protocol: OutputProtocolType;
    ipAddress: string;
    port?: number;
    maxResolution?: string;
  }) => void;
  onRemoveCustomOutput?: (id: string) => void;
  onSelectTrackQuality: (trackId: string, tier: StreamingQualityTier) => void;
  onOpenNowPlaying: () => void;
}

const DockMobileProgressHairline = memo(function DockMobileProgressHairline({
  duration,
  fallbackDuration,
  externalTime,
}: {
  duration: number;
  fallbackDuration: number;
  externalTime?: number;
}) {
  const storeTime = usePlaybackTime();
  const currentTime = externalTime ?? storeTime;
  const safeDuration = Math.max(1, duration || fallbackDuration);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));

  return (
    <div
      aria-hidden="true"
      className="verlune-scrub-track @min-[520px]/dock:hidden absolute inset-x-4 bottom-0 h-[2px] rounded-full bg-white/10 overflow-hidden"
    >
      <div
        className="verlune-scrub-fill h-full bg-white transition-[width] duration-150"
        style={{ width: `${progressPct}%` }}
      />
    </div>
  );
});

const DockProgressStrip = memo(function DockProgressStrip({
  duration,
  fallbackDuration,
  externalTime,
  onSeek,
}: {
  duration: number;
  fallbackDuration: number;
  externalTime?: number;
  onSeek: (seconds: number) => void;
}) {
  const storeTime = usePlaybackTime();
  const [dragValue, setDragValue] = useState<number | null>(null);
  const isPointerDraggingRef = useRef(false);
  const liveTime = externalTime ?? storeTime;
  const currentTime = dragValue ?? liveTime;
  const safeDuration = Math.max(1, duration || fallbackDuration);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));
  const remaining = Math.max(0, safeDuration - currentTime);

  const commitDrag = (targetVal?: number) => {
    isPointerDraggingRef.current = false;
    const finalTime = targetVal ?? dragValue;
    setDragValue(null);
    if (finalTime !== null) {
      onSeek(finalTime);
    }
  };

  return (
    <div className="hidden @min-[520px]/dock:flex items-center gap-3">
      <span className="font-mono-tabular text-[11px] text-[#9CA3AF] w-10 text-right shrink-0">
        {formatTime(currentTime)}
      </span>

      <div className="relative flex-1 flex items-center h-4 group">
        <div className="verlune-scrub-track h-1.5 w-full rounded-full bg-white/15 overflow-hidden group-hover:h-2 transition-all">
          <div
            className="verlune-scrub-fill h-full rounded-full bg-white transition-[width] duration-100"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <input
          type="range"
          aria-label="Seek track position"
          min={0}
          max={safeDuration}
          step={0.1}
          value={Math.min(currentTime, safeDuration)}
          onPointerDown={() => {
            isPointerDraggingRef.current = true;
          }}
          onPointerUp={(e) => {
            commitDrag(Number.parseFloat(e.currentTarget.value));
          }}
          onPointerCancel={() => {
            commitDrag();
          }}
          onChange={(e) => {
            const val = Number.parseFloat(e.target.value);
            if (isPointerDraggingRef.current) {
              setDragValue(val);
            } else {
              onSeek(val);
            }
          }}
          className="lyssnup-slider absolute inset-0 w-full"
        />
      </div>

      <span className="font-mono-tabular text-[11px] text-[#9CA3AF] w-11">
        -{formatTime(remaining)}
      </span>
    </div>
  );
});

export const BottomControlDock = memo(function BottomControlDock({
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  shuffle,
  repeat,
  queueCount,
  isQueueOpen,
  isSidebarExpanded,
  outputDevices,
  activeOutputId,
  isScanningOutputs = false,
  castStatus,
  onTriggerGoogleCast,
  onDisconnectGoogleCast,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleQueue,
  onSelectOutput,
  onScanOutputs,
  onAddCustomOutput,
  onRemoveCustomOutput,
  onSelectTrackQuality,
  onOpenNowPlaying,
}: BottomControlDockProps) {
  const [showOutputMenu, setShowOutputMenu] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const outputButtonRef = useRef<HTMLButtonElement>(null);

  const isLiveRadio = Boolean(currentTrack.isLiveRadio);
  const stationName = currentTrack.radioStation?.name || currentTrack.title;

  const displayTitle = isLiveRadio
    ? currentTrack.liveTrackTitle || currentTrack.liveShowName || stationName
    : currentTrack.title;
  const displaySubtitle = isLiveRadio
    ? currentTrack.liveTrackTitle
      ? currentTrack.liveTrackArtist
        ? `${currentTrack.liveTrackArtist} · ${stationName}`
        : stationName
      : currentTrack.liveShowName
        ? currentTrack.livePresenter
          ? `${currentTrack.livePresenter} · ${stationName}`
          : stationName
        : currentTrack.radioStation?.tags?.slice(0, 2).join(' · ') ||
          currentTrack.radioStation?.country ||
          'Live Radio'
    : currentTrack.artist;

  const qualities = currentTrack.availableQualities ?? [];
  const hasMultipleQualities = qualities.length > 1;

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-[5.25rem] md:bottom-6 z-40 px-3 sm:px-6 transition-[padding] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        isSidebarExpanded ? 'md:pl-[264px]' : 'md:pl-[96px]'
      }`}
    >
      <div className="@container/dock pointer-events-auto relative mx-auto max-w-[1160px]">
        {/* Quality Selector Popover */}
        {showQualityMenu && hasMultipleQualities && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
            className="verlune-floating-popover absolute right-2 sm:right-6 bottom-[calc(100%+14px)] w-72 max-w-[calc(100vw-1.5rem)] rounded-3xl bg-[#070709]/95 backdrop-blur-2xl border border-white/15 p-4 shadow-[0_24px_64px_rgba(0,0,0,0.9)]"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <span className="font-display text-sm font-semibold text-white">
                Streaming Quality
              </span>
              <span className="text-xs text-[#9CA3AF]">Best Default</span>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {qualities.map((q) => {
                const selected = q.id === (currentTrack.selectedQualityId ?? 'best');
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      onSelectTrackQuality(currentTrack.id, q.id);
                      setShowQualityMenu(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-left transition-colors ${
                      selected
                        ? 'bg-white/15 text-white'
                        : 'text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <div className="min-w-0 pr-3">
                      <p className="text-sm font-medium text-white truncate">
                        {q.label}
                      </p>
                      <p className="font-mono-tabular text-xs text-[#9CA3AF] truncate">
                        {q.bitDepth} · {q.sampleRate} {q.format}
                      </p>
                    </div>
                    {selected && <Check className="h-4 w-4 shrink-0 text-white" />}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}

        {/* Roon-Style Audio Zones & Signal Path Popover */}
        <AnimatePresence>
          {showOutputMenu && (
            <RoonOutputSelectorPopover
              outputDevices={outputDevices}
              activeOutputId={activeOutputId}
              currentTrack={currentTrack}
              isScanning={isScanningOutputs}
              castStatus={castStatus}
              onTriggerGoogleCast={onTriggerGoogleCast}
              onDisconnectGoogleCast={onDisconnectGoogleCast}
              onSelectOutput={onSelectOutput}
              onScanDevices={onScanOutputs}
              onAddCustomEndpoint={onAddCustomOutput}
              onRemoveCustomEndpoint={onRemoveCustomOutput}
              onClose={() => setShowOutputMenu(false)}
              anchorRef={outputButtonRef}
              preferredPlacement="top"
            />
          )}
        </AnimatePresence>

        {/* Container-Responsive Floating Pill: compact mobile mini-pill -> medium dock -> full 3-column desktop dock */}
        <div className="verlune-floating-pill relative overflow-hidden flex flex-col gap-2 @min-[520px]/dock:gap-2.5 rounded-full @min-[520px]/dock:rounded-[28px] bg-white/[0.08] @min-[520px]/dock:bg-[#070709]/95 backdrop-blur-3xl @min-[520px]/dock:backdrop-blur-2xl border border-white/20 @min-[520px]/dock:border-white/15 shadow-[0_18px_48px_rgba(0,0,0,0.75),inset_0_1px_0_0_rgba(255,255,255,0.22)] px-3.5 py-2 @min-[520px]/dock:px-5 @min-[760px]/dock:px-6 @min-[520px]/dock:py-3.5">
          {/* Sleek bottom edge progress hairline when in compact mini-pill mode */}
          {!isLiveRadio && (
            <DockMobileProgressHairline
              duration={duration}
              fallbackDuration={currentTrack.duration}
              externalTime={currentTime}
            />
          )}

          <div className="flex items-center justify-between gap-2 @min-[520px]/dock:gap-3 @min-[760px]/dock:gap-4 min-w-0">
            {/* Active Track Mini Info */}
            <button
              type="button"
              onClick={onOpenNowPlaying}
              className="flex min-w-0 flex-1 items-center gap-2.5 @min-[520px]/dock:gap-3 text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-xl"
            >
              <ProgressiveArtwork
                key={currentTrack.coverUrl}
                src={
                  isLiveRadio
                    ? resolveStationProgressiveArtwork({
                        name: currentTrack.radioStation?.name || currentTrack.title,
                        stationuuid: currentTrack.radioStation?.stationuuid,
                        favicon: currentTrack.radioStation?.favicon || currentTrack.coverUrl,
                        homepage: currentTrack.radioStation?.homepage,
                        countrycode: currentTrack.radioStation?.countrycode || currentTrack.countryCode,
                        tags: currentTrack.radioStation?.tags,
                      }).highResUrl
                    : currentTrack.coverUrl
                }
                lowResSrc={
                  isLiveRadio
                    ? resolveStationProgressiveArtwork({
                        name: currentTrack.radioStation?.name || currentTrack.title,
                        stationuuid: currentTrack.radioStation?.stationuuid,
                        favicon: currentTrack.radioStation?.favicon || currentTrack.coverUrl,
                        homepage: currentTrack.radioStation?.homepage,
                        countrycode: currentTrack.radioStation?.countrycode || currentTrack.countryCode,
                        tags: currentTrack.radioStation?.tags,
                      }).lowResUrl
                    : undefined
                }
                fallbackSvg={
                  isLiveRadio
                    ? generateStationBrandArtwork(
                        currentTrack.radioStation?.name || currentTrack.title,
                        currentTrack.radioStation?.countrycode || currentTrack.countryCode,
                        currentTrack.radioStation?.tags
                      )
                    : undefined
                }
                alt={currentTrack.title}
                shape="none"
                className="h-10 w-10 @min-[520px]/dock:h-11 @min-[520px]/dock:w-11 shrink-0 rounded-xl border border-white/15 transition-transform duration-200 group-hover:scale-105"
                imgClassName="h-full w-full object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-semibold text-white truncate">
                  {displayTitle}
                </p>
                <p className="text-xs text-[#9CA3AF] truncate">
                  {isLiveRadio
                    ? isPlaying
                      ? `LIVE · ${displaySubtitle}`
                      : `PAUSED · ${displaySubtitle}`
                    : displaySubtitle}
                </p>
              </div>
            </button>

            {/* Center Transport Controls */}
            {/* When listening to Live Radio, only Play/Stop is valid; Shuffle, Previous, Next & Repeat remain visible as greyed-out outline icons and cannot be enabled */}
            <div className="flex items-center gap-1 @min-[520px]/dock:gap-1.5 @min-[760px]/dock:gap-2.5 @min-[920px]/dock:gap-4 shrink-0">
              <motion.button
                type="button"
                disabled={isLiveRadio}
                aria-disabled={isLiveRadio}
                animate={{
                  scale: !isLiveRadio && shuffle ? 1.12 : 1,
                  opacity: 1,
                }}
                whileHover={
                  isLiveRadio ? undefined : { scale: shuffle ? 1.15 : 1.06 }
                }
                whileTap={isLiveRadio ? undefined : { scale: 0.9 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                onClick={() => {
                  if (!isLiveRadio) onToggleShuffle();
                }}
                title={
                  isLiveRadio
                    ? 'Shuffle is unavailable during live radio broadcasts'
                    : 'Toggle shuffle'
                }
                aria-label="Toggle shuffle"
                aria-pressed={!isLiveRadio && shuffle}
                className={`hidden @min-[760px]/dock:flex h-9 w-9 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  isLiveRadio
                    ? 'border border-white/20 bg-white/[0.14] backdrop-blur-xl text-white cursor-not-allowed'
                    : shuffle
                      ? 'bg-white text-[#070709] shadow-[0_4px_14px_rgba(255,255,255,0.28)]'
                      : 'text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <Shuffle className="h-4 w-4 stroke-[1.75]" />
              </motion.button>

              <motion.button
                type="button"
                disabled={isLiveRadio}
                aria-disabled={isLiveRadio}
                animate={{
                  scale: 1,
                  opacity: 1,
                }}
                whileHover={isLiveRadio ? undefined : { scale: 1.06 }}
                whileTap={isLiveRadio ? undefined : { scale: 0.9 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                onClick={() => {
                  if (!isLiveRadio) onPrev();
                }}
                title={
                  isLiveRadio
                    ? 'Previous track is unavailable during live radio broadcasts'
                    : 'Previous track'
                }
                aria-label="Previous track"
                className={`hidden @min-[520px]/dock:flex h-9 w-9 @min-[760px]/dock:h-10 @min-[760px]/dock:w-10 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  isLiveRadio
                    ? 'border border-white/20 bg-white/[0.14] backdrop-blur-xl text-white cursor-not-allowed'
                    : 'text-white/85 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <SkipBack
                  className={`h-5 w-5 transition-all ${
                    isLiveRadio ? 'fill-none stroke-current stroke-[1.65]' : 'fill-current'
                  }`}
                />
              </motion.button>

              <motion.button
                type="button"
                animate={{ scale: isPlaying ? 1.06 : 1 }}
                whileHover={{ scale: isPlaying ? 1.1 : 1.05 }}
                whileTap={{ scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                onClick={onTogglePlay}
                aria-label={isPlaying ? (isLiveRadio ? 'Stop radio stream' : 'Pause') : 'Play'}
                title={isPlaying ? (isLiveRadio ? 'Stop live stream' : 'Pause') : 'Play'}
                className="flex h-10 w-10 @min-[520px]/dock:h-11 @min-[520px]/dock:w-11 items-center justify-center rounded-full bg-white text-[#070709] shadow-[0_6px_22px_rgba(255,255,255,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white shrink-0"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current translate-x-[1px]" />
                )}
              </motion.button>

              <motion.button
                type="button"
                disabled={isLiveRadio}
                aria-disabled={isLiveRadio}
                animate={{
                  scale: 1,
                  opacity: 1,
                }}
                whileHover={isLiveRadio ? undefined : { scale: 1.06 }}
                whileTap={isLiveRadio ? undefined : { scale: 0.9 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                onClick={() => {
                  if (!isLiveRadio) onNext();
                }}
                title={
                  isLiveRadio
                    ? 'Next track is unavailable during live radio broadcasts'
                    : 'Next track'
                }
                aria-label="Next track"
                className={`${isLiveRadio ? 'hidden @min-[520px]/dock:flex' : 'flex'} h-10 w-10 @min-[520px]/dock:h-9 @min-[520px]/dock:w-9 @min-[760px]/dock:h-10 @min-[760px]/dock:w-10 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  isLiveRadio
                    ? 'border border-white/20 bg-white/[0.14] backdrop-blur-xl text-white cursor-not-allowed'
                    : 'text-white/85 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <SkipForward
                  className={`h-5 w-5 transition-all ${
                    isLiveRadio ? 'fill-none stroke-current stroke-[1.65]' : 'fill-current'
                  }`}
                />
              </motion.button>

              <motion.button
                type="button"
                disabled={isLiveRadio}
                aria-disabled={isLiveRadio}
                animate={{
                  scale: !isLiveRadio && repeat !== 'off' ? 1.12 : 1,
                  opacity: 1,
                }}
                whileHover={
                  isLiveRadio ? undefined : { scale: repeat !== 'off' ? 1.15 : 1.06 }
                }
                whileTap={isLiveRadio ? undefined : { scale: 0.9 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                onClick={() => {
                  if (!isLiveRadio) onCycleRepeat();
                }}
                title={
                  isLiveRadio
                    ? 'Repeat is unavailable during live radio broadcasts'
                    : `Repeat mode: ${repeat}`
                }
                aria-label={`Repeat mode: ${repeat}`}
                className={`hidden @min-[760px]/dock:flex relative h-9 w-9 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  isLiveRadio
                    ? 'border border-white/20 bg-white/[0.14] backdrop-blur-xl text-white cursor-not-allowed'
                    : repeat !== 'off'
                      ? 'bg-white text-[#070709] shadow-[0_4px_14px_rgba(255,255,255,0.28)]'
                      : 'text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                <Repeat className="h-4 w-4 stroke-[1.75]" />
                {!isLiveRadio && repeat === 'one' && (
                  <span className="absolute -bottom-0.5 text-[9px] font-bold">1</span>
                )}
              </motion.button>
            </div>

            {/* Right Controls: Volume, Quality, AirPlay/Cast, Unified Queue */}
            <div className="flex @min-[920px]/dock:flex-1 items-center justify-end gap-1 @min-[520px]/dock:gap-1.5 @min-[760px]/dock:gap-2.5 shrink-0">
              <VolumeKnobPopover
                volume={volume}
                muted={muted}
                onVolumeChange={onVolumeChange}
                onToggleMute={onToggleMute}
                align="right"
                variant="plain"
              />

              {hasMultipleQualities && (
                <motion.button
                  type="button"
                  animate={{ scale: showQualityMenu ? 1.08 : 1 }}
                  whileHover={{ scale: showQualityMenu ? 1.1 : 1.04 }}
                  whileTap={{ scale: 0.92 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  onClick={() => {
                    setShowQualityMenu((prev) => !prev);
                    setShowOutputMenu(false);
                  }}
                  aria-label="Change streaming quality"
                  className={`hidden @min-[920px]/dock:inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 font-mono-tabular text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                    showQualityMenu
                      ? 'bg-white text-[#070709] shadow-[0_4px_14px_rgba(255,255,255,0.28)]'
                      : 'bg-white/[0.08] text-white/90 hover:bg-white/15'
                  }`}
                >
                  <Sliders className="h-3.5 w-3.5" />
                  <span>{currentTrack.format}</span>
                </motion.button>
              )}

              {onTriggerGoogleCast && (() => {
                const isCastDisabled =
                  currentTrack.source === 'spotify' && Boolean(currentTrack.spotifyUri);
                const isCastActive = !isCastDisabled && Boolean(castStatus?.isConnected);
                return (
                  <motion.button
                    type="button"
                    disabled={isCastDisabled}
                    aria-disabled={isCastDisabled}
                    animate={{
                      scale: isCastActive ? 1.1 : 1,
                      opacity: 1,
                    }}
                    whileHover={
                      isCastDisabled
                        ? undefined
                        : { scale: isCastActive ? 1.12 : 1.08 }
                    }
                    whileTap={isCastDisabled ? undefined : { scale: 0.9 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                    onClick={() => {
                      if (!isCastDisabled) onTriggerGoogleCast();
                    }}
                    aria-pressed={isCastActive}
                    aria-label={
                      isCastDisabled
                        ? 'Google Cast is unavailable for Spotify DRM streams'
                        : isCastActive
                          ? `Stop casting to ${castStatus?.deviceName || 'Google Cast'}`
                          : 'Cast audio to Google Cast device'
                    }
                    title={
                      isCastDisabled
                        ? 'Google Cast is unavailable for Spotify DRM streams (use Spotify Connect)'
                        : isCastActive
                          ? `Casting to ${castStatus?.deviceName || 'Google Cast'} — Tap to stop casting`
                          : 'Tap to cast to a Google Cast device'
                    }
                    className={`verlune-dock-plain-icon hidden @min-[760px]/dock:flex h-9 w-9 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                      isCastDisabled
                        ? 'verlune-dock-plain-icon-disabled text-white/30 cursor-not-allowed'
                        : isCastActive
                          ? 'verlune-dock-plain-icon-active text-white'
                          : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    <Cast className="h-4 w-4" />
                  </motion.button>
                );
              })()}

              <motion.button
                ref={outputButtonRef}
                type="button"
                animate={{
                  scale:
                    showOutputMenu ||
                    (activeOutputId !== 'browser-webaudio' &&
                      activeOutputId !== 'google-cast-active-session')
                      ? 1.1
                      : 1,
                }}
                whileHover={{
                  scale:
                    showOutputMenu ||
                    (activeOutputId !== 'browser-webaudio' &&
                      activeOutputId !== 'google-cast-active-session')
                      ? 1.12
                      : 1.08,
                }}
                whileTap={{ scale: 0.9 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                onClick={() => {
                  setShowOutputMenu((prev) => !prev);
                  setShowQualityMenu(false);
                }}
                aria-label="Audio output zones and DAC routing"
                title="Audio Zones & DAC Routing"
                className={`verlune-dock-plain-icon hidden @min-[520px]/dock:flex h-9 w-9 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  showOutputMenu ||
                  (activeOutputId !== 'browser-webaudio' &&
                    activeOutputId !== 'google-cast-active-session')
                    ? 'verlune-dock-plain-icon-active text-white'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Speaker className="h-4 w-4" />
              </motion.button>

              <motion.button
                type="button"
                animate={{ scale: isQueueOpen ? 1.08 : 1 }}
                whileHover={{ scale: isQueueOpen ? 1.1 : 1.05 }}
                whileTap={{ scale: 0.94 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                onClick={onToggleQueue}
                aria-label="Toggle Up Next queue"
                className={`verlune-dock-plain-icon hidden @min-[520px]/dock:inline-flex h-9 items-center gap-1.5 rounded-lg px-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  isQueueOpen
                    ? 'verlune-dock-plain-icon-active text-white font-semibold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <ListMusic className="h-4 w-4" />
                <span className="font-mono-tabular">{queueCount}</span>
              </motion.button>
            </div>
          </div>

          {/* Bottom Row (when dock >= 520px): Interactive Scrub Bar OR Calm Live Radio Info */}
          {isLiveRadio ? (
            <div className="hidden @min-[520px]/dock:flex items-center justify-center gap-2 py-0.5 text-[11px] font-mono-tabular text-[#9CA3AF]">
              <span className={isPlaying ? 'text-white/80 font-medium' : 'text-[#9CA3AF]'}>
                {isPlaying ? 'On Air' : 'Paused'}
              </span>
              {currentTrack.format && (
                <>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  <span>
                    {currentTrack.format}
                    {currentTrack.bitrateKbps ? ` · ${currentTrack.bitrateKbps} kbps` : ''}
                  </span>
                </>
              )}
              {currentTrack.radioStation?.country && (
                <>
                  <span aria-hidden="true" className="text-white/25">·</span>
                  <span className="truncate max-w-[200px]">
                    {currentTrack.radioStation.country}
                  </span>
                </>
              )}
            </div>
          ) : (
            <DockProgressStrip
              duration={duration}
              fallbackDuration={currentTrack.duration}
              externalTime={currentTime}
              onSeek={onSeek}
            />
          )}
        </div>
      </div>
    </div>
  );
});
