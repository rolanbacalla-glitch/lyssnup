import { memo, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Gauge,
  Moon,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import {
  SLEEP_TIMER_PRESET_MINUTES,
  type SleepTimerMode,
} from '../hooks/useSleepTimer';
import { PLAYBACK_SPEED_STEPS } from '../services/spokenWordService';
import { usePlaybackTime } from '../services/playbackTimeStore';
import type { Track } from '../types/media';
import { findActiveChapter } from '../utils/audiobookChapterParser';
import { formatTime } from '../utils/lrcParser';

export interface SpokenWordControlBarProps {
  currentTrack: Track;
  playbackSpeed: number;
  onChangePlaybackSpeed: (rate: number) => void;
  onSkipBackward: (seconds?: number) => void;
  onSkipForward: (seconds?: number) => void;
  onSeek: (seconds: number) => void;
  sleepTimerMode: SleepTimerMode;
  sleepTimerLabel: string | null;
  onSetSleepTimerMinutes: (minutes: number) => void;
  onSetSleepTimerEndOfTrack: () => void;
  onCancelSleepTimer: () => void;
  compact?: boolean;
  alwaysShowSpeed?: boolean;
  menuDirection?: 'up' | 'down';
}

export const SpokenWordControlBar = memo(function SpokenWordControlBar({
  currentTrack,
  playbackSpeed,
  onChangePlaybackSpeed,
  onSkipBackward,
  onSkipForward,
  onSeek,
  sleepTimerMode,
  sleepTimerLabel,
  onSetSleepTimerMinutes,
  onSetSleepTimerEndOfTrack,
  onCancelSleepTimer,
  compact = false,
  alwaysShowSpeed = false,
  menuDirection = 'up',
}: SpokenWordControlBarProps) {
  const [openMenu, setOpenMenu] = useState<'speed' | 'sleep' | 'chapters' | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const currentTime = usePlaybackTime();

  const chapters = currentTrack.chapters ?? [];
  const activeChapter = findActiveChapter(chapters, currentTime);
  const isRadio = Boolean(currentTrack.isLiveRadio || currentTrack.source === 'radio');

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const formatSpeed = (rate: number) =>
    `${rate % 1 === 0 ? rate.toFixed(1) : Number(rate.toFixed(2))}×`;
  const formattedSpeed = formatSpeed(playbackSpeed);
  const popoverVerticalClass = menuDirection === 'down' ? 'top-full mt-2' : 'bottom-full mb-2';

  return (
    <div
      ref={containerRef}
      className={`relative flex flex-wrap items-center justify-center gap-2 ${
        compact ? '' : 'tvos-glass rounded-2xl border border-white/15 px-3.5 py-2.5'
      }`}
    >
      {!isRadio && (
        <>
          <button
            type="button"
            onClick={() => onSkipBackward(15)}
            aria-label="Rewind 15 seconds"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/[0.07] border border-white/15 px-3 py-1.5 font-mono-tabular text-xs font-semibold text-white hover:bg-white/15 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>-15s</span>
          </button>

          <button
            type="button"
            onClick={() => onSkipForward(30)}
            aria-label="Skip forward 30 seconds"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/[0.07] border border-white/15 px-3 py-1.5 font-mono-tabular text-xs font-semibold text-white hover:bg-white/15 transition-colors whitespace-nowrap"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>+30s</span>
          </button>
        </>
      )}

      {(!isRadio || alwaysShowSpeed) && (
        /* Variable Playback Speed Selector (0.8x–2.0x) */
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((prev) => (prev === 'speed' ? null : 'speed'))}
            aria-expanded={openMenu === 'speed'}
            aria-label={`Playback speed ${formattedSpeed}`}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono-tabular text-xs font-semibold transition-colors whitespace-nowrap ${
              playbackSpeed !== 1
                ? 'bg-white text-[#070709] border-white'
                : 'bg-white/[0.07] border-white/15 text-white hover:bg-white/15'
            }`}
          >
            <Gauge className="h-3.5 w-3.5" />
            <span>{formattedSpeed}</span>
          </button>

          {openMenu === 'speed' && (
            <div
              role="menu"
              aria-label="Playback Speed"
              className={`tvos-glass absolute left-1/2 z-40 w-44 -translate-x-1/2 rounded-2xl border border-white/15 bg-[#121318]/95 p-1.5 shadow-2xl backdrop-blur-xl ${popoverVerticalClass}`}
            >
              <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Playback Speed
              </p>
              <div className="space-y-0.5">
                {PLAYBACK_SPEED_STEPS.map((rate) => {
                  const selected = Math.abs(playbackSpeed - rate) < 0.01;
                  return (
                    <button
                      key={rate}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        onChangePlaybackSpeed(rate);
                        setOpenMenu(null);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 font-mono-tabular text-xs font-semibold transition-colors ${
                        selected
                          ? 'bg-white text-[#070709]'
                          : 'text-white/90 hover:bg-white/10'
                      }`}
                    >
                      <span>
                        {formatSpeed(rate)}
                        {rate === 1 ? ' (Normal)' : ''}
                      </span>
                      {selected && <Check className="h-3.5 w-3.5" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sleep Timer Control */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpenMenu((prev) => (prev === 'sleep' ? null : 'sleep'))}
          aria-expanded={openMenu === 'sleep'}
          aria-label="Sleep Timer"
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono-tabular text-xs font-semibold transition-colors whitespace-nowrap ${
            sleepTimerMode !== 'off'
              ? 'bg-white text-[#070709] border-white'
              : 'bg-white/[0.07] border-white/15 text-white hover:bg-white/15'
          }`}
        >
          <Moon className="h-3.5 w-3.5" />
          <span>{sleepTimerLabel ? `Sleep · ${sleepTimerLabel}` : 'Sleep Timer'}</span>
        </button>

        {openMenu === 'sleep' && (
          <div
            role="menu"
            aria-label="Sleep Timer Presets"
            className={`tvos-glass absolute left-1/2 z-40 w-52 -translate-x-1/2 rounded-2xl border border-white/15 bg-[#121318]/95 p-1.5 shadow-2xl backdrop-blur-xl ${popoverVerticalClass}`}
          >
            <div className="flex items-center justify-between px-2.5 py-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Sleep Timer
              </span>
              {sleepTimerMode !== 'off' && (
                <button
                  type="button"
                  onClick={() => {
                    onCancelSleepTimer();
                    setOpenMenu(null);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-300 hover:text-rose-200"
                >
                  <X className="h-3 w-3" />
                  <span>Off</span>
                </button>
              )}
            </div>

            <div className="space-y-0.5">
              {SLEEP_TIMER_PRESET_MINUTES.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onSetSleepTimerMinutes(mins);
                    setOpenMenu(null);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-white/90 hover:bg-white/10 transition-colors"
                >
                  <span>{mins} minutes</span>
                </button>
              ))}

              {!isRadio && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onSetSleepTimerEndOfTrack();
                    setOpenMenu(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition-colors ${
                    sleepTimerMode === 'end-of-track'
                      ? 'bg-white text-[#070709] font-semibold'
                      : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  <span>End of episode / track</span>
                  {sleepTimerMode === 'end-of-track' && <Check className="h-3.5 w-3.5" />}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Chapter Navigator (for chapter-aware .m4b & Audiobookshelf single-file books) */}
      {chapters.length > 0 && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((prev) => (prev === 'chapters' ? null : 'chapters'))}
            aria-expanded={openMenu === 'chapters'}
            aria-label="Audiobook Chapters"
            className="inline-flex min-h-[38px] max-w-[220px] items-center gap-1.5 rounded-full bg-white/[0.07] border border-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15 transition-colors whitespace-nowrap"
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {activeChapter ? activeChapter.title : `${chapters.length} Chapters`}
            </span>
          </button>

          {openMenu === 'chapters' && (
            <div
              role="menu"
              aria-label="Chapters"
              className={`tvos-glass absolute right-0 z-40 w-72 max-w-[85vw] rounded-2xl border border-white/15 bg-[#121318]/95 p-2 shadow-2xl backdrop-blur-xl ${popoverVerticalClass}`}
            >
              <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Chapters ({chapters.length})
              </p>
              <div className="max-h-64 overflow-y-auto space-y-0.5 pr-1">
                {chapters.map((ch, idx) => {
                  const isCurrent = activeChapter?.id === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSeek(ch.startTime);
                        setOpenMenu(null);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                        isCurrent
                          ? 'bg-white text-[#070709] font-semibold'
                          : 'text-white/90 hover:bg-white/10'
                      }`}
                    >
                      <span className="truncate">
                        {idx + 1}. {ch.title}
                      </span>
                      <span
                        className={`font-mono-tabular shrink-0 ${
                          isCurrent ? 'text-[#070709]/80' : 'text-[#9CA3AF]'
                        }`}
                      >
                        {formatTime(ch.startTime)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
