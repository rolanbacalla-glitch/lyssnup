import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Cast,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Speaker,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { GoogleCastStatus } from '../services/googleCastService';
import type { OutputDevice, OutputProtocolType, Track } from '../types/media';
import { formatTime } from '../utils/lrcParser';
import { RoonOutputSelectorPopover } from './RoonOutputSelectorPopover';

interface HeroTransportControlsProps {
  currentTrack: Track;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  queueCount: number;
  isQueueOpen: boolean;
  outputDevices: OutputDevice[];
  activeOutputId: string;
  compact?: boolean;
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
}

export function HeroTransportControls({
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
  outputDevices,
  activeOutputId,
  compact = false,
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
}: HeroTransportControlsProps) {
  const [showOutputMenu, setShowOutputMenu] = useState(false);
  const outputButtonRef = useRef<HTMLButtonElement>(null);

  const isLiveRadio = Boolean(currentTrack.isLiveRadio);
  const safeDuration = Math.max(1, duration || currentTrack.duration);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));
  const remaining = Math.max(0, safeDuration - currentTime);

  return (
    <div className="relative space-y-3.5 pt-1">
      {/* Timeline Scrubber directly above transport buttons (Thumb-accessible & tvOS aligned) */}
      {isLiveRadio ? (
        <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2.5 text-xs">
          <span
            className={`inline-flex items-center gap-2 font-mono-tabular font-semibold tracking-wider uppercase whitespace-nowrap transition-colors ${
              isPlaying ? 'text-rose-300' : 'text-white/55'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full transition-colors ${
                isPlaying
                  ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.95)] animate-pulse'
                  : 'bg-white/35'
              }`}
            />
            <span>{isPlaying ? 'LIVE BROADCAST' : 'BROADCAST PAUSED'}</span>
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-white/25">
            ·
          </span>
          <span className="font-mono-tabular text-[#9CA3AF]">
            {isPlaying ? 'Continuous Stream' : 'Stream Standby'}
          </span>
        </div>
      ) : (
        <div className="space-y-1">
          <div className="relative flex items-center h-7 sm:h-5 group">
            <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden group-hover:h-2 transition-all">
              <div
                className="h-full rounded-full bg-white transition-[width] duration-100"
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
              onChange={(e) => onSeek(Number.parseFloat(e.target.value))}
              className="lyssnup-slider absolute inset-0 w-full h-full"
            />
          </div>
          <div className="flex items-center justify-between font-mono-tabular text-[11px] text-[#9CA3AF]">
            <span>{formatTime(currentTime)}</span>
            <span>-{formatTime(remaining)}</span>
          </div>
        </div>
      )}

      {/* Responsive Transport & Utility Cluster (Mobile thumb-arc centered -> Desktop split row) */}
      <div
        className={`flex flex-col gap-3.5 ${
          compact
            ? 'sm:flex-row sm:flex-wrap sm:items-center sm:justify-between'
            : 'sm:flex-row sm:flex-wrap sm:items-center sm:justify-between'
        }`}
      >
        {/* Primary Playback Cluster (>= 44px touch targets on mobile) */}
        {/* When listening to Live Radio, only Play/Stop is valid; Shuffle, Previous, Next & Repeat remain visible as greyed-out outline icons and cannot be enabled */}
        <div className="flex w-full sm:w-auto items-center justify-between sm:justify-start gap-1.5 sm:gap-2.5">
          <motion.button
            type="button"
            disabled={isLiveRadio}
            aria-disabled={isLiveRadio}
            animate={{
              scale: !isLiveRadio && shuffle ? 1.12 : 1,
              opacity: isLiveRadio ? 0.32 : 1,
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
            className={`hidden sm:flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isLiveRadio
                ? 'border-transparent text-white/40 cursor-not-allowed'
                : shuffle
                  ? 'bg-white text-[#070709] border-white shadow-[0_6px_18px_rgba(255,255,255,0.28)]'
                  : 'border-transparent text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white'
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
              opacity: isLiveRadio ? 0.32 : 1,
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
            className={`flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isLiveRadio
                ? 'text-white/40 cursor-not-allowed'
                : 'text-white/90 hover:bg-white/[0.08] hover:text-white'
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
            animate={{ scale: isPlaying ? 1.08 : 1 }}
            whileHover={{ scale: isPlaying ? 1.12 : 1.06 }}
            whileTap={{ scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            onClick={onTogglePlay}
            aria-label={isPlaying ? (isLiveRadio ? 'Stop radio stream' : 'Pause') : 'Play'}
            title={isPlaying ? (isLiveRadio ? 'Stop live stream' : 'Pause') : 'Play'}
            className={`flex h-14 w-14 sm:h-12 sm:w-12 items-center justify-center rounded-full bg-white text-[#070709] transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              isPlaying
                ? 'shadow-[0_10px_32px_rgba(255,255,255,0.38)]'
                : 'shadow-[0_6px_20px_rgba(255,255,255,0.2)]'
            }`}
          >
            {isPlaying ? (
              <Pause className="h-6 w-6 sm:h-5 sm:w-5 fill-current" />
            ) : (
              <Play className="h-6 w-6 sm:h-5 sm:w-5 fill-current translate-x-[1px]" />
            )}
          </motion.button>

          <motion.button
            type="button"
            disabled={isLiveRadio}
            aria-disabled={isLiveRadio}
            animate={{
              scale: 1,
              opacity: isLiveRadio ? 0.32 : 1,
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
            className={`flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isLiveRadio
                ? 'text-white/40 cursor-not-allowed'
                : 'text-white/90 hover:bg-white/[0.08] hover:text-white'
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
              opacity: isLiveRadio ? 0.32 : 1,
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
            className={`relative hidden sm:flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isLiveRadio
                ? 'border-transparent text-white/40 cursor-not-allowed'
                : repeat !== 'off'
                  ? 'bg-white text-[#070709] border-white shadow-[0_6px_18px_rgba(255,255,255,0.28)]'
                  : 'border-transparent text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <Repeat className="h-4 w-4 stroke-[1.75]" />
            {!isLiveRadio && repeat === 'one' && (
              <span className="absolute bottom-1.5 sm:bottom-1 text-[9px] font-bold">1</span>
            )}
          </motion.button>
        </div>

        {/* Secondary Audio Routing & Volume Bar (Hidden on mobile when local so visualiser sits closer to transport) */}
        <div
          className={`relative ${
            (() => {
              const activeDevice = outputDevices.find((d) => d.id === activeOutputId);
              return (
                Boolean(castStatus?.isConnected) ||
                activeDevice?.type === 'upnp' ||
                activeDevice?.type === 'cast' ||
                activeDevice?.type === 'spotify-connect'
              );
            })()
              ? 'flex'
              : 'hidden sm:flex'
          } w-full sm:w-auto items-center justify-between sm:justify-end gap-3`}
        >
          {!compact && (
            <div
              className={`${
                (() => {
                  const activeDevice = outputDevices.find((d) => d.id === activeOutputId);
                  return (
                    Boolean(castStatus?.isConnected) ||
                    activeDevice?.type === 'upnp' ||
                    activeDevice?.type === 'cast' ||
                    activeDevice?.type === 'spotify-connect'
                  );
                })()
                  ? 'flex'
                  : 'hidden sm:flex'
              } flex-1 sm:flex-initial items-center gap-2 sm:w-28 pr-1`}
            >
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="flex h-10 w-10 sm:w-8 items-center justify-center text-[#9CA3AF] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded-full shrink-0"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <div className="relative flex-1 flex items-center h-7 sm:h-5">
                <div className="h-1.5 sm:h-1 w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full bg-white/85 rounded-full"
                    style={{ width: `${(muted ? 0 : volume) * 100}%` }}
                  />
                </div>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.01}
                  value={muted ? 0 : volume}
                  onChange={(e) => onVolumeChange(Number.parseFloat(e.target.value))}
                  className="lyssnup-slider absolute inset-0 w-full h-full opacity-90 sm:opacity-0 sm:hover:opacity-100"
                />
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 shrink-0 ml-auto sm:ml-0">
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
                    opacity: isCastDisabled ? 0.32 : 1,
                  }}
                  whileHover={
                    isCastDisabled
                      ? undefined
                      : { scale: isCastActive ? 1.12 : 1.08 }
                  }
                  whileTap={isCastDisabled ? undefined : { scale: 0.92 }}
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
                  className={`hidden sm:flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    isCastDisabled
                      ? 'border-transparent text-white/40 cursor-not-allowed'
                      : isCastActive
                        ? 'bg-white text-[#070709] border-white shadow-[0_6px_18px_rgba(255,255,255,0.28)]'
                        : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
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
              whileTap={{ scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              onClick={() => setShowOutputMenu((prev) => !prev)}
              aria-label="Audio output zones and DAC routing"
              title="Audio Zones & DAC Routing"
              aria-expanded={showOutputMenu}
              className={`hidden sm:flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                showOutputMenu ||
                (activeOutputId !== 'browser-webaudio' &&
                  activeOutputId !== 'google-cast-active-session')
                  ? 'bg-white text-[#070709] border-white shadow-[0_6px_18px_rgba(255,255,255,0.28)]'
                  : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
              }`}
            >
              <Speaker className="h-4 w-4" />
            </motion.button>

            <motion.button
              type="button"
              animate={{ scale: isQueueOpen ? 1.1 : 1 }}
              whileHover={{ scale: isQueueOpen ? 1.12 : 1.05 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              onClick={onToggleQueue}
              aria-label="Toggle Up Next queue"
              aria-expanded={isQueueOpen}
              className={`hidden sm:inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-full border px-4 sm:px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                isQueueOpen
                  ? 'bg-white border-white text-[#070709] font-semibold shadow-[0_6px_18px_rgba(255,255,255,0.28)]'
                  : 'bg-white/[0.06] border-white/15 text-white/90 hover:bg-white/15'
              }`}
            >
              <ListMusic className="h-4 w-4" />
              <span className="font-mono-tabular">{queueCount}</span>
            </motion.button>
          </div>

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
                preferredPlacement="auto"
              />
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
