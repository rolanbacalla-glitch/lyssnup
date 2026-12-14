import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Activity,
  BookOpen,
  CarFront,
  Check,
  ChevronDown,
  Disc3,
  Footprints,
  Gauge,
  Globe,
  Heart,
  Image as ImageIcon,
  Info,
  ListMusic,
  MessageSquareQuote,
  Moon,
  Pause,
  Play,
  Radio,
  Repeat,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Speaker,
  X,
} from 'lucide-react';
import {
  SLEEP_TIMER_PRESET_MINUTES,
  type SleepTimerMode,
} from '../hooks/useSleepTimer';
import {
  fetchArtistAndTrackContext,
  fetchSimilarRadioStations,
  type ContextualArtistInfo,
} from '../services/contextualInfoService';
import type { GoogleCastStatus } from '../services/googleCastService';
import { usePlaybackTime } from '../services/playbackTimeStore';
import {
  stationToTrack,
  type RadioStationWithQualities,
} from '../services/radioBrowserService';
import { PLAYBACK_SPEED_STEPS } from '../services/spokenWordService';
import type {
  AudioSettings,
  ColorPalette,
  OutputDevice,
  OutputProtocolType,
  StreamingQualityTier,
  Track,
  VinylDeckFinish,
  VinylDeckModel,
} from '../types/media';
import { findActiveChapter } from '../utils/audiobookChapterParser';
import {
  formatQualityOptionSpec,
  formatTechnicalSpecOnly,
} from '../utils/audioSpecFormatter';
import { formatTime, hasSubstantiveLyrics, parseLRC } from '../utils/lrcParser';
import { generateStationBrandArtwork } from '../utils/stationArtwork';
import { AmbientMeshBackground } from './AmbientMeshBackground';
import { AnalogVuMeter } from './AnalogVuMeter';
import { DirectDriveVinylDeck } from './DirectDriveVinylDeck';
import { RoonOutputSelectorPopover } from './RoonOutputSelectorPopover';
import { SourceLine } from './SourceLine';
import { SyncedLyricsPanel } from './SyncedLyricsPanel';
import { TrackProgressScrubber } from './TrackProgressScrubber';
import type { ConnectionActionKind, ManagedSourceBucket } from '../services/connectionStatusStore';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';
import { StudioVinylDeck } from './StudioVinylDeck';
import { VolumeKnobPopover } from './VolumeKnobPopover';

type MobileHeroStageMode = 'cover' | 'vinyl' | 'visualizer' | 'lyrics' | 'queue';
type MobileDrawerTab = 'lyrics' | 'queue' | 'info' | 'quality' | 'speed' | 'sleep' | 'chapters' | null;

