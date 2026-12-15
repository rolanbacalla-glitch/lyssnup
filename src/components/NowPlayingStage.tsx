import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { VolumeKnobPopover } from './VolumeKnobPopover';
import {
  ArrowUpRight,
  AudioLines,
  CarFront,
  Check,
  ChevronDown,
  Disc3,
  Film,
  Globe,
  Heart,
  Maximize2,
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
import {
  lookupOfficialMusicVideo,
  youtubeItemToTrack,
  type MusicVideoLookupResult,
} from '../services/externalSourcesService';
import {
  stationToTrack,
  type RadioStationWithQualities,
} from '../services/radioBrowserService';
import type { GoogleCastStatus } from '../services/googleCastService';
import { RoonOutputSelectorPopover } from './RoonOutputSelectorPopover';
import {
  extractEffectiveBitrateKbps,
  formatBitrateKbps,
  formatQualityOptionSpec,
  formatQualitySelectorPillLabel,
  formatTechnicalSpecOnly,
  formatUnifiedTrackSignalLine,
} from '../utils/audioSpecFormatter';
import type {
  AudioSourceType,
  OutputDevice,
  OutputProtocolType,
  RecentPlaybackItem,
  StreamingQualityTier,
  Track,
  VinylDeckFinish,
  VinylDeckModel,
  VisualizerColorMode,
  VisualizerSurfaceMode,
} from '../types/media';
import { formatTime, hasSubstantiveLyrics, parseLRC } from '../utils/lrcParser';
import { resolveTrackCollection } from '../utils/playbackCollection';
import {
  generateStationBrandArtwork,
} from '../utils/stationArtwork';
import {
  useConnectionStatus,
  type ConnectionActionKind,
  type ManagedSourceBucket,
} from '../services/connectionStatusStore';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';
import { DirectDriveVinylDeck } from './DirectDriveVinylDeck';
import { FrequencyVisualizer, type VisualizerMode } from './FrequencyVisualizer';
import { HeroTransportControls } from './HeroTransportControls';
import { SourceLine } from './SourceLine';
import { StudioVinylDeck } from './StudioVinylDeck';

const SyncedLyricsPanel = lazy(() =>
  import('./SyncedLyricsPanel').then((m) => ({ default: m.SyncedLyricsPanel }))
);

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
  isFavoriteTrack?: boolean;
  isEnrichingMetadata: boolean;
  preferredStreamingQuality: StreamingQualityTier;
  deckModel?: VinylDeckModel;
  deckFinish?: VinylDeckFinish;
  tonearmMovementEnabled?: boolean;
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
  onRefreshSpotifyDevices?: () => Promise<void> | void;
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
  onToggleFavoriteTrack?: () => void;
  onRefreshRadioMetadata: () => void;
  onSelectTrackQuality: (trackId: string, tier: StreamingQualityTier) => void;
  onExploreRadioTag: (tag: string) => void;
  onOpenSourceView: (source: AudioSourceType) => void;
  onOpenKiosk?: () => void;
  onOpenCarMode?: () => void;
  onConnectionAction?: (kind: ConnectionActionKind, source?: ManagedSourceBucket) => void;
  onAttachYouTubeStage?: (el: HTMLElement | null) => void;
  /** Optional connected Spotify account tier (e.g. 'premium' | 'free') for source attribution */
  spotifyProduct?: string | null;
  /** Hide the embedded "Listening to last" shelf when HomeView renders the unified "Continue listening" shelf */
  hideRecentShelf?: boolean;
}

