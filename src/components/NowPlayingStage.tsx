import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Disc3,
  Film,
  Globe,
  Heart,
  MicVocal,
  Play,
  Plus,
  Radio,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  fetchArtistAndTrackContext,
  fetchSimilarRadioStations,
  type ContextualArtistInfo,
} from '../services/contextualInfoService';
import {
  stationToTrack,
  type RadioStationWithQualities,
} from '../services/radioBrowserService';
import type {
  AudioSourceType,
  OutputDevice,
  RecentPlaybackItem,
  StreamingQualityTier,
  Track,
} from '../types/media';
import { formatTime, parseLRC } from '../utils/lrcParser';
import { FrequencyVisualizer } from './FrequencyVisualizer';
import { HeroTransportControls } from './HeroTransportControls';
import { DecorativeStreamingBrandsStrip } from './StreamingBrandLogo';
import { SyncedLyricsPanel } from './SyncedLyricsPanel';

interface NowPlayingStageProps {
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
  analyser: AnalyserNode | null;
  useOrganicWaveFallback: boolean;
  visualizerBars: number;
  visualizerSensitivity: number;
  catalogTracks: Track[];
  recentItems: RecentPlaybackItem[];
  isFavoriteStation: boolean;
  isEnrichingMetadata: boolean;
  preferredStreamingQuality: StreamingQualityTier;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleQueue: () => void;
  onSelectOutput: (id: string) => void;
  onPlayTrack: (track: Track) => void;
  onResumeRecentItem: (item: RecentPlaybackItem) => void;
  onRemoveRecentItem: (trackId: string) => void;
  onAddToQueue: (track: Track) => void;
  onSeek: (seconds: number) => void;
  onUpdateTrackLrc: (trackId: string, lrc: string) => void;
  onToggleFavoriteStation: () => void;
  onRefreshRadioMetadata: () => void;
  onSelectTrackQuality: (trackId: string, tier: StreamingQualityTier) => void;
  onExploreRadioTag: (tag: string) => void;
  onOpenSourceView: (source: AudioSourceType) => void;
}

function formatSourceLabel(source: AudioSourceType): string {
  switch (source) {
    case 'radio':
      return 'Live Radio';
    case 'upnp':
      return 'UPnP Network';
    case 'spotify':
      return 'Spotify';
    case 'apple-music':
      return 'Apple Music';
    case 'deezer':
      return 'Deezer';
    case 'amazon-music':
      return 'Amazon Music';
    default:
      return 'Local Audio';
  }
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  return `${days}d ago`;
}

const LOCATION_TAG_NOISE = new Set([
  'uk',
  'gb',
  'united kingdom',
  'great britain',
  'england',
  'scotland',
  'wales',
  'northern ireland',
  'london',
  'usa',
  'us',
  'united states',
]);

function cleanStationTags(tags?: string[], country?: string, countryCode?: string): string[] {
  if (!tags || tags.length === 0) return [];
  const cLower = (country || '').trim().toLowerCase();
  const ccLower = (countryCode || '').trim().toLowerCase();
  return tags.filter((t) => {
    const clean = t.trim().toLowerCase();
    return (
      Boolean(clean) &&
      !LOCATION_TAG_NOISE.has(clean) &&
      clean !== cLower &&
      clean !== ccLower
    );
  });
}