const MobileChaptersList: React.FC<{
  chapters: NonNullable<Track['chapters']>;
  onSelectChapter: (startTime: number) => void;
}> = ({ chapters, onSelectChapter }) => {
  const currentTime = usePlaybackTime();
  const activeChapter = findActiveChapter(chapters, currentTime);

  return (
    <div className="space-y-2">
      {chapters.map((ch, idx) => {
        const isCurrent = activeChapter?.id === ch.id;
        return (
          <button
            key={ch.id}
            type="button"
            onClick={() => onSelectChapter(ch.startTime)}
            className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-colors ${
              isCurrent
                ? 'border-white bg-white text-[#070709] font-semibold'
                : 'border-white/10 bg-white/[0.04] text-[#D1D5DB] hover:bg-white/10'
            }`}
          >
            <span className="text-sm truncate">
              {idx + 1}. {ch.title}
            </span>
            <span
              className={`font-mono-tabular text-xs shrink-0 ${
                isCurrent ? 'text-[#070709]/80' : 'text-[#9CA3AF]'
              }`}
            >
              {formatTime(ch.startTime)}
            </span>
          </button>
        );
      })}
    </div>
  );
};

const STAGE_MODE_STORAGE_KEY = 'verlune_mobile_hero_stage_mode';

interface MobileNowPlayingViewProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track;
  palette?: ColorPalette;
  luminance?: number;
  theme?: AudioSettings['theme'];
  deckModel?: VinylDeckModel;
  deckFinish?: VinylDeckFinish;
  tonearmMovementEnabled?: boolean;
  analyser?: AnalyserNode | null;
  useOrganicWaveFallback?: boolean;
  preferredStreamingQuality?: StreamingQualityTier;
  isPlaying: boolean;
  currentTime?: number;
  duration: number;
  volume?: number;
  muted?: boolean;
  shuffle?: boolean;
  repeat?: 'off' | 'all' | 'one';
  isFavourite?: boolean;
  outputDevices?: OutputDevice[];
  activeOutputId?: string;
  isScanningOutputs?: boolean;
  castStatus?: GoogleCastStatus;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek?: (seconds: number) => void;
  onVolumeChange?: (volume: number) => void;
  onToggleMute?: () => void;
  onToggleShuffle?: () => void;
  onCycleRepeat?: () => void;
  onToggleFavourite?: () => void;
  onOpenQueue?: () => void;
  onOpenOutput?: () => void;
  onOpenCarMode?: () => void;
  playbackSpeed?: number;
  onChangePlaybackSpeed?: (rate: number) => void;
  onSkipBackward?: (seconds?: number) => void;
  onSkipForward?: (seconds?: number) => void;
  sleepTimerMode?: SleepTimerMode;
  sleepTimerLabel?: string | null;
  onSetSleepTimerMinutes?: (minutes: number) => void;
  onSetSleepTimerEndOfTrack?: () => void;
  onCancelSleepTimer?: () => void;
  onPlayTrack?: (track: Track) => void;
  onSelectTrackQuality?: (trackId: string, tier: StreamingQualityTier) => void;
  onUpdateTrackLrc?: (trackId: string, lrc: string) => void;
  onTriggerGoogleCast?: () => void;
  onDisconnectGoogleCast?: () => void;
  onSelectOutput?: (id: string) => void;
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
  onConnectionAction?: (kind: ConnectionActionKind, source?: ManagedSourceBucket) => void;
  /** Optional connected Spotify account tier (e.g. 'premium' | 'free') for source attribution */
  spotifyProduct?: string | null;
  /** Optional playback queue for inline swipeable / bottom-sheet queue view */
  queue?: Track[];
  /** Optional index of the currently playing track inside `queue` */
  currentQueueIndex?: number;
}

export const MobileNowPlayingView: React.FC<MobileNowPlayingViewProps> = ({
  isOpen,
  onClose,
  track,
  palette,
  luminance,
  theme = 'default',
  deckModel = 'direct-drive',
  deckFinish = 'black',
  tonearmMovementEnabled = true,
  analyser = null,
  useOrganicWaveFallback = true,
  preferredStreamingQuality = 'best',
  isPlaying,
  currentTime,
  duration,
  volume = 0.8,
  muted = false,
  shuffle = false,
  repeat = 'off',
  isFavourite = false,
  outputDevices = [],
  activeOutputId = 'browser-webaudio',
  isScanningOutputs = false,
  castStatus,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavourite,
  onOpenQueue,
  onOpenOutput,
  onOpenCarMode,
  playbackSpeed = 1,
  onChangePlaybackSpeed,
  onSkipBackward,
  onSkipForward,
  sleepTimerMode = 'off',
  sleepTimerLabel = null,
  onSetSleepTimerMinutes,
  onSetSleepTimerEndOfTrack,
  onCancelSleepTimer,
  onPlayTrack,
  onSelectTrackQuality,
  onUpdateTrackLrc,
  onTriggerGoogleCast,
  onDisconnectGoogleCast,
  onSelectOutput,
  onScanOutputs,
  onRefreshSpotifyDevices,
  onAddCustomOutput,
  onRemoveCustomOutput,
  onConnectionAction,
  spotifyProduct,
  queue,
  currentQueueIndex,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [showOutputMenu, setShowOutputMenu] = useState(false);
  const [drawerTab, setDrawerTab] = useState<MobileDrawerTab>(null);
  const [isWalkFocusMode, setIsWalkFocusMode] = useState(false);
  const [stageMode, setStageMode] = useState<MobileHeroStageMode>(() => {
    try {
      const saved = window.localStorage.getItem(STAGE_MODE_STORAGE_KEY);
      if (saved === 'cover' || saved === 'vinyl' || saved === 'visualizer') {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return 'vinyl';
  });

  // Swipe-down-to-dismiss state
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dismissTouchRef = useRef<{ startY: number; startX: number; active: boolean } | null>(null);
  // Horizontal swipe state for hero stage mode switching
  const stageSwipeRef = useRef<{ startX: number; startY: number } | null>(null);
  const outputButtonRef = useRef<HTMLButtonElement>(null);

  // Lazy-loaded Info drawer data (only fetched when user opens Info drawer on mobile!)
  const [artistContext, setArtistContext] = useState<ContextualArtistInfo | null>(null);
  const [similarStations, setSimilarStations] = useState<RadioStationWithQualities[]>([]);
  const [isLoadingInfo, setIsLoadingInfo] = useState(false);

  const handleSetStageMode = (next: MobileHeroStageMode) => {
    setStageMode(next);
    if (next === 'cover' || next === 'vinyl' || next === 'visualizer') {
      try {
        window.localStorage.setItem(STAGE_MODE_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setShowOutputMenu(false);
      setDrawerTab(null);
      setDragOffsetY(0);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (drawerTab) {
          setDrawerTab(null);
        } else if (!showOutputMenu) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, showOutputMenu, drawerTab]);

  // Reset fetched info when track changes
  useEffect(() => {
    setArtistContext(null);
    setSimilarStations([]);
  }, [track.id, track.liveTrackTitle]);

  // Only fetch contextual artist bio / similar stations when the Info drawer is actually opened
  useEffect(() => {
    if (!isOpen || drawerTab !== 'info') return;
    let cancelled = false;
    setIsLoadingInfo(true);

    const load = async () => {
      try {
        if (track.isLiveRadio && track.radioStation) {
          const [simRes, ctx] = await Promise.all([
            fetchSimilarRadioStations(track.radioStation, 6),
            track.liveTrackArtist
              ? fetchArtistAndTrackContext(track)
              : Promise.resolve(null),
          ]);
          if (!cancelled) {
            setSimilarStations(simRes.stations);
            setArtistContext(ctx);
          }
        } else {
          const ctx = await fetchArtistAndTrackContext(track);
          if (!cancelled) {
            setArtistContext(ctx);
            setSimilarStations([]);
          }
        }
      } finally {
        if (!cancelled) setIsLoadingInfo(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, drawerTab, track]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    let locked = false;
    let prevHtmlOverflow = '';
    let prevBodyOverflow = '';

    const applyLock = (shouldLock: boolean) => {
      if (shouldLock && !locked) {
        prevHtmlOverflow = document.documentElement.style.overflow;
        prevBodyOverflow = document.body.style.overflow;
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        locked = true;
      } else if (!shouldLock && locked) {
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
        locked = false;
      }
    };

    applyLock(mq.matches);
    const handleMediaChange = (e: MediaQueryListEvent) => applyLock(e.matches);
    mq.addEventListener('change', handleMediaChange);
    return () => {
      mq.removeEventListener('change', handleMediaChange);
      applyLock(false);
    };
  }, [isOpen]);

  const parsedLines = useMemo(() => parseLRC(track.lrcLyrics), [track.lrcLyrics]);
  const hasLyrics = useMemo(() => hasSubstantiveLyrics(parsedLines), [parsedLines]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isRadioStation = Boolean(track.isLiveRadio || track.source === 'radio');
  const isSpokenWord = Boolean(
    track.source === 'podcast' || track.source === 'audiobook' || track.isSpokenWord
  );
  const canShowLyricsStage = !isRadioStation && (!isSpokenWord || hasLyrics);
  const canShowQueueStage = !isRadioStation && Boolean(onOpenQueue || (queue && queue.length > 0));
  const availableStageModes: MobileHeroStageMode[] = [
    'cover',
    'vinyl',
    'visualizer',
    ...(canShowLyricsStage ? (['lyrics'] as const) : []),
    ...(canShowQueueStage ? (['queue'] as const) : []),
  ];
  const activeStageMode: MobileHeroStageMode = availableStageModes.includes(stageMode)
    ? stageMode
    : 'vinyl';
  const upcomingQueueTracks =
    queue && queue.length > 0
      ? typeof currentQueueIndex === 'number' && currentQueueIndex >= 0
        ? queue.slice(currentQueueIndex)
        : queue
      : [];
  const chapters = track.chapters ?? [];
  const showSpokenWordRow = isSpokenWord || sleepTimerMode !== 'off';
  const formattedSpeed = `${playbackSpeed.toFixed(playbackSpeed % 1 === 0 ? 1 : 2).replace(/0$/, '')}×`;

  const title = isRadioStation
    ? track.liveTrackTitle || track.liveShowName || track.radioStation?.name || track.title
    : track.title;
  const subtitle = isRadioStation
    ? track.liveTrackArtist || track.radioStation?.name || track.artist
    : track.artist;

  const safeDuration = duration > 0 ? duration : 0;
  const qualities = track.availableQualities ?? [];
  const hasMultipleQualities = qualities.length > 1;

  const isExternalOutputActive =
    showOutputMenu ||
    Boolean(castStatus?.isConnected) ||
    (activeOutputId !== 'browser-webaudio' && activeOutputId !== 'google-cast-active-session');

  const handleOpenSpeakerOutput = () => {
    if (onSelectOutput) {
      setDrawerTab(null);
      setShowOutputMenu((prev) => !prev);
      return;
    }
    onOpenOutput?.();
  };

  // Top bar swipe-down handlers
  const handleDismissTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    dismissTouchRef.current = { startY: t.clientY, startX: t.clientX, active: false };
  };

  const handleDismissTouchMove = (e: React.TouchEvent) => {
    const st = dismissTouchRef.current;
    const t = e.touches[0];
    if (!st || !t) return;
    const dy = t.clientY - st.startY;
    const dx = Math.abs(t.clientX - st.startX);
    if (!st.active && dy > 10 && dy > dx * 1.2) {
      st.active = true;
    }
    if (st.active) {
      setDragOffsetY(Math.max(0, Math.min(280, dy)));
    }
  };

  const handleDismissTouchEnd = () => {
    const st = dismissTouchRef.current;
    dismissTouchRef.current = null;
    if (st?.active && dragOffsetY > 82) {
      setDragOffsetY(0);
      onClose();
    } else {
      setDragOffsetY(0);
    }
  };

  // Stage horizontal swipe handlers
  const handleStageTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) stageSwipeRef.current = { startX: t.clientX, startY: t.clientY };
  };

  const handleStageTouchEnd = (e: React.TouchEvent) => {
    const start = stageSwipeRef.current;
    stageSwipeRef.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.startX;
    const dy = t.clientY - start.startY;
    if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      const idx = availableStageModes.indexOf(activeStageMode);
      const nextIdx =
        dx < 0
          ? (idx + 1) % availableStageModes.length
          : (idx - 1 + availableStageModes.length) % availableStageModes.length;
      handleSetStageMode(availableStageModes[nextIdx]);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
      className="verlune-mobile-np-shell fixed inset-0 h-dvh w-full z-[45] flex flex-col justify-between overflow-hidden overscroll-none sm:hidden"
      style={{
        paddingTop: 'calc(0.625rem + env(safe-area-inset-top, 0px))',
        paddingBottom: 'calc(0.875rem + env(safe-area-inset-bottom, 0px))',
        transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
        opacity: dragOffsetY > 0 ? Math.max(0.55, 1 - dragOffsetY / 380) : 1,
        transition:
          dragOffsetY > 0 || prefersReducedMotion
            ? 'none'
            : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease',
      }}
    >
      {/* Unified theme-aware ambient fluid mesh backdrop */}
      <AmbientMeshBackground
        variant="mobile-sheet"
        coverUrl={track.coverUrl}
        palette={palette ?? track.palette}
        luminance={luminance}
        theme={theme}
        isPlaying={isPlaying}
      />
      <div
        aria-hidden="true"
        className="verlune-mobile-np-scrim pointer-events-none absolute inset-0"
      />

      {/* Top Drag-to-Dismiss Handle + Dismiss + Walk Focus Toggle */}
      <div
        onTouchStart={handleDismissTouchStart}
        onTouchMove={handleDismissTouchMove}
        onTouchEnd={handleDismissTouchEnd}
        className="relative z-10 flex items-center justify-between px-4 shrink-0 touch-pan-y"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Collapse Now Playing"
          data-tap-feedback="true"
          className="verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full text-[#D1D5DB] hover:text-white active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        >
          <ChevronDown className="h-6 w-6" />
        </button>

        <div className="flex flex-col items-center gap-1 py-1">
          <div aria-hidden="true" className="verlune-mobile-np-handle h-1 w-10 rounded-full" />
          <ConnectionStatusBadge variant="compact" onAction={onConnectionAction} />
        </div>

        <div className="flex items-center gap-1">
          {onOpenCarMode && (
            <button
              type="button"
              onClick={onOpenCarMode}
              aria-label="Open Car Mode driving controls"
              title="Car Mode (High-Contrast Driving Controls)"
              className="verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full text-[#D1D5DB] hover:text-white active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <CarFront className="h-5 w-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsWalkFocusMode((prev) => !prev)}
            aria-label={isWalkFocusMode ? 'Exit Walk Focus mode' : 'Enable Walk Focus mode'}
            aria-pressed={isWalkFocusMode}
            title={isWalkFocusMode ? 'Standard Player View' : 'Walk Focus Mode (Large Controls)'}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isWalkFocusMode
                ? 'bg-white text-[#070709] shadow-md'
                : 'verlune-dock-plain-icon text-[#D1D5DB] hover:text-white'
            }`}
          >
            <Footprints className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Main Content Area: Either Oversized Walk Focus Mode OR Swipeable 3-Mode Stage */}
      {isWalkFocusMode ? (
        <div className="relative z-10 flex flex-1 flex-col items-center justify-between px-6 py-4 min-h-0">
          <div className="flex flex-col items-center text-center gap-4 my-auto w-full">
            <div className="verlune-mobile-np-artwork aspect-square w-[min(62vw,210px)] overflow-hidden rounded-3xl">
              {track.coverUrl ? (
                <img
                  src={track.coverUrl}
                  alt={title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-white/[0.06]">
                  <Disc3 className="h-14 w-14 text-white/50" />
                </div>
              )}
            </div>

            <div className="w-full space-y-1">
              <h2 className="font-display text-2xl font-bold tracking-tight text-white line-clamp-2">
                {title}
              </h2>
              <p className="text-base font-medium text-[#D1D5DB] truncate">{subtitle}</p>
              <div className="flex justify-center pt-0.5">
                <SourceLine
                  track={track}
                  isPlaying={isPlaying}
                  spotifyProduct={spotifyProduct}
                  showDetail
                />
              </div>
            </div>
          </div>

          {/* Oversized High-Contrast Walking Controls */}
          <div className="w-full space-y-5 pb-2">
            <div className="flex items-center justify-center gap-7">
              {isSpokenWord && onSkipBackward ? (
                <button
                  type="button"
                  onClick={() => onSkipBackward(15)}
                  aria-label="Rewind 15 seconds"
                  className="flex h-16 w-16 flex-col items-center justify-center rounded-full border border-white/20 bg-white/[0.1] text-white active:scale-90 transition-transform"
                >
                  <RotateCcw className="h-6 w-6" />
                  <span className="mt-0.5 font-mono-tabular text-[10px] font-bold leading-none">-15s</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label={isRadioStation ? 'Previous radio station' : 'Previous track'}
                  className="flex h-16 w-16 items-center justify-center rounded-full border border-white/20 bg-white/[0.1] text-white active:scale-90 transition-transform"
                >
                  <SkipBack className="h-7 w-7 fill-current" />
                </button>
              )}

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="verlune-mobile-np-play flex h-24 w-24 items-center justify-center rounded-full bg-white text-[#070709] shadow-[0_14px_40px_rgba(0,0,0,0.65)] active:scale-95 transition-transform"
              >
                {isPlaying ? (
                  <Pause className="h-10 w-10 fill-current" />
                ) : (
                  <Play className="h-10 w-10 translate-x-1 fill-current" />
                )}
              </button>

              {isSpokenWord && onSkipForward ? (
                <button
                  type="button"
                  onClick={() => onSkipForward(30)}
                  aria-label="Skip forward 30 seconds"
                  className="flex h-16 w-16 flex-col items-center justify-center rounded-full border border-white/20 bg-white/[0.1] text-white active:scale-90 transition-transform"
                >
                  <RotateCw className="h-6 w-6" />
                  <span className="mt-0.5 font-mono-tabular text-[10px] font-bold leading-none">+30s</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onNext}
                  aria-label={isRadioStation ? 'Next radio station' : 'Next track'}
                  className="flex h-16 w-16 items-center justify-center rounded-full border border-white/20 bg-white/[0.1] text-white active:scale-90 transition-transform"
                >
                  <SkipForward className="h-7 w-7 fill-current" />
                </button>
              )}
            </div>

            {isSpokenWord && (onChangePlaybackSpeed || onSetSleepTimerMinutes) ? (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {onChangePlaybackSpeed && (
                  <button
                    type="button"
                    onClick={() => setDrawerTab('speed')}
                    className="inline-flex h-11 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-4 font-mono-tabular text-xs font-semibold text-white active:scale-95"
                  >
                    <Gauge className="h-4 w-4" />
                    <span>{formattedSpeed}</span>
                  </button>
                )}
                {onSetSleepTimerMinutes && (
                  <button
                    type="button"
                    onClick={() => setDrawerTab('sleep')}
                    className={`inline-flex h-11 items-center gap-1.5 rounded-full border px-4 font-mono-tabular text-xs font-semibold active:scale-95 ${
                      sleepTimerMode !== 'off'
                        ? 'border-white bg-white text-[#070709]'
                        : 'border-white/15 bg-white/[0.08] text-white'
                    }`}
                  >
                    <Moon className="h-4 w-4" />
                    <span>{sleepTimerLabel ? `Sleep · ${sleepTimerLabel}` : 'Sleep Timer'}</span>
                  </button>
                )}
              </div>
            ) : (
              onToggleFavourite && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={onToggleFavourite}
                    className={`inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-medium active:scale-95 transition-all ${
                      isFavourite
                        ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                        : 'border-white/15 bg-white/[0.08] text-white/85'
                    }`}
                  >
                    <Heart className={`h-4 w-4 ${isFavourite ? 'fill-current' : ''}`} />
                    <span>
                      {isRadioStation
                        ? isFavourite
                          ? 'Saved Station'
                          : 'Save Station'
                        : isFavourite
                          ? 'Saved Track'
                          : 'Save Track'}
                    </span>
                  </button>
                </div>
              )
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Swipeable 3-Mode Hero Stage: Cover | Vinyl Deck | Analog VU */}
          <div
            onTouchStart={handleStageTouchStart}
            onTouchEnd={handleStageTouchEnd}
            className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center px-5 py-1.5 gap-3"
          >
            <div className="flex w-full flex-1 min-h-0 items-center justify-center">
              {activeStageMode === 'cover' && (
                <div className="verlune-mobile-np-artwork aspect-square w-[min(100%,300px,36dvh)] overflow-hidden rounded-2xl">
                  {track.coverUrl ? (
                    <img
                      src={track.coverUrl}
                      alt={title}
                      onError={(e) => {
                        if (
                          !isRadioStation ||
                          e.currentTarget.dataset.fallbackFor === track.coverUrl
                        ) {
                          return;
                        }
                        e.currentTarget.dataset.fallbackFor = track.coverUrl;
                        e.currentTarget.src = generateStationBrandArtwork(
                          track.radioStation?.name || track.title,
                          track.radioStation?.countrycode || track.countryCode,
                          track.radioStation?.tags
                        );
                      }}
                      className="h-full w-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div
                      className="flex h-full w-full items-center justify-center"
                      style={{
                        background: `linear-gradient(135deg, ${track.palette?.primary ?? '#6366f1'}, ${track.palette?.secondary ?? '#a855f7'})`,
                      }}
                    >
                      <Disc3 className="h-16 w-16" style={{ color: 'rgba(255, 255, 255, 0.55)' }} />
                    </div>
                  )}
                </div>
              )}

              {activeStageMode === 'vinyl' && (
                deckModel === 'direct-drive' ? (
                  <div
                    className={`lyssn-vinyl-deck @container/deck relative w-[min(100%,360px,45dvh)] aspect-[1689/1325] overflow-hidden rounded-[6px] border ${
                      deckFinish === 'silver'
                        ? 'border-white/30 bg-[#666C76] shadow-[0_22px_48px_-12px_rgba(15,23,42,0.52)]'
                        : 'border-white/15 bg-[#0C0D10] shadow-[0_24px_56px_-12px_rgba(0,0,0,0.88)]'
                    }`}
                  >
                    <DirectDriveVinylDeck
                      track={track}
                      station={track.radioStation}
                      isPlaying={isPlaying}
                      duration={duration}
                      externalTime={currentTime}
                      deckFinish={deckFinish}
                      tonearmMovementEnabled={tonearmMovementEnabled}
                    />
                  </div>
                ) : (
                  <div
                    className={`lyssn-vinyl-deck @container/deck relative w-[min(100%,360px,45dvh)] aspect-[1110/847] overflow-hidden rounded-[6px] border ${
                      deckFinish === 'silver'
                        ? 'border-white/30 bg-[#666C76] shadow-[0_22px_48px_-12px_rgba(15,23,42,0.52)]'
                        : 'border-white/15 bg-[#16171A] shadow-[0_24px_56px_-12px_rgba(0,0,0,0.88)]'
                    }`}
                  >
                    <StudioVinylDeck
                      track={track}
                      station={track.radioStation}
                      isPlaying={isPlaying}
                      duration={duration}
                      externalTime={currentTime}
                      deckFinish={deckFinish}
                      isLightSurface={theme === 'silver-hifi'}
                      tonearmMovementEnabled={tonearmMovementEnabled}
                    />
                  </div>
                )
              )}

              {activeStageMode === 'visualizer' && (
                <div className="w-[min(100%,360px)] overflow-hidden rounded-2xl border border-white/15 bg-[#0b0c10]/90 shadow-[0_24px_56px_-12px_rgba(0,0,0,0.85)]">
                  <AnalogVuMeter
                    analyser={analyser}
                    isPlaying={isPlaying}
                    useOrganicFallback={useOrganicWaveFallback || !analyser}
                    trackDuration={safeDuration}
                    trackKey={`${track.id}:${track.liveTrackTitle ?? ''}`}
                    audioProfile={track.audioProfile}
                    compact
                  />
                </div>
              )}

              {activeStageMode === 'lyrics' && (
                <div className="w-full max-w-[400px] h-full max-h-[38dvh] overflow-y-auto rounded-2xl border border-white/15 bg-[#0b0c10]/75 p-3 backdrop-blur-xl">
                  <SyncedLyricsPanel
                    track={track}
                    currentTime={currentTime}
                    onSeek={onSeek ?? (() => {})}
                    onUpdateLrc={
                      onUpdateTrackLrc ? (lrc) => onUpdateTrackLrc(track.id, lrc) : undefined
                    }
                  />
                </div>
              )}

              {activeStageMode === 'queue' && (
                <div className="flex w-full max-w-[400px] h-full max-h-[38dvh] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0b0c10]/75 backdrop-blur-xl">
                  <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5 shrink-0">
                    <span className="font-display text-xs font-semibold uppercase tracking-wider text-white/80">
                      Up Next
                    </span>
                    {onOpenQueue && (
                      <button
                        type="button"
                        onClick={onOpenQueue}
                        className="inline-flex min-h-[44px] items-center rounded-full px-3 text-xs font-medium text-white/85 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                      >
                        Manage queue
                      </button>
                    )}
                  </div>
                  {upcomingQueueTracks.length > 0 ? (
                    <div className="flex-1 overflow-y-auto divide-y divide-white/8 px-2 py-1">
                      {upcomingQueueTracks.slice(0, 12).map((qTrack, idx) => {
                        const isCurrent = qTrack.id === track.id && idx === 0;
                        return (
                          <button
                            key={`${qTrack.id}-${idx}`}
                            type="button"
                            onClick={() => onPlayTrack?.(qTrack)}
                            className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
                              isCurrent
                                ? 'bg-white/12 text-white'
                                : 'text-white/85 hover:bg-white/[0.06]'
                            }`}
                          >
                            <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-black/40">
                              {qTrack.coverUrl ? (
                                <img
                                  src={qTrack.coverUrl}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center">
                                  <Disc3 className="h-4 w-4 text-white/45" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-white">
                                {qTrack.title}
                              </p>
                              <p className="truncate text-[11px] text-[#9CA3AF]">
                                {qTrack.artist}
                              </p>
                            </div>
                            {isCurrent && (
                              <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white">
                                Playing
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 text-center">
                      <ListMusic className="h-7 w-7 text-white/45" />
                      <p className="text-xs text-[#9CA3AF]">
                        View and reorder upcoming tracks in your queue.
                      </p>
                      {onOpenQueue && (
                        <button
                          type="button"
                          onClick={onOpenQueue}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-white px-5 text-xs font-semibold text-[#070709] active:scale-95 transition-transform motion-reduce:transition-none"
                        >
                          Open Up Next Queue
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Swipeable Stage Switcher (Accessible button fallbacks >= 44pt) */}
            <div
              role="tablist"
              aria-label="Player display mode"
              className="inline-flex max-w-full items-center gap-1 overflow-x-auto no-scrollbar rounded-full border border-white/12 bg-white/[0.06] p-1 backdrop-blur-xl"
            >
              {(
                [
                  { id: 'cover' as const, label: 'Cover', icon: ImageIcon },
                  { id: 'vinyl' as const, label: 'Vinyl', icon: Disc3 },
                  { id: 'visualizer' as const, label: 'VU Meter', icon: Activity },
                  ...(canShowLyricsStage
                    ? [{ id: 'lyrics' as const, label: 'Lyrics', icon: MessageSquareQuote }]
                    : []),
                  ...(canShowQueueStage
                    ? [{ id: 'queue' as const, label: 'Queue', icon: ListMusic }]
                    : []),
                ]
              ).map((item) => {
                const Icon = item.icon;
                const active = activeStageMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSetStageMode(item.id)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                      active
                        ? 'bg-white text-[#070709] font-semibold shadow-sm'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Metadata, Scrubber, Transport & Bottom Utility Row */}
          <div className={`relative z-10 shrink-0 px-6 ${showSpokenWordRow ? 'space-y-3' : 'space-y-4'}`}>
            {/* 2-Line Title/Artist + Source Line + Heart */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate font-display text-lg font-bold tracking-tight text-white">
                  {title}
                </h2>
                <p className="truncate text-sm font-medium text-[#D1D5DB]">{subtitle}</p>
                <SourceLine
                  track={track}
                  isPlaying={isPlaying}
                  spotifyProduct={spotifyProduct}
                  showDetail
                  className="mt-0.5"
                />
              </div>
              {onToggleFavourite && (
                <button
                  type="button"
                  onClick={onToggleFavourite}
                  aria-label={isFavourite ? 'Remove from favourites' : 'Add to favourites'}
                  aria-pressed={isFavourite}
                  data-tap-feedback="true"
                  className={`verlune-dock-plain-icon inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    isFavourite
                      ? 'verlune-plain-heart-active text-rose-400'
                      : 'text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  <Heart className={`h-5 w-5 ${isFavourite ? 'fill-current' : ''}`} />
                </button>
              )}
            </div>

            {/* Compact Context-Aware Spoken-Word Controls (Speed · Sleep Timer · Chapters) */}
            {showSpokenWordRow && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {isSpokenWord && onChangePlaybackSpeed && (
                  <button
                    type="button"
                    onClick={() => setDrawerTab(drawerTab === 'speed' ? null : 'speed')}
                    aria-label={`Playback speed ${formattedSpeed}`}
                    aria-expanded={drawerTab === 'speed'}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-mono-tabular text-xs font-semibold transition-colors whitespace-nowrap ${
                      playbackSpeed !== 1 || drawerTab === 'speed'
                        ? 'border-white bg-white text-[#070709]'
                        : 'border-white/15 bg-white/[0.07] text-white hover:bg-white/15'
                    }`}
                  >
                    <Gauge className="h-3.5 w-3.5" />
                    <span>{formattedSpeed}</span>
                  </button>
                )}

                {onSetSleepTimerMinutes && (
                  <button
                    type="button"
                    onClick={() => setDrawerTab(drawerTab === 'sleep' ? null : 'sleep')}
                    aria-label="Sleep Timer"
                    aria-expanded={drawerTab === 'sleep'}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-mono-tabular text-xs font-semibold transition-colors whitespace-nowrap ${
                      sleepTimerMode !== 'off' || drawerTab === 'sleep'
                        ? 'border-white bg-white text-[#070709]'
                        : 'border-white/15 bg-white/[0.07] text-white hover:bg-white/15'
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    <span>{sleepTimerLabel ? `Sleep · ${sleepTimerLabel}` : 'Sleep Timer'}</span>
                  </button>
                )}

                {chapters.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDrawerTab(drawerTab === 'chapters' ? null : 'chapters')}
                    aria-label="Audiobook Chapters"
                    aria-expanded={drawerTab === 'chapters'}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      drawerTab === 'chapters'
                        ? 'border-white bg-white text-[#070709]'
                        : 'border-white/15 bg-white/[0.07] text-white hover:bg-white/15'
                    }`}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>{chapters.length} Chapters</span>
                  </button>
                )}
              </div>
            )}

            {/* Theme-Native Scrubber or Unboxed Radio Station Quality Line */}
            {isRadioStation ? (
              <div className="flex items-center justify-between gap-3 text-xs font-medium text-[#D1D5DB]">
                <span className="truncate">
                  {track.radioStation?.name || 'Live Radio Stream'}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {hasMultipleQualities && onSelectTrackQuality ? (
                    <button
                      type="button"
                      onClick={() => setDrawerTab(drawerTab === 'quality' ? null : 'quality')}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3 py-1 font-mono-tabular text-[11px] text-white"
                    >
                      <Sliders className="h-3 w-3" />
                      <span>{formatTechnicalSpecOnly(track) || track.format || 'Stream'}</span>
                    </button>
                  ) : formatTechnicalSpecOnly(track) ? (
                    <span className="font-mono-tabular text-[11px] text-[#9CA3AF]">
                      {formatTechnicalSpecOnly(track)}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : (
              <TrackProgressScrubber
                duration={safeDuration}
                fallbackDuration={track.duration}
                externalTime={currentTime}
                onSeek={onSeek ?? (() => {})}
                variant="hero"
              />
            )}

            {/* 5-Button Thumb-Zone Transport (Context-Aware: -15s/+30s on Spoken Word, Shuffle/Repeat on Music) */}
            <div className="flex items-center justify-between">
              {isSpokenWord && onSkipBackward ? (
                <button
                  type="button"
                  onClick={() => onSkipBackward(15)}
                  aria-label="Rewind 15 seconds"
                  data-tap-feedback="true"
                  className="verlune-dock-plain-icon inline-flex h-11 min-w-11 flex-col items-center justify-center rounded-full text-[#E5E7EB] hover:text-white active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span className="font-mono-tabular text-[9px] font-bold leading-none mt-0.5">-15s</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isRadioStation}
                  aria-disabled={isRadioStation}
                  aria-pressed={!isRadioStation && shuffle}
                  onClick={() => {
                    if (!isRadioStation) onToggleShuffle?.();
                  }}
                  aria-label="Toggle shuffle"
                  data-tap-feedback={isRadioStation ? undefined : 'true'}
                  className={`verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    isRadioStation
                      ? 'verlune-dock-plain-icon-disabled text-white/25 cursor-not-allowed'
                      : shuffle
                        ? 'verlune-dock-plain-icon-active text-white active:scale-95'
                        : 'text-[#9CA3AF] hover:text-white active:scale-95'
                  }`}
                >
                  <Shuffle className="h-5 w-5" />
                </button>
              )}

              <button
                type="button"
                onClick={onPrev}
                aria-label={isRadioStation ? 'Previous station' : 'Previous track'}
                data-tap-feedback="true"
                className="verlune-dock-plain-icon inline-flex h-12 w-12 items-center justify-center rounded-full text-[#E5E7EB] hover:text-white active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <SkipBack className="h-6 w-6 fill-current" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                data-playing={isPlaying ? 'true' : 'false'}
                aria-label={isPlaying ? (isRadioStation ? 'Stop radio stream' : 'Pause') : 'Play'}
                className="verlune-mobile-np-play inline-flex h-16 w-16 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg transition-[transform,box-shadow] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                {isPlaying ? (
                  <Pause className="h-7 w-7 fill-current" />
                ) : (
                  <Play className="h-7 w-7 translate-x-0.5 fill-current" />
                )}
              </button>

              <button
                type="button"
                onClick={onNext}
                aria-label={isRadioStation ? 'Next station' : 'Next track'}
                data-tap-feedback="true"
                className="verlune-dock-plain-icon inline-flex h-12 w-12 items-center justify-center rounded-full text-[#E5E7EB] hover:text-white active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <SkipForward className="h-6 w-6 fill-current" />
              </button>

              {isSpokenWord && onSkipForward ? (
                <button
                  type="button"
                  onClick={() => onSkipForward(30)}
                  aria-label="Skip forward 30 seconds"
                  data-tap-feedback="true"
                  className="verlune-dock-plain-icon inline-flex h-11 min-w-11 flex-col items-center justify-center rounded-full text-[#E5E7EB] hover:text-white active:scale-95 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <RotateCw className="h-4 w-4" />
                  <span className="font-mono-tabular text-[9px] font-bold leading-none mt-0.5">+30s</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isRadioStation}
                  aria-disabled={isRadioStation}
                  aria-pressed={!isRadioStation && repeat !== 'off'}
                  onClick={() => {
                    if (!isRadioStation) onCycleRepeat?.();
                  }}
                  aria-label={`Repeat: ${repeat}`}
                  data-tap-feedback={isRadioStation ? undefined : 'true'}
                  className={`verlune-dock-plain-icon relative inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    isRadioStation
                      ? 'verlune-dock-plain-icon-disabled text-white/25 cursor-not-allowed'
                      : repeat !== 'off'
                        ? 'verlune-dock-plain-icon-active text-white active:scale-95'
                        : 'text-[#9CA3AF] hover:text-white active:scale-95'
                  }`}
                >
                  <Repeat className="h-5 w-5" />
                  {!isRadioStation && repeat === 'one' && (
                    <span className="absolute bottom-2 text-[9px] font-bold">1</span>
                  )}
                </button>
              )}
            </div>

            {/* Quiet Bottom Utility Row: Volume · Output · Lyrics · Info · Queue */}
            <div className="mx-auto flex max-w-sm items-center justify-around pt-0.5">
              {onVolumeChange && onToggleMute && (
                <VolumeKnobPopover
                  volume={volume}
                  muted={muted}
                  onVolumeChange={onVolumeChange}
                  onToggleMute={onToggleMute}
                  align="center"
                  variant="plain"
                  buttonClassName="min-h-11 min-w-11 justify-center px-2 text-xs"
                />
              )}

              {(onSelectOutput || onOpenOutput) && (
                <button
                  ref={outputButtonRef}
                  type="button"
                  onClick={handleOpenSpeakerOutput}
                  aria-label="Audio output zones"
                  aria-expanded={showOutputMenu}
                  data-tap-feedback="true"
                  className={`verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    isExternalOutputActive
                      ? 'verlune-dock-plain-icon-active text-white'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <Speaker className="h-5 w-5" />
                </button>
              )}

              {!isRadioStation && (!isSpokenWord || hasLyrics) && (
                <button
                  type="button"
                  onClick={() => setDrawerTab(drawerTab === 'lyrics' ? null : 'lyrics')}
                  aria-label="Synced Lyrics"
                  aria-pressed={drawerTab === 'lyrics'}
                  data-tap-feedback="true"
                  className={`verlune-dock-plain-icon relative inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors active:scale-95 ${
                    drawerTab === 'lyrics'
                      ? 'text-white'
                      : hasLyrics
                        ? 'text-[#D1D5DB]'
                        : 'text-[#9CA3AF]'
                  }`}
                >
                  <MessageSquareQuote className="h-5 w-5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setDrawerTab(drawerTab === 'info' ? null : 'info')}
                aria-label={isRadioStation ? 'Station info & similar stations' : 'Track & artist info'}
                aria-pressed={drawerTab === 'info'}
                data-tap-feedback="true"
                className={`verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors active:scale-95 ${
                  drawerTab === 'info' ? 'text-white' : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Info className="h-5 w-5" />
              </button>

              {!isRadioStation && (onOpenQueue || upcomingQueueTracks.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    if (upcomingQueueTracks.length > 0) {
                      setDrawerTab(drawerTab === 'queue' ? null : 'queue');
                    } else {
                      setDrawerTab(null);
                      onOpenQueue?.();
                    }
                  }}
                  aria-label="Up Next Queue"
                  aria-pressed={drawerTab === 'queue'}
                  data-tap-feedback="true"
                  className={`verlune-dock-plain-icon inline-flex h-11 w-11 items-center justify-center rounded-full active:scale-95 transition-colors motion-reduce:transition-none ${
                    drawerTab === 'queue' ? 'text-white' : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <ListMusic className="h-5 w-5" />
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {/* Slide-Up Peek Sheet inside Now Playing (Lyrics · Info/Similar · Quality) */}
      <AnimatePresence>
        {drawerTab && (
          <div className="fixed inset-0 z-[55] flex flex-col justify-end">
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerTab(null)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={
                drawerTab === 'lyrics'
                  ? 'Synced Lyrics'
                  : drawerTab === 'queue'
                    ? 'Up Next Queue'
                    : drawerTab === 'quality'
                      ? 'Streaming Quality'
                      : drawerTab === 'speed'
                        ? 'Playback Speed'
                        : drawerTab === 'sleep'
                          ? 'Sleep Timer'
                          : drawerTab === 'chapters'
                            ? 'Chapters'
                            : 'Track & Station Info'
              }
              initial={prefersReducedMotion ? { opacity: 0 } : { y: '100%' }}
              animate={prefersReducedMotion ? { opacity: 1 } : { y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { y: '100%' }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.01 }
                  : { type: 'spring', stiffness: 360, damping: 34 }
              }
              className="verlune-mobile-peek-sheet tvos-glass-elevated relative z-10 flex max-h-[78dvh] w-full flex-col rounded-t-3xl border-t border-white/15 bg-[#0a0b0f]/96 shadow-2xl"
              style={{
                paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
              }}
            >
              <div className="flex flex-col items-center pt-2.5 pb-1">
                <div className="h-1 w-10 rounded-full bg-white/25" />
              </div>

              <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
                <h3 className="font-display text-base font-bold text-white">
                  {drawerTab === 'lyrics'
                    ? 'Synced Lyrics'
                    : drawerTab === 'queue'
                      ? 'Up Next'
                      : drawerTab === 'quality'
                        ? 'Streaming Quality'
                        : drawerTab === 'speed'
                          ? 'Playback Speed'
                          : drawerTab === 'sleep'
                            ? 'Sleep Timer'
                            : drawerTab === 'chapters'
                              ? `Chapters (${chapters.length})`
                              : isRadioStation
                                ? 'Broadcast & Similar Stations'
                                : 'Track & Artist Info'}
                </h3>
                <button
                  type="button"
                  onClick={() => setDrawerTab(null)}
                  aria-label="Close panel"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                {drawerTab === 'speed' && onChangePlaybackSpeed && (
                  <div className="space-y-2">
                    {PLAYBACK_SPEED_STEPS.map((rate) => {
                      const selected = Math.abs(playbackSpeed - rate) < 0.01;
                      return (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => {
                            onChangePlaybackSpeed(rate);
                            setDrawerTab(null);
                          }}
                          className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3.5 font-mono-tabular text-sm font-semibold transition-colors ${
                            selected
                              ? 'border-white bg-white text-[#070709]'
                              : 'border-white/10 bg-white/[0.04] text-white/90 hover:bg-white/10'
                          }`}
                        >
                          <span>
                            {rate.toFixed(rate % 1 === 0 ? 1 : 2).replace(/0$/, '')}×
                            {rate === 1 ? ' (Normal)' : ''}
                          </span>
                          {selected && <Check className="h-4 w-4 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {drawerTab === 'sleep' && onSetSleepTimerMinutes && (
                  <div className="space-y-2">
                    {sleepTimerMode !== 'off' && onCancelSleepTimer && (
                      <button
                        type="button"
                        onClick={() => {
                          onCancelSleepTimer();
                          setDrawerTab(null);
                        }}
                        className="flex w-full items-center justify-between rounded-2xl border border-rose-400/35 bg-rose-500/15 px-4 py-3.5 text-sm font-semibold text-rose-200"
                      >
                        <span>Turn Off Sleep Timer</span>
                        <X className="h-4 w-4" />
                      </button>
                    )}

                    {SLEEP_TIMER_PRESET_MINUTES.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => {
                          onSetSleepTimerMinutes(mins);
                          setDrawerTab(null);
                        }}
                        className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3.5 text-sm font-medium text-white/90 hover:bg-white/10 transition-colors"
                      >
                        <span>{mins} minutes</span>
                      </button>
                    ))}

                    {!isRadioStation && onSetSleepTimerEndOfTrack && (
                      <button
                        type="button"
                        onClick={() => {
                          onSetSleepTimerEndOfTrack();
                          setDrawerTab(null);
                        }}
                        className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3.5 text-sm font-medium transition-colors ${
                          sleepTimerMode === 'end-of-track'
                            ? 'border-white bg-white text-[#070709] font-semibold'
                            : 'border-white/10 bg-white/[0.04] text-white/90 hover:bg-white/10'
                        }`}
                      >
                        <span>End of episode / track</span>
                        {sleepTimerMode === 'end-of-track' && <Check className="h-4 w-4" />}
                      </button>
                    )}
                  </div>
                )}

                {drawerTab === 'chapters' && chapters.length > 0 && (
                  <MobileChaptersList
                    chapters={chapters}
                    onSelectChapter={(startTime) => {
                      onSeek?.(startTime);
                      setDrawerTab(null);
                    }}
                  />
                )}

                {drawerTab === 'lyrics' && (
                  <SyncedLyricsPanel
                    track={track}
                    currentTime={currentTime}
                    onSeek={onSeek ?? (() => {})}
                    onUpdateLrc={
                      onUpdateTrackLrc ? (lrc) => onUpdateTrackLrc(track.id, lrc) : undefined
                    }
                  />
                )}

                {drawerTab === 'queue' && (
                  <div className="space-y-2">
                    {upcomingQueueTracks.map((qTrack, idx) => {
                      const isCurrent = qTrack.id === track.id && idx === 0;
                      return (
                        <button
                          key={`${qTrack.id}-${idx}`}
                          type="button"
                          onClick={() => {
                            onPlayTrack?.(qTrack);
                            setDrawerTab(null);
                          }}
                          className={`flex min-h-[44px] w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-colors ${
                            isCurrent
                              ? 'border-white/25 bg-white/15 text-white'
                              : 'border-white/10 bg-white/[0.04] text-[#D1D5DB] hover:bg-white/10'
                          }`}
                        >
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-black/40">
                            {qTrack.coverUrl ? (
                              <img
                                src={qTrack.coverUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center">
                                <Disc3 className="h-4 w-4 text-white/50" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-white">
                              {qTrack.title}
                            </p>
                            <p className="truncate text-xs text-[#9CA3AF]">
                              {qTrack.artist}
                            </p>
                          </div>
                          {isCurrent && (
                            <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                              Playing
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {onOpenQueue && (
                      <button
                        type="button"
                        onClick={() => {
                          setDrawerTab(null);
                          onOpenQueue();
                        }}
                        className="mt-2 flex min-h-[44px] w-full items-center justify-center rounded-2xl border border-white/15 bg-white/[0.08] px-4 py-3 text-sm font-semibold text-white hover:bg-white/15 transition-colors"
                      >
                        Manage Full Queue
                      </button>
                    )}
                  </div>
                )}

                {drawerTab === 'quality' && hasMultipleQualities && onSelectTrackQuality && (
                  <div className="space-y-2">
                    {qualities.map((q) => {
                      const selected = q.id === (track.selectedQualityId ?? 'best');
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => {
                            onSelectTrackQuality(track.id, q.id);
                            setDrawerTab(null);
                          }}
                          className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3.5 text-left ${
                            selected
                              ? 'border-white/25 bg-white/15 text-white'
                              : 'border-white/10 bg-white/[0.04] text-[#D1D5DB]'
                          }`}
                        >
                          <div className="min-w-0 pr-3">
                            <p className="text-sm font-semibold text-white truncate">{q.label}</p>
                            <p className="font-mono-tabular text-xs text-[#9CA3AF] truncate">
                              {formatQualityOptionSpec(q)}
                            </p>
                          </div>
                          {selected && <Check className="h-4 w-4 shrink-0 text-white" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {drawerTab === 'info' && (
                  <div className="space-y-4">
                    {/* Audio / Stream Specs */}
                    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-1.5">
                      <p className="text-xs font-medium text-[#9CA3AF]">Audio Signal</p>
                      <p className="font-mono-tabular text-xs text-white">
                        {formatTechnicalSpecOnly(track, { includeStreamType: true }) ||
                          'Standard Stream'}
                      </p>
                      {track.radioStation?.homepage && (
                        <a
                          href={track.radioStation.homepage}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-white/85 underline decoration-white/30"
                        >
                          <Globe className="h-3.5 w-3.5" />
                          <span>Broadcaster Website</span>
                        </a>
                      )}
                    </div>

                    {/* Artist Context */}
                    {isLoadingInfo && !artistContext && similarStations.length === 0 ? (
                      <div className="h-24 rounded-2xl bg-white/[0.05] animate-pulse" />
                    ) : artistContext ? (
                      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-2">
                        <p className="text-xs font-medium text-[#9CA3AF]">About Artist</p>
                        <p className="font-display text-sm font-semibold text-white">
                          {subtitle}
                        </p>
                        {artistContext.summary && (
                          <p className="text-xs leading-relaxed text-white/80">
                            {artistContext.summary}
                          </p>
                        )}
                      </div>
                    ) : null}

                    {/* Similar Live Radio Stations */}
                    {isRadioStation && similarStations.length > 0 && onPlayTrack && (
                      <div className="space-y-2.5">
                        <p className="text-xs font-medium text-[#9CA3AF]">Similar Stations</p>
                        <div className="space-y-2">
                          {similarStations.map((sim) => {
                            const simTrack = stationToTrack(sim, preferredStreamingQuality);
                            return (
                              <button
                                key={sim.stationuuid}
                                type="button"
                                onClick={() => {
                                  onPlayTrack(simTrack);
                                  setDrawerTab(null);
                                }}
                                className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-2.5 text-left active:scale-[0.98] transition-transform"
                              >
                                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-black/40">
                                  {simTrack.coverUrl ? (
                                    <img
                                      src={simTrack.coverUrl}
                                      alt={sim.name}
                                      referrerPolicy="no-referrer"
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center">
                                      <Radio className="h-4 w-4 text-white/50" />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="font-display text-sm font-semibold text-white truncate">
                                    {sim.name}
                                  </p>
                                  <p className="text-xs text-[#9CA3AF] truncate capitalize">
                                    {sim.tags.slice(0, 3).join(' · ') || 'Live Radio'}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showOutputMenu && onSelectOutput && (
          <RoonOutputSelectorPopover
            outputDevices={outputDevices}
            activeOutputId={activeOutputId}
            currentTrack={track}
            isScanning={isScanningOutputs}
            castStatus={castStatus}
            onTriggerGoogleCast={onTriggerGoogleCast}
            onDisconnectGoogleCast={onDisconnectGoogleCast}
            onSelectOutput={onSelectOutput}
            onScanDevices={onScanOutputs}
            onRefreshSpotifyDevices={onRefreshSpotifyDevices}
            onAddCustomEndpoint={onAddCustomOutput}
            onRemoveCustomEndpoint={onRemoveCustomOutput}
            onClose={() => setShowOutputMenu(false)}
            anchorRef={outputButtonRef}
            preferredPlacement="auto"
          />
        )}
      </AnimatePresence>
    </div>,
    document.body
  );
};
