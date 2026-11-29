import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  FileText,
  Globe,
  Heart,
  Plus,
  Radio,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { Track } from '../types/media';
import { getActiveLyricIndex, parseLRC } from '../utils/lrcParser';

interface SyncedLyricsPanelProps {
  track: Track;
  currentTime: number;
  isFavoriteStation: boolean;
  isEnrichingMetadata: boolean;
  onSeek: (time: number) => void;
  onUpdateLrc?: (lrc: string) => void;
  onToggleFavoriteStation?: () => void;
  onRefreshRadioMetadata?: () => void;
}

export function SyncedLyricsPanel({
  track,
  currentTime,
  isFavoriteStation,
  isEnrichingMetadata,
  onSeek,
  onUpdateLrc,
  onToggleFavoriteStation,
  onRefreshRadioMetadata,
}: SyncedLyricsPanelProps) {
  const lines = useMemo(() => parseLRC(track.lrcLyrics), [track.lrcLyrics]);
  const activeIndex = useMemo(
    () => getActiveLyricIndex(lines, currentTime),
    [lines, currentTime]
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

  // Spatial "On Air / Station Info" glass card when listening to Live Radio without identified synced lyrics
  if (track.isLiveRadio && lines.length === 0) {
    const station = track.radioStation;
    return (
      <motion.div
        key={track.id}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 28 }}
        className="tvos-glass relative flex h-full min-h-[420px] flex-col justify-between rounded-[32px] p-8 overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full opacity-25 blur-3xl"
          style={{ backgroundColor: track.palette.primary }}
        />

        <div className="relative space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 rounded-full bg-rose-500/20 border border-rose-400/35 px-3.5 py-1.5 font-mono-tabular text-xs font-semibold tracking-wider text-rose-200 uppercase">
              <Radio className="h-3.5 w-3.5 text-rose-400" />
              <span>On Air · {station?.countrycode || track.countryCode || 'GB'}</span>
            </span>

            <div className="flex items-center gap-2">
              {onToggleFavoriteStation && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={onToggleFavoriteStation}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    isFavoriteStation
                      ? 'bg-rose-500/25 border-rose-400/40 text-white'
                      : 'bg-white/[0.06] border-white/15 text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <Heart
                    className={`h-3.5 w-3.5 ${
                      isFavoriteStation ? 'fill-rose-400 text-rose-400' : ''
                    }`}
                  />
                  <span>{isFavoriteStation ? 'Saved' : 'Save Station'}</span>
                </motion.button>
              )}

              {onRefreshRadioMetadata && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={onRefreshRadioMetadata}
                  disabled={isEnrichingMetadata}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white/85 hover:bg-white/15 transition-colors disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isEnrichingMetadata ? 'animate-spin' : ''}`}
                  />
                  <span>Identify Track</span>
                </motion.button>
              )}
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <p className="text-xs font-medium text-[#9CA3AF]">
              {station?.bbcServiceId
                ? 'BBC Live Track Polling Active (30s interval)'
                : 'Live Internet Radio Broadcast'}
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-white text-balance">
              {track.liveTrackTitle
                ? track.liveTrackTitle
                : station?.name || track.title}
            </h2>
            <p className="text-lg text-[#9CA3AF]">
              {track.liveTrackArtist
                ? `${track.liveTrackArtist} · via ${station?.name || track.title}`
                : `${station?.country || 'United Kingdom'} · ${track.sampleRate}`}
            </p>
          </div>

          {station?.tags && station.tags.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {station.tags.slice(0, 5).map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-white/[0.06] border border-white/10 px-3 py-1 text-xs text-[#9CA3AF] capitalize"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="relative mt-8 grid grid-cols-2 sm:grid-cols-3 gap-4 border-t border-white/10 pt-5 text-xs">
          <div>
            <p className="text-[#9CA3AF]">Stream Codec</p>
            <p className="mt-1 font-mono-tabular text-sm font-medium text-white">
              {station?.codec || track.format} · {station?.bitrate || 128} kbps
            </p>
          </div>
          <div>
            <p className="text-[#9CA3AF]">Metadata Engine</p>
            <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-white">
              <Sparkles className="h-3.5 w-3.5 text-white/75" />
              <span>{station?.bbcServiceId ? 'BBC RMS + LRCLIB' : 'MusicBrainz + iTunes'}</span>
            </p>
          </div>
          {station?.homepage && (
            <div className="col-span-2 sm:col-span-1">
              <p className="text-[#9CA3AF]">Broadcaster</p>
              <a
                href={station.homepage}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-white/90 hover:text-white underline decoration-white/30"
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Station Site</span>
              </a>
            </div>
          )}
        </div>
      </motion.div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="tvos-glass flex h-full min-h-[420px] flex-col items-center justify-center rounded-3xl p-8 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.06] border border-white/10">
          <FileText className="h-5 w-5 text-[#9CA3AF]" />
        </div>
        <h3 className="font-display text-xl font-semibold text-white">
          No Synced Lyrics Loaded
        </h3>
        <p className="mt-2 max-w-sm text-sm text-[#9CA3AF] leading-relaxed">
          Instrumental tracks or local audio files without embedded LRC tags display here. You can paste timestamped LRC lines anytime.
        </p>

        {!showLrcInput ? (
          onUpdateLrc && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setShowLrcInput(true)}
              className="mt-6 inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-5 py-2.5 text-sm font-medium text-white hover:bg-white/20 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Attach LRC Lyrics</span>
            </motion.button>
          )
        ) : (
          <div className="mt-5 w-full max-w-md space-y-3 text-left">
            <textarea
              value={draftLrc}
              onChange={(e) => setDraftLrc(e.target.value)}
              rows={5}
              placeholder="[00:04.00] Paste timestamped LRC lines here..."
              className="w-full rounded-2xl bg-black/40 border border-white/15 p-3.5 text-sm text-white placeholder-[#9CA3AF]/60 focus:border-white/40 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLrcInput(false)}
                className="rounded-full px-4 py-2 text-sm text-[#9CA3AF] hover:text-white"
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
                className="rounded-full bg-white px-5 py-2 text-sm font-medium text-[#070709] hover:bg-white/90"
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
    <div className="relative flex h-[480px] lg:h-[540px] flex-col">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-10 h-14 bg-gradient-to-b from-[#070709]/85 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-16 bg-gradient-to-t from-[#070709]/90 to-transparent"
      />

      <div
        ref={containerRef}
        className="no-scrollbar relative flex-1 overflow-y-auto px-3 py-24 space-y-6"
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
                scale: isActive ? 1.06 : 1,
                opacity: isActive ? 1 : 0.35,
                filter: isActive ? 'blur(0px)' : 'blur(1.5px)',
              }}
              transition={{ type: 'spring', stiffness: 260, damping: 26 }}
              className={`block w-full text-left font-display origin-left rounded-xl px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                isActive
                  ? 'text-2xl sm:text-3xl lg:text-[2.1rem] font-bold leading-snug tracking-[-0.02em] text-white drop-shadow-[0_4px_24px_rgba(255,255,255,0.22)]'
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
}
