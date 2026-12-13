import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  Disc3,
  Maximize,
  MicVocal,
  Minimize,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  Track,
  VinylDeckFinish,
  VinylDeckModel,
  VisualizerColorMode,
} from '../types/media';
import { hasSubstantiveLyrics, parseLRC } from '../utils/lrcParser';
import { generateStationBrandArtwork } from '../utils/stationArtwork';
import { formatUnifiedTrackSignalLine } from '../utils/audioSpecFormatter';
import { DirectDriveVinylDeck } from './DirectDriveVinylDeck';
import { FrequencyVisualizer } from './FrequencyVisualizer';
import { TrackProgressScrubber } from './TrackProgressScrubber';
import { StudioVinylDeck } from './StudioVinylDeck';

const SyncedLyricsPanel = lazy(() =>
  import('./SyncedLyricsPanel').then((m) => ({ default: m.SyncedLyricsPanel }))
);

export type KioskStageMode = 'turntable' | 'analog-vu' | 'lyrics';

export interface KioskStageModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentTrack: Track;
  isPlaying: boolean;
  isAudioActive: boolean;
  duration: number;
  volume: number;
  muted: boolean;
  analyser: AnalyserNode | null;
  useOrganicWaveFallback: boolean;
  visualizerBars: number;
  visualizerSensitivity: number;
  visualizerColorMode?: VisualizerColorMode;
  deckModel?: VinylDeckModel;
  deckFinish?: VinylDeckFinish;
  tonearmMovementEnabled?: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onUpdateTrackLrc: (trackId: string, lrc: string) => void;
}

const IDLE_HIDE_MS = 3000;

