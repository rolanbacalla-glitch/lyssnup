import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CymaticParticlesVisualizer } from './CymaticParticlesVisualizer';
import { FerrofluidVisualizer } from './FerrofluidVisualizer';
import { LAB_AUDIO_PRESETS, LabAudioEngine } from './LabAudioEngine';
import { RidgeTerrainVisualizer } from './RidgeTerrainVisualizer';
import {
  LAB_PALETTE_PRESETS,
  LAB_VISUALIZERS,
  type LabAudioFrame,
  type LabPresetTrackId,
  type LabViewportHeight,
  type LabVisualizerId,
} from './types';
import { VectorscopeVisualizer } from './VectorscopeVisualizer';
import { VfdSpectrumVisualizer } from './VfdSpectrumVisualizer';

type LabViewMode = 'showcase' | 'compare' | 'player-preview';
type LabDimensionMode = 'original' | 'current-visualizer' | 'vinyl-deck';

interface VisualizerLabAppProps {
  onExitToPlayer: () => void;
}

function useMeasuredSize(ref: React.RefObject<HTMLElement | null>, layoutKey: string) {
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setSize({
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      });
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [ref, layoutKey]);

  return size;
}

function renderVisualizerCanvas(
  id: LabVisualizerId,
  props: {
    getFrame: () => LabAudioFrame;
    isPlaying: boolean;
    palette: (typeof LAB_PALETTE_PRESETS)[number]['palette'];
    isLightSurface?: boolean;
    heightMode: LabViewportHeight;
  }
) {
  switch (id) {
    case 'ferrofluid':
      return <FerrofluidVisualizer {...props} />;
    case 'ridge-terrain':
      return <RidgeTerrainVisualizer {...props} />;
    case 'vfd-spectrum':
      return <VfdSpectrumVisualizer {...props} />;
    case 'crt-vectorscope':
      return <VectorscopeVisualizer {...props} />;
    case 'cymatic-vortex':
      return <CymaticParticlesVisualizer {...props} />;
  }
}

