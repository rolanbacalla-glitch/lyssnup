import { memo, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { VolumeKnobPopover } from './VolumeKnobPopover';
import {
  ArrowUpRight,
  AudioLines,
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
  Speaker,
  X,
} from 'lucide-react';
import {
  fetchArtistAndTrackContext,
  fetchSimilarRadioStations,
  type ContextualArtistInfo,
} from '../services/contextualInfoService';
import { formatRadioMetadataSourceLabel } from '../services/metadataEnrichmentService';
import { usePlaybackTime } from '../services/playbackTimeStore';
import {
  stationToTrack,
  type RadioStationWithQualities,
} from '../services/radioBrowserService';
import type { GoogleCastStatus } from '../services/googleCastService';
import { RoonOutputSelectorPopover } from './RoonOutputSelectorPopover';
import type {
  AudioSourceType,
  OutputDevice,
  OutputProtocolType,
  RecentPlaybackItem,
  StreamingQualityTier,
  Track,
  VinylDeckFinish,
  VisualizerColorMode,
  VisualizerSurfaceMode,
} from '../types/media';
import { formatTime, parseLRC } from '../utils/lrcParser';
import { generateStationBrandArtwork } from '../utils/stationArtwork';
import { FrequencyVisualizer, type VisualizerMode } from './FrequencyVisualizer';
import { HeroTransportControls } from './HeroTransportControls';
import { SyncedLyricsPanel } from './SyncedLyricsPanel';

export type ArtworkDisplayMode = 'turntable' | 'plain';

interface NowPlayingStageProps {
  currentTrack: Track;
  isPlaying: boolean;
  isAudioActive?: boolean;
  currentTime?: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  queueCount: number;
  isQueueOpen: boolean;
  outputDevices: OutputDevice[];
  activeOutputId: string;
  isScanningOutputs?: boolean;
  castStatus?: GoogleCastStatus;
  onTriggerGoogleCast?: () => void;
  onDisconnectGoogleCast?: () => void;
  analyser: AnalyserNode | null;
  useOrganicWaveFallback: boolean;
  canSyncLiveAudio?: boolean;
  isLiveAudioSynced?: boolean;
  onToggleLiveAudioSync?: () => void;
  visualizerBars: number;
  visualizerSensitivity: number;
  visualizerMode?: VisualizerMode;
  visualizerSurface?: VisualizerSurfaceMode;
  visualizerColorMode?: VisualizerColorMode;
  isLightSurface?: boolean;
  onVisualizerModeChange?: (mode: VisualizerMode) => void;
  catalogTracks: Track[];
  recentItems: RecentPlaybackItem[];
  isFavoriteStation: boolean;
  isEnrichingMetadata: boolean;
  preferredStreamingQuality: StreamingQualityTier;
  deckFinish?: VinylDeckFinish;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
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

const TurntableTonearmLayer = memo(function TurntableTonearmLayer({
  isPlaying,
  isLiveRadio,
  duration,
  externalTime,
}: {
  isPlaying: boolean;
  isLiveRadio: boolean;
  duration: number;
  externalTime?: number;
}) {
  const storeTime = usePlaybackTime();
  const currentTime = externalTime ?? storeTime;
  const playbackProgressRatio =
    !isLiveRadio && duration > 0
      ? Math.min(1, Math.max(0, currentTime / duration))
      : 0.35;
  const tonearmRotationDeg = isPlaying ? 22.5 + playbackProgressRatio * 4.5 : 0;

  return (
    <g
      filter="url(#lyssnupTonearmShadow)"
      style={{
        transformOrigin: '336px 64px',
        transform: `rotate(${tonearmRotationDeg}deg)`,
        transition: 'transform 700ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <g transform="translate(336, 64)">
        {/* Rear Counterweight Shaft */}
        <rect
          x="-5.5"
          y="-44"
          width="11"
          height="22"
          rx="2"
          fill="url(#lyssnupTonearmTube)"
        />
        {/* Heavy Black Anodized Counterweight Cylinder */}
        <rect
          x="-15.5"
          y="-40"
          width="31"
          height="16"
          rx="3"
          fill="url(#lyssnupGimbalMetal)"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="0.9"
        />
        {/* Gimbal Yoke Bridge */}
        <rect
          x="-19.5"
          y="-15"
          width="39"
          height="20"
          rx="4"
          fill="url(#lyssnupGimbalMetal)"
          stroke="rgba(255,255,255,0.24)"
          strokeWidth="1"
        />
        {/* Silver Gimbal Pivot Cap */}
        <circle
          cx="0"
          cy="-5"
          r="4"
          fill="#D1D5DB"
          stroke="#111827"
          strokeWidth="1"
        />

        {/* Main Chromed Tubular Tonearm Shaft Extending Vertically Downward */}
        <rect
          x="-4.2"
          y="5"
          width="8.4"
          height="134"
          rx="4"
          fill="url(#lyssnupTonearmTube)"
          stroke="rgba(0,0,0,0.55)"
          strokeWidth="0.6"
        />
        {/* Specular Highlight Line Along Tonearm Shaft */}
        <line
          x1="-1.4"
          y1="8"
          x2="-1.4"
          y2="137"
          stroke="rgba(255,255,255,0.85)"
          strokeWidth="1.2"
        />

        {/* Tonearm Damper Collar Ring */}
        <rect
          x="-8.5"
          y="22"
          width="17"
          height="12"
          rx="2.5"
          fill="url(#lyssnupGimbalMetal)"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="0.8"
        />

        {/* Offset Headshell & Crimson Red Dual-Screw Phono Cartridge */}
        {/* angled at 21 deg inward for tangential groove tracking */}
        <g transform="translate(0, 137) rotate(21)">
          {/* Matte Black Tapered Headshell Body */}
          <polygon
            points="-5.2,-2 5.2,-2 9.5,27 -9.5,27"
            fill="#17191E"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="0.9"
          />

          {/* Red Finger-Lift Lever Extending to the Right */}
          <path
            d="M 8 16 L 20 18.5 L 24 26.5"
            fill="none"
            stroke="#EF4444"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Crimson Red Phono Cartridge Block */}
          <rect
            x="-10"
            y="25"
            width="20"
            height="21"
            rx="2.2"
            fill="url(#lyssnupRedCartridge)"
            stroke="#FCA5A5"
            strokeWidth="0.7"
          />

          {/* Recessed Cartridge Cutouts */}
          <rect x="-7.4" y="38" width="5.6" height="5" rx="0.9" fill="#450A0A" />
          <rect x="1.8" y="38" width="5.6" height="5" rx="0.9" fill="#450A0A" />

          {/* Twin Silver Cartridge Mounting Screws */}
          <circle
            cx="-4.5"
            cy="31.5"
            r="2.8"
            fill="#E5E7EB"
            stroke="#374151"
            strokeWidth="0.7"
          />
          <circle cx="-4.5" cy="31.5" r="1" fill="#1F2937" />
          <circle
            cx="4.5"
            cy="31.5"
            r="2.8"
            fill="#E5E7EB"
            stroke="#374151"
            strokeWidth="0.7"
          />
          <circle cx="4.5" cy="31.5" r="1" fill="#1F2937" />
        </g>
      </g>
    </g>
  );
});

export const NowPlayingStage = memo(function NowPlayingStage({
  currentTrack,
  isPlaying,
  isAudioActive = isPlaying,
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
  isScanningOutputs = false,
  castStatus,
  onTriggerGoogleCast,
  onDisconnectGoogleCast,
  analyser,
  useOrganicWaveFallback,
  canSyncLiveAudio = false,
  isLiveAudioSynced = false,
  onToggleLiveAudioSync,
  visualizerBars,
  visualizerSensitivity,
  visualizerMode,
  visualizerSurface = 'strip-compact',
  visualizerColorMode = 'album',
  isLightSurface = false,
  onVisualizerModeChange,
  catalogTracks,
  recentItems,
  isFavoriteStation,
  isEnrichingMetadata,
  preferredStreamingQuality,
  deckFinish = 'black',
  onTogglePlay,
  onPrev,
  onNext,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleQueue,
  onSelectOutput,
  onScanOutputs,
  onAddCustomOutput,
  onRemoveCustomOutput,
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

  const [artworkDisplayMode, setArtworkDisplayMode] = useState<ArtworkDisplayMode>(() => {
    try {
      const saved = window.localStorage.getItem('lyssnup_artwork_display_mode');
      return saved === 'plain' ? 'plain' : 'turntable';
    } catch {
      return 'turntable';
    }
  });
  const [isEqEnabled, setIsEqEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('lyssnup_eq_enabled');
      return saved !== 'false';
    } catch {
      return true;
    }
  });
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [isLyricsOpen, setIsLyricsOpen] = useState(false);
  const [isVideoOpen, setIsVideoOpen] = useState(false);
  const [similarStations, setSimilarStations] = useState<RadioStationWithQualities[]>([]);
  const [primaryRadioTag, setPrimaryRadioTag] = useState<string>('');
  const [isMobileOutputOpen, setIsMobileOutputOpen] = useState(false);
  const [isMobileQualityOpen, setIsMobileQualityOpen] = useState(false);
  const [artistContext, setArtistContext] = useState<ContextualArtistInfo | null>(null);
  const [isLoadingContext, setIsLoadingContext] = useState<boolean>(false);

  const isVinylDeckEnabled = artworkDisplayMode === 'turntable';

  const handleToggleVinylDeck = () => {
    const nextMode: ArtworkDisplayMode = isVinylDeckEnabled ? 'plain' : 'turntable';
    setArtworkDisplayMode(nextMode);
    try {
      window.localStorage.setItem('lyssnup_artwork_display_mode', nextMode);
    } catch {
      // Ignore storage error
    }
  };

  const handleToggleEq = () => {
    setIsEqEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('lyssnup_eq_enabled', String(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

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

  const stationDisplayName = station?.name || currentTrack.title;
  const cleanedStationTags = useMemo(
    () => cleanStationTags(station?.tags, station?.country, station?.countrycode),
    [station?.tags, station?.country, station?.countrycode]
  );
  const stationSubLine = [station?.country, ...cleanedStationTags.slice(0, 4)]
    .filter(Boolean)
    .join(' · ');
  const isTrackLiveState = Boolean(
    currentTrack.isLiveRadio && currentTrack.liveTrackTitle
  );
  const isShowLiveState = Boolean(
    currentTrack.isLiveRadio && !currentTrack.liveTrackTitle && currentTrack.liveShowName
  );
  const resolvedTrackAlbum =
    currentTrack.liveTrackAlbum || artistContext?.releaseAlbum;
  const resolvedTrackYear =
    currentTrack.liveTrackYear || artistContext?.releaseYear;
  const sourceBadgeLabel = currentTrack.liveMetadataSource
    ? formatRadioMetadataSourceLabel(currentTrack.liveMetadataSource)
    : '';

  const isDeckVisualizerActive =
    isEqEnabled &&
    visualizerSurface === 'deck-frame' &&
    visualizerMode !== 'analog-vu' &&
    visualizerMode !== 'linear-vu-optical';

  const artworkNode = (sizeClass: string) => (
    <div className={`relative w-full ${sizeClass} select-none space-y-3`}>
      {/* Shared Fixed-Dimension Frame: Exact Same Size (aspect-[1.12/1] w-full rounded-[22px]) for Vinyl Deck, Plain Artwork & Deck Visualiser */}
      <div
        className={`relative aspect-[1.12/1] w-full overflow-hidden rounded-[22px] border ${
          !isDeckVisualizerActive && isVinylDeckEnabled && deckFinish === 'silver'
            ? 'border-white/80 bg-[#D8DCE3]'
            : 'border-white/15 bg-[#0C0D10]'
        }`}
        style={{
          boxShadow:
            (isVinylDeckEnabled || isDeckVisualizerActive) && isPlaying
              ? '0 28px 64px -12px rgba(0,0,0,0.95), inset 0 1px 0 0 rgba(255,255,255,0.18), inset 0 -2px 12px rgba(0,0,0,0.85)'
              : '0 26px 64px -14px rgba(0,0,0,0.92), inset 0 1px 0 0 rgba(255,255,255,0.14)',
        }}
      >
        <AnimatePresence initial={false} mode="sync">
          {isDeckVisualizerActive ? (
            <motion.div
              key="deck-visualizer"
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="lyssn-vinyl-deck absolute inset-0 h-full w-full overflow-hidden rounded-[22px] bg-[#070709]"
            >
              <FrequencyVisualizer
                analyser={analyser}
                isPlaying={isAudioActive}
                useOrganicFallback={useOrganicWaveFallback}
                palette={currentTrack.palette}
                mode={visualizerMode}
                surfaceMode="deck-frame"
                colorMode={visualizerColorMode}
                isLightSurface={isLightSurface}
                renderPart="canvas-only"
                barCount={visualizerBars}
                sensitivity={visualizerSensitivity}
                trackDuration={duration}
                audioProfile={currentTrack.audioProfile}
              />
            </motion.div>
          ) : !isVinylDeckEnabled ? (
            /* Disabled Vinyl Deck -> Normal Plain Artwork Fitted to the Exact Deck Dimensions */
            <motion.div
              key="plain-artwork"
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-0 h-full w-full overflow-hidden rounded-[22px] bg-[#0C0D10]"
            >
              {currentTrack.coverUrl ? (
                <img
                  key={currentTrack.coverUrl}
                  src={currentTrack.coverUrl}
                  alt={`${currentTrack.title} album cover`}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    if (!currentTrack.isLiveRadio || e.currentTarget.dataset.fallbackApplied) return;
                    e.currentTarget.dataset.fallbackApplied = '1';
                    e.currentTarget.src = generateStationBrandArtwork(
                      station?.name || currentTrack.title,
                      station?.countrycode || currentTrack.countryCode,
                      station?.tags
                    );
                  }}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div
                  className="flex h-full w-full items-center justify-center"
                  style={{
                    background: `linear-gradient(135deg, ${currentTrack.palette?.primary ?? '#6366f1'}, ${currentTrack.palette?.secondary ?? '#a855f7'})`,
                  }}
                >
                  <Disc3 className="h-20 w-20 text-white/40" />
                </div>
              )}

              {/* Subtle Inner Edge Highlight */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[22px] ring-1 ring-inset ring-white/15"
              />
            </motion.div>
          ) : (
            /* Enabled Vinyl Deck -> Top-Down Matte-Black Hi-Fi Turntable Plinth Deck with Rotating Vinyl Disc */
            <motion.div
              key="vinyl-deck"
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className={`lyssn-vinyl-deck absolute inset-0 h-full w-full overflow-hidden rounded-[22px] ${
                deckFinish === 'silver'
                  ? 'lyssn-brushed-silver border border-white/70'
                  : 'bg-gradient-to-br from-[#16171B] via-[#0E0F12] to-[#08080A]'
              }`}
            >
              {/* Subtle Brushed Anodized Plinth Surface Highlight */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_24%_18%,rgba(255,255,255,0.06),transparent_58%)]"
              />

              {/* Circular Platter & Vinyl Record Assembly (Balanced Left Zone leaving a 22% Right Control Bay) */}
              <div className="absolute left-[3.5%] top-1/2 -translate-y-1/2 w-[74.5%] aspect-square rounded-full bg-[#040406] p-[1.8%] shadow-[0_8px_18px_rgba(0,0,0,0.45),0_0_0_1px_rgba(255,255,255,0.08)]">
                {/* Machined Aluminum Platter Outer Lip */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full"
                  style={{
                    background:
                      'conic-gradient(from 130deg, rgba(255,255,255,0.15) 0deg, rgba(255,255,255,0.75) 38deg, rgba(255,255,255,0.12) 95deg, rgba(255,255,255,0.45) 180deg, rgba(255,255,255,0.08) 260deg, rgba(255,255,255,0.6) 322deg, rgba(255,255,255,0.15) 360deg)',
                  }}
                />

                {/* Inner Dark Platter Recess */}
                <div className="relative h-full w-full rounded-full bg-[#060608] p-[2.2%] shadow-[inset_0_0_18px_rgba(0,0,0,0.95)]">
                  {/* Clockwise Rotating Vinyl Record + Pressed Album Artwork */}
                  <div
                    className="lyssnup-disc-spin relative h-full w-full overflow-hidden rounded-full border border-white/15 lyssnup-vinyl-grooves shadow-[0_8px_24px_rgba(0,0,0,0.9)]"
                    style={{
                      animationPlayState: isPlaying ? 'running' : 'paused',
                    }}
                  >
                    {/* Concentric Vinyl Track Band Grooves Across Outer Dark Vinyl Area */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-[3.5%] rounded-full border border-white/[0.08]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-[7.5%] rounded-full border border-white/[0.06]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-[11.5%] rounded-full border border-white/[0.09]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-[15.5%] rounded-full border border-white/[0.06]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-[19.5%] rounded-full border border-white/[0.08]"
                    />

                    {/* Circular Album Cover Artwork Pressed onto Center of Rotating Vinyl Disc */}
                    <div className="absolute inset-[23.5%] overflow-hidden rounded-full border border-white/20 bg-[#070709] shadow-[0_0_28px_rgba(0,0,0,0.92)]">
                      {currentTrack.coverUrl ? (
                        <img
                          key={currentTrack.coverUrl}
                          src={currentTrack.coverUrl}
                          alt={`${currentTrack.title} album disc`}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            if (!currentTrack.isLiveRadio || e.currentTarget.dataset.fallbackApplied) return;
                            e.currentTarget.dataset.fallbackApplied = '1';
                            e.currentTarget.src = generateStationBrandArtwork(
                              station?.name || currentTrack.title,
                              station?.countrycode || currentTrack.countryCode,
                              station?.tags
                            );
                          }}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div
                          className="flex h-full w-full items-center justify-center"
                          style={{
                            background: `linear-gradient(135deg, ${currentTrack.palette?.primary ?? '#6366f1'}, ${currentTrack.palette?.secondary ?? '#a855f7'})`,
                          }}
                        >
                          <Disc3 className="h-16 w-16 text-white/40" />
                        </div>
                      )}

                      {/* Subtle Circular Edge Rim on the Album Cover */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/20"
                      />
                    </div>
                  </div>

                  {/* Stationary Anisotropic Vinyl Light Sheen Across Grooves */}
                  <div
                    aria-hidden="true"
                    className="lyssnup-vinyl-sheen pointer-events-none absolute inset-[2.2%] rounded-full mix-blend-screen opacity-90"
                  />
                </div>
              </div>

              {/* Right-Hand Hardware Control Column — Vertically Centered Along the 84% Horizontal Axis */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-[84%] bottom-[8.5%] -translate-x-1/2 flex flex-col items-center gap-3.5 sm:gap-4"
              >
                {/* Power / Speed Toggle Push Button (Centered on Column Axis) */}
                <div className="flex flex-col items-center gap-1">
                  <span className="font-mono-tabular text-[5.5px] font-semibold tracking-widest text-white/60 uppercase">
                    SPEED
                  </span>
                  <div className="relative flex items-center justify-center">
                    <span className="absolute right-[calc(100%+5px)] font-mono-tabular text-[5px] text-white/50">
                      33
                    </span>
                    <div
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded-full border ${
                        deckFinish === 'silver'
                          ? 'border-slate-400/70 bg-gradient-to-b from-[#ECEFF3] to-[#C8CED8] shadow-[0_2px_5px_rgba(15,23,42,0.22)]'
                          : 'border-white/25 bg-gradient-to-b from-[#2A2C32] to-[#101115] shadow-[0_2px_6px_rgba(0,0,0,0.85)]'
                      }`}
                    >
                      <div
                        className={`h-1.5 w-1.5 rounded-full transition-colors ${
                          isPlaying
                            ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]'
                            : 'bg-white/30'
                        }`}
                      />
                    </div>
                    <span className="absolute left-[calc(100%+5px)] font-mono-tabular text-[5px] text-white/50">
                      45
                    </span>
                  </div>
                </div>

                {/* Brushed Stainless Steel Pitch / Mode Rotary Knob (Centered on Same Column Axis) */}
                <div className="flex flex-col items-center">
                  <span className="mb-1.5 font-mono-tabular text-[5.5px] font-semibold tracking-widest text-white/65 uppercase">
                    PITCH
                  </span>
                  <div className="relative flex items-center justify-center">
                    <span className="absolute -left-3.5 -top-0.5 font-mono-tabular text-[5px] text-white/55">
                      33
                    </span>
                    <span className="absolute -right-3.5 -top-0.5 font-mono-tabular text-[5px] text-white/55">
                      45
                    </span>
                    <span className="absolute -right-3.5 bottom-0.5 font-mono-tabular text-[5px] text-white/55">
                      78
                    </span>

                    {/* Machined Conic Brushed Steel Knob */}
                    <div
                      className={`relative h-8 w-8 sm:h-9 sm:w-9 rounded-full border ${
                        deckFinish === 'silver'
                          ? 'border-white/85 shadow-[0_6px_14px_rgba(15,23,42,0.25),0_0_0_2px_rgba(148,163,184,0.55)]'
                          : 'border-white/35 shadow-[0_8px_18px_rgba(0,0,0,0.9),0_0_0_2px_rgba(12,13,16,0.95)]'
                      }`}
                      style={{
                        background:
                          'conic-gradient(from 25deg, #d6d3cd 0deg, #6e6c68 45deg, #f3f1ed 92deg, #52514e 142deg, #dedbd5 185deg, #676561 232deg, #f5f3ef 275deg, #4b4a47 320deg, #d6d3cd 360deg)',
                      }}
                    >
                      <div className="absolute inset-[1.5px] rounded-full border border-white/25" />
                      {/* Indicator Notch */}
                      <div className="absolute left-1/2 top-1 -translate-x-1/2 h-2.5 w-[1.5px] rounded-full bg-[#18181B] shadow-[0_0_1px_rgba(255,255,255,0.6)]" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom-Left Subtle Deck Wordmark & Status LED */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-3 left-3.5 z-10 flex items-center gap-1.5"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isPlaying
                      ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.95)] animate-pulse'
                      : 'bg-white/30'
                  }`}
                />
                <span className="font-mono-tabular text-[8px] font-semibold tracking-[0.22em] text-white/50 uppercase">
                  VERLUNE
                </span>
              </div>

              {/* Precision Top-Right Gimbal Tonearm & Red Cartridge Assembly (SVG Overlay, Centered on x = 336 / 84%) */}
              <svg
                aria-hidden="true"
                viewBox="0 0 400 356"
                className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible"
              >
                <defs>
                  {/* Metallic Silver Tonearm Tube Gradient */}
                  <linearGradient id="lyssnupTonearmTube" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#8F939D" />
                    <stop offset="28%" stopColor="#F8FAFC" />
                    <stop offset="52%" stopColor="#52555E" />
                    <stop offset="78%" stopColor="#E2E8F0" />
                    <stop offset="100%" stopColor="#272930" />
                  </linearGradient>

                  {/* Dark Anodized Counterweight & Gimbal Gradient */}
                  <linearGradient id="lyssnupGimbalMetal" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#3B3E47" />
                    <stop offset="45%" stopColor="#16181D" />
                    <stop offset="100%" stopColor="#07080A" />
                  </linearGradient>

                  {/* Crimson Red Stylus Cartridge Gradient */}
                  <linearGradient id="lyssnupRedCartridge" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#FF3B30" />
                    <stop offset="55%" stopColor="#DC2626" />
                    <stop offset="100%" stopColor="#7F1D1D" />
                  </linearGradient>

                  {/* Tonearm Cast Shadow over Vinyl Platter */}
                  <filter id="lyssnupTonearmShadow" x="-30%" y="-30%" width="160%" height="160%">
                    <feDropShadow dx="-5" dy="10" stdDeviation="6" floodColor="#000000" floodOpacity="0.78" />
                  </filter>
                </defs>

                {/* Stationary Tonearm Base Collar & Vertical Armrest Cradle (Top-Right, Aligned on x = 336) */}
                <g>
                  {/* Outer Base Turret Ring */}
                  <circle
                    cx="336"
                    cy="64"
                    r="30"
                    fill={deckFinish === 'silver' ? '#C7CDD6' : '#0D0E12'}
                    stroke={deckFinish === 'silver' ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.16)'}
                    strokeWidth="1.2"
                  />
                  <circle
                    cx="336"
                    cy="64"
                    r="22"
                    fill={deckFinish === 'silver' ? '#AEB5C0' : 'url(#lyssnupGimbalMetal)'}
                    stroke={deckFinish === 'silver' ? 'rgba(15,23,42,0.2)' : 'rgba(255,255,255,0.12)'}
                    strokeWidth="1"
                  />
                  {/* Vertical Resting Cradle Post (Underneath Tonearm at 0 deg Rest Position) */}
                  <circle
                    cx="336"
                    cy="142"
                    r="6.5"
                    fill="#0D0E12"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="1"
                  />
                  <rect
                    x="330.5"
                    y="139"
                    width="11"
                    height="6"
                    rx="1.5"
                    fill="#23262E"
                    stroke="rgba(255,255,255,0.22)"
                    strokeWidth="0.7"
                  />
                </g>

                {/* Pivoting Gimbal, Counterweight, Silver Arm Tube, Black Headshell & Red Cartridge */}
                <TurntableTonearmLayer
                  isPlaying={isPlaying}
                  isLiveRadio={Boolean(currentTrack.isLiveRadio)}
                  duration={duration}
                  externalTime={currentTime}
                />
              </svg>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Vinyl Deck & EQ Toggle Pill Buttons Just Underneath Deck/Artwork */}
      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-0.5">
        <motion.button
          type="button"
          animate={{ scale: isVinylDeckEnabled ? 1.05 : 1 }}
          whileHover={{ scale: isVinylDeckEnabled ? 1.07 : 1.03 }}
          whileTap={{ scale: 0.93 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          onClick={handleToggleVinylDeck}
          aria-pressed={isVinylDeckEnabled}
          title={
            isVinylDeckEnabled
              ? 'Vinyl Deck enabled — click to show plain static artwork'
              : 'Vinyl Deck disabled — click to enable animated turntable deck'
          }
          className={`inline-flex min-h-[36px] sm:min-h-[40px] items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
            isVinylDeckEnabled
              ? 'bg-white text-[#070709] border-white font-semibold shadow-[0_6px_20px_rgba(255,255,255,0.3)]'
              : 'bg-white/[0.08] border-white/25 text-white hover:bg-white/15'
          }`}
        >
          <Disc3
            className={`h-3.5 w-3.5 ${
              isVinylDeckEnabled && isPlaying ? 'animate-spin' : ''
            }`}
            style={
              isVinylDeckEnabled && isPlaying
                ? { animationDuration: '5s' }
                : undefined
            }
          />
          <span>Vinyl Deck</span>
        </motion.button>

        <motion.button
          type="button"
          animate={{ scale: isEqEnabled ? 1.05 : 1 }}
          whileHover={{ scale: isEqEnabled ? 1.07 : 1.03 }}
          whileTap={{ scale: 0.93 }}
          transition={{ type: 'spring', stiffness: 420, damping: 24 }}
          onClick={handleToggleEq}
          aria-pressed={isEqEnabled}
          title={
            isEqEnabled
              ? 'Visualiser enabled — click to disable'
              : 'Visualiser disabled — click to enable'
          }
          className={`inline-flex min-h-[36px] sm:min-h-[40px] items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
            isEqEnabled
              ? 'bg-white text-[#070709] border-white font-semibold shadow-[0_6px_20px_rgba(255,255,255,0.3)]'
              : 'bg-white/[0.08] border-white/25 text-white hover:bg-white/15'
          }`}
        >
          <AudioLines className="h-3.5 w-3.5" />
          <span>Visualiser</span>
        </motion.button>

        {/* Mobile Volume Pill */}
        <div className="flex sm:hidden items-center shrink-0">
          <VolumeKnobPopover
            volume={volume}
            muted={muted}
            onVolumeChange={onVolumeChange}
            onToggleMute={onToggleMute}
            align="center"
            buttonClassName="h-11 px-3.5"
          />
        </div>

        <button
          type="button"
          onClick={() => setIsMobileOutputOpen(true)}
          aria-label="Select audio output"
          className="flex sm:hidden h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-white/[0.08] text-white hover:bg-white/15 transition-colors"
        >
          <Speaker className="h-4 w-4" />
        </button>

        <AnimatePresence>
          {isMobileQualityOpen && qualities.length > 1 && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileQualityOpen(false)}
              className="verlune-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
            >
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label="Streaming Quality"
                initial={{ opacity: 0, scale: 0.95, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                onClick={(e) => e.stopPropagation()}
                className="tvos-glass-elevated w-full max-w-sm rounded-3xl border border-white/15 p-5 shadow-2xl"
              >
                <div className="flex items-center justify-between pb-3 border-b border-white/10">
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      Streaming Quality
                    </h3>
                    <p className="text-xs text-[#9CA3AF]">
                      Select codec &amp; bitrate
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsMobileQualityOpen(false)}
                    aria-label="Close quality selector"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 hover:text-white transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-3 space-y-2 max-h-[60vh] overflow-y-auto">
                  {qualities.map((q) => {
                    const selected = q.id === (currentTrack.selectedQualityId ?? 'best');
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          onSelectTrackQuality(currentTrack.id, q.id);
                          setIsMobileQualityOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left transition-colors ${
                          selected
                            ? 'bg-white/15 text-white border border-white/20'
                            : 'bg-white/[0.04] text-[#9CA3AF] border border-transparent hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        <div className="min-w-0 pr-3">
                          <p className="text-sm font-semibold text-white truncate">
                            {q.label}
                          </p>
                          <p className="font-mono-tabular text-xs text-[#9CA3AF] truncate">
                            {q.format} · {q.sampleRate} · {q.bitDepth}
                          </p>
                        </div>
                        {selected && <Check className="h-4 w-4 shrink-0 text-white" />}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {isMobileOutputOpen && (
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
              onClose={() => setIsMobileOutputOpen(false)}
            />
          )}
        </AnimatePresence>
      </div>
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
    <div className="mx-auto max-w-[1320px] px-3.5 sm:px-6 pt-3 sm:pt-6 pb-8 sm:pb-12 space-y-10 sm:space-y-16">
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
          className="flex w-full flex-col lg:flex-row items-stretch lg:items-start gap-3.5 sm:gap-7 lg:gap-14"
        >
          {/* Focal Top-Down Hi-Fi Turntable Deck or Plain Static Album Cover + Vinyl Deck / EQ Pills */}
          {/* On mobile: order-2 sits directly above Playback Controls (order-3); on desktop: left column */}
          <div className="order-2 lg:order-none w-full max-w-[260px] sm:max-w-[360px] lg:w-[428px] lg:max-w-[428px] shrink-0 mx-auto lg:mx-0 lg:pt-12">
            {artworkNode('max-w-[260px] sm:max-w-[360px] lg:w-[428px] lg:max-w-[428px]')}
          </div>

          {/* Right Column on Desktop; Flat Ordered Blocks on Mobile (`contents lg:flex`) */}
          <div className="contents lg:flex lg:flex-1 lg:min-w-0 lg:flex-col lg:gap-5 text-left">
            {/* Mobile Order 1: Track Header (Broadcast / Format Status, Station Anchor & On-Air Metadata) */}
            <div className="order-1 lg:order-1 space-y-2.5 sm:space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center justify-start gap-2 text-xs text-[#D1D5DB]">
                  {currentTrack.isLiveRadio ? (
                    <>
                      <span
                        className={`inline-flex items-center gap-2 font-mono-tabular font-semibold tracking-wider uppercase whitespace-nowrap transition-colors ${
                          isPlaying ? 'text-rose-300' : 'text-[#9CA3AF]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 rounded-full transition-colors ${
                            isPlaying
                              ? 'bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.9)] animate-pulse'
                              : 'bg-white/35'
                          }`}
                        />
                        <span>{isPlaying ? 'On Air' : 'Stream Paused'}</span>
                      </span>
                      <span aria-hidden="true" className="text-white/25">
                        ·
                      </span>
                      <span className="text-[#9CA3AF]">
                        {sourceBadgeLabel ||
                          (station?.bbcServiceId ? 'BBC Live Feed' : 'Live Radio Stream')}
                      </span>
                      {hasMultipleQualities ? (
                        <>
                          <span aria-hidden="true" className="text-white/25">
                            ·
                          </span>
                          {qualitySelectorNode}
                        </>
                      ) : currentTrack.format ? (
                        <>
                          <span aria-hidden="true" className="text-white/25">
                            ·
                          </span>
                          <span className="font-mono-tabular text-[#9CA3AF]">
                            {currentTrack.format}
                            {currentTrack.bitrateKbps ? ` · ${currentTrack.bitrateKbps} kbps` : ''}
                          </span>
                        </>
                      ) : null}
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

                <div className="flex flex-wrap items-center justify-start gap-2 shrink-0">
                  {hasSyncedLyrics && (
                    <motion.button
                      type="button"
                      animate={{ scale: isLyricsOpen ? 1.08 : 1 }}
                      whileTap={{ scale: 0.94 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                      onClick={() => {
                        setIsLyricsOpen((prev) => !prev);
                        setIsVideoOpen(false);
                      }}
                      title={isLyricsOpen ? 'Hide synced lyrics' : 'Show synced lyrics'}
                      aria-label={isLyricsOpen ? 'Hide synced lyrics' : 'Show synced lyrics'}
                      aria-pressed={isLyricsOpen}
                      className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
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
                      animate={{ scale: isVideoOpen ? 1.08 : 1 }}
                      whileTap={{ scale: 0.94 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                      onClick={() => {
                        setIsVideoOpen((prev) => !prev);
                        setIsLyricsOpen(false);
                      }}
                      title={isVideoOpen ? 'Hide track video' : 'Show track video'}
                      aria-label={isVideoOpen ? 'Hide track video' : 'Show track video'}
                      aria-pressed={isVideoOpen}
                      className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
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
                        animate={{ scale: isFavoriteStation ? 1.07 : 1 }}
                        whileTap={{ scale: 0.94 }}
                        transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                        onClick={onToggleFavoriteStation}
                        className={`inline-flex min-h-[36px] sm:min-h-[40px] items-center gap-1.5 rounded-full border px-3 sm:px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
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
                        <span>{isFavoriteStation ? 'Saved' : 'Save'}</span>
                      </motion.button>

                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        onClick={onRefreshRadioMetadata}
                        disabled={isEnrichingMetadata}
                        className="inline-flex min-h-[36px] sm:min-h-[40px] items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/15 px-3 sm:px-3.5 py-1.5 text-xs font-medium text-white/90 hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            isEnrichingMetadata ? 'animate-spin' : ''
                          }`}
                        />
                        <span className="hidden xs:inline">Identify</span>
                      </motion.button>
                    </>
                  )}
                </div>
              </div>

              {/* Primary Display Typography & Unboxed Metadata */}
              {currentTrack.isLiveRadio ? (
                <div className="space-y-2.5 sm:space-y-3">
                  <div className="space-y-1">
                    <h1 className="font-display text-2xl sm:text-4xl lg:text-[3rem] font-bold leading-[1.12] tracking-[-0.03em] text-white text-balance">
                      {stationDisplayName}
                    </h1>

                    {stationSubLine && (
                      <p className="text-xs sm:text-sm tracking-wide text-[#9CA3AF] capitalize truncate">
                        {stationSubLine}
                      </p>
                    )}
                  </div>

                  {/* Dedicated Live Radio "On Air" Slot Directly Beneath Station Brand & Genres */}
                  {isTrackLiveState ? (
                    <div className="rounded-2xl border border-white/12 bg-white/[0.04] px-3.5 py-2.5 sm:px-4 sm:py-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[10px] font-semibold tracking-[0.14em] text-rose-300 uppercase">
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${
                              isPlaying ? 'bg-rose-400 animate-pulse' : 'bg-white/40'
                            }`}
                          />
                          <span>Now Playing</span>
                        </span>
                        {sourceBadgeLabel && (
                          <span className="font-mono-tabular text-[10px] tracking-wider text-[#9CA3AF] uppercase">
                            {sourceBadgeLabel}
                          </span>
                        )}
                      </div>
                      <p className="font-display text-base sm:text-xl font-semibold text-white leading-snug truncate">
                        {currentTrack.liveTrackTitle}
                      </p>
                      {(currentTrack.liveTrackArtist ||
                        resolvedTrackAlbum ||
                        resolvedTrackYear) && (
                        <p className="text-xs sm:text-sm text-white/80 truncate">
                          {currentTrack.liveTrackArtist && (
                            <span className="font-medium text-white/90">
                              {currentTrack.liveTrackArtist}
                            </span>
                          )}
                          {(resolvedTrackAlbum || resolvedTrackYear) && (
                            <>
                              {currentTrack.liveTrackArtist && (
                                <span className="mx-1.5 text-white/30" aria-hidden="true">
                                  ·
                                </span>
                              )}
                              <span className="text-[#9CA3AF]">
                                {[resolvedTrackAlbum, resolvedTrackYear]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </>
                          )}
                        </p>
                      )}
                    </div>
                  ) : isShowLiveState ? (
                    <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3.5 py-2.5 sm:px-4 sm:py-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono-tabular text-[10px] font-semibold tracking-[0.14em] text-white/75 uppercase">
                          On Air Show
                        </span>
                        {sourceBadgeLabel && (
                          <span className="font-mono-tabular text-[10px] tracking-wider text-[#9CA3AF] uppercase">
                            {sourceBadgeLabel}
                          </span>
                        )}
                      </div>
                      <p className="font-display text-base sm:text-lg font-semibold text-white leading-snug truncate">
                        {currentTrack.liveShowName}
                      </p>
                      {currentTrack.livePresenter && (
                        <p className="text-xs sm:text-sm text-[#9CA3AF] truncate">
                          {currentTrack.livePresenter}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2 sm:px-4 sm:py-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <Radio className="h-3.5 w-3.5 shrink-0 text-white/55" />
                        <span className="text-xs sm:text-sm text-[#9CA3AF] truncate">
                          Live Broadcast
                          {currentTrack.bitrateKbps
                            ? ` · ${currentTrack.format} ${currentTrack.bitrateKbps} kbps`
                            : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={onRefreshRadioMetadata}
                        disabled={isEnrichingMetadata}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-2.5 py-1 text-[11px] font-medium text-white/90 hover:bg-white/15 transition-colors disabled:opacity-50 shrink-0"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${isEnrichingMetadata ? 'animate-spin' : ''}`}
                        />
                        <span>Identify</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1 sm:space-y-2">
                  <h1 className="font-display text-xl sm:text-4xl lg:text-[3rem] font-bold leading-[1.12] tracking-[-0.03em] text-white text-balance">
                    {displayTitle}
                  </h1>
                  <p className="text-sm sm:text-lg text-white/75 font-medium truncate">
                    <span>{displayArtist}</span>
                    <span className="mx-2 text-white/30" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#9CA3AF]">{currentTrack.album}</span>
                  </p>
                </div>
              )}
            </div>

            {/* Mobile Order 3: Integrated Hero Playback Transport; sits below Visualiser on tablet landscape / desktop */}
            <div className="order-3 md:landscape:order-4 lg:order-3">
              <HeroTransportControls
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                duration={duration}
                volume={volume}
                muted={muted}
                shuffle={shuffle}
                repeat={repeat}
                queueCount={queueCount}
                isQueueOpen={isQueueOpen}
                outputDevices={outputDevices}
                activeOutputId={activeOutputId}
                isScanningOutputs={isScanningOutputs}
                castStatus={castStatus}
                onTriggerGoogleCast={onTriggerGoogleCast}
                onDisconnectGoogleCast={onDisconnectGoogleCast}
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
                onScanOutputs={onScanOutputs}
                onAddCustomOutput={onAddCustomOutput}
                onRemoveCustomOutput={onRemoveCustomOutput}
              />
            </div>

            {/* Mobile Order 4: Integrated 60fps Frequency Visualizer Below Playback Controls (Toggled via EQ Pill) */}
            <AnimatePresence initial={false}>
              {isEqEnabled && (
                <motion.div
                  key="eq-visualizer-panel"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="order-4 md:landscape:order-3 lg:order-2 overflow-hidden pt-0.5"
                >
                  <FrequencyVisualizer
                    analyser={analyser}
                    isPlaying={isAudioActive}
                    useOrganicFallback={useOrganicWaveFallback}
                    palette={currentTrack.palette}
                    mode={visualizerMode}
                    surfaceMode={visualizerSurface}
                    colorMode={visualizerColorMode}
                    isLightSurface={isLightSurface}
                    renderPart={isDeckVisualizerActive ? 'controls-only' : 'all'}
                    barCount={visualizerBars}
                    sensitivity={visualizerSensitivity}
                    trackDuration={duration}
                    audioProfile={currentTrack.audioProfile}
                    canSyncLiveAudio={canSyncLiveAudio}
                    isLiveAudioSynced={isLiveAudioSynced}
                    onToggleLiveAudioSync={onToggleLiveAudioSync}
                    onModeChange={onVisualizerModeChange}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Mobile Order 5: Borderless Hairline Ecosystem & Metadata Strip */}
            <div className="order-5 lg:order-4 space-y-3.5 border-t border-white/10 pt-4 sm:pt-5 text-left text-xs">
              <div className="flex flex-wrap items-center justify-between gap-4">
                {currentTrack.isLiveRadio ? (
                  <>
                    <div>
                      <p className="text-[#9CA3AF]">Broadcast Stream</p>
                      <p className="mt-1 font-mono-tabular text-sm font-medium text-white">
                        {sourceBadgeLabel || 'Live Broadcast'}
                        {currentTrack.format ? ` · ${currentTrack.format}` : ''}
                        {currentTrack.bitrateKbps ? ` ${currentTrack.bitrateKbps} kbps` : ''}
                      </p>
                    </div>
                    {(station?.country || station?.homepage) && (
                      <div>
                        <p className="text-[#9CA3AF]">
                          {station?.country ? `Broadcaster · ${station.country}` : 'Broadcaster'}
                        </p>
                        {station?.homepage ? (
                          <a
                            href={station.homepage}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-white/90 hover:text-white underline decoration-white/30"
                          >
                            <Globe className="h-3.5 w-3.5" />
                            <span>Station Site</span>
                          </a>
                        ) : (
                          <p className="mt-1 text-sm font-medium text-white">
                            {station?.name || currentTrack.title}
                          </p>
                        )}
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

              {currentTrack.isLiveRadio &&
                currentTrack.liveRecentTracks &&
                currentTrack.liveRecentTracks.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-medium text-[#9CA3AF]">
                      Recently Played on Station
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {currentTrack.liveRecentTracks.map((entry, idx) => (
                        <span
                          key={`${entry.title}-${entry.detectedAt}-${idx}`}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-white/[0.05] border border-white/10 px-2.5 py-1 text-[11px] text-white/80"
                        >
                          <span className="truncate">
                            {entry.artist ? `${entry.artist} — ${entry.title}` : entry.title}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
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
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
            {recentItems.slice(0, 8).map((item) => {
              const { track, playedAt, progressSeconds } = item;
              const isCurrent = track.id === currentTrack.id;
              const hasProgress =
                !track.isLiveRadio && track.duration > 0 && progressSeconds >= 2;
              const progressPct = hasProgress
                ? Math.min(100, Math.max(4, (progressSeconds / track.duration) * 100))
                : 0;
              const filteredRadioTags = cleanStationTags(
                track.radioStation?.tags,
                track.radioStation?.country,
                track.radioStation?.countrycode
              );
              const hasNamedAlbum =
                Boolean(track.album) &&
                track.album !== 'Unknown Album' &&
                track.album !== 'Single';
              const recentTitle = track.isLiveRadio
                ? track.radioStation?.name || track.title
                : track.spotifyContextTitle || (hasNamedAlbum ? track.album : track.title);
              const contextKindLabel =
                track.spotifyContextType === 'playlist'
                  ? 'Playlist'
                  : track.spotifyContextType === 'album'
                    ? 'Album'
                    : track.spotifyContextType === 'artist'
                      ? 'Artist Mix'
                      : null;
              const recentSubtitle = track.isLiveRadio
                ? track.liveTrackTitle
                  ? track.liveTrackArtist
                    ? `${track.liveTrackArtist} — ${track.liveTrackTitle}`
                    : track.liveTrackTitle
                  : track.liveShowName
                    ? track.livePresenter
                      ? `${track.liveShowName} · ${track.livePresenter}`
                      : track.liveShowName
                    : filteredRadioTags.slice(0, 3).join(' · ') || 'Live Radio Station'
                : contextKindLabel
                  ? `${contextKindLabel} · ${track.title}`
                  : hasNamedAlbum
                    ? `Album · ${track.artist} — ${track.title}`
                    : track.artist;

              const isActivelyStreaming = isCurrent && isPlaying;

              return (
                <div
                  key={track.id}
                  className={`verlune-browse-card tvos-glass group relative flex flex-col overflow-hidden rounded-2xl p-3 sm:p-4 transition-[transform,border-color,background-color,opacity] duration-200 hover:-translate-y-0.5 hover:scale-[1.015] active:scale-[0.985] ${
                    isActivelyStreaming
                      ? 'border-white/35 bg-white/[0.1] z-10 -translate-y-0.5 scale-[1.025]'
                      : isCurrent
                        ? 'border-white/20 bg-white/[0.06] scale-[1.01]'
                        : 'opacity-85 hover:opacity-100 hover:border-white/20'
                  }`}
                  style={{
                    boxShadow: isActivelyStreaming
                      ? `0 24px 52px -12px ${(track.palette?.glow ?? 'rgba(255,255,255,0.25)')}`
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
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            if (!track.isLiveRadio || e.currentTarget.dataset.fallbackApplied) return;
                            e.currentTarget.dataset.fallbackApplied = '1';
                            e.currentTarget.src = generateStationBrandArtwork(
                              track.radioStation?.name || track.title,
                              track.radioStation?.countrycode || track.countryCode,
                              track.radioStation?.tags
                            );
                          }}
                          className={`h-full w-full object-cover transition-transform duration-300 ${
                            isActivelyStreaming ? 'scale-[1.03]' : 'group-hover:scale-105'
                          }`}
                        />
                      ) : (
                        <div
                          className="flex h-full w-full items-center justify-center"
                          style={{
                            background: `linear-gradient(135deg, ${track.palette?.primary ?? '#6366f1'}, ${track.palette?.secondary ?? '#a855f7'})`,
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
                        {isActivelyStreaming ? (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.95)] animate-pulse"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/30"
                          />
                        )}
                        <span
                          className={`truncate ${
                            isActivelyStreaming ? 'text-white font-semibold' : 'text-white/70'
                          }`}
                        >
                          {isCurrent
                            ? isPlaying
                              ? track.isLiveRadio
                                ? 'Live · Now Playing'
                                : 'Now Playing'
                              : 'Paused'
                            : track.isLiveRadio
                              ? 'Radio Station · Stopped'
                              : `${formatSourceLabel(track.source)} · Stopped`}
                        </span>
                      </div>

                      <motion.span
                        animate={{
                          scale: isActivelyStreaming ? 1.08 : 1,
                        }}
                        transition={{ type: 'spring', stiffness: 380, damping: 24 }}
                        className={`absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full shadow-lg transition-all ${
                          isActivelyStreaming
                            ? 'bg-rose-500 text-white opacity-100'
                            : 'bg-white text-[#070709] opacity-85 group-hover:opacity-100'
                        }`}
                      >
                        <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
                      </motion.span>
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
                      <p className="mt-0.5 text-xs text-white truncate capitalize">
                        {recentSubtitle}
                      </p>
                      <p className="mt-1.5 font-mono-tabular text-[11px] text-[#9CA3AF] truncate">
                        {formatRelativeTime(playedAt)}
                        {!track.isLiveRadio && (
                          <>
                            <span aria-hidden="true"> · </span>
                            {formatTime(track.duration)}
                          </>
                        )}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => onAddToQueue(track)}
                      title="Add to Up Next queue"
                      aria-label={`Add ${recentTitle} to queue`}
                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#9CA3AF] hover:bg-white/15 hover:text-white active:scale-90 transition-[background-color,color,transform] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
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
                  <div className="tvos-glass rounded-2xl p-3.5 sm:p-5 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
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
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
                    {similarStations.map((sim) => {
                      const simTrack = stationToTrack(sim, preferredStreamingQuality);
                      return (
                        <div
                          key={sim.stationuuid}
                          className="verlune-browse-card tvos-glass group relative flex items-center gap-3.5 sm:gap-4 overflow-hidden rounded-2xl p-3.5 sm:p-4 hover:border-white/20 hover:scale-[1.015] active:scale-[0.985] transition-[transform,border-color] duration-150"
                        >
                          <button
                            type="button"
                            onClick={() => onPlayTrack(simTrack)}
                            aria-label={`Play ${sim.name}`}
                            className="relative h-12 w-12 sm:h-16 sm:w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                          >
                            {simTrack.coverUrl ? (
                              <img
                                src={simTrack.coverUrl}
                                alt={sim.name}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  if (e.currentTarget.dataset.fallbackApplied) return;
                                  e.currentTarget.dataset.fallbackApplied = '1';
                                  e.currentTarget.src = generateStationBrandArtwork(
                                    sim.name,
                                    sim.countrycode,
                                    sim.tags
                                  );
                                }}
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

                          <button
                            type="button"
                            onClick={() => onAddToQueue(simTrack)}
                            title="Add station to queue"
                            aria-label={`Add ${sim.name} to queue`}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#9CA3AF] hover:bg-white/15 hover:text-white active:scale-90 transition-[background-color,color,transform] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
                {relatedCatalogTracks.map((track) => (
                  <div
                    key={track.id}
                    className="verlune-browse-card tvos-glass group relative flex items-center gap-3.5 sm:gap-4 overflow-hidden rounded-2xl p-3.5 sm:p-4 hover:border-white/20 hover:scale-[1.015] active:scale-[0.985] transition-[transform,border-color] duration-150"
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
                        loading="lazy"
                        decoding="async"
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
                      <p className="mt-1.5 font-mono-tabular text-[11px] text-[#9CA3AF] truncate">
                        {formatSourceLabel(track.source)} · {track.format} ·{' '}
                        {formatTime(track.duration)}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onAddToQueue(track)}
                      title="Add to Up Next queue"
                      aria-label={`Add ${track.title} to queue`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] border border-white/10 text-[#9CA3AF] hover:bg-white/15 hover:text-white active:scale-90 transition-[background-color,color,transform] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
});
