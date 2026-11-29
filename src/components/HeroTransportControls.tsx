import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Airplay,
  Check,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { OutputDevice, Track } from '../types/media';
import { formatTime } from '../utils/lrcParser';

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
}: HeroTransportControlsProps) {
  const [showOutputMenu, setShowOutputMenu] = useState(false);

  const isLiveRadio = Boolean(currentTrack.isLiveRadio);
  const safeDuration = Math.max(1, duration || currentTrack.duration);
  const progressPct = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));
  const remaining = Math.max(0, safeDuration - currentTime);

  return (
    <div className="relative space-y-3.5 pt-1">
      {/* Timeline Scrubber directly above transport buttons (Thumb-accessible & tvOS aligned) */}
      {isLiveRadio ? (
        <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2.5 text-xs">
          <span className="inline-flex items-center gap-2 font-mono-tabular font-semibold tracking-wider text-rose-300 uppercase whitespace-nowrap">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-rose-500 animate-pulse"
            />
            <span>LIVE · {currentTrack.countryCode || 'GB'}</span>
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-white/25">
            ·
          </span>
          <span className="font-mono-tabular text-[#9CA3AF]">
            {currentTrack.sampleRate} · Continuous Broadcast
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
        <div className="flex w-full sm:w-auto items-center justify-between sm:justify-start gap-1.5 sm:gap-2.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={onToggleShuffle}
            aria-label="Toggle shuffle"
            aria-pressed={shuffle}
            className={`flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              shuffle
                ? 'bg-white/18 text-white'
                : 'text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <Shuffle className="h-4 w-4" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={onPrev}
            aria-label="Previous track"
            className="flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full text-white/90 hover:bg-white/[0.08] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <SkipBack className="h-5 w-5 fill-current" />
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.92 }}
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-14 w-14 sm:h-12 sm:w-12 items-center justify-center rounded-full bg-white text-[#070709] shadow-[0_8px_28px_rgba(255,255,255,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {isPlaying ? (
              <Pause className="h-6 w-6 sm:h-5 sm:w-5 fill-current" />
            ) : (
              <Play className="h-6 w-6 sm:h-5 sm:w-5 fill-current translate-x-[1px]" />
            )}
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={onNext}
            aria-label="Next track"
            className="flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full text-white/90 hover:bg-white/[0.08] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <SkipForward className="h-5 w-5 fill-current" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={onCycleRepeat}
            aria-label={`Repeat mode: ${repeat}`}
            className={`relative flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              repeat !== 'off'
                ? 'bg-white/18 text-white'
                : 'text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <Repeat className="h-4 w-4" />
            {repeat === 'one' && (
              <span className="absolute bottom-1.5 sm:bottom-1 text-[9px] font-bold">1</span>
            )}
          </motion.button>
        </div>

        {/* Secondary Audio Routing & Volume Bar (Accessible on Mobile & Desktop) */}
        <div className="relative flex w-full sm:w-auto items-center justify-between sm:justify-end gap-3">
          {!compact && (
            <div className="flex flex-1 sm:flex-initial items-center gap-2 sm:w-28 pr-1">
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
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => setShowOutputMenu((prev) => !prev)}
              aria-label="Select audio output device"
              aria-expanded={showOutputMenu}
              className={`flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                showOutputMenu || activeOutputId !== 'browser-webaudio'
                  ? 'bg-white/15 border-white/25 text-white'
                  : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
              }`}
            >
              <Airplay className="h-4 w-4" />
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={onToggleQueue}
              aria-label="Toggle Up Next queue"
              aria-expanded={isQueueOpen}
              className={`inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-full border px-4 sm:px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                isQueueOpen
                  ? 'bg-white border-white text-[#070709]'
                  : 'bg-white/[0.06] border-white/15 text-white/90 hover:bg-white/15'
              }`}
            >
              <ListMusic className="h-4 w-4" />
              <span className="font-mono-tabular">{queueCount}</span>
            </motion.button>
          </div>

          {showOutputMenu && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 26 }}
              className="absolute right-0 bottom-[calc(100%+12px)] z-30 w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#0b0b0f]/95 backdrop-blur-2xl border border-white/15 p-3 text-left shadow-[0_24px_64px_rgba(0,0,0,0.9)]"
            >
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
                <span className="font-display text-sm font-semibold text-white">
                  Audio Output
                </span>
                <span className="text-xs text-[#9CA3AF]">Spatial Routing</span>
              </div>
              <div className="mt-2 space-y-1">
                {outputDevices.map((device) => {
                  const selected = device.id === activeOutputId;
                  return (
                    <button
                      key={device.id}
                      type="button"
                      onClick={() => {
                        onSelectOutput(device.id);
                        setShowOutputMenu(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-colors ${
                        selected
                          ? 'bg-white/15 text-white'
                          : 'text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <p className="text-xs font-semibold text-white truncate">
                          {device.name}
                        </p>
                        <p className="text-[11px] text-[#9CA3AF] truncate">
                          {device.protocol} · {device.detail}
                        </p>
                      </div>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