export const KioskStageModal = memo(function KioskStageModal({
  isOpen,
  onClose,
  currentTrack,
  isPlaying,
  isAudioActive,
  duration,
  volume,
  muted,
  analyser,
  useOrganicWaveFallback,
  visualizerBars,
  visualizerSensitivity,
  visualizerColorMode = 'album',
  deckModel = 'direct-drive',
  deckFinish = 'black',
  tonearmMovementEnabled = true,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onUpdateTrackLrc,
}: KioskStageModalProps) {
  const [stageMode, setStageMode] = useState<KioskStageMode>('turntable');
  const [chromeVisible, setChromeVisible] = useState(true);
  const [isHoveringChrome, setIsHoveringChrome] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  const idleTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const lines = useMemo(
    () => parseLRC(currentTrack.lrcLyrics),
    [currentTrack.lrcLyrics]
  );
  const hasSyncedLyrics = useMemo(() => hasSubstantiveLyrics(lines), [lines]);

  const scheduleHideChrome = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    setChromeVisible(true);
    if (isHoveringChrome) return;
    idleTimerRef.current = window.setTimeout(() => {
      setChromeVisible(false);
    }, IDLE_HIDE_MS);
  }, [isHoveringChrome]);

  useEffect(() => {
    if (!isOpen) return;
    scheduleHideChrome();
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [isOpen, scheduleHideChrome]);

  // Keep second-screen / living-room displays awake while Kiosk Mode is active
  useEffect(() => {
    if (!isOpen || typeof navigator === 'undefined') return;
    let cancelled = false;
    const wl = (navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    }).wakeLock;

    if (wl?.request) {
      wl.request('screen')
        .then((sentinel) => {
          if (cancelled) {
            void sentinel.release();
          } else {
            wakeLockRef.current = sentinel;
          }
        })
        .catch(() => {
          // Ignore wake lock errors (unsupported browser or iframe policy)
        });
    }

    return () => {
      cancelled = true;
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [isOpen]);

  // Sync native fullscreen indicator and exit cleanly on Kiosk close
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleExitKiosk = useCallback(() => {
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose();
  }, [onClose]);

  const handleToggleNativeFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Fullscreen API may be restricted inside embedded iframes; Kiosk still fills the viewport
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      scheduleHideChrome();
      if (e.key === 'Escape') {
        e.preventDefault();
        handleExitKiosk();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable)
        ) {
          return;
        }
        if (e.key === '1') setStageMode('turntable');
        else if (e.key === '2') setStageMode('analog-vu');
        else if (e.key === '3') setStageMode('lyrics');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleExitKiosk, isOpen, scheduleHideChrome]);

  const isLiveRadio = Boolean(currentTrack.isLiveRadio || currentTrack.source === 'radio');
  const station = currentTrack.radioStation;
  const stationName = station?.name || currentTrack.title;
  const displayTitle = isLiveRadio
    ? currentTrack.liveTrackTitle || currentTrack.liveShowName || stationName
    : currentTrack.title;
  const displaySubtitle = isLiveRadio
    ? currentTrack.liveTrackTitle
      ? currentTrack.liveTrackArtist
        ? `${currentTrack.liveTrackArtist} · ${stationName}`
        : stationName
      : currentTrack.liveShowName
        ? currentTrack.livePresenter
          ? `${currentTrack.livePresenter} · ${stationName}`
          : stationName
        : station?.country || 'Live Radio'
    : `${currentTrack.artist} · ${currentTrack.album}`;

  const primaryGlow = currentTrack.palette?.primary || '#6366f1';
  const secondaryGlow = currentTrack.palette?.secondary || '#1e1b4b';
  const isDirectDrive = deckModel === 'direct-drive';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Living-Room Kiosk Mode"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          onPointerMove={scheduleHideChrome}
          onPointerDown={scheduleHideChrome}
          className={`verlune-diagnostics-standalone fixed inset-0 z-[90] flex flex-col justify-between overflow-hidden bg-[#06070A] text-white select-none ${
            chromeVisible ? 'cursor-default' : 'cursor-none'
          }`}
        >
          {/* Ambient Living-Room Radial Backdrop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-700"
            style={{
              background: `radial-gradient(ellipse 75% 65% at 50% 42%, ${primaryGlow}36 0%, ${secondaryGlow}22 42%, #06070A 82%)`,
            }}
          />

          {/* Auto-Hiding Top Bar */}
          <header
            onMouseEnter={() => {
              setIsHoveringChrome(true);
              setChromeVisible(true);
            }}
            onMouseLeave={() => {
              setIsHoveringChrome(false);
              scheduleHideChrome();
            }}
            className={`relative z-20 flex items-center justify-between gap-4 px-5 sm:px-8 pt-5 pb-3 transition-opacity duration-500 ${
              chromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            {/* Stage Mode Switcher */}
            <div
              role="tablist"
              aria-label="Kiosk stage mode"
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/50 p-1 backdrop-blur-xl"
            >
              {(
                [
                  { id: 'turntable', label: 'Turntable', icon: Disc3 },
                  { id: 'analog-vu', label: 'Analog VU', icon: Activity },
                  { id: 'lyrics', label: 'Synced Lyrics', icon: MicVocal },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = stageMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStageMode(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#070709] font-semibold shadow-sm'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Right Controls: Native Fullscreen + Exit */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleToggleNativeFullscreen()}
                aria-label={isNativeFullscreen ? 'Exit browser fullscreen' : 'Enter browser fullscreen'}
                title={isNativeFullscreen ? 'Exit browser fullscreen' : 'Fill monitor (Fullscreen)'}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3.5 text-xs font-medium text-white/85 backdrop-blur-xl hover:bg-white/15 hover:text-white transition-colors whitespace-nowrap"
              >
                {isNativeFullscreen ? (
                  <Minimize className="h-3.5 w-3.5" />
                ) : (
                  <Maximize className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">
                  {isNativeFullscreen ? 'Windowed' : 'Fullscreen'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleExitKiosk}
                aria-label="Exit Kiosk Mode"
                title="Exit Kiosk Mode (Esc or F)"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3.5 text-xs font-medium text-white/85 backdrop-blur-xl hover:bg-white/15 hover:text-white transition-colors whitespace-nowrap"
              >
                <X className="h-4 w-4" />
                <span className="hidden sm:inline">Exit</span>
              </button>
            </div>
          </header>

          {/* Center Ambient Stage */}
          <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center px-6 sm:px-10 py-4">
            <AnimatePresence mode="wait">
              {stageMode === 'turntable' && (
                <motion.div
                  key="kiosk-turntable"
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  className="flex w-full max-w-4xl flex-col items-center justify-center gap-6 sm:gap-8"
                >
                  {isDirectDrive ? (
                    <div
                      className="lyssn-vinyl-deck @container/deck relative w-full max-w-[min(78vw,640px,68dvh)] aspect-[1689/1325] overflow-hidden rounded-[6px] border border-white/20 shadow-[0_32px_90px_rgba(0,0,0,0.9)]"
                    >
                      <DirectDriveVinylDeck
                        track={currentTrack}
                        station={station}
                        isPlaying={isPlaying}
                        duration={duration}
                        deckFinish={deckFinish}
                        tonearmMovementEnabled={tonearmMovementEnabled}
                      />
                    </div>
                  ) : (
                    <div
                      className={`lyssn-vinyl-deck @container/deck relative w-full max-w-[min(78vw,640px,68dvh)] aspect-[1110/847] overflow-hidden rounded-[6px] border shadow-[0_32px_90px_rgba(0,0,0,0.9)] ${
                        deckFinish === 'silver'
                          ? 'border-white/30 bg-[#666C76]'
                          : 'border-white/20 bg-[#16171A]'
                      }`}
                    >
                      <StudioVinylDeck
                        track={currentTrack}
                        station={station}
                        isPlaying={isPlaying}
                        duration={duration}
                        deckFinish={deckFinish}
                        tonearmMovementEnabled={tonearmMovementEnabled}
                      />
                    </div>
                  )}

                  <div className="max-w-2xl text-center space-y-1.5">
                    <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-[-0.03em] text-white text-balance">
                      {displayTitle}
                    </h1>
                    <p className="text-sm sm:text-lg text-white/70 font-medium truncate">
                      {displaySubtitle}
                    </p>
                    <p className="font-mono-tabular text-xs text-white/45 tracking-wider uppercase">
                      {formatUnifiedTrackSignalLine(currentTrack, {
                        isPlaying,
                        uppercase: true,
                      })}
                    </p>
                  </div>
                </motion.div>
              )}

              {stageMode === 'analog-vu' && (
                <motion.div
                  key="kiosk-vu"
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  className="flex w-full max-w-4xl flex-col items-center justify-center gap-8"
                >
                  <div className="flex items-center gap-4 max-w-2xl w-full justify-center">
                    <img
                      src={
                        currentTrack.coverUrl ||
                        (station ? generateStationBrandArtwork(station.name, station.countrycode, station.tags) : '')
                      }
                      alt={displayTitle}
                      referrerPolicy="no-referrer"
                      className="h-16 w-16 sm:h-20 sm:w-20 shrink-0 rounded-2xl object-cover border border-white/15 shadow-2xl"
                    />
                    <div className="min-w-0 text-left">
                      <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[-0.02em] text-white truncate">
                        {displayTitle}
                      </h1>
                      <p className="text-sm sm:text-base text-white/70 truncate">
                        {displaySubtitle}
                      </p>
                    </div>
                  </div>

                  <div className="w-full max-w-3xl">
                    <FrequencyVisualizer
                      analyser={analyser}
                      isPlaying={isAudioActive}
                      useOrganicFallback={useOrganicWaveFallback}
                      palette={currentTrack.palette}
                      mode="analog-vu"
                      surfaceMode="strip-cinema"
                      colorMode={visualizerColorMode}
                      isLightSurface={false}
                      renderPart="canvas-only"
                      barCount={visualizerBars}
                      sensitivity={visualizerSensitivity}
                      trackDuration={duration}
                      trackKey={`kiosk-${currentTrack.id}:${currentTrack.spotifyUri ?? ''}:${currentTrack.liveTrackTitle ?? ''}`}
                      audioProfile={currentTrack.audioProfile}
                    />
                  </div>
                </motion.div>
              )}

              {stageMode === 'lyrics' && (
                <motion.div
                  key="kiosk-lyrics"
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  className="flex h-full max-h-[72dvh] w-full max-w-3xl flex-col gap-4"
                >
                  <div className="flex items-center gap-3.5 shrink-0">
                    <img
                      src={currentTrack.coverUrl}
                      alt={displayTitle}
                      referrerPolicy="no-referrer"
                      className="h-12 w-12 shrink-0 rounded-xl object-cover border border-white/15"
                    />
                    <div className="min-w-0">
                      <h1 className="font-display text-lg sm:text-2xl font-bold text-white truncate">
                        {displayTitle}
                      </h1>
                      <p className="text-xs sm:text-sm text-white/65 truncate">
                        {displaySubtitle}
                      </p>
                    </div>
                  </div>

                  <div className="min-h-0 flex-1">
                    {hasSyncedLyrics ? (
                      <Suspense fallback={null}>
                        <SyncedLyricsPanel
                          track={currentTrack}
                          variant="stage"
                          onSeek={onSeek}
                          onUpdateLrc={(lrc) => onUpdateTrackLrc(currentTrack.id, lrc)}
                        />
                      </Suspense>
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center text-center gap-3">
                        <MicVocal className="h-8 w-8 text-white/35" />
                        <p className="font-display text-xl font-semibold text-white/85">
                          No synced lyrics available for this stream
                        </p>
                        <p className="text-sm text-white/50 max-w-md">
                          Switch to the Turntable or Analog VU stage above for ambient second-screen listening.
                        </p>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </main>

          {/* Auto-Hiding Bottom Transport Bar */}
          <footer
            onMouseEnter={() => {
              setIsHoveringChrome(true);
              setChromeVisible(true);
            }}
            onMouseLeave={() => {
              setIsHoveringChrome(false);
              scheduleHideChrome();
            }}
            className={`relative z-20 mx-auto w-full max-w-2xl px-5 sm:px-8 pb-6 pt-2 transition-opacity duration-500 ${
              chromeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <div className="rounded-3xl border border-white/15 bg-black/55 backdrop-blur-2xl px-5 py-3.5 shadow-2xl space-y-2.5">
              {!isLiveRadio && (
                <TrackProgressScrubber
                  duration={duration}
                  fallbackDuration={currentTrack.duration}
                  onSeek={onSeek}
                  variant="dock"
                />
              )}

              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="font-mono-tabular text-[11px] text-white/55 truncate">
                    {isLiveRadio ? (isPlaying ? 'LIVE ON AIR' : 'RADIO PAUSED') : 'KIOSK STAGE'}
                  </span>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    disabled={isLiveRadio}
                    onClick={onPrev}
                    aria-label="Previous track"
                    className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-30 transition-colors"
                  >
                    <SkipBack className="h-5 w-5 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg hover:bg-white/90 transition-colors"
                  >
                    {isPlaying ? (
                      <Pause className="h-5 w-5 fill-current" />
                    ) : (
                      <Play className="h-5 w-5 fill-current translate-x-[1px]" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isLiveRadio}
                    onClick={onNext}
                    aria-label="Next track"
                    className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-30 transition-colors"
                  >
                    <SkipForward className="h-5 w-5 fill-current" />
                  </button>
                </div>

                <div className="flex items-center justify-end gap-2 flex-1">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-white/75 hover:bg-white/10 hover:text-white transition-colors"
                  >
                    {muted || volume === 0 ? (
                      <VolumeX className="h-4 w-4" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={muted ? 0 : volume}
                    onChange={(e) => onVolumeChange(Number(e.target.value))}
                    aria-label="Volume"
                    className="hidden sm:block w-24 accent-white cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </footer>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