export function NowPlayingStage({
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
  analyser,
  useOrganicWaveFallback,
  visualizerBars,
  visualizerSensitivity,
  catalogTracks,
  recentItems,
  isFavoriteStation,
  isEnrichingMetadata,
  preferredStreamingQuality,
  onTogglePlay,
  onPrev,
  onNext,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleQueue,
  onSelectOutput,
  onPlayTrack,
  onResumeRecentItem,
  onRemoveRecentItem,
  onAddToQueue,
  onSeek,
  onUpdateTrackLrc,
  onToggleFavoriteStation,
  onRefreshRadioMetadata,
  onSelectTrackQuality,
  onExploreRadioTag,
  onOpenSourceView,
}: NowPlayingStageProps) {
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [isLyricsOpen, setIsLyricsOpen] = useState(false);
  const [isVideoOpen, setIsVideoOpen] = useState(false);
  const [similarStations, setSimilarStations] = useState<RadioStationWithQualities[]>([]);
  const [primaryRadioTag, setPrimaryRadioTag] = useState<string>('');
  const [artistContext, setArtistContext] = useState<ContextualArtistInfo | null>(null);
  const [isLoadingContext, setIsLoadingContext] = useState<boolean>(false);

  useEffect(() => {
    setShowQualityMenu(false);
    setIsLyricsOpen(false);
    setIsVideoOpen(false);
  }, [currentTrack.id]);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingContext(true);

    const loadContext = async () => {
      try {
        if (currentTrack.isLiveRadio && currentTrack.radioStation) {
          const [simRes, artistRes] = await Promise.all([
            fetchSimilarRadioStations(currentTrack.radioStation, 6),
            currentTrack.liveTrackArtist
              ? fetchArtistAndTrackContext(currentTrack)
              : Promise.resolve(null),
          ]);
          if (!cancelled) {
            setSimilarStations(simRes.stations);
            setPrimaryRadioTag(simRes.primaryTag);
            setArtistContext(artistRes);
          }
        } else {
          const artistRes = await fetchArtistAndTrackContext(currentTrack);
          if (!cancelled) {
            setSimilarStations([]);
            setPrimaryRadioTag('');
            setArtistContext(artistRes);
          }
        }
      } finally {
        if (!cancelled) {
          setIsLoadingContext(false);
        }
      }
    };

    void loadContext();
    return () => {
      cancelled = true;
    };
  }, [
    currentTrack,
    currentTrack.id,
    currentTrack.isLiveRadio,
    currentTrack.liveTrackArtist,
    currentTrack.liveTrackTitle,
  ]);

  const relatedCatalogTracks = useMemo(() => {
    const others = catalogTracks.filter((t) => t.id !== currentTrack.id);
    const sameSource = others.filter((t) => {
      if (currentTrack.source === 'upnp') {
        return (
          t.source === 'upnp' &&
          (!currentTrack.upnpServerName || t.upnpServerName === currentTrack.upnpServerName)
        );
      }
      return t.source === currentTrack.source;
    });
    if (sameSource.length >= 2) {
      return sameSource.slice(0, 6);
    }
    const seen = new Set(sameSource.map((t) => t.id));
    return [...sameSource, ...others.filter((t) => !seen.has(t.id))].slice(0, 6);
  }, [catalogTracks, currentTrack.id, currentTrack.source, currentTrack.upnpServerName]);

  const lines = useMemo(
    () => parseLRC(currentTrack.lrcLyrics),
    [currentTrack.lrcLyrics]
  );
  const hasSyncedLyrics = lines.length > 0;

  const displayTitle = currentTrack.liveTrackTitle || currentTrack.title;
  const displayArtist = currentTrack.liveTrackArtist || currentTrack.artist;
  const qualities = currentTrack.availableQualities ?? [];
  const hasMultipleQualities = qualities.length > 1;
  const station = currentTrack.radioStation;

  const artworkNode = (sizeClass: string) => (
    <div className={`relative w-full ${sizeClass} select-none`}>
      {/* Dynamic Radial Ambient Halo */}
      <motion.div
        aria-hidden="true"
        animate={{
          opacity: isPlaying ? 0.82 : 0.35,
          scale: isPlaying ? 1.06 : 0.94,
        }}
        transition={{ type: 'spring', stiffness: 220, damping: 26 }}
        className="absolute -inset-6 rounded-full blur-3xl"
        style={{ backgroundColor: currentTrack.palette.glow }}
      />

      {/* Precision Turntable Platter Bezel */}
      <motion.div
        animate={{
          scale: isPlaying ? 1.02 : 0.97,
        }}
        transition={{ type: 'spring', stiffness: 260, damping: 28 }}
        className="relative aspect-square w-full rounded-full border border-white/15 bg-[#090A0F]/90 p-2.5 sm:p-3.5"
        style={{
          boxShadow: isPlaying
            ? `0 36px 84px -16px ${currentTrack.palette.glow}, 0 24px 60px -12px rgba(0,0,0,0.92), inset 0 1px 0 0 rgba(255,255,255,0.18)`
            : '0 22px 48px -14px rgba(0,0,0,0.88), inset 0 1px 0 0 rgba(255,255,255,0.12)',
        }}
      >
        {/* Outer Stroboscopic Platter Rim Ring */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-1.5 rounded-full border border-dashed border-white/15 opacity-60"
        />

        {/* Clockwise Rotating Vinyl / Master Disc with Source Branding */}
        <div
          className="lyssnup-disc-spin relative h-full w-full overflow-hidden rounded-full border border-white/20 lyssnup-vinyl-grooves shadow-[inset_0_0_30px_rgba(0,0,0,0.9)]"
          style={{
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        >
          {/* Outer & Mid Concentric Groove Divider Rings */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[4%] rounded-full border border-white/[0.08]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[7.5%] rounded-full border border-white/[0.06]"
          />

          {/* Circular Pressed Source Branding / Artwork */}
          <div className="absolute inset-[10.5%] overflow-hidden rounded-full border border-white/25 bg-[#070709] shadow-[0_0_32px_rgba(0,0,0,0.9)]">
            {currentTrack.coverUrl ? (
              <img
                src={currentTrack.coverUrl}
                alt={`${currentTrack.title} disc branding`}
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

            {/* Subtle Circular Vignette & Specular Rim on Source Branding */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/20 bg-radial from-transparent via-transparent to-black/40"
            />
          </div>

          {/* Center Machined Spindle Clamp & Bore Hole */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <div className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full border border-white/25 bg-[#070709]/85 backdrop-blur-md shadow-[0_4px_16px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.25)]">
              <div className="flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-gradient-to-br from-white/25 via-white/5 to-black/90">
                <div className="h-2.5 w-2.5 rounded-full bg-[#070709] ring-1 ring-white/30" />
              </div>
            </div>
          </div>
        </div>

        {/* Stationary Anisotropic Vinyl Light Reflection Overlay */}
        <div
          aria-hidden="true"
          className="lyssnup-vinyl-sheen pointer-events-none absolute inset-2.5 sm:inset-3.5 rounded-full mix-blend-screen"
        />

        {/* Minimalist Pivoting Tonearm / Stylus Head (Top-Right Corner) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-3 right-3 sm:top-4 sm:right-4 z-10 flex flex-col items-center"
        >
          <div className="relative flex h-6 w-6 items-center justify-center rounded-full border border-white/25 bg-[#12131A] shadow-lg">
            <div
              className={`h-2 w-2 rounded-full transition-colors duration-300 ${
                isPlaying
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                  : 'bg-white/30'
              }`}
            />
            <div
              className={`absolute top-3 right-2.5 h-16 sm:h-20 w-[2.5px] origin-top rounded-full bg-gradient-to-b from-white/70 via-white/40 to-rose-400/90 shadow-md transition-transform duration-500 ease-out ${
                isPlaying ? 'rotate-[24deg]' : 'rotate-[4deg]'
              }`}
            />
          </div>
        </div>

        {/* Bottom-Left Strobe Speed / Lock Indicator */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 left-3 sm:bottom-4 sm:left-4 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#070709]/85 backdrop-blur-md px-2.5 py-1 font-mono-tabular text-[10px] font-medium tracking-wider text-white/80 uppercase shadow-lg"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isPlaying ? 'bg-rose-400 animate-pulse' : 'bg-white/35'
            }`}
          />
          <span>{isPlaying ? 'DISC LOCK' : 'PAUSED'}</span>
        </div>
      </motion.div>
    </div>
  );

  const qualitySelectorNode = hasMultipleQualities ? (
    <div className="relative">
      <button
        type="button"
        onClick={() => setShowQualityMenu((prev) => !prev)}
        aria-expanded={showQualityMenu}
        aria-label="Change streaming quality"
        className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.1] border border-white/20 px-3 py-1 font-mono-tabular text-[11px] font-medium tracking-wider text-white uppercase shadow-[inset_0_1px_0_0_rgba(255,255,255,0.14)] hover:bg-white/[0.18] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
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
    <span className="font-mono-tabular text-[11px] font-medium tracking-wider text-white/85 uppercase whitespace-nowrap">
      {currentTrack.qualityBadge}
    </span>
  );

  const hasVideoCapability = Boolean(currentTrack.videoUrl || currentTrack.hasVideo);

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-4 sm:pt-6 pb-10 sm:pb-12 space-y-12 sm:space-y-16">
      {/* Unified Radio-Station Template Now Playing Stage (Consistent Across All Sources) */}
      <section
        aria-label="Now Playing"
        className="mx-auto max-w-[1100px] lg:min-h-[480px] flex flex-col justify-center"
      >
        <motion.div
          key={currentTrack.id}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 28 }}
          className="flex w-full flex-col lg:flex-row items-center gap-6 sm:gap-10 lg:gap-14"
        >
          {/* Left Focal Rotating Disc Artwork */}
          <div className="w-full max-w-[248px] sm:max-w-[320px] lg:w-[376px] shrink-0 mx-auto lg:mx-0">
            {artworkNode('max-w-[248px] sm:max-w-[320px] lg:max-w-[376px]')}
          </div>

          {/* Right Unified Borderless Typography, Actions, Visualizer & Transport */}
          <div className="w-full flex-1 min-w-0 space-y-4 sm:space-y-6 text-left">
            {/* Top Broadcast / Format Status + Conditional Capability & Radio Icons */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center justify-start gap-2.5 text-xs text-[#D1D5DB]">
                {currentTrack.isLiveRadio ? (
                  <>
                    <span className="inline-flex items-center gap-2 font-mono-tabular font-semibold tracking-wider text-rose-300 uppercase whitespace-nowrap">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full bg-rose-400 animate-pulse"
                      />
                      <span>On Air</span>
                    </span>
                    <span aria-hidden="true" className="text-white/25">
                      ·
                    </span>
                    <span className="text-[#9CA3AF]">
                      {station?.bbcServiceId
                        ? 'BBC Live Track Polling'
                        : 'Live Internet Radio'}
                    </span>
                    {hasMultipleQualities && (
                      <>
                        <span aria-hidden="true" className="text-white/25">
                          ·
                        </span>
                        {qualitySelectorNode}
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {qualitySelectorNode}
                    <span aria-hidden="true" className="text-white/25">
                      ·
                    </span>
                    <span className="font-mono-tabular text-[#9CA3AF]">
                      {currentTrack.sampleRate} · {currentTrack.bitDepth}
                      {currentTrack.bitrateKbps ? ` · ${currentTrack.bitrateKbps} kbps` : ''}
                    </span>
                  </>
                )}
              </div>

              {(currentTrack.isLiveRadio || hasSyncedLyrics || hasVideoCapability) && (
                <div className="flex flex-wrap items-center justify-start gap-2 shrink-0">
                  {hasSyncedLyrics && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={() => {
                        setIsLyricsOpen((prev) => !prev);
                        setIsVideoOpen(false);
                      }}
                      title={isLyricsOpen ? 'Hide synced lyrics' : 'Show synced lyrics'}
                      aria-label={isLyricsOpen ? 'Hide synced lyrics' : 'Show synced lyrics'}
                      aria-pressed={isLyricsOpen}
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                        isLyricsOpen
                          ? 'bg-white text-[#070709] border-white shadow-[0_0_20px_rgba(255,255,255,0.35)]'
                          : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                      }`}
                    >
                      <MicVocal className="h-4 w-4" />
                    </motion.button>
                  )}

                  {hasVideoCapability && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={() => {
                        setIsVideoOpen((prev) => !prev);
                        setIsLyricsOpen(false);
                      }}
                      title={isVideoOpen ? 'Hide track video' : 'Show track video'}
                      aria-label={isVideoOpen ? 'Hide track video' : 'Show track video'}
                      aria-pressed={isVideoOpen}
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                        isVideoOpen
                          ? 'bg-white text-[#070709] border-white shadow-[0_0_20px_rgba(255,255,255,0.35)]'
                          : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                      }`}
                    >
                      <Film className="h-4 w-4" />
                    </motion.button>
                  )}

                  {currentTrack.isLiveRadio && (
                    <>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        onClick={onToggleFavoriteStation}
                        className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 sm:px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                          isFavoriteStation
                            ? 'bg-rose-500/20 border-rose-400/40 text-white'
                            : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                        }`}
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${
                            isFavoriteStation ? 'fill-rose-400 text-rose-400' : ''
                          }`}
                        />
                        <span>{isFavoriteStation ? 'Saved' : 'Save Station'}</span>
                      </motion.button>

                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        onClick={onRefreshRadioMetadata}
                        disabled={isEnrichingMetadata}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/15 px-3.5 sm:px-4 py-2 text-xs font-medium text-white/90 hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            isEnrichingMetadata ? 'animate-spin' : ''
                          }`}
                        />
                        <span>Identify Track</span>
                      </motion.button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Primary Display Typography & Unboxed Metadata */}
            <div className="space-y-2">
              <h1 className="font-display text-2xl sm:text-4xl lg:text-[3rem] font-bold leading-[1.1] tracking-[-0.03em] text-white text-balance">
                {displayTitle}
              </h1>

              {(!currentTrack.isLiveRadio || Boolean(currentTrack.liveTrackArtist)) && (
                <p className="text-sm sm:text-lg text-white/75 font-medium">
                  {currentTrack.isLiveRadio ? (
                    <>
                      <span>{currentTrack.liveTrackArtist}</span>
                      <span className="mx-2 text-white/30" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[#9CA3AF]">
                        via {station?.name || currentTrack.title}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>{displayArtist}</span>
                      <span className="mx-2 text-white/30" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[#9CA3AF]">{currentTrack.album}</span>
                    </>
                  )}
                </p>
              )}

              {currentTrack.isLiveRadio && station?.tags && station.tags.length > 0 && (
                <p className="pt-0.5 text-xs tracking-wide text-[#9CA3AF] capitalize">
                  {station.tags.slice(0, 5).join('  ·  ')}
                </p>
              )}
            </div>

            {/* Integrated 60fps Frequency Visualizer */}
            <div className="pt-1">
              <FrequencyVisualizer
                analyser={analyser}
                isPlaying={isPlaying}
                useOrganicFallback={useOrganicWaveFallback}
                palette={currentTrack.palette}
                barCount={visualizerBars}
                sensitivity={visualizerSensitivity}
              />
            </div>

            {/* Integrated Hero Playback Transport */}
            <HeroTransportControls
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              currentTime={currentTime}
              duration={duration}
              volume={volume}
              muted={muted}
              shuffle={shuffle}
              repeat={repeat}
              queueCount={queueCount}
              isQueueOpen={isQueueOpen}
              outputDevices={outputDevices}
              activeOutputId={activeOutputId}
              onTogglePlay={onTogglePlay}
              onPrev={onPrev}
              onNext={onNext}
              onSeek={onSeek}
              onVolumeChange={onVolumeChange}
              onToggleMute={onToggleMute}
              onToggleShuffle={onToggleShuffle}
              onCycleRepeat={onCycleRepeat}
              onToggleQueue={onToggleQueue}
              onSelectOutput={onSelectOutput}
            />

            {/* Borderless Hairline Ecosystem & Metadata Strip */}
            <div className="space-y-4 border-t border-white/10 pt-5 text-left text-xs">
              <div className="flex flex-wrap items-center justify-between gap-4">
                {currentTrack.isLiveRadio ? (
                  <>
                    <div>
                      <p className="text-[#9CA3AF]">Metadata Engine</p>
                      <p className="mt-1 text-sm font-medium text-white">
                        {station?.bbcServiceId ? 'BBC RMS + LRCLIB' : 'MusicBrainz + iTunes'}
                      </p>
                    </div>
                    {station?.homepage && (
                      <div>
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
                  </>
                ) : (
                  <>
                    <div>
                      <p className="text-[#9CA3AF]">Audio Format</p>
                      <p className="mt-1 font-mono-tabular text-sm font-medium text-white">
                        {currentTrack.format}
                        {currentTrack.bitrateKbps
                          ? ` · ${currentTrack.bitrateKbps} kbps`
                          : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-[#9CA3AF]">Duration</p>
                      <p className="mt-1 font-mono-tabular text-sm font-medium text-white">
                        {formatTime(currentTrack.duration)}
                      </p>
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-medium text-[#9CA3AF]">
                  Streaming &amp; Wireless Ecosystem
                </p>
                <DecorativeStreamingBrandsStrip compact />
              </div>
            </div>
          </div>
        </motion.div>

        {/* On-Demand Expandable Synced Lyrics or Track Video Drawer (Only When Toggled via Capability Icon) */}
        <AnimatePresence>
          {isLyricsOpen && hasSyncedLyrics && (
            <motion.div
              key="lyrics-drawer"
              initial={{ opacity: 0, height: 0, marginTop: 0 }}
              animate={{ opacity: 1, height: 'auto', marginTop: 28 }}
              exit={{ opacity: 0, height: 0, marginTop: 0 }}
              transition={{ type: 'spring', stiffness: 280, damping: 30 }}
              className="overflow-hidden"
            >
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsLyricsOpen(false)}
                  aria-label="Close lyrics panel"
                  className="absolute top-3 right-3 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/10 border border-white/15 text-white/80 hover:bg-white/20 hover:text-white transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
                <SyncedLyricsPanel
                  track={currentTrack}
                  currentTime={currentTime}
                  onSeek={onSeek}
                  onUpdateLrc={(lrc) => onUpdateTrackLrc(currentTrack.id, lrc)}
                />
              </div>
            </motion.div>
          )}

          {isVideoOpen && hasVideoCapability && (
            <motion.div
              key="video-drawer"
              initial={{ opacity: 0, height: 0, marginTop: 0 }}
              animate={{ opacity: 1, height: 'auto', marginTop: 28 }}
              exit={{ opacity: 0, height: 0, marginTop: 0 }}
              transition={{ type: 'spring', stiffness: 280, damping: 30 }}
              className="overflow-hidden"
            >
              <div className="tvos-glass relative overflow-hidden rounded-3xl border border-white/15 p-4 sm:p-6">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-medium text-white/80">
                    <Film className="h-4 w-4 text-white" />
                    <span>Synchronized Track Video · {displayTitle}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsVideoOpen(false)}
                    aria-label="Close video panel"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/10 border border-white/15 text-white/80 hover:bg-white/20 hover:text-white transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {currentTrack.videoUrl ? (
                  <video
                    src={currentTrack.videoUrl}
                    controls
                    playsInline
                    className="aspect-video w-full rounded-2xl bg-black object-cover"
                  />
                ) : (
                  <div className="flex aspect-video w-full items-center justify-center rounded-2xl bg-black/60 text-sm text-[#9CA3AF]">
                    Video stream ready for {displayTitle}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Listening to last — tvOS Continue Listening & Previous Sources Shelf */}
      <section aria-label="Listening to last" className="space-y-6 pt-2">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-white">
              Listening to last
            </h2>
            <p className="mt-1 text-sm text-[#9CA3AF]">
              Pick up your previous live radio station, UPnP stream, or track right where you left off
            </p>
          </div>
        </div>

        {recentItems.length === 0 ? (
          <div className="tvos-glass rounded-2xl px-6 py-5 text-sm text-[#9CA3AF]">
            Stations and tracks you listen to will appear here so you can resume any previous source with one click.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {recentItems.slice(0, 8).map((item) => {
              const { track, playedAt, progressSeconds } = item;
              const isCurrent = track.id === currentTrack.id;
              const hasProgress =
                !track.isLiveRadio && track.duration > 0 && progressSeconds >= 2;
              const progressPct = hasProgress
                ? Math.min(100, Math.max(4, (progressSeconds / track.duration) * 100))
                : 0;
              const recentTitle = track.liveTrackTitle || track.title;
              const filteredRadioTags = cleanStationTags(
                track.radioStation?.tags,
                track.radioStation?.country,
                track.radioStation?.countrycode
              );
              const recentSubtitle = track.isLiveRadio
                ? track.liveTrackArtist
                  ? `${track.liveTrackArtist} · ${track.title}`
                  : filteredRadioTags.slice(0, 3).join(' · ') || 'Live Broadcast'
                : track.artist;

              return (
                <motion.div
                  key={track.id}
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                  className={`tvos-glass group relative flex flex-col overflow-hidden rounded-2xl p-3.5 transition-colors ${
                    isCurrent ? 'border-white/25 bg-white/[0.08]' : 'hover:border-white/20'
                  }`}
                  style={{
                    boxShadow: isCurrent
                      ? `0 20px 44px -12px ${track.palette.glow}`
                      : undefined,
                  }}
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
                    <button
                      type="button"
                      onClick={() => onResumeRecentItem(item)}
                      aria-label={`Resume ${recentTitle}`}
                      className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      {track.coverUrl ? (
                        <img
                          src={track.coverUrl}
                          alt={`${recentTitle} artwork`}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div
                          className="flex h-full w-full items-center justify-center"
                          style={{
                            background: `linear-gradient(135deg, ${track.palette.primary}, ${track.palette.secondary})`,
                          }}
                        >
                          <Disc3 className="h-10 w-10 text-white/40" />
                        </div>
                      )}

                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent"
                      />

                      <div className="absolute bottom-2.5 left-3 right-12 flex items-center gap-1.5 text-[11px] font-medium text-white/90">
                        {track.isLiveRadio && (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400 animate-pulse"
                          />
                        )}
                        <span className="truncate">
                          {isCurrent
                            ? isPlaying
                              ? 'Now Playing'
                              : 'Loaded'
                            : track.isLiveRadio
                              ? 'Live Radio'
                              : formatSourceLabel(track.source)}
                        </span>
                      </div>

                      <span className="absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg opacity-85 group-hover:opacity-100 transition-opacity">
                        <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemoveRecentItem(track.id)}
                      aria-label={`Remove ${recentTitle} from Listening to last`}
                      title="Remove from Listening to last"
                      className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white/75 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-black/85 hover:text-white transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>

                    {hasProgress && (
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[3px] bg-white/15"
                      >
                        <div
                          className="h-full bg-white transition-all"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex items-start justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => onResumeRecentItem(item)}
                      className="min-w-0 flex-1 text-left focus-visible:outline-none"
                    >
                      <p className="font-display text-sm font-semibold text-white truncate">
                        {recentTitle}
                      </p>
                      <p className="mt-0.5 text-xs text-[#9CA3AF] truncate capitalize">
                        {recentSubtitle}
                      </p>
                      <p className="mt-1.5 font-mono-tabular text-[11px] text-white/55 truncate">
                        {formatRelativeTime(playedAt)}
                        {!track.isLiveRadio && (
                          <>
                            <span aria-hidden="true"> · </span>
                            {hasProgress
                              ? `Paused at ${formatTime(progressSeconds)}`
                              : formatTime(track.duration)}
                          </>
                        )}
                      </p>
                    </button>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      onClick={() => onAddToQueue(track)}
                      title="Add to Up Next queue"
                      aria-label={`Add ${recentTitle} to queue`}
                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#9CA3AF] hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </motion.button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </section>

      {/* Contextual Broadcast / Artist Details & Related Listening Shelf */}
      <section aria-label="Related to what you are listening to" className="space-y-6 pt-4">
        {currentTrack.isLiveRadio && station ? (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-white">
                  More Like {station.name}
                </h2>
                <p className="mt-1 text-sm text-[#9CA3AF]">
                  {primaryRadioTag
                    ? `Live stations matching ${primaryRadioTag} and broadcast context`
                    : 'Live stations matching your current broadcast context'}
                </p>
              </div>

              {primaryRadioTag && (
                <button
                  type="button"
                  onClick={() => onExploreRadioTag(primaryRadioTag)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <Radio className="h-3.5 w-3.5" />
                  <span className="capitalize">Explore {primaryRadioTag} Stations</span>
                </button>
              )}
            </div>

            {isLoadingContext && !artistContext && similarStations.length === 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="tvos-glass h-24 rounded-2xl animate-pulse bg-white/[0.04]"
                  />
                ))}
              </div>
            ) : (
              <>
                {artistContext ? (
                  <div className="tvos-glass rounded-2xl p-5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-xs font-medium text-[#9CA3AF]">
                          On Air Track Context
                        </p>
                        <h3 className="font-display text-lg font-semibold text-white">
                          {currentTrack.liveTrackArtist}
                          {currentTrack.liveTrackTitle ? ` — ${currentTrack.liveTrackTitle}` : ''}
                        </h3>
                      </div>

                      {artistContext.wikipediaUrl && (
                        <a
                          href={artistContext.wikipediaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-white/85 hover:text-white underline decoration-white/30"
                        >
                          <span>Wikipedia</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>

                    {(artistContext.releaseAlbum ||
                      artistContext.releaseYear ||
                      artistContext.genre) && (
                      <p className="font-mono-tabular text-xs text-[#9CA3AF]">
                        {[
                          artistContext.releaseAlbum,
                          artistContext.releaseYear,
                          artistContext.genre,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}

                    {artistContext.summary && (
                      <p className="text-sm leading-relaxed text-white/80 line-clamp-4">
                        {artistContext.summary}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="tvos-glass rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs font-medium text-[#9CA3AF]">
                        Broadcast Profile
                      </p>
                      <p className="text-sm text-white/85">
                        {station.name}
                        {station.tags.length > 0
                          ? ` · Live broadcast covering ${station.tags.slice(0, 4).join(', ')}`
                          : ' · Live Internet Radio Broadcast'}
                      </p>
                    </div>
                    {station.homepage && (
                      <a
                        href={station.homepage}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Globe className="h-3.5 w-3.5" />
                        <span>Visit Broadcaster</span>
                      </a>
                    )}
                  </div>
                )}

                {similarStations.length === 0 ? (
                  <div className="tvos-glass rounded-2xl px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-sm text-[#9CA3AF]">
                    <span>
                      No matching regional streams were returned for this genre right now.
                    </span>
                    <button
                      type="button"
                      onClick={() => onExploreRadioTag(primaryRadioTag || 'All')}
                      className="rounded-full bg-white/10 px-4 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition-colors"
                    >
                      Browse Live Radio
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {similarStations.map((sim) => {
                      const simTrack = stationToTrack(sim, preferredStreamingQuality);
                      return (
                        <motion.div
                          key={sim.stationuuid}
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                          className="tvos-glass group relative flex items-center gap-4 overflow-hidden rounded-2xl p-3.5 hover:border-white/20 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => onPlayTrack(simTrack)}
                            aria-label={`Play ${sim.name}`}
                            className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                          >
                            {simTrack.coverUrl ? (
                              <img
                                src={simTrack.coverUrl}
                                alt={sim.name}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center">
                                <Radio className="h-6 w-6 text-white/40" />
                              </div>
                            )}
                            <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity">
                              <Play className="h-5 w-5 fill-white text-white" />
                            </div>
                          </button>

                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => onPlayTrack(simTrack)}
                              className="block w-full text-left focus-visible:outline-none"
                            >
                              <p className="font-display text-sm font-semibold text-white truncate">
                                {sim.name}
                              </p>
                              <p className="mt-1 text-xs text-[#9CA3AF] truncate capitalize">
                                {sim.tags.slice(0, 3).join(' · ') || 'Live Radio'}
                              </p>
                            </button>
                          </div>

                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.88 }}
                            onClick={() => onAddToQueue(simTrack)}
                            title="Add station to queue"
                            aria-label={`Add ${sim.name} to queue`}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#9CA3AF] hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                          >
                            <Plus className="h-4 w-4" />
                          </motion.button>
                        </motion.div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-white">
                  About {displayArtist} &amp; More from {formatSourceLabel(currentTrack.source)}
                </h2>
                <p className="mt-1 text-sm text-[#9CA3AF]">
                  Artist background, release context, and related tracks from your {formatSourceLabel(currentTrack.source)} source
                </p>
              </div>

              <button
                type="button"
                onClick={() => onOpenSourceView(currentTrack.source)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <span>Open {formatSourceLabel(currentTrack.source)}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {isLoadingContext && !artistContext ? (
              <div className="tvos-glass h-24 rounded-2xl animate-pulse bg-white/[0.04]" />
            ) : artistContext ? (
              <div className="tvos-glass rounded-2xl p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-[#9CA3AF]">
                      Artist &amp; Release Context
                    </p>
                    <h3 className="font-display text-lg font-semibold text-white">
                      {displayArtist}
                    </h3>
                  </div>

                  {artistContext.wikipediaUrl && (
                    <a
                      href={artistContext.wikipediaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-white/85 hover:text-white underline decoration-white/30"
                    >
                      <span>Wikipedia</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                {(artistContext.releaseAlbum ||
                  artistContext.releaseYear ||
                  artistContext.genre) && (
                  <p className="font-mono-tabular text-xs text-[#9CA3AF]">
                    {[
                      artistContext.releaseAlbum,
                      artistContext.releaseYear,
                      artistContext.genre,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}

                {artistContext.summary && (
                  <p className="text-sm leading-relaxed text-white/80 line-clamp-4">
                    {artistContext.summary}
                  </p>
                )}
              </div>
            ) : (
              <div className="tvos-glass rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-[#9CA3AF]">
                    Source Lineage &amp; Mastering
                  </p>
                  <p className="text-sm text-white/85">
                    {currentTrack.album}
                    {currentTrack.upnpServerName
                      ? ` · Hosted on ${currentTrack.upnpServerName}`
                      : ` · ${formatSourceLabel(currentTrack.source)}`}
                    {' · '}
                    <span className="font-mono-tabular">
                      {currentTrack.bitDepth} / {currentTrack.sampleRate} {currentTrack.format}
                    </span>
                  </p>
                </div>
              </div>
            )}

            {relatedCatalogTracks.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {relatedCatalogTracks.map((track) => (
                  <motion.div
                    key={track.id}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                    className="tvos-glass group relative flex items-center gap-4 overflow-hidden rounded-2xl p-3.5 hover:border-white/20 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track)}
                      aria-label={`Play ${track.title}`}
                      className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <img
                        src={track.coverUrl}
                        alt={`${track.title} cover`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Play className="h-5 w-5 fill-white text-white" />
                      </div>
                    </button>

                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track)}
                        className="block w-full text-left focus-visible:outline-none"
                      >
                        <p className="font-display text-sm font-semibold text-white truncate">
                          {track.title}
                        </p>
                        <p className="text-xs text-[#9CA3AF] truncate">{track.artist}</p>
                      </button>
                      <p className="mt-1.5 font-mono-tabular text-[11px] text-white/55 truncate">
                        {formatSourceLabel(track.source)} · {track.format} ·{' '}
                        {formatTime(track.duration)}
                      </p>
                    </div>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      onClick={() => onAddToQueue(track)}
                      title="Add to Up Next queue"
                      aria-label={`Add ${track.title} to queue`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#9CA3AF] hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <Plus className="h-4 w-4" />
                    </motion.button>
                  </motion.div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