function formatSourceLabel(source: AudioSourceType): string {
  switch (source) {
    case 'radio':
      return 'Live Radio';
    case 'upnp':
      return 'Network server';
    case 'podcast':
      return 'Podcast';
    case 'audiobook':
      return 'Audiobook';
    case 'spotify':
      return 'Spotify';
    case 'mixcloud':
      return 'Mixcloud';
    case 'soundcloud':
      return 'SoundCloud';
    case 'apple-music':
      return 'Apple Music';
    case 'deezer':
      return 'Deezer';
    case 'amazon-music':
      return 'Amazon Music';
    case 'youtube-music':
      return 'YouTube Music';
    default:
      return 'This device';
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
  isFavoriteTrack,
  isEnrichingMetadata,
  preferredStreamingQuality,
  deckModel = 'direct-drive',
  deckFinish = 'black',
  tonearmMovementEnabled = true,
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
  onRefreshSpotifyDevices,
  onAddCustomOutput,
  onRemoveCustomOutput,
  onPlayTrack,
  onResumeRecentItem,
  onRemoveRecentItem,
  onAddToQueue,
  onSeek,
  onUpdateTrackLrc,
  onToggleFavoriteStation,
  onToggleFavoriteTrack,
  onRefreshRadioMetadata,
  onSelectTrackQuality,
  onExploreRadioTag,
  onOpenSourceView,
  onOpenKiosk,
  onOpenCarMode,
  onConnectionAction,
  onAttachYouTubeStage,
  spotifyProduct,
  hideRecentShelf = false,
}: NowPlayingStageProps) {

  const connectionSnapshot = useConnectionStatus();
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
  const [lookedUpVideo, setLookedUpVideo] = useState<MusicVideoLookupResult | null>(null);
  const youtubeStageAnchorRef = useRef<HTMLDivElement | null>(null);
  const heroStageRef = useRef<HTMLElement | null>(null);
  const [canSplitLyricsStage, setCanSplitLyricsStage] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1200 : false
  );

  useEffect(() => {
    const el = heroStageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const hasViewportWidth = typeof window !== 'undefined' ? window.innerWidth >= 1200 : true;
      setCanSplitLyricsStage(hasViewportWidth && el.clientWidth >= 980);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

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
  }, [currentTrack.id, currentTrack.spotifyUri, currentTrack.liveTrackTitle]);

  useEffect(() => {
    if (currentTrack.id === 'verlune-idle') {
      setSimilarStations([]);
      setPrimaryRadioTag('');
      setArtistContext(null);
      setIsLoadingContext(false);
      return;
    }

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
  const hasSyncedLyrics = useMemo(() => hasSubstantiveLyrics(lines), [lines]);

  useEffect(() => {
    if (!hasSyncedLyrics) {
      setIsLyricsOpen(false);
    }
  }, [hasSyncedLyrics]);

  const displayTitle = currentTrack.liveTrackTitle || currentTrack.title;
  const displayArtist = currentTrack.liveTrackArtist || currentTrack.artist;
  const isYouTubeMusicTrack = currentTrack.source === 'youtube-music';

  useEffect(() => {
    if (!onAttachYouTubeStage) return;
    if (!isYouTubeMusicTrack) {
      onAttachYouTubeStage(null);
      return;
    }
    onAttachYouTubeStage(youtubeStageAnchorRef.current);
    return () => {
      onAttachYouTubeStage(null);
    };
  }, [isYouTubeMusicTrack, onAttachYouTubeStage, currentTrack.id]);

  useEffect(() => {
    const isEligible =
      currentTrack.id !== 'verlune-idle-empty' &&
      currentTrack.id !== 'verlune-idle' &&
      currentTrack.source !== 'youtube-music' &&
      !currentTrack.videoUrl &&
      Boolean(displayTitle?.trim()) &&
      Boolean(displayArtist?.trim()) &&
      (!currentTrack.isLiveRadio || Boolean(currentTrack.liveTrackArtist));

    if (!isEligible) {
      setLookedUpVideo(null);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void lookupOfficialMusicVideo(displayArtist, displayTitle, controller.signal)
        .then((result) => {
          if (!cancelled) {
            setLookedUpVideo(result.found ? result : null);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setLookedUpVideo(null);
          }
        });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    currentTrack.id,
    currentTrack.source,
    currentTrack.videoUrl,
    currentTrack.isLiveRadio,
    currentTrack.liveTrackArtist,
    displayArtist,
    displayTitle,
  ]);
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

  const isDeckVisualizerActive =
    isEqEnabled &&
    visualizerSurface === 'deck-frame' &&
    visualizerMode !== 'analog-vu' &&
    visualizerMode !== 'linear-vu-optical';

  const isDirectDriveModel = deckModel === 'direct-drive';
  const deckFrameAspectClass = isYouTubeMusicTrack
    ? 'aspect-video min-h-[210px] min-w-[260px]'
    : isDirectDriveModel
      ? 'aspect-[1689/1325]'
      : 'aspect-[1110/847]';
  const deckFrameRadiusClass = isYouTubeMusicTrack
    ? 'rounded-2xl'
    : 'rounded-[5px]';

  const artworkNode = (sizeClass: string) => (
    <div className={`relative w-full ${sizeClass} select-none space-y-3`}>
      {/* Shared Frame: Exact Same Shape, Dimensions & Edge Roundness as Selected Deck (or Visible 16:9 Stage for YouTube Music) */}
      <div
        className={`lyssn-vinyl-deck @container/deck relative w-full overflow-hidden border ${deckFrameAspectClass} ${deckFrameRadiusClass} ${
          isYouTubeMusicTrack
            ? 'border-white/20 bg-black'
            : !isDeckVisualizerActive && isVinylDeckEnabled && deckFinish === 'silver'
              ? isLightSurface
                ? 'border-slate-900/25 bg-[#666C76]'
                : 'border-white/25 bg-[#666C76]'
              : isLightSurface
                ? 'border-black/25 bg-[#16171A]'
                : 'border-white/15 bg-[#16171A]'
        }`}
        style={{
          boxShadow:
            !isDeckVisualizerActive && isVinylDeckEnabled && deckFinish === 'silver' && isLightSurface && !isYouTubeMusicTrack
              ? isPlaying
                ? '0 24px 52px -14px rgba(15,23,42,0.44), inset 0 1px 0 0 rgba(255,255,255,0.42), inset 0 -1px 0 0 rgba(15,23,42,0.35)'
                : '0 20px 44px -14px rgba(15,23,42,0.38), inset 0 1px 0 0 rgba(255,255,255,0.38), inset 0 -1px 0 0 rgba(15,23,42,0.32)'
              : (isVinylDeckEnabled || isDeckVisualizerActive) && isPlaying
                ? '0 28px 64px -12px rgba(0,0,0,0.95), inset 0 1px 0 0 rgba(255,255,255,0.18), inset 0 -2px 12px rgba(0,0,0,0.85)'
                : '0 26px 64px -14px rgba(0,0,0,0.92), inset 0 1px 0 0 rgba(255,255,255,0.14)',
        }}
      >
        {isYouTubeMusicTrack ? (
          <div
            ref={youtubeStageAnchorRef}
            data-testid="youtube-stage-anchor"
            className="absolute inset-0 h-full w-full min-h-[200px] min-w-[260px] bg-black"
          />
        ) : (
        <AnimatePresence initial={false} mode="sync">
          {isDeckVisualizerActive ? (
            <motion.div
              key="deck-visualizer"
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className={`lyssn-vinyl-deck absolute inset-0 h-full w-full overflow-hidden ${deckFrameRadiusClass} bg-[#0A0B0F]`}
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
                trackKey={`${currentTrack.id}:${currentTrack.spotifyUri ?? ''}:${currentTrack.liveTrackTitle ?? ''}`}
                audioProfile={currentTrack.audioProfile}
              />
            </motion.div>
          ) : !isVinylDeckEnabled ? (
            /* Disabled Vinyl Deck -> Normal Plain Artwork Fitted to the Exact Selected Deck Shape & Edge Roundness */
            <motion.div
              key="plain-artwork"
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className={`absolute inset-0 h-full w-full overflow-hidden ${deckFrameRadiusClass} bg-[#0C0D10]`}
            >
              {currentTrack.coverUrl ? (
                <img
                  src={currentTrack.coverUrl}
                  alt={`${currentTrack.title} album cover`}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    if (
                      !currentTrack.isLiveRadio ||
                      e.currentTarget.dataset.fallbackFor === currentTrack.coverUrl
                    ) {
                      return;
                    }
                    e.currentTarget.dataset.fallbackFor = currentTrack.coverUrl;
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
                  <Disc3 className="h-[18.69cqw] w-[18.69cqw] text-white/40" />
                </div>
              )}

              {/* Subtle Inner Edge Highlight */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 ${deckFrameRadiusClass} ring-1 ring-inset ring-white/15`}
              />
            </motion.div>
          ) : deckModel === 'direct-drive' ? (
            /* Enabled Vinyl Deck 2 -> 1:1 Direct-Drive Turntable with 4-Row Strobe Rim, S-Shaped Tonearm & Verlune Silkscreen */
            <DirectDriveVinylDeck
              key="vinyl-deck-direct-drive"
              track={currentTrack}
              station={station}
              isPlaying={isPlaying}
              duration={duration}
              externalTime={currentTime}
              deckFinish={deckFinish}
              tonearmMovementEnabled={tonearmMovementEnabled}
            />
          ) : (
            /* Enabled Vinyl Deck 1 -> Top-Down Matte-Black / Silver Hi-Fi Turntable Plinth Deck with Rotating Vinyl Disc */
            <StudioVinylDeck
              key="vinyl-deck-studio"
              track={currentTrack}
              station={station}
              isPlaying={isPlaying}
              duration={duration}
              externalTime={currentTime}
              deckFinish={deckFinish}
              isLightSurface={isLightSurface}
              tonearmMovementEnabled={tonearmMovementEnabled}
            />
          )}
        </AnimatePresence>
        )}
      </div>

      {/* Vinyl Deck & EQ Toggle Pill Buttons (or Visible YouTube Stage Badge) Underneath Deck/Artwork */}
      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-0.5">
        {isYouTubeMusicTrack ? (
          <div className="inline-flex min-h-[36px] sm:min-h-[40px] items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-1.5 text-xs font-medium text-white/85 whitespace-nowrap">
            <Film className="h-3.5 w-3.5 text-[#FF4E45]" />
            <span>YouTube Music Video Stage · Official Player</span>
          </div>
        ) : (
          <>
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
                  isVinylDeckEnabled && isPlaying ? 'animate-spin motion-reduce:animate-none' : ''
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
          </>
        )}

        {/* Mobile Volume Ghost Pill (Invisible at rest — reveals pill tap gesture) */}
        <div className="flex sm:hidden items-center shrink-0">
          <VolumeKnobPopover
            volume={volume}
            muted={muted}
            onVolumeChange={onVolumeChange}
            onToggleMute={onToggleMute}
            align="center"
            variant="ghost-pill"
            buttonClassName="h-11 px-3.5"
          />
        </div>

        <button
          type="button"
          onClick={() => setIsMobileOutputOpen(true)}
          aria-label="Select audio output"
          data-tap-feedback="true"
          className={`verlune-hero-ghost-pill flex sm:hidden h-11 w-11 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
            isMobileOutputOpen ||
            (activeOutputId !== 'browser-webaudio' &&
              activeOutputId !== 'google-cast-active-session')
              ? 'verlune-hero-ghost-pill-active text-white'
              : 'text-white/85 hover:text-white'
          }`}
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
              onRefreshSpotifyDevices={onRefreshSpotifyDevices}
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
        <span>{formatQualitySelectorPillLabel(currentTrack)}</span>
        <ChevronDown className="h-3.5 w-3.5 text-white/80" />
      </button>

      {showQualityMenu && (
        <div className="tvos-glass-elevated absolute left-0 top-[calc(100%+8px)] z-30 w-64 max-w-[calc(100vw-2rem)] rounded-2xl p-2 text-left shadow-2xl">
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
                      {formatQualityOptionSpec(q)}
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
      {formatUnifiedTrackSignalLine(currentTrack, { uppercase: true })}
    </span>
  );

  const effectiveVideoYoutubeId = !isYouTubeMusicTrack
    ? lookedUpVideo?.youtubeVideoId
    : undefined;
  const effectiveVideoUrl =
    currentTrack.videoUrl || (!effectiveVideoYoutubeId ? lookedUpVideo?.videoUrl : undefined);
  const hasVideoCapability =
    !isYouTubeMusicTrack &&
    Boolean(effectiveVideoUrl || effectiveVideoYoutubeId || currentTrack.hasVideo);
  const isSideBySideLyricsActive = Boolean(isLyricsOpen && hasSyncedLyrics && canSplitLyricsStage);

  const deckColumnSizeClass = isSideBySideLyricsActive
    ? isDirectDriveModel
      ? 'w-full max-w-[min(392px,42dvh)]'
      : 'w-full max-w-[min(340px,38dvh)]'
    : isDirectDriveModel
      ? 'max-w-[min(432px,68dvh)] sm:max-w-[min(456px,68dvh)] @min-[860px]/stage:w-[min(376px,66dvh)] @min-[860px]/stage:max-w-[min(376px,66dvh)] @min-[1040px]/stage:w-[min(460px,66dvh)] @min-[1040px]/stage:max-w-[min(460px,66dvh)] @min-[1140px]/stage:w-[min(494px,66dvh)] @min-[1140px]/stage:max-w-[min(494px,66dvh)] @min-[1220px]/stage:w-[min(514px,66dvh)] @min-[1220px]/stage:max-w-[min(514px,66dvh)]'
      : 'max-w-[min(360px,60dvh)] sm:max-w-[min(380px,60dvh)] @min-[860px]/stage:w-[min(330px,58dvh)] @min-[860px]/stage:max-w-[min(330px,58dvh)] @min-[1040px]/stage:w-[min(400px,58dvh)] @min-[1040px]/stage:max-w-[min(400px,58dvh)] @min-[1100px]/stage:w-[min(428px,58dvh)] @min-[1100px]/stage:max-w-[min(428px,58dvh)]';

  return (
    <div
      className={`mx-auto ${
        isDirectDriveModel ? 'max-w-[1360px]' : 'max-w-[1320px]'
      } px-3.5 sm:px-6 pt-3 sm:pt-5 lg:pt-6 pb-8 sm:pb-12 space-y-10 sm:space-y-14 lg:space-y-16`}
    >
      {/* Unified Radio-Station Template Now Playing Stage (Container-Responsive Across All Widths & Sidebar States) */}
      <section
        ref={heroStageRef}
        aria-label="Now Playing"
        className={`verlune-hero-stage @container/stage mx-auto transition-[max-width] duration-300 ${
          isSideBySideLyricsActive
            ? 'max-w-[1320px]'
            : isDirectDriveModel
              ? 'max-w-[1220px]'
              : 'max-w-[1120px]'
        } @min-[860px]/stage:min-h-[min(460px,68dvh)] flex flex-col justify-center`}
      >
        <div
          className={
            isSideBySideLyricsActive
              ? 'grid w-full grid-cols-[minmax(360px,460px)_minmax(0,1fr)] items-stretch gap-8 xl:gap-11'
              : 'flex w-full flex-col @min-[860px]/stage:flex-row items-stretch @min-[860px]/stage:items-start gap-4 sm:gap-7 @min-[860px]/stage:gap-8 @min-[1040px]/stage:gap-11'
          }
        >
          <div
            className={
              isSideBySideLyricsActive
                ? 'flex min-w-0 flex-col gap-5'
                : 'contents'
            }
          >
          {/* Focal Top-Down Hi-Fi Turntable Deck or Plain Static Album Cover + Vinyl Deck / EQ Pills */}
          {/* Stacked (<860px stage): order-2 sits directly above Playback Controls (order-3); 2-col (>=860px): left column */}
          <div
            className={
              isSideBySideLyricsActive
                ? `w-full ${deckColumnSizeClass} shrink-0`
                : `order-2 @min-[860px]/stage:order-none w-full ${deckColumnSizeClass} shrink-0 mx-auto @min-[860px]/stage:mx-0 ${
                    isDirectDriveModel
                      ? '@min-[860px]/stage:pt-3 @min-[1040px]/stage:pt-5'
                      : '@min-[860px]/stage:pt-4 @min-[1040px]/stage:pt-7'
                  }`
            }
          >
            {artworkNode(deckColumnSizeClass)}
          </div>

          {/* Right Column on Wide Stage; Flat Ordered Blocks on Narrow/Stacked Stage (`contents @min-[860px]/stage:flex`) */}
          <div
            className={
              isSideBySideLyricsActive
                ? 'flex min-w-0 flex-col gap-4 text-left'
                : 'contents @min-[860px]/stage:flex @min-[860px]/stage:flex-1 @min-[860px]/stage:min-w-0 @min-[860px]/stage:flex-col @min-[860px]/stage:gap-5 text-left'
            }
          >
            {/* Stacked Order 1: Track Header (Broadcast / Format Status, Station Anchor & On-Air Metadata) */}
            <div className="order-1 @min-[860px]/stage:order-1 min-w-0 space-y-2.5 sm:space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center justify-start gap-2 text-xs text-[#D1D5DB]">
                  {currentTrack.isLiveRadio ? (
                    <>
                      {(() => {
                        const phase = connectionSnapshot.activePhase;
                        const isBufferingOrReconnecting =
                          phase === 'connecting' ||
                          phase === 'buffering' ||
                          phase === 'retrying';
                        const isOffline =
                          phase === 'lost-connection' ||
                          phase === 'error' ||
                          phase === 'audio-blocked' ||
                          phase === 'no-device' ||
                          phase === 'no-credentials';

                        const statusDotClass = isBufferingOrReconnecting
                          ? 'bg-amber-400 animate-pulse'
                          : isOffline
                            ? 'bg-zinc-500'
                            : isPlaying
                              ? 'bg-rose-500'
                              : 'bg-white/35';

                        const statusTextClass = isBufferingOrReconnecting
                          ? 'text-amber-200'
                          : isOffline
                            ? 'text-[#9CA3AF]'
                            : isPlaying
                              ? 'text-white/95'
                              : 'text-[#9CA3AF]';

                        const statusLabel = isBufferingOrReconnecting
                          ? phase === 'retrying'
                            ? 'Reconnecting'
                            : phase === 'connecting'
                              ? 'Connecting'
                              : 'Buffering'
                          : isOffline
                            ? 'Offline'
                            : isPlaying
                              ? 'On Air'
                              : 'Paused';

                        return (
                          <span
                            data-connection-phase={phase}
                            title={`Broadcast status: ${statusLabel}`}
                            className={`inline-flex items-center gap-2 font-mono-tabular font-semibold tracking-wider uppercase whitespace-nowrap transition-colors ${statusTextClass}`}
                          >
                            <span
                              aria-hidden="true"
                              className={`h-2 w-2 rounded-full transition-colors ${statusDotClass}`}
                            />
                            <span>{statusLabel}</span>
                          </span>
                        );
                      })()}
                      {(() => {
                        const radioTech = formatTechnicalSpecOnly(currentTrack);
                        return radioTech ? (
                          <>
                            <span aria-hidden="true" className="text-white/30">
                              ·
                            </span>
                            <span className="font-mono-tabular text-[#9CA3AF] whitespace-nowrap">
                              {radioTech}
                            </span>
                          </>
                        ) : null;
                      })()}
                      {hasMultipleQualities && (
                        <>
                          <span aria-hidden="true" className="text-white/25">
                            ·
                          </span>
                          {qualitySelectorNode}
                        </>
                      )}
                    </>
                  ) : hasMultipleQualities ? (
                    <>
                      {qualitySelectorNode}
                      {(() => {
                        const techLine = formatTechnicalSpecOnly(currentTrack);
                        return techLine ? (
                          <>
                            <span aria-hidden="true" className="text-white/25">
                              ·
                            </span>
                            <span className="font-mono-tabular text-[#9CA3AF]">
                              {techLine}
                            </span>
                          </>
                        ) : null;
                      })()}
                    </>
                  ) : (
                    qualitySelectorNode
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
                      data-tap-feedback="true"
                      className={`verlune-hero-ghost-pill inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                        isLyricsOpen
                          ? 'verlune-hero-ghost-pill-active text-white'
                          : 'text-[#D1D5DB] hover:text-white'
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
                      title={
                        isVideoOpen
                          ? 'Hide music video'
                          : lookedUpVideo?.found
                            ? `Watch official music video (${lookedUpVideo.sourceLabel})`
                            : 'Show track video'
                      }
                      aria-label={isVideoOpen ? 'Hide music video' : 'Watch official music video'}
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

                  {currentTrack.id !== 'verlune-idle-empty' && (() => {
                    const isSaved = isFavoriteTrack ?? isFavoriteStation;
                    const handleToggleSaved = onToggleFavoriteTrack ?? onToggleFavoriteStation;
                    return (
                      <motion.button
                        type="button"
                        animate={{ scale: isSaved ? 1.05 : 1 }}
                        whileTap={{ scale: 0.94 }}
                        transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                        onClick={handleToggleSaved}
                        title={isSaved ? 'Remove from favourites' : 'Save to favourites'}
                        aria-label={isSaved ? 'Remove from favourites' : 'Save to favourites'}
                        aria-pressed={isSaved}
                        data-tap-feedback="true"
                        className={`verlune-hero-ghost-pill inline-flex min-h-[36px] sm:min-h-[40px] items-center gap-1.5 rounded-full border px-3 sm:px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                          isSaved
                            ? 'verlune-hero-ghost-pill-active text-white'
                            : 'text-[#D1D5DB] hover:text-white'
                        }`}
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${
                            isSaved ? 'fill-rose-400 text-rose-400' : ''
                          }`}
                        />
                        <span>{isSaved ? 'Saved' : 'Save'}</span>
                      </motion.button>
                    );
                  })()}

                  {currentTrack.isLiveRadio && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={onRefreshRadioMetadata}
                      disabled={isEnrichingMetadata}
                      title="Refresh now-playing metadata"
                      aria-label="Refresh now-playing metadata"
                      data-tap-feedback="true"
                      className="verlune-hero-ghost-pill inline-flex min-h-[36px] sm:min-h-[40px] items-center gap-1.5 rounded-full border px-3 sm:px-3.5 py-1.5 text-xs font-medium text-white/90 hover:text-white transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${
                          isEnrichingMetadata ? 'animate-spin' : ''
                        }`}
                      />
                      <span className="hidden xs:inline">Identify</span>
                    </motion.button>
                  )}

                  {!currentTrack.isLiveRadio && (
                    <ConnectionStatusBadge variant="stage" onAction={onConnectionAction} />
                  )}

                  {onOpenCarMode && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={onOpenCarMode}
                      title="Car mode (high-contrast driving controls)"
                      aria-label="Open Car mode driving controls"
                      data-tap-feedback="true"
                      className="verlune-hero-ghost-pill inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border text-[#D1D5DB] hover:text-white transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <CarFront className="h-4 w-4" />
                    </motion.button>
                  )}

                  {onOpenKiosk && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={onOpenKiosk}
                      title="Fullscreen kiosk mode (F)"
                      aria-label="Enter fullscreen kiosk mode"
                      data-tap-feedback="true"
                      className="verlune-hero-ghost-pill inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border text-[#D1D5DB] hover:text-white transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                    >
                      <Maximize2 className="h-4 w-4" />
                    </motion.button>
                  )}
                </div>
              </div>

              {/* Primary Display Typography & Unboxed Station Anchor / Track Title */}
              {currentTrack.isLiveRadio ? (
                <div className="space-y-1">
                  <h1
                    className={`font-display font-bold leading-[1.12] tracking-[-0.03em] text-white text-balance ${
                      isSideBySideLyricsActive
                        ? 'text-2xl xl:text-[2rem]'
                        : 'text-2xl sm:text-4xl lg:text-[3rem]'
                    }`}
                  >
                    {stationDisplayName}
                  </h1>

                  {stationSubLine && (
                    <p className="text-xs sm:text-sm tracking-wide text-[#9CA3AF] capitalize truncate">
                      {stationSubLine}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-1 sm:space-y-2">
                  <h1
                    className={`font-display font-bold leading-[1.12] tracking-[-0.03em] text-white text-balance ${
                      isSideBySideLyricsActive
                        ? 'text-2xl xl:text-[2rem]'
                        : 'text-xl sm:text-4xl lg:text-[3rem]'
                    }`}
                  >
                    {displayTitle}
                  </h1>
                  <p
                    className={`text-white/75 font-medium truncate ${
                      isSideBySideLyricsActive ? 'text-sm sm:text-base' : 'text-sm sm:text-lg'
                    }`}
                  >
                    <span>{displayArtist}</span>
                    <span className="mx-2 text-white/30" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#9CA3AF]">{currentTrack.album}</span>
                  </p>
                  <SourceLine
                    track={currentTrack}
                    isPlaying={isPlaying}
                    spotifyProduct={spotifyProduct}
                    showDetail
                    className="pt-0.5"
                  />
                </div>
              )}
            </div>

            {/* Mobile Portrait Order 3 (directly below Vinyl Deck / Album Artwork); >=640px & 2-Col Order 1 (directly below Station Brand & Genres) */}
            {currentTrack.isLiveRadio && (isTrackLiveState || isShowLiveState) && (
              <div className="order-3 sm:order-1 @min-[860px]/stage:order-1 min-w-0 sm:-mt-4 @min-[860px]/stage:-mt-2 border-t border-white/10 pt-3 space-y-1">
                {isTrackLiveState ? (
                  <>
                    <p className="text-[11px] font-medium text-[#9CA3AF]">
                      Now Playing
                    </p>
                    <p className="font-display text-lg sm:text-2xl font-semibold text-white leading-snug text-balance">
                      {currentTrack.liveTrackTitle}
                    </p>
                    {(currentTrack.liveTrackArtist ||
                      resolvedTrackAlbum ||
                      resolvedTrackYear) && (
                      <p className="text-sm sm:text-base text-white/80 truncate">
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
                  </>
                ) : (
                  <>
                    <p className="text-[11px] font-medium text-[#9CA3AF]">
                      On Air Show
                    </p>
                    <p className="font-display text-lg sm:text-xl font-semibold text-white leading-snug text-balance">
                      {currentTrack.liveShowName}
                    </p>
                    {currentTrack.livePresenter && (
                      <p className="text-sm text-[#9CA3AF] truncate">
                        {currentTrack.livePresenter}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Stacked Order 4: Integrated Hero Playback Transport; 2-Col Order 3 below Visualiser */}
            <div className="order-4 @min-[860px]/stage:order-3 min-w-0">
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
                onRefreshSpotifyDevices={onRefreshSpotifyDevices}
                onAddCustomOutput={onAddCustomOutput}
                onRemoveCustomOutput={onRemoveCustomOutput}
              />
            </div>

            {/* Stacked Order 5: Integrated 60fps Frequency Visualizer; 2-Col Order 2 above Transport */}
            <AnimatePresence initial={false}>
              {isEqEnabled && (
                <motion.div
                  key="eq-visualizer-panel"
                  initial={{ opacity: 0, height: 0, overflow: 'hidden' }}
                  animate={{
                    opacity: 1,
                    height: 'auto',
                    transitionEnd: { overflow: 'visible' },
                  }}
                  exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="order-5 @min-[860px]/stage:order-2 min-w-0 pt-0.5"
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
                    trackKey={`${currentTrack.id}:${currentTrack.spotifyUri ?? ''}:${currentTrack.liveTrackTitle ?? ''}`}
                    audioProfile={currentTrack.audioProfile}
                    canSyncLiveAudio={canSyncLiveAudio}
                    isLiveAudioSynced={isLiveAudioSynced}
                    onToggleLiveAudioSync={onToggleLiveAudioSync}
                    onModeChange={onVisualizerModeChange}
                  />
                </motion.div>
              )}
            </AnimatePresence>

          </div>
          </div>

          {/* Wide Desktop Side-by-Side Synced Lyrics Stage (>= 1200px) */}
          <AnimatePresence>
            {isSideBySideLyricsActive && (
              <motion.aside
                key="side-by-side-lyrics-stage"
                aria-label="Synced Lyrics"
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
                className="tvos-glass relative flex h-[min(640px,76dvh)] min-h-[460px] flex-col overflow-hidden rounded-3xl border border-white/12 px-5 py-4"
              >
                <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <MicVocal className="h-4 w-4 text-white/80 shrink-0" />
                    <span className="font-display text-sm font-semibold text-white truncate">
                      Synced Lyrics
                    </span>
                    <span className="text-xs text-[#9CA3AF] truncate">
                      · Click any line to seek
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsLyricsOpen(false)}
                    aria-label="Close lyrics panel"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 border border-white/15 text-white/80 hover:bg-white/20 hover:text-white transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="min-h-0 flex-1">
                  <Suspense fallback={null}>
                    <SyncedLyricsPanel
                      track={currentTrack}
                      variant="stage"
                      onSeek={onSeek}
                      onUpdateLrc={(lrc) => onUpdateTrackLrc(currentTrack.id, lrc)}
                    />
                  </Suspense>
                </div>
              </motion.aside>
            )}
          </AnimatePresence>
        </div>

        {/* On-Demand Expandable Synced Lyrics (Below-the-Fold Fallback on < 1200px) or Track Video Drawer */}
        <AnimatePresence>
          {isLyricsOpen && hasSyncedLyrics && !isSideBySideLyricsActive && (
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
                <Suspense fallback={null}>
                  <SyncedLyricsPanel
                    track={currentTrack}
                    variant="drawer"
                    onSeek={onSeek}
                    onUpdateLrc={(lrc) => onUpdateTrackLrc(currentTrack.id, lrc)}
                  />
                </Suspense>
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
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/85 min-w-0">
                    <Film className="h-4 w-4 shrink-0 text-[#FF4E45]" />
                    <span className="truncate">
                      Official Music Video · {displayTitle}
                    </span>
                    {lookedUpVideo?.sourceLabel && (
                      <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-medium text-white/75">
                        {lookedUpVideo.sourceLabel}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {effectiveVideoYoutubeId && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsVideoOpen(false);
                          onPlayTrack(
                            youtubeItemToTrack({
                              id: `youtube:${effectiveVideoYoutubeId}`,
                              videoId: effectiveVideoYoutubeId,
                              title: lookedUpVideo?.title || displayTitle,
                              artist: lookedUpVideo?.artist || displayArtist,
                              channelTitle: lookedUpVideo?.artist || displayArtist,
                              channelUrl: lookedUpVideo?.externalUrl || '',
                              url: `https://www.youtube.com/watch?v=${effectiveVideoYoutubeId}`,
                              coverUrl:
                                lookedUpVideo?.coverUrl ||
                                currentTrack.coverUrl ||
                                `https://i.ytimg.com/vi/${effectiveVideoYoutubeId}/hqdefault.jpg`,
                              durationSeconds: lookedUpVideo?.durationSeconds || 0,
                              isMusicVideo: true,
                            })
                          );
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>Play on Main Deck</span>
                      </button>
                    )}
                    {lookedUpVideo?.externalUrl && (
                      <a
                        href={lookedUpVideo.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-white/80 hover:bg-white/15 hover:text-white transition-colors"
                      >
                        <span>Open</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsVideoOpen(false)}
                      aria-label="Close video panel"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/10 border border-white/15 text-white/80 hover:bg-white/20 hover:text-white transition-colors"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                {effectiveVideoYoutubeId ? (
                  <iframe
                    src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(effectiveVideoYoutubeId)}?rel=0&modestbranding=1&playsinline=1`}
                    title={`${displayTitle} — Official Music Video`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="aspect-video w-full min-h-[200px] rounded-2xl border-0 bg-black"
                  />
                ) : effectiveVideoUrl ? (
                  <video
                    src={effectiveVideoUrl}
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

      {/* Listening to last — tvOS Continue Listening Collections & Stations Shelf (hidden when HomeView renders unified Continue listening) */}
      {!hideRecentShelf && (
      <section aria-label="Listening to last" className="space-y-6 pt-2">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-white">
              Listening to last
            </h2>
            <p className="mt-1 text-sm text-[#9CA3AF]">
              Pick up your previous album, playlist, artist mix, or live radio station right where you left off
            </p>
          </div>
        </div>

        {(() => {
          const currentCollection = resolveTrackCollection(currentTrack);
          const recentCollections = recentItems
            .map((item) => ({
              item,
              collection: resolveTrackCollection(item.track, item),
            }))
            .filter(
              (
                entry
              ): entry is {
                item: RecentPlaybackItem;
                collection: NonNullable<ReturnType<typeof resolveTrackCollection>>;
              } => entry.collection !== null
            )
            .slice(0, 8);

          if (recentCollections.length === 0) {
            return (
              <div className="tvos-glass rounded-2xl px-6 py-5 text-sm text-[#9CA3AF]">
                Albums, playlists, and live radio stations you listen to will appear here so you can resume any collection with one click.
              </div>
            );
          }

          return (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
              {recentCollections.map(({ item, collection }) => {
                const { track, playedAt } = item;
                const isCurrent = Boolean(
                  currentCollection && currentCollection.key === collection.key
                );
                const filteredRadioTags = cleanStationTags(
                  track.radioStation?.tags,
                  track.radioStation?.country,
                  track.radioStation?.countrycode
                );
                const recentTitle = collection.title;
                const recentCoverUrl = collection.coverUrl || track.coverUrl;
                const recentSubtitle =
                  collection.type === 'radio'
                    ? track.liveShowName
                      ? track.livePresenter
                        ? `${track.liveShowName} · ${track.livePresenter}`
                        : track.liveShowName
                      : filteredRadioTags.slice(0, 3).join(' · ') || 'Live Radio Station'
                    : collection.subtitle &&
                        collection.subtitle.toLowerCase() !== collection.typeLabel.toLowerCase()
                      ? `${collection.typeLabel} · ${collection.subtitle}`
                      : collection.typeLabel;

                const isActivelyStreaming = isCurrent && isPlaying;

                return (
                  <div
                    key={collection.key}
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
                    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-white/[0.03]">
                      <button
                        type="button"
                        onClick={() => onResumeRecentItem(item)}
                        aria-label={`Resume ${recentTitle}`}
                        className="verlune-artwork-trigger block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                      >
                        {recentCoverUrl ? (
                          <img
                            src={recentCoverUrl}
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
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveRecentItem(collection.key)}
                        aria-label={`Remove ${recentTitle} from Listening to last`}
                        title="Remove from Listening to last"
                        className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white/80 opacity-0 [@media(hover:none)]:opacity-90 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-black/85 hover:text-white transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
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
                        <p className="mt-0.5 text-xs text-white/85 truncate">
                          {recentSubtitle}
                        </p>
                        <p className="mt-1.5 font-mono-tabular text-[11px] text-[#9CA3AF] truncate">
                          {formatRelativeTime(playedAt)}
                          {collection.type !== 'radio' &&
                            typeof collection.trackCount === 'number' &&
                            collection.trackCount > 0 && (
                              <>
                                <span aria-hidden="true"> · </span>
                                {collection.trackCount}{' '}
                                {collection.trackCount === 1 ? 'track' : 'tracks'}
                              </>
                            )}
                        </p>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </section>
      )}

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
                          ? ` · ${station.tags.slice(0, 4).join(', ')}`
                          : ' · Internet Radio'}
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
                            className="verlune-artwork-trigger relative h-12 w-12 sm:h-16 sm:w-16 shrink-0 overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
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
                            className="verlune-dock-plain-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white active:scale-90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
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
                      {formatTechnicalSpecOnly(currentTrack, { includeStreamType: true }) ||
                        (extractEffectiveBitrateKbps(currentTrack)
                          ? formatBitrateKbps(extractEffectiveBitrateKbps(currentTrack))
                          : currentTrack.qualityBadge)}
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
                      className="verlune-artwork-trigger relative h-16 w-16 shrink-0 overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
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
                      className="verlune-dock-plain-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#9CA3AF] hover:text-white active:scale-90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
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