export function VisualizerLabApp({ onExitToPlayer }: VisualizerLabAppProps) {
  const engineRef = useRef<LabAudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new LabAudioEngine();
  }

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const showcaseViewportRef = useRef<HTMLDivElement | null>(null);
  const playerPreviewViewportRef = useRef<HTMLDivElement | null>(null);

  const [viewMode, setViewMode] = useState<LabViewMode>('showcase');
  const [dimensionMode, setDimensionMode] = useState<LabDimensionMode>('current-visualizer');
  const [activeVisId, setActiveVisId] = useState<LabVisualizerId>('ferrofluid');
  const [originalHeightMode, setOriginalHeightMode] = useState<'cinema' | 'showcase'>('showcase');
  const [paletteId, setPaletteId] = useState<string>('cobalt');

  const [presetTrack, setPresetTrack] = useState<LabPresetTrackId>('synthwave');
  const [loadedFileName, setLoadedFileName] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(0.72);
  const [muted, setMuted] = useState<boolean>(false);
  const [sensitivity, setSensitivity] = useState<number>(0.5);
  const [simulateFallback, setSimulateFallback] = useState<boolean>(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const effectiveHeightMode: LabViewportHeight =
    dimensionMode === 'current-visualizer'
      ? 'compact'
      : dimensionMode === 'vinyl-deck'
        ? 'showcase'
        : originalHeightMode;

  const layoutKey = `${viewMode}-${dimensionMode}-${originalHeightMode}`;
  const showcaseMeasured = useMeasuredSize(showcaseViewportRef, layoutKey);
  const playerMeasured = useMeasuredSize(playerPreviewViewportRef, layoutKey);

  // Shared single-per-frame cached audio snapshot so Compare All 5 renders identically without re-sampling 5 times
  const cachedFrameRef = useRef<{ ts: number; frame: LabAudioFrame } | null>(null);
  const [telemetry, setTelemetry] = useState<{
    bass: number;
    mid: number;
    treble: number;
    correlation: number;
    hasLiveSignal: boolean;
  }>({
    bass: 0,
    mid: 0,
    treble: 0,
    correlation: 1,
    hasLiveSignal: false,
  });

  const activePalettePreset =
    LAB_PALETTE_PRESETS.find((p) => p.id === paletteId) ?? LAB_PALETTE_PRESETS[0];
  const activeMeta =
    LAB_VISUALIZERS.find((v) => v.id === activeVisId) ?? LAB_VISUALIZERS[0];
  const isLight = Boolean(activePalettePreset.isLightSurface);

  useEffect(() => {
    const engine = engineRef.current;
    return () => {
      engine?.dispose();
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setVolume(volume, muted);
  }, [volume, muted]);

  useEffect(() => {
    engineRef.current?.setSensitivity(sensitivity);
  }, [sensitivity]);

  useEffect(() => {
    engineRef.current?.setSimulateDrmFallback(simulateFallback);
  }, [simulateFallback]);

  const getFrame = useCallback((): LabAudioFrame => {
    const now = performance.now();
    const cached = cachedFrameRef.current;
    if (cached && now - cached.ts < 8) {
      return cached.frame;
    }
    const frame = engineRef.current!.sampleFrame(now);
    cachedFrameRef.current = { ts: now, frame };
    return frame;
  }, []);

  // Poll lightweight telemetry readout (~12 Hz) without slowing 60fps canvases
  useEffect(() => {
    const timer = window.setInterval(() => {
      const f = cachedFrameRef.current?.frame;
      if (!f) return;
      setTelemetry({
        bass: f.bass,
        mid: f.mid,
        treble: f.treble,
        correlation: f.correlation,
        hasLiveSignal: f.hasLiveSignal,
      });
    }, 85);
    return () => window.clearInterval(timer);
  }, []);

  const handleTogglePlay = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    setAudioError(null);
    try {
      if (isPlaying) {
        engine.pause();
        setIsPlaying(false);
      } else {
        await engine.play();
        setIsPlaying(true);
      }
    } catch (err) {
      setAudioError(
        err instanceof Error ? err.message : 'Unable to start audio playback.'
      );
    }
  }, [isPlaying]);

  const stepVisualizer = useCallback(
    (delta: number) => {
      const idx = LAB_VISUALIZERS.findIndex((v) => v.id === activeVisId);
      const nextIdx = (idx + delta + LAB_VISUALIZERS.length) % LAB_VISUALIZERS.length;
      setActiveVisId(LAB_VISUALIZERS[nextIdx].id);
    },
    [activeVisId]
  );

  // Keyboard shortcuts: Space (play/pause), Left/Right arrows (step visualizer)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.code === 'ArrowRight') {
        stepVisualizer(1);
      } else if (e.code === 'ArrowLeft') {
        stepVisualizer(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, stepVisualizer]);

  const handleSelectPreset = async (id: Exclude<LabPresetTrackId, 'local-file'>) => {
    const engine = engineRef.current;
    if (!engine) return;
    setAudioError(null);
    setPresetTrack(id);
    await engine.selectPreset(id);
    if (!isPlaying) {
      try {
        await engine.play();
        setIsPlaying(true);
      } catch (err) {
        setAudioError(
          err instanceof Error ? err.message : 'Click Play to enable audio.'
        );
      }
    }
  };

  const handleLoadAudioFile = async (file: File) => {
    const engine = engineRef.current;
    if (!engine) return;
    setAudioError(null);
    setLoadedFileName(file.name);
    setPresetTrack('local-file');
    try {
      await engine.loadLocalFile(file);
      setIsPlaying(true);
    } catch (err) {
      setAudioError(
        err instanceof Error ? err.message : 'Could not decode selected audio file.'
      );
    }
  };

  const renderDimensionSwitcher = (compact = false) => (
    <div
      role="group"
      aria-label="Visualizer Dimension Comparison Switcher"
      className={`inline-flex items-center gap-1 rounded-lg p-1 ${
        isLight ? 'bg-slate-900/8' : 'bg-white/[0.06] border border-white/10'
      }`}
    >
      <button
        type="button"
        onClick={() => setDimensionMode('original')}
        aria-pressed={dimensionMode === 'original'}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 ${
          compact ? 'py-1' : 'py-1.5'
        } text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
          dimensionMode === 'original'
            ? isLight
              ? 'bg-white text-slate-950 shadow-sm'
              : 'bg-white text-[#070709] font-semibold'
            : isLight
              ? 'text-slate-600 hover:text-slate-950'
              : 'text-[#9CA3AF] hover:text-white'
        }`}
      >
        <Maximize2 className="h-3 w-3" />
        <span>Sample Original Size</span>
      </button>

      <button
        type="button"
        onClick={() => setDimensionMode('current-visualizer')}
        aria-pressed={dimensionMode === 'current-visualizer'}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 ${
          compact ? 'py-1' : 'py-1.5'
        } text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
          dimensionMode === 'current-visualizer'
            ? isLight
              ? 'bg-slate-900 text-white shadow-sm'
              : 'bg-white text-[#070709] font-semibold'
            : isLight
              ? 'text-slate-600 hover:text-slate-950'
              : 'text-[#9CA3AF] hover:text-white'
        }`}
      >
        <Minimize2 className="h-3 w-3" />
        <span>Our Visualiser (616 × 80 px)</span>
      </button>

      <button
        type="button"
        onClick={() => setDimensionMode('vinyl-deck')}
        aria-pressed={dimensionMode === 'vinyl-deck'}
        className={`inline-flex items-center gap-1.5 rounded-md px-3 ${
          compact ? 'py-1' : 'py-1.5'
        } text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
          dimensionMode === 'vinyl-deck'
            ? isLight
              ? 'bg-slate-900 text-white shadow-sm'
              : 'bg-white text-[#070709] font-semibold'
            : isLight
              ? 'text-slate-600 hover:text-slate-950'
              : 'text-[#9CA3AF] hover:text-white'
        }`}
      >
        <Disc3 className="h-3 w-3" />
        <span>Album / Vinyl Deck (428 × 382 px)</span>
      </button>
    </div>
  );

  return (
    <div
      className={`min-h-screen transition-colors duration-300 ${
        isLight
          ? 'bg-[#D6D9DF] text-[#111827]'
          : 'bg-[#070709] text-white'
      }`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file) void handleLoadAudioFile(file);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleLoadAudioFile(file);
          e.target.value = '';
        }}
      />

      {/* Strict 3-Zone Top Navigation Bar */}
      <header
        className={`border-b ${
          isLight
            ? 'border-slate-900/10 bg-[#E4E7ED]/90'
            : 'border-white/10 bg-[#070709]/95'
        } backdrop-blur-xl`}
      >
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-8 py-4">
          <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
            Verlune Visualizer Lab
          </span>

          <nav
            aria-label="Visualizer Lab Sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {(
              [
                { id: 'showcase', label: 'Showcase' },
                { id: 'compare', label: 'Compare All' },
                { id: 'player-preview', label: 'Player Strip' },
              ] as const
            ).map((item) => {
              const active = viewMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setViewMode(item.id)}
                  className={`relative py-1 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded ${
                    active
                      ? isLight
                        ? 'text-slate-950 font-semibold'
                        : 'text-white font-semibold'
                      : isLight
                        ? 'text-slate-600 hover:text-slate-950'
                        : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className={`absolute inset-x-0 -bottom-[17px] h-[2px] ${
                        isLight ? 'bg-slate-900' : 'bg-white'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => {
              engineRef.current?.pause();
              setIsPlaying(false);
              onExitToPlayer();
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              isLight
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'bg-white text-[#070709] hover:bg-white/90'
            }`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Player</span>
          </button>
        </div>

        {/* Mobile view switcher */}
        <div className="flex md:hidden items-center justify-center gap-4 border-t border-white/10 px-4 py-2.5">
          {(
            [
              { id: 'showcase', label: 'Showcase' },
              { id: 'compare', label: 'Compare All' },
              { id: 'player-preview', label: 'Player Strip' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setViewMode(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                viewMode === item.id
                  ? isLight
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-[#070709]'
                  : isLight
                    ? 'text-slate-700'
                    : 'text-[#9CA3AF]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 sm:px-8 py-6 sm:py-8 space-y-8">
        {/* Audio Bench & Evaluation Controls */}
        <section
          aria-label="Audio test controls"
          className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
            isLight
              ? 'border-slate-900/12 bg-[#ECEFF4]'
              : 'border-white/10 bg-white/[0.03]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            {/* Transport + Presets */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleTogglePlay()}
                aria-label={isPlaying ? 'Pause test audio' : 'Play test audio'}
                className={`inline-flex h-11 items-center gap-2 rounded-lg px-5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  isLight
                    ? 'bg-slate-900 text-white hover:bg-slate-800'
                    : 'bg-white text-[#070709] hover:bg-white/90'
                }`}
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-4 w-4 fill-current" />
                    <span>Pause Audio</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    <span>Play Test Signal</span>
                  </>
                )}
              </button>

              <div
                className={`flex flex-wrap items-center gap-1 rounded-lg p-1 ${
                  isLight ? 'bg-slate-900/5' : 'bg-white/[0.04]'
                }`}
              >
                {LAB_AUDIO_PRESETS.map((preset) => {
                  const selected = presetTrack === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => void handleSelectPreset(preset.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        selected
                          ? isLight
                            ? 'bg-white text-slate-950 shadow-sm'
                            : 'bg-white text-[#070709]'
                          : isLight
                            ? 'text-slate-600 hover:text-slate-950'
                            : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {preset.name}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  presetTrack === 'local-file'
                    ? isLight
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-white bg-white/15 text-white'
                    : isLight
                      ? 'border-slate-900/15 bg-white text-slate-800 hover:bg-slate-50'
                      : 'border-white/15 bg-white/[0.04] text-white/90 hover:bg-white/[0.09]'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                <span className="max-w-[160px] truncate">
                  {presetTrack === 'local-file' && loadedFileName
                    ? loadedFileName
                    : 'Load Audio File'}
                </span>
              </button>
            </div>

            {/* Volume + Sensitivity + Signal Mode */}
            <div className="flex flex-wrap items-center gap-5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMuted((prev) => !prev)}
                  aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                    isLight
                      ? 'text-slate-700 hover:bg-slate-900/10'
                      : 'text-[#9CA3AF] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Test volume"
                  min={0}
                  max={1}
                  step={0.01}
                  value={muted ? 0 : volume}
                  onChange={(e) => setVolume(Number.parseFloat(e.target.value))}
                  className="w-20 accent-sky-400"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs">
                <span className={isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}>
                  Sensitivity
                </span>
                <input
                  type="range"
                  aria-label="Analyser sensitivity"
                  min={0.3}
                  max={2.0}
                  step={0.1}
                  value={sensitivity}
                  onChange={(e) => setSensitivity(Number.parseFloat(e.target.value))}
                  className="w-20 accent-sky-400"
                />
                <span className="font-mono tabular-nums w-9 text-right">
                  {sensitivity.toFixed(1)}x
                </span>
              </label>

              <div
                className={`flex items-center gap-1 rounded-lg p-1 ${
                  isLight ? 'bg-slate-900/5' : 'bg-white/[0.04]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSimulateFallback(false)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    !simulateFallback
                      ? isLight
                        ? 'bg-white text-slate-950 shadow-sm'
                        : 'bg-white text-[#070709]'
                      : isLight
                        ? 'text-slate-600'
                        : 'text-[#9CA3AF]'
                  }`}
                >
                  Live Stereo FFT
                </button>
                <button
                  type="button"
                  onClick={() => setSimulateFallback(true)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    simulateFallback
                      ? isLight
                        ? 'bg-white text-slate-950 shadow-sm'
                        : 'bg-white text-[#070709]'
                      : isLight
                        ? 'text-slate-600'
                        : 'text-[#9CA3AF]'
                  }`}
                >
                  Spotify Fallback Sim
                </button>
              </div>
            </div>
          </div>

          {/* Secondary Row: Dimension Switcher (Original vs Our Visualiser) + Album Palette Simulation */}
          <div
            className={`flex flex-wrap items-center justify-between gap-4 border-t pt-3.5 ${
              isLight ? 'border-slate-900/10' : 'border-white/10'
            }`}
          >
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className={isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}>
                Dimensions
              </span>
              {renderDimensionSwitcher(true)}

              {dimensionMode === 'original' && (
                <div
                  className={`flex items-center gap-1 rounded-lg p-1 ${
                    isLight ? 'bg-slate-900/5' : 'bg-white/[0.04]'
                  }`}
                >
                  {(
                    [
                      { id: 'cinema', label: '200px' },
                      { id: 'showcase', label: '420px' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOriginalHeightMode(opt.id)}
                      className={`rounded-md px-2 py-1 text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                        originalHeightMode === opt.id
                          ? isLight
                            ? 'bg-white text-slate-950 shadow-sm'
                            : 'bg-white/20 text-white font-semibold'
                          : isLight
                            ? 'text-slate-600 hover:text-slate-950'
                            : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}>
                Album Palette
              </span>
              {LAB_PALETTE_PRESETS.map((preset) => {
                const selected = preset.id === paletteId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setPaletteId(preset.id)}
                    className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      selected
                        ? isLight
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-white/45 bg-white/15 text-white'
                        : isLight
                          ? 'border-slate-900/12 bg-white/70 text-slate-700 hover:bg-white'
                          : 'border-white/10 bg-white/[0.03] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 rounded-full border border-white/30"
                      style={{ backgroundColor: preset.palette.primary }}
                    />
                    <span>{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {audioError && (
            <p className="text-xs text-rose-400">{audioError}</p>
          )}
        </section>

        {/* VIEW 1: SPOTLIGHT SHOWCASE */}
        {viewMode === 'showcase' && (
          <section aria-label="Visualizer showcase" className="space-y-6">
            {/* Selector Strip */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                {LAB_VISUALIZERS.map((vis) => {
                  const selected = vis.id === activeVisId;
                  return (
                    <button
                      key={vis.id}
                      type="button"
                      onClick={() => setActiveVisId(vis.id)}
                      className={`rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        selected
                          ? isLight
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-white bg-white text-[#070709] font-semibold'
                          : isLight
                            ? 'border-slate-900/12 bg-white/70 text-slate-700 hover:bg-white'
                            : 'border-white/10 bg-white/[0.03] text-[#9CA3AF] hover:text-white hover:bg-white/[0.07]'
                      }`}
                    >
                      <span className="font-mono tabular-nums opacity-65 mr-1.5">
                        {vis.indexLabel}.
                      </span>
                      <span>{vis.title}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepVisualizer(-1)}
                  aria-label="Previous visualizer"
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                    isLight
                      ? 'border-slate-900/15 bg-white text-slate-800 hover:bg-slate-100'
                      : 'border-white/15 bg-white/[0.04] text-white/80 hover:bg-white/10'
                  }`}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => stepVisualizer(1)}
                  aria-label="Next visualizer"
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                    isLight
                      ? 'border-slate-900/15 bg-white text-slate-800 hover:bg-slate-100'
                      : 'border-white/15 bg-white/[0.04] text-white/80 hover:bg-white/10'
                  }`}
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Live Stage Header + Quick Dimension Switcher & Pixel Spec Readout */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                {renderDimensionSwitcher(false)}
                <span
                  className={`font-mono tabular-nums text-xs ${
                    isLight ? 'text-slate-700' : 'text-[#9CA3AF]'
                  }`}
                >
                  {dimensionMode === 'current-visualizer'
                    ? `Target: 616 × 80 px (Verlune FrequencyVisualizer) · Measured: ${showcaseMeasured.width} × ${showcaseMeasured.height} px`
                    : dimensionMode === 'vinyl-deck'
                      ? `Target: 428 × 382 px (Album / Vinyl Deck · 1.12:1) · Measured: ${showcaseMeasured.width} × ${showcaseMeasured.height} px`
                      : `Target: Full Stage (${originalHeightMode === 'cinema' ? '200px' : '420px'}) · Measured: ${showcaseMeasured.width} × ${showcaseMeasured.height} px`}
                </span>
              </div>
            </div>

            {/* Primary Focal Visualizer Viewport */}
            {dimensionMode === 'current-visualizer' ? (
              <div
                className={`rounded-2xl border p-6 sm:p-10 flex flex-col items-center justify-center ${
                  isLight
                    ? 'border-slate-900/15 bg-[#E6E9EF]'
                    : 'border-white/12 bg-white/[0.02]'
                }`}
              >
                <div className="w-full max-w-[616px] space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className={isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}>
                      Exact NowPlayingStage Column (max 616px × 80px)
                    </span>
                    <span className={isLight ? 'text-slate-700' : 'text-white/75'}>
                      {showcaseMeasured.width} × {showcaseMeasured.height} px
                    </span>
                  </div>

                  {/* Exact FrequencyVisualizer container dimensions (w-full max-w-[616px], h-20 = 80px) */}
                  <div
                    ref={showcaseViewportRef}
                    className={`relative h-20 w-full overflow-hidden border border-dashed ${
                      isLight ? 'border-slate-900/25' : 'border-white/20'
                    }`}
                  >
                    {renderVisualizerCanvas(activeVisId, {
                      getFrame,
                      isPlaying,
                      palette: activePalettePreset.palette,
                      isLightSurface: isLight,
                      heightMode: 'compact',
                    })}

                    {!isPlaying && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[1px]">
                        <button
                          type="button"
                          onClick={() => void handleTogglePlay()}
                          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#070709] shadow-lg hover:bg-white/90 transition-colors"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>Start Audio (616 × 80)</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Exact Verlune FrequencyVisualizer Micro-Control Bar Underneath */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => stepVisualizer(-1)}
                        aria-label="Previous visualizer effect"
                        className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                          isLight
                            ? 'border-slate-900/15 bg-white text-slate-800 hover:bg-slate-100'
                            : 'border-white/10 bg-white/[0.06] text-white/85 hover:bg-white/15'
                        }`}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <span
                        className={`min-w-[168px] text-center font-medium whitespace-nowrap ${
                          isLight ? 'text-slate-900' : 'text-white/90'
                        }`}
                      >
                        {activeMeta.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => stepVisualizer(1)}
                        aria-label="Next visualizer effect"
                        className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                          isLight
                            ? 'border-slate-900/15 bg-white text-slate-800 hover:bg-slate-100'
                            : 'border-white/10 bg-white/[0.06] text-white/85 hover:bg-white/15'
                        }`}
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1" role="tablist" aria-label="Visualizer styles">
                      {LAB_VISUALIZERS.map((v) => {
                        const selected = v.id === activeVisId;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            role="tab"
                            aria-selected={selected}
                            aria-label={`Select ${v.title}`}
                            onClick={() => setActiveVisId(v.id)}
                            className="flex h-7 items-center px-0.5"
                          >
                            <span
                              className={`block h-1.5 rounded-full transition-all ${
                                selected
                                  ? isLight
                                    ? 'w-4 bg-slate-900'
                                    : 'w-4 bg-white/90'
                                  : isLight
                                    ? 'w-1.5 bg-slate-900/25'
                                    : 'w-1.5 bg-white/25 hover:bg-white/45'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ) : dimensionMode === 'vinyl-deck' ? (
              <div
                className={`rounded-2xl border p-6 sm:p-10 flex flex-col items-center justify-center ${
                  isLight
                    ? 'border-slate-900/15 bg-[#E6E9EF]'
                    : 'border-white/12 bg-white/[0.02]'
                }`}
              >
                <div className="w-full max-w-[260px] sm:max-w-[360px] lg:w-[428px] lg:max-w-[428px] space-y-3">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className={isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}>
                      Album / Vinyl Deck Frame (1.12:1)
                    </span>
                    <span className={isLight ? 'text-slate-700' : 'text-white/75'}>
                      {showcaseMeasured.width} × {showcaseMeasured.height} px
                    </span>
                  </div>

                  {/* Exact NowPlayingStage.tsx Album / Vinyl Deck Frame: aspect-[1.12/1] w-full max-w-[428px] rounded-[22px] */}
                  <div className="relative">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-5 rounded-3xl blur-3xl transition-opacity duration-500"
                      style={{
                        backgroundColor: activePalettePreset.palette.glow,
                        opacity: isPlaying ? 0.65 : 0.25,
                      }}
                    />
                    <div
                      ref={showcaseViewportRef}
                      className={`relative aspect-[1.12/1] w-full overflow-hidden rounded-[22px] border shadow-2xl ${
                        isLight ? 'border-slate-900/20' : 'border-white/15'
                      }`}
                    >
                      {renderVisualizerCanvas(activeVisId, {
                        getFrame,
                        isPlaying,
                        palette: activePalettePreset.palette,
                        isLightSurface: isLight,
                        heightMode: 'showcase',
                      })}

                      {!isPlaying && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 backdrop-blur-[2px]">
                          <button
                            type="button"
                            onClick={() => void handleTogglePlay()}
                            className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#070709] shadow-xl hover:bg-white/90 transition-colors"
                          >
                            <Play className="h-4 w-4 fill-current" />
                            <span>Start Audio (428 × 382)</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div
                ref={showcaseViewportRef}
                className={`relative overflow-hidden rounded-2xl border ${
                  isLight ? 'border-slate-900/15' : 'border-white/15'
                } ${originalHeightMode === 'cinema' ? 'h-[200px]' : 'h-[360px] sm:h-[430px]'}`}
              >
                {renderVisualizerCanvas(activeVisId, {
                  getFrame,
                  isPlaying,
                  palette: activePalettePreset.palette,
                  isLightSurface: isLight,
                  heightMode: originalHeightMode,
                })}

                {!isPlaying && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 backdrop-blur-[2px]">
                    <button
                      type="button"
                      onClick={() => void handleTogglePlay()}
                      className="pointer-events-auto inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-xs font-semibold text-[#070709] shadow-xl hover:bg-white/90 transition-colors"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      <span>Start Audio to Evaluate</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Clean Unboxed Metadata + Evaluation Checklist + Tabular Readouts */}
            <div
              className={`grid grid-cols-1 lg:grid-cols-12 gap-6 border-t pt-6 ${
                isLight ? 'border-slate-900/10' : 'border-white/10'
              }`}
            >
              <div className="lg:col-span-7 space-y-2.5">
                <div
                  className={`flex flex-wrap items-center gap-2 text-xs ${
                    isLight ? 'text-slate-600' : 'text-[#9CA3AF]'
                  }`}
                >
                  <span className="font-mono tabular-nums">{activeMeta.indexLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeMeta.marketInspiration}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeMeta.techStack}</span>
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
                  {activeMeta.title}
                </h1>
                <p className={isLight ? 'text-sm text-slate-700' : 'text-sm text-[#D1D5DB]'}>
                  {activeMeta.subtitle}
                </p>

                <ul
                  className={`pt-2 space-y-1.5 text-xs ${
                    isLight ? 'text-slate-700' : 'text-[#9CA3AF]'
                  }`}
                >
                  {activeMeta.evaluationChecklist.map((point) => (
                    <li key={point}>
                      <span className="mr-2 opacity-60">—</span>
                      {point}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-4 self-start">
                {[
                  { label: 'Sub-Bass (20–120 Hz)', value: `${Math.round(telemetry.bass * 100)}%` },
                  { label: 'Vocal Mids (250–2k Hz)', value: `${Math.round(telemetry.mid * 100)}%` },
                  { label: 'Air & Treble (4k+ Hz)', value: `${Math.round(telemetry.treble * 100)}%` },
                  {
                    label: telemetry.hasLiveSignal ? 'Stereo Correlation' : 'Signal Mode',
                    value: telemetry.hasLiveSignal
                      ? `${telemetry.correlation >= 0 ? '+' : ''}${telemetry.correlation.toFixed(2)}`
                      : isPlaying
                        ? 'BPM Fallback'
                        : 'Idle',
                  },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className={`border-t pt-3 ${
                      isLight ? 'border-slate-900/12' : 'border-white/10'
                    }`}
                  >
                    <p className={`text-xs ${isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}`}>
                      {metric.label}
                    </p>
                    <p className="mt-1 font-mono tabular-nums text-xl font-semibold">
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* VIEW 2: COMPARE ALL 5 SIMULTANEOUSLY */}
        {viewMode === 'compare' && (
          <section aria-label="Side by side comparison" className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight">
                  Side-by-Side Live Comparison
                </h1>
                <p className={`mt-1 text-sm ${isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}`}>
                  {dimensionMode === 'current-visualizer'
                    ? 'All 5 engines locked to Verlune’s exact 616 × 80 px NowPlayingStage visualizer footprint.'
                    : dimensionMode === 'vinyl-deck'
                      ? 'All 5 engines locked to Verlune’s exact 428 × 382 px (1.12:1) Album / Vinyl Deck frame.'
                      : `All 5 engines synchronized at Sample Original Size (${originalHeightMode === 'cinema' ? '200px' : '240px'} card viewport).`}
                </p>
              </div>
              {renderDimensionSwitcher(false)}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {LAB_VISUALIZERS.map((vis) => (
                <article
                  key={vis.id}
                  className={`rounded-2xl border p-4 space-y-3 ${
                    isLight
                      ? 'border-slate-900/12 bg-[#ECEFF4]'
                      : 'border-white/10 bg-white/[0.025]'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="font-display text-base font-semibold">
                      <span className="font-mono tabular-nums opacity-60 mr-2">
                        {vis.indexLabel}.
                      </span>
                      {vis.title}
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveVisId(vis.id);
                        setViewMode('showcase');
                      }}
                      className={`text-xs font-medium underline underline-offset-4 whitespace-nowrap shrink-0 ${
                        isLight
                          ? 'text-slate-700 hover:text-slate-950'
                          : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      Inspect full
                    </button>
                  </div>

                  <div
                    className={`overflow-hidden ${
                      dimensionMode === 'current-visualizer'
                        ? 'mx-auto w-full max-w-[616px] h-20'
                        : dimensionMode === 'vinyl-deck'
                          ? `mx-auto w-full max-w-[428px] aspect-[1.12/1] rounded-[22px] border ${
                              isLight ? 'border-slate-900/15' : 'border-white/15'
                            }`
                          : `w-full rounded-xl border ${
                              isLight ? 'border-slate-900/12' : 'border-white/10'
                            } ${originalHeightMode === 'cinema' ? 'h-[200px]' : 'h-[240px]'}`
                    }`}
                  >
                    {renderVisualizerCanvas(vis.id, {
                      getFrame,
                      isPlaying,
                      palette: activePalettePreset.palette,
                      isLightSurface: isLight,
                      heightMode: effectiveHeightMode,
                    })}
                  </div>

                  <p className={`text-xs ${isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}`}>
                    {vis.subtitle} · {vis.marketInspiration}
                  </p>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* VIEW 3: VERLUNE PLAYER STRIP PREVIEW (EXACT NOWPLAYINGSTAGE GEOMETRY) */}
        {viewMode === 'player-preview' && (
          <section aria-label="Player strip layout preview" className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight">
                  In-Player Context Preview
                </h1>
                <p className={`mt-1 text-sm ${isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}`}>
                  Exact Verlune NowPlayingStage geometry (max-w-1100px · 428px turntable + 616px right column).
                </p>
              </div>
              {renderDimensionSwitcher(false)}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {LAB_VISUALIZERS.map((vis) => (
                <button
                  key={vis.id}
                  type="button"
                  onClick={() => setActiveVisId(vis.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    vis.id === activeVisId
                      ? isLight
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-white bg-white text-[#070709] font-semibold'
                      : isLight
                        ? 'border-slate-900/12 bg-white/70 text-slate-700'
                        : 'border-white/10 bg-white/[0.03] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {vis.title}
                </button>
              ))}
            </div>

            {/* Mirrors NowPlayingStage.tsx: max-w-[1100px], lg:w-[428px] deck, lg:gap-14, lg:flex-1 (~616px) */}
            <div
              className={`mx-auto max-w-[1100px] rounded-3xl border p-6 sm:p-8 flex w-full flex-col lg:flex-row items-stretch lg:items-start gap-6 lg:gap-14 ${
                isLight
                  ? 'border-slate-900/15 bg-[#E6E9EF]'
                  : 'border-white/15 bg-white/[0.03]'
              }`}
            >
              {/* Left Column: Exact 428x382 Album/Vinyl Deck Slot (or renders live Visualizer inside Deck when 'vinyl-deck' is active) */}
              <div className="w-full max-w-[260px] sm:max-w-[360px] lg:w-[428px] lg:max-w-[428px] shrink-0 mx-auto lg:mx-0 space-y-3">
                {dimensionMode === 'vinyl-deck' ? (
                  <>
                    <div className="relative">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -inset-4 rounded-3xl blur-3xl transition-opacity duration-500"
                        style={{
                          backgroundColor: activePalettePreset.palette.glow,
                          opacity: isPlaying ? 0.65 : 0.25,
                        }}
                      />
                      <div
                        ref={playerPreviewViewportRef}
                        className={`relative aspect-[1.12/1] w-full overflow-hidden rounded-[22px] border shadow-2xl ${
                          isLight ? 'border-slate-900/20' : 'border-white/15'
                        }`}
                      >
                        {renderVisualizerCanvas(activeVisId, {
                          getFrame,
                          isPlaying,
                          palette: activePalettePreset.palette,
                          isLightSurface: isLight,
                          heightMode: 'showcase',
                        })}
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className={isLight ? 'text-slate-700' : 'text-white/80'}>
                        Deck Visualiser Mode · {activeMeta.title}
                      </span>
                      <span className={isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}>
                        {playerMeasured.width} × {playerMeasured.height} px
                      </span>
                    </div>
                  </>
                ) : (
                  <div
                    className="aspect-[1.12/1] w-full rounded-[22px] border border-white/15 flex flex-col justify-end p-6 shadow-2xl"
                    style={{
                      background: `radial-gradient(circle at 30% 25%, ${activePalettePreset.palette.tertiary}, ${activePalettePreset.palette.primary} 48%, ${activePalettePreset.palette.secondary} 100%)`,
                    }}
                  >
                    <span className="font-mono text-[11px] uppercase tracking-wider text-white/80">
                      24-Bit / 96 kHz FLAC
                    </span>
                    <span className="font-display text-xl font-bold text-white mt-0.5">
                      {presetTrack === 'local-file' && loadedFileName
                        ? loadedFileName
                        : LAB_AUDIO_PRESETS.find((p) => p.id === presetTrack)?.name || 'Spatial Test Track'}
                    </span>
                  </div>
                )}
              </div>

              {/* Right Column matching NowPlayingStage (616px on desktop) */}
              <div className="flex-1 min-w-0 space-y-5">
                <div className="space-y-1">
                  <p className={`font-mono text-xs ${isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}`}>
                    LOSSLESS · Web Audio Stereo · {activeMeta.title}
                  </p>
                  <h2 className="font-display text-3xl font-bold tracking-tight">
                    {presetTrack === 'local-file' && loadedFileName
                      ? loadedFileName.replace(/\.[^.]+$/, '')
                      : LAB_AUDIO_PRESETS.find((p) => p.id === presetTrack)?.name}
                  </h2>
                  <p className={`text-sm ${isLight ? 'text-slate-700' : 'text-white/75'}`}>
                    Verlune Evaluation Signal · {activePalettePreset.name}
                  </p>
                </div>

                {/* Right-column visualizer strip (shown for 'current-visualizer' & 'original'; hidden when visualizer is placed in the left Deck frame) */}
                {dimensionMode === 'vinyl-deck' ? (
                  <div
                    className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
                      isLight
                        ? 'border-slate-900/12 bg-white/60 text-slate-700'
                        : 'border-white/10 bg-white/[0.03] text-[#9CA3AF]'
                    }`}
                  >
                    <span>
                      Visualizer occupying the <strong className={isLight ? 'text-slate-900' : 'text-white'}>428 × 382 px</strong> Album / Vinyl Deck frame on the left.
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => stepVisualizer(-1)}
                        aria-label="Previous visualizer effect"
                        className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                          isLight
                            ? 'border-slate-900/15 bg-white text-slate-800'
                            : 'border-white/10 bg-white/[0.06] text-white/85'
                        }`}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => stepVisualizer(1)}
                        aria-label="Next visualizer effect"
                        className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                          isLight
                            ? 'border-slate-900/15 bg-white text-slate-800'
                            : 'border-white/10 bg-white/[0.06] text-white/85'
                        }`}
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 pt-1">
                    <div
                      ref={playerPreviewViewportRef}
                      className={`w-full overflow-hidden ${
                        dimensionMode === 'current-visualizer'
                          ? 'h-20'
                          : `rounded-xl border ${
                              isLight ? 'border-slate-900/12' : 'border-white/10'
                            } ${originalHeightMode === 'cinema' ? 'h-[200px]' : 'h-[280px]'}`
                      }`}
                    >
                      {renderVisualizerCanvas(activeVisId, {
                        getFrame,
                        isPlaying,
                        palette: activePalettePreset.palette,
                        isLightSurface: isLight,
                        heightMode: effectiveHeightMode,
                      })}
                    </div>

                    {/* Authentic Verlune micro-control row + live pixel dimension badge */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => stepVisualizer(-1)}
                          aria-label="Previous visualizer effect"
                          className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                            isLight
                              ? 'border-slate-900/15 bg-white text-slate-800'
                              : 'border-white/10 bg-white/[0.06] text-white/85'
                          }`}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[155px] text-center font-medium">
                          {activeMeta.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => stepVisualizer(1)}
                          aria-label="Next visualizer effect"
                          className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                            isLight
                              ? 'border-slate-900/15 bg-white text-slate-800'
                              : 'border-white/10 bg-white/[0.06] text-white/85'
                          }`}
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <span
                        className={`font-mono tabular-nums text-[11px] ${
                          isLight ? 'text-slate-600' : 'text-[#9CA3AF]'
                        }`}
                      >
                        {dimensionMode === 'current-visualizer' ? 'Our Visualiser' : 'Sample Original'} ·{' '}
                        {playerMeasured.width} × {playerMeasured.height} px
                      </span>
                    </div>
                  </div>
                )}

                {/* Transport Bar */}
                <div className="flex items-center gap-4 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleTogglePlay()}
                    className={`flex h-12 w-12 items-center justify-center rounded-full shadow-lg transition-transform active:scale-95 ${
                      isLight
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-[#070709]'
                    }`}
                  >
                    {isPlaying ? (
                      <Pause className="h-5 w-5 fill-current" />
                    ) : (
                      <Play className="h-5 w-5 fill-current translate-x-[1px]" />
                    )}
                  </button>
                  <div className="flex-1 space-y-1.5">
                    <div
                      className={`h-1.5 w-full rounded-full overflow-hidden ${
                        isLight ? 'bg-slate-900/15' : 'bg-white/15'
                      }`}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-150 ${
                          isLight ? 'bg-slate-900' : 'bg-white'
                        }`}
                        style={{ width: isPlaying ? '62%' : '18%' }}
                      />
                    </div>
                    <div
                      className={`flex justify-between font-mono tabular-nums text-[11px] ${
                        isLight ? 'text-slate-600' : 'text-[#9CA3AF]'
                      }`}
                    >
                      <span>{isPlaying ? 'Streaming Live Signal' : 'Paused'}</span>
                      <span>Drag & drop any MP3/FLAC/WAV to test</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
