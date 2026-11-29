import { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, ChevronDown, Disc3, Play, Plus } from 'lucide-react';
import type { StreamingQualityTier, Track } from '../types/media';
import { formatTime } from '../utils/lrcParser';
import { FrequencyVisualizer } from './FrequencyVisualizer';
import { SyncedLyricsPanel } from './SyncedLyricsPanel';

interface NowPlayingStageProps {
  currentTrack: Track;
  isPlaying: boolean;
  currentTime: number;
  analyser: AnalyserNode | null;
  useOrganicWaveFallback: boolean;
  visualizerBars: number;
  visualizerSensitivity: number;
  catalogTracks: Track[];
  isFavoriteStation: boolean;
  isEnrichingMetadata: boolean;
  onPlayTrack: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onSeek: (seconds: number) => void;
  onUpdateTrackLrc: (trackId: string, lrc: string) => void;
  onToggleFavoriteStation: () => void;
  onRefreshRadioMetadata: () => void;
  onSelectTrackQuality: (trackId: string, tier: StreamingQualityTier) => void;
}

export function NowPlayingStage({
  currentTrack,
  isPlaying,
  currentTime,
  analyser,
  useOrganicWaveFallback,
  visualizerBars,
  visualizerSensitivity,
  catalogTracks,
  isFavoriteStation,
  isEnrichingMetadata,
  onPlayTrack,
  onAddToQueue,
  onSeek,
  onUpdateTrackLrc,
  onToggleFavoriteStation,
  onRefreshRadioMetadata,
  onSelectTrackQuality,
}: NowPlayingStageProps) {
  const [showQualityMenu, setShowQualityMenu] = useState(false);

  const displayTitle = currentTrack.liveTrackTitle || currentTrack.title;
  const displayArtist = currentTrack.liveTrackArtist || currentTrack.artist;
  const qualities = currentTrack.availableQualities ?? [];
  const hasMultipleQualities = qualities.length > 1;

  return (
    <div className="mx-auto max-w-[1320px] px-6 pt-6 pb-12 space-y-16">
      {/* Split-Screen Apple Music TV Now Playing Stage */}
      <section
        aria-label="Now Playing"
        className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center min-h-[540px]"
      >
        {/* Left Column: Tactile Spring Artwork, Track Identity, Quality Selector & Frequency Visualizer */}
        <div className="lg:col-span-5 flex flex-col items-center lg:items-start">
          <div className="relative w-full max-w-[380px]">
            <motion.div
              aria-hidden="true"
              animate={{
                opacity: isPlaying ? 0.78 : 0.35,
                scale: isPlaying ? 1.05 : 0.94,
              }}
              transition={{ type: 'spring', stiffness: 220, damping: 26 }}
              className="absolute -inset-5 rounded-[40px] blur-3xl"
              style={{ backgroundColor: currentTrack.palette.glow }}
            />

            <motion.div
              animate={{
                scale: isPlaying ? 1.03 : 0.96,
              }}
              transition={{ type: 'spring', stiffness: 260, damping: 28 }}
              className="relative aspect-square w-full overflow-hidden rounded-[28px] border border-white/15 bg-white/[0.04]"
              style={{
                boxShadow: isPlaying
                  ? `0 36px 80px -16px ${currentTrack.palette.glow}, 0 24px 60px -12px rgba(0,0,0,0.9)`
                  : '0 20px 44px -14px rgba(0,0,0,0.85)',
              }}
            >
              {currentTrack.coverUrl ? (
                <img
                  src={currentTrack.coverUrl}
                  alt={`${currentTrack.album} cover art`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div
                  className="flex h-full w-full items-center justify-center"
                  style={{
                    background: `linear-gradient(135deg, ${currentTrack.palette.primary}, ${currentTrack.palette.secondary})`,
                  }}
                >
                  <Disc3 className="h-20 w-20 text-white/40" />
                </div>
              )}

              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[28px] ring-1 ring-inset ring-white/15 bg-gradient-to-br from-white/[0.16] via-transparent to-black/20"
              />
            </motion.div>
          </div>

          <div className="mt-8 w-full max-w-[380px] space-y-2.5 text-center lg:text-left">
            <div className="relative flex flex-wrap items-center justify-center lg:justify-start gap-2.5">
              {hasMultipleQualities ? (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowQualityMenu((prev) => !prev)}
                    aria-expanded={showQualityMenu}
                    aria-label="Change streaming quality"
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.1] border border-white/20 px-3 py-1 font-mono-tabular text-[11px] font-medium tracking-wider text-white uppercase shadow-[inset_0_1px_0_0_rgba(255,255,255,0.14)] hover:bg-white/[0.18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                  >
                    <span>{currentTrack.qualityBadge}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-white/80" />
                  </button>

                  {showQualityMenu && (
                    <div className="tvos-glass-elevated absolute left-0 top-[calc(100%+8px)] z-30 w-64 rounded-2xl p-2 text-left shadow-2xl">
                      <p className="px-2.5 py-1.5 text-[11px] font-medium text-[#9CA3AF]">
                        Stream Quality
                      </p>
                      <div className="space-y-1">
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
                              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition-colors ${
                                selected
                                  ? 'bg-white/15 text-white'
                                  : 'text-[#9CA3AF] hover:bg-white/[0.07] hover:text-white'
                              }`}
                            >
                              <div className="min-w-0 pr-2">
                                <p className="text-xs font-semibold text-white truncate">
                                  {q.label}
                                </p>
                                <p className="font-mono-tabular text-[10px] text-[#9CA3AF]">
                                  {q.bitDepth} · {q.sampleRate} {q.format}
                                </p>
                              </div>
                              {selected && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <span className="inline-flex items-center rounded-full bg-white/[0.08] border border-white/15 px-3 py-1 font-mono-tabular text-[11px] font-medium tracking-wider text-white/90 uppercase shadow-[inset_0_1px_0_0_rgba(255,255,255,0.12)]">
                  {currentTrack.qualityBadge}
                </span>
              )}

              <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                {currentTrack.sampleRate} · {currentTrack.bitDepth}
              </span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-white text-balance">
              {displayTitle}
            </h1>
            <p className="text-base sm:text-lg text-[#9CA3AF] font-medium truncate">
              {displayArtist} <span className="mx-1.5 text-white/30">·</span>{' '}
              <span className="text-white/70">
                {currentTrack.isLiveRadio ? currentTrack.title : currentTrack.album}
              </span>
            </p>

            <FrequencyVisualizer
              analyser={analyser}
              isPlaying={isPlaying}
              useOrganicFallback={useOrganicWaveFallback}
              palette={currentTrack.palette}
              barCount={visualizerBars}
              sensitivity={visualizerSensitivity}
            />
          </div>
        </div>

        {/* Right Column: Staggered Apple tvOS Synced Lyrics or On Air Card */}
        <div className="lg:col-span-7">
          <SyncedLyricsPanel
            track={currentTrack}
            currentTime={currentTime}
            isFavoriteStation={isFavoriteStation}
            isEnrichingMetadata={isEnrichingMetadata}
            onSeek={onSeek}
            onUpdateLrc={(lrc) => onUpdateTrackLrc(currentTrack.id, lrc)}
            onToggleFavoriteStation={onToggleFavoriteStation}
            onRefreshRadioMetadata={onRefreshRadioMetadata}
          />
        </div>
      </section>

      {/* Curated Spatial Discovery Shelf */}
      <section aria-label="Curated Sessions" className="space-y-6 pt-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-white">
              Spatial Listening Sessions
            </h2>
            <p className="mt-1 text-sm text-[#9CA3AF]">
              Instant Web Audio master previews synced with live LRC lyrics and flowing artwork mesh
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {catalogTracks.map((track) => {
            const isCurrent = track.id === currentTrack.id;
            return (
              <motion.div
                key={track.id}
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.98 }}
                transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                className={`tvos-glass group relative flex items-center gap-4 overflow-hidden rounded-2xl p-3.5 transition-colors ${
                  isCurrent ? 'border-white/25 bg-white/[0.08]' : 'hover:border-white/20'
                }`}
                style={{
                  boxShadow: isCurrent
                    ? `0 20px 44px -12px ${track.palette.glow}`
                    : undefined,
                }}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/[0.08] via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity"
                />

                <button
                  type="button"
                  onClick={() => onPlayTrack(track)}
                  className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <img
                    src={track.coverUrl}
                    alt={`${track.title} cover`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Play className="h-6 w-6 fill-white text-white" />
                  </div>
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track)}
                    className="block w-full text-left focus-visible:outline-none"
                  >
                    <p className="font-display text-base font-semibold text-white truncate">
                      {track.title}
                    </p>
                    <p className="text-sm text-[#9CA3AF] truncate">{track.artist}</p>
                  </button>
                  <div className="mt-2 flex items-center gap-2 text-xs text-[#9CA3AF] font-mono-tabular">
                    <span>{track.format}</span>
                    <span aria-hidden="true">·</span>
                    <span>{track.sampleRate}</span>
                    <span aria-hidden="true">·</span>
                    <span>{track.isLiveRadio ? 'LIVE' : formatTime(track.duration)}</span>
                  </div>
                </div>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  onClick={() => onAddToQueue(track)}
                  title="Add to Up Next queue"
                  aria-label={`Add ${track.title} to queue`}
                  className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#9CA3AF] hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <Plus className="h-4 w-4" />
                </motion.button>
              </motion.div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
