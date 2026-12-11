import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FileText, Plus } from 'lucide-react';
import { usePlaybackTime } from '../services/playbackTimeStore';
import type { Track } from '../types/media';
import { getActiveLyricIndex, parseLRC } from '../utils/lrcParser';

interface SyncedLyricsPanelProps {
  track: Track;
  currentTime?: number;
  variant?: 'drawer' | 'stage';
  onSeek: (time: number) => void;
  onUpdateLrc?: (lrc: string) => void;
}

export const SyncedLyricsPanel = memo(function SyncedLyricsPanel({
  track,
  currentTime,
  variant = 'drawer',
  onSeek,
  onUpdateLrc,
}: SyncedLyricsPanelProps) {
  const storeTime = usePlaybackTime();
  const activeTime = currentTime ?? storeTime;
  const lines = useMemo(() => parseLRC(track.lrcLyrics), [track.lrcLyrics]);
  const activeIndex = useMemo(
    () => getActiveLyricIndex(lines, activeTime),
    [lines, activeTime]
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [showLrcInput, setShowLrcInput] = useState(false);
  const [draftLrc, setDraftLrc] = useState('');

  useEffect(() => {
    setShowLrcInput(false);
    setDraftLrc('');
  }, [track.id]);

  useEffect(() => {
    if (activeIndex < 0) return;
    const container = containerRef.current;
    const activeEl = lineRefs.current[activeIndex];
    if (!container || !activeEl) return;

    const targetTop =
      activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;

    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [activeIndex]);

  const isStage = variant === 'stage';

  if (lines.length === 0) {
    return (
      <div className="flex h-full min-h-[320px] flex-col items-start justify-center p-2 text-left">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] border border-white/10">
          <FileText className="h-4 w-4 text-[#9CA3AF]" />
        </div>
        <h3 className="font-display text-xl font-semibold text-white">
          No Synced Lyrics Loaded
        </h3>
        <p className="mt-1.5 max-w-md text-sm text-[#9CA3AF] leading-relaxed">
          Instrumental tracks or local audio files without embedded LRC tags display here. You can paste timestamped LRC lines anytime.
        </p>

        {!showLrcInput ? (
          onUpdateLrc && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setShowLrcInput(true)}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Attach LRC Lyrics</span>
            </motion.button>
          )
        ) : (
          <div className="mt-4 w-full max-w-md space-y-3 text-left">
            <textarea
              value={draftLrc}
              onChange={(e) => setDraftLrc(e.target.value)}
              rows={5}
              placeholder="[00:04.00] Paste timestamped LRC lines here..."
              className="w-full rounded-2xl bg-black/40 border border-white/15 p-3.5 text-sm text-white placeholder-[#9CA3AF] focus:border-white/40 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLrcInput(false)}
                className="rounded-full px-4 py-2 text-xs text-[#9CA3AF] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (draftLrc.trim() && onUpdateLrc) {
                    onUpdateLrc(draftLrc);
                    setShowLrcInput(false);
                  }
                }}
                className="rounded-full bg-white px-5 py-2 text-xs font-medium text-[#070709] hover:bg-white/90"
              >
                Save Lyrics
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={
        isStage
          ? 'relative flex h-full min-h-0 flex-col'
          : 'relative flex h-[340px] sm:h-[440px] lg:h-[540px] flex-col'
      }
    >
      <div
        ref={containerRef}
        className={`no-scrollbar relative flex-1 overflow-y-auto ${
          isStage ? 'px-2 py-28 space-y-5' : 'px-3 py-24 space-y-6'
        } [mask-image:linear-gradient(to_bottom,transparent_0%,black_12%,black_86%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_bottom,transparent_0%,black_12%,black_86%,transparent_100%)]`}
      >
        {lines.map((line, idx) => {
          const isActive = idx === activeIndex;
          return (
            <motion.button
              key={`${line.time}-${idx}`}
              ref={(el) => {
                lineRefs.current[idx] = el;
              }}
              type="button"
              onClick={() => onSeek(line.time)}
              whileHover={{ opacity: 0.9, filter: 'blur(0px)' }}
              whileTap={{ scale: 0.98 }}
              animate={{
                scale: isActive ? 1.04 : 1,
                opacity: isActive ? 1 : 0.36,
                filter: isActive ? 'blur(0px)' : 'blur(1.2px)',
              }}
              transition={{ type: 'spring', stiffness: 260, damping: 26 }}
              className={`block w-full text-left font-display origin-left rounded-xl px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                isActive
                  ? isStage
                    ? 'text-2xl xl:text-[1.95rem] font-bold leading-snug tracking-[-0.02em] text-white drop-shadow-[0_4px_24px_rgba(255,255,255,0.22)]'
                    : 'text-2xl sm:text-3xl lg:text-[2.1rem] font-bold leading-snug tracking-[-0.02em] text-white drop-shadow-[0_4px_24px_rgba(255,255,255,0.22)]'
                  : isStage
                    ? 'text-lg xl:text-[1.4rem] font-semibold leading-snug tracking-[-0.015em] text-white'
                    : 'text-xl sm:text-2xl lg:text-[1.65rem] font-semibold leading-snug tracking-[-0.015em] text-white'
              }`}
            >
              {line.text}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
});
