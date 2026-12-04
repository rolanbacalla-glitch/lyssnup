import {
  Activity,
  Cast,
  Cpu,
  Database,
  Disc3,
  Maximize2,
  Minimize2,
  RefreshCw,
  SlidersHorizontal,
  Speaker,
  Trash2,
  Volume2,
  Wifi,
} from 'lucide-react';
import type { GoogleCastStatus } from '../services/googleCastService';
import type {
  AudioSettings,
  OutputDevice,
  ThemePresetId,
  VisualizerColorMode,
  VisualizerSurfaceMode,
} from '../types/media';
import { getInitialVisualizerMode, VISUALIZER_MODES } from './FrequencyVisualizer';

const THEME_PRESETS: Array<{
  id: ThemePresetId;
  name: string;
  subtitle: string;
  swatches: [string, string, string];
}> = [
  {
    id: 'default',
    name: 'LyssnUP Spatial (Default)',
    subtitle: 'Original deep obsidian glass with breathing ambient mesh',
    swatches: ['#070709', '#16161B', '#1DB954'],
  },
  {
    id: 'glassmorphism',
    name: 'Liquid Glassmorphism',
    subtitle: 'Translucent multi-layer frosted glass with specular catchlights',
    swatches: ['#0B1020', '#60A5FA', '#F472B6'],
  },
  {
    id: 'ambient-dark',
    name: 'Ambient Dark (TIDAL)',
    subtitle: 'Obsidian tonal elevation with cyan & amber Hi-Fi accents',
    swatches: ['#0A0A0C', '#18181C', '#2CE2CE'],
  },
  {
    id: 'iridescent-glass',
    name: 'Iridescent Frosted Glass',
    subtitle: 'Multi-stop blurred glow & 20px frosted glass',
    swatches: ['#0E0E10', '#A78BFA', '#22D3EE'],
  },
  {
    id: 'silver-hifi',
    name: 'Brushed Silver Hi-Fi',
    subtitle: 'Anodised brushed-aluminium chassis with dark-ink legibility',
    swatches: ['#D6D9DF', '#E5E7EB', '#111827'],
  },
  {
    id: 'studio-waveform',
    name: 'Studio Charcoal',
    subtitle: 'Matte #111111 studio panels with high-contrast orange accents',
    swatches: ['#111111', '#1A1A1E', '#FF5500'],
  },
];

interface SettingsViewProps {
  settings: AudioSettings;
  outputDevices: OutputDevice[];
  activeOutputId: string;
  pocketbaseOnline: boolean;
  authUser?: { id: string; email: string; name?: string; avatarUrl?: string } | null;
  authError?: string | null;
  isSigningIn?: boolean;
  isScanningOutputs?: boolean;
  castStatus?: GoogleCastStatus;
  onTriggerGoogleCast?: () => void;
  onDisconnectGoogleCast?: () => void;
  onUpdateSettings: (patch: Partial<AudioSettings>) => void;
  onSelectOutput: (id: string) => void;
  onScanOutputs?: (requestBrowserPrompt?: boolean) => void;
  onRemoveCustomOutput?: (id: string) => void;
  onTestPocketbase: () => void;
  onGoogleSignIn?: () => void;
  onSignOut?: () => void;
  onOpenVisualizerLab?: () => void;
}

export function SettingsView({
  settings,
  outputDevices,
  activeOutputId,
  pocketbaseOnline,
  authUser = null,
  authError = null,
  isSigningIn = false,
  isScanningOutputs = false,
  castStatus,
  onTriggerGoogleCast,
  onDisconnectGoogleCast,
  onUpdateSettings,
  onSelectOutput,
  onScanOutputs,
  onRemoveCustomOutput,
  onTestPocketbase,
  onGoogleSignIn,
  onSignOut,
  onOpenVisualizerLab,
}: SettingsViewProps) {
  return (
    <div className="mx-auto max-w-[1040px] px-6 pt-6 pb-16 space-y-8">
      <div className="space-y-1.5">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
          Audio, PocketBase &amp; Spatial Settings
        </h1>
        <p className="text-sm text-[#9CA3AF]">
          Tune Web Audio DSP parameters, theme presets, PocketBase database URL, UPnP bridge endpoint, and output routing.
        </p>
      </div>

      {/* Theme Switcher */}
      <section className="tvos-glass rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Appearance &amp; Theme Switcher
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Keep the default LyssnUP Spatial theme or switch between 4 curated audio player presets.
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/15 p-1">
            <span className="px-2.5 text-[11px] font-medium text-[#9CA3AF]">Vinyl Deck:</span>
            {(['black', 'silver'] as const).map((finish) => {
              const active = (settings.deckFinish ?? 'black') === finish;
              return (
                <button
                  key={finish}
                  type="button"
                  onClick={() => onUpdateSettings({ deckFinish: finish })}
                  className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                    active
                      ? 'bg-white text-[#070709]'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {finish}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {THEME_PRESETS.map((preset) => {
            const active = (settings.theme ?? 'default') === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdateSettings({ theme: preset.id })}
                className={`rounded-2xl border p-3.5 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  active
                    ? 'border-white/50 bg-white/[0.12] shadow-lg'
                    : 'border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.08]'
                }`}
              >
                <div className="flex items-center gap-1.5 mb-2.5">
                  {preset.swatches.map((hex, i) => (
                    <span
                      key={i}
                      className="h-4 w-4 rounded-full border border-white/20"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <p className="font-display text-xs font-bold text-white">{preset.name}</p>
                <p className="mt-0.5 text-[11px] text-[#9CA3AF] line-clamp-2">{preset.subtitle}</p>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Audio Engine Card */}
        <section className="tvos-glass rounded-3xl p-6 space-y-6">
          <div className="flex items-center gap-3">
            <SlidersHorizontal className="h-5 w-5 text-white" />
            <h2 className="font-display text-lg font-semibold text-white">
              Playback &amp; DSP
            </h2>
          </div>

          <div className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-white">Crossfade Duration</span>
                <span className="font-mono-tabular text-[#9CA3AF]">
                  {settings.crossfadeSeconds}s
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={12}
                step={1}
                value={settings.crossfadeSeconds}
                onChange={(e) =>
                  onUpdateSettings({ crossfadeSeconds: Number.parseInt(e.target.value, 10) })
                }
                className="w-full accent-white"
              />
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-4">
              <div>
                <p className="text-sm font-medium text-white">
                  Loudness Normalization
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  Balance gain across local FLAC, live radio, UPnP, and streaming tracks
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.loudnessNormalization}
                onClick={() =>
                  onUpdateSettings({
                    loudnessNormalization: !settings.loudnessNormalization,
                  })
                }
                className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                  settings.loudnessNormalization ? 'bg-white' : 'bg-white/15'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full transition-transform ${
                    settings.loudnessNormalization
                      ? 'translate-x-6 bg-[#070709]'
                      : 'translate-x-1 bg-white'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-2 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-white">Default Streaming Quality</p>
                <span className="text-xs text-[#9CA3AF]">Auto-selects best if available</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'best', label: 'Best Available (Default)' },
                    { id: 'high', label: 'High' },
                    { id: 'standard', label: 'Standard' },
                  ] as const
                ).map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ preferredStreamingQuality: tier.id })
                    }
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      settings.preferredStreamingQuality === tier.id
                        ? 'bg-white text-[#070709]'
                        : 'bg-white/[0.06] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {tier.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-white/10 pt-4">
              <p className="text-sm font-medium text-white">Target Sample Rate</p>
              <div className="flex items-center gap-2">
                {(['48 kHz', '96 kHz', '192 kHz'] as const).map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => onUpdateSettings({ targetSampleRate: rate })}
                    className={`rounded-full px-3.5 py-1.5 font-mono-tabular text-xs font-medium transition-colors ${
                      settings.targetSampleRate === rate
                        ? 'bg-white text-[#070709]'
                        : 'bg-white/[0.06] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {rate}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* UPnP Bridge & Signal Routing */}
        <section className="tvos-glass rounded-3xl p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <Wifi className="h-5 w-5 text-white" />
              <div>
                <h2 className="font-display text-lg font-semibold text-white">
                  UPnP &amp; Network Bridge
                </h2>
                <p className="text-xs text-[#9CA3AF]">
                  WebSocket control endpoint for external DLNA / UPnP media servers
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="upnp-bridge-url-input"
                className="block text-xs font-medium text-[#D1D5DB]"
              >
                UPnP WebSocket Bridge URL
              </label>
              <input
                id="upnp-bridge-url-input"
                type="text"
                value={settings.upnpBridgeUrl}
                onChange={(e) => onUpdateSettings({ upnpBridgeUrl: e.target.value })}
                className="w-full rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 font-mono-tabular text-xs text-white focus:border-white/40 focus:outline-none"
              />
            </div>
          </div>

          <div className="border-t border-white/10 pt-4 space-y-1.5 text-xs text-[#9CA3AF]">
            <p className="font-medium text-white">Real-Time FFT Audio Pipeline</p>
            <p>
              Local audio, UPnP streams, and live radio drive 60 fps stereo Web Audio FFT &amp; L/R phase goniometers automatically; Spotify streams support tab audio sync or BPM-synced fallback.
            </p>
          </div>
        </section>

        {/* Visualiser Studio & Controller */}
        {(() => {
          const activeModeId = settings.visualizerMode ?? getInitialVisualizerMode();
          const activeModeMeta =
            VISUALIZER_MODES.find((m) => m.id === activeModeId) ?? VISUALIZER_MODES[0];
          const activeSurface: VisualizerSurfaceMode =
            settings.visualizerSurface ?? 'strip-compact';
          const activeColorMode: VisualizerColorMode =
            settings.visualizerColorMode ?? 'album';
          const studioModes = VISUALIZER_MODES.filter((m) => m.category === 'studio');
          const classicModes = VISUALIZER_MODES.filter((m) => m.category === 'classic');

          return (
            <section className="tvos-glass rounded-3xl p-6 space-y-6 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Volume2 className="h-5 w-5 text-white" />
                  <div>
                    <h2 className="font-display text-lg font-semibold text-white">
                      Visualiser Studio &amp; Controller
                    </h2>
                    <p className="text-xs text-[#9CA3AF]">
                      Active engine: <span className="text-white font-medium">{activeModeMeta.label}</span> — {activeModeMeta.description}
                    </p>
                  </div>
                </div>

                {onOpenVisualizerLab && (
                  <button
                    type="button"
                    onClick={onOpenVisualizerLab}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 whitespace-nowrap shrink-0"
                  >
                    <Activity className="h-3.5 w-3.5" />
                    <span>Open Evaluation Lab</span>
                  </button>
                )}
              </div>

              {/* 5 New Spatial & Hardware Studio Engines */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
                    Studio &amp; Spatial Visualisers (5 New)
                  </p>
                  <span className="text-[11px] text-[#9CA3AF]">
                    60 fps WebGL2 &amp; Stereo L/R Canvas Engines
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  {studioModes.map((mode) => {
                    const selected = activeModeId === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onUpdateSettings({ visualizerMode: mode.id })}
                        className={`rounded-2xl border p-3.5 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                          selected
                            ? 'border-white bg-white text-[#070709] shadow-lg'
                            : 'border-white/12 bg-white/[0.04] text-white hover:border-white/30 hover:bg-white/[0.08]'
                        }`}
                      >
                        <p
                          className={`font-display text-xs font-bold ${
                            selected ? 'text-[#070709]' : 'text-white'
                          }`}
                        >
                          {mode.label}
                        </p>
                        <p
                          className={`mt-1 text-[11px] leading-snug line-clamp-3 ${
                            selected ? 'text-[#070709]/75' : 'text-[#9CA3AF]'
                          }`}
                        >
                          {mode.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Classic & Analog Visualisers */}
              <div className="space-y-2.5 border-t border-white/10 pt-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  Classic &amp; Analog Visualisers
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {classicModes.map((mode) => {
                    const selected = activeModeId === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={selected}
                        title={mode.description}
                        onClick={() => onUpdateSettings({ visualizerMode: mode.id })}
                        className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          selected
                            ? 'border-white bg-white text-[#070709] font-semibold'
                            : 'border-white/12 bg-white/[0.05] text-[#D1D5DB] hover:border-white/25 hover:text-white'
                        }`}
                      >
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Display Surface / Dimensions & Color Mapping */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 border-t border-white/10 pt-5">
                <div className="lg:col-span-8 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-white">
                      Display Surface &amp; Dimensions
                    </p>
                    {activeModeId === 'analog-vu' && activeSurface === 'deck-frame' && (
                      <span className="text-[11px] text-[#9CA3AF]">
                        Analog VU keeps its dedicated dual-meter bridge
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        {
                          id: 'strip-compact' as const,
                          label: 'Compact Strip (616 × 80 px)',
                          icon: Minimize2,
                        },
                        {
                          id: 'strip-cinema' as const,
                          label: 'Cinema Strip (616 × 200 px)',
                          icon: Maximize2,
                        },
                        {
                          id: 'deck-frame' as const,
                          label: 'Album / Vinyl Deck (428 × 382 px)',
                          icon: Disc3,
                        },
                      ]
                    ).map((surface) => {
                      const selected = activeSurface === surface.id;
                      const Icon = surface.icon;
                      return (
                        <button
                          key={surface.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            onUpdateSettings({ visualizerSurface: surface.id })
                          }
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            selected
                              ? 'border-white bg-white text-[#070709] font-semibold'
                              : 'border-white/12 bg-white/[0.05] text-[#D1D5DB] hover:border-white/25 hover:text-white'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{surface.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-4 space-y-2">
                  <p className="text-sm font-medium text-white">Palette Source</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'album' as const, label: 'Album Art Sync' },
                        { id: 'hardware' as const, label: 'Studio Hardware' },
                      ]
                    ).map((opt) => {
                      const selected = activeColorMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            onUpdateSettings({ visualizerColorMode: opt.id })
                          }
                          className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            selected
                              ? 'border-white bg-white text-[#070709] font-semibold'
                              : 'border-white/12 bg-white/[0.05] text-[#D1D5DB] hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Gain Sensitivity & Classic Bar Density Sliders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 border-t border-white/10 pt-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-white">Analyser Sensitivity</span>
                    <span className="font-mono-tabular text-[#9CA3AF]">
                      {settings.visualizerSensitivity.toFixed(1)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={2.0}
                    step={0.1}
                    value={settings.visualizerSensitivity}
                    onChange={(e) =>
                      onUpdateSettings({
                        visualizerSensitivity: Number.parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-white"
                  />
                  <p className="text-[11px] text-[#9CA3AF]">
                    Controls input gain &amp; peak deflection across all 15 visualisers (0.5x recommended for hot master signals).
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-white">Classic Spectrum Bar Density</span>
                    <span className="font-mono-tabular text-[#9CA3AF]">
                      {settings.visualizerBars} bars
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={64}
                    step={4}
                    value={settings.visualizerBars}
                    onChange={(e) =>
                      onUpdateSettings({
                        visualizerBars: Number.parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full accent-white"
                  />
                  <p className="text-[11px] text-[#9CA3AF]">
                    {activeModeMeta.usesBarDensity
                      ? 'Active on current bar/ribbon visualiser.'
                      : 'Applies to bar/grid visualisers (studio engines use calibrated geometry).'}
                  </p>
                </div>
              </div>
            </section>
          );
        })()}

        {/* PocketBase Persistence Configuration */}
        <section className="tvos-glass rounded-3xl p-6 space-y-4 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Database className="h-5 w-5 text-white" />
              <div>
                <h2 className="font-display text-lg font-semibold text-white">
                  PocketBase Persistence
                </h2>
                <p className="text-xs text-[#9CA3AF]">
                  Syncs favorite_stations, playlists, upnp_devices, and listening_history with automatic localStorage fallback
                </p>
              </div>
            </div>

            <span
              className={`rounded-full border px-3 py-1 font-mono-tabular text-xs font-medium ${
                pocketbaseOnline
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                  : 'bg-white/[0.07] border-white/15 text-[#9CA3AF]'
              }`}
            >
              {pocketbaseOnline ? 'PocketBase Connected' : 'LocalStorage Fallback Active'}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <input
              type="text"
              aria-label="PocketBase server URL"
              value={settings.pocketbaseUrl}
              onChange={(e) => onUpdateSettings({ pocketbaseUrl: e.target.value })}
              placeholder="https://pb.rolanbacalla.online"
              className="flex-1 rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 font-mono-tabular text-xs text-white focus:border-white/40 focus:outline-none"
            />
            <button
              type="button"
              onClick={onTestPocketbase}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-[#070709] hover:bg-white/90 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Test &amp; Sync PocketBase</span>
            </button>
          </div>

          <div className="pt-2 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-medium text-white">
                {authUser ? `Signed in as ${authUser.name || authUser.email}` : 'Google Account Sync'}
              </p>
              <p className="text-[11px] text-[#9CA3AF]">
                {authUser
                  ? 'Your favourites and Spotify session sync with your account.'
                  : 'Sign in with an approved Google account to sync favourites and Spotify credentials.'}
              </p>
              {authError && (
                <p className="text-[11px] text-rose-300">{authError}</p>
              )}
            </div>

            {authUser ? (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-medium text-white hover:bg-white/10 whitespace-nowrap shrink-0"
              >
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!pocketbaseOnline || isSigningIn || !onGoogleSignIn}
                onClick={onGoogleSignIn}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                <span>{isSigningIn ? 'Signing in…' : 'Sign in with Google'}</span>
              </button>
            )}
          </div>
        </section>

        {/* Output Routing */}
        <section className="tvos-glass rounded-3xl p-6 space-y-4 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Speaker className="h-5 w-5 text-white" />
              <div>
                <h2 className="font-display text-lg font-semibold text-white">
                  Audio Zones &amp; Hardware DAC Routing ({outputDevices.length})
                </h2>
                <p className="text-xs text-[#9CA3AF]">
                  Enumerates attached USB DACs, CoreAudio/WASAPI sinks, Roon Ready RAAT bridges, AirPlay 2 speakers, Chromecast receivers, and UPnP renderers
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onTriggerGoogleCast && (
                <button
                  type="button"
                  onClick={
                    castStatus?.isConnected && onDisconnectGoogleCast
                      ? onDisconnectGoogleCast
                      : onTriggerGoogleCast
                  }
                  aria-pressed={Boolean(castStatus?.isConnected)}
                  className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    castStatus?.isConnected
                      ? 'bg-white border-white text-[#070709] shadow-[0_6px_18px_rgba(255,255,255,0.28)]'
                      : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                  }`}
                >
                  <Cast className="h-3.5 w-3.5" />
                  <span>
                    {castStatus?.isConnected
                      ? `Casting: ${castStatus.deviceName || 'Google Cast'} (Tap to Stop)`
                      : 'Google Cast to Home Devices'}
                  </span>
                </button>
              )}

              {onScanOutputs && (
                <button
                  type="button"
                  onClick={() => onScanOutputs(true)}
                  disabled={isScanningOutputs}
                  className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15 transition-colors disabled:opacity-50"
                >
                  <Cpu className={`h-3.5 w-3.5 ${isScanningOutputs ? 'animate-spin' : ''}`} />
                  <span>{isScanningOutputs ? 'Scanning Audio Sinks...' : 'Scan USB DACs & Hardware'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {outputDevices.map((device) => {
              const selected = device.id === activeOutputId;
              const qualityColor =
                device.signalPathQuality === 'lossless'
                  ? 'bg-purple-400 shadow-[0_0_8px_rgba(192,132,252,0.9)]'
                  : device.signalPathQuality === 'enhanced'
                    ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]'
                    : 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]';

              return (
                <div
                  key={device.id}
                  className={`flex items-center justify-between gap-3 rounded-2xl border p-4 text-left transition-colors ${
                    selected
                      ? 'bg-white/12 border-white/30'
                      : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.07]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectOutput(device.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${qualityColor}`} />
                      <p className="font-display text-sm font-semibold text-white truncate">
                        {device.name}
                      </p>
                      {device.isSystemHardware && (
                        <span className="rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2 py-0.5 font-mono-tabular text-[9px] font-semibold uppercase text-emerald-200 shrink-0">
                          Hardware Sink
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#9CA3AF] truncate">
                      {device.protocol} · {device.detail}
                    </p>
                    {(device.maxResolution || device.ipAddress) && (
                      <p className="mt-0.5 font-mono-tabular text-[11px] text-white/60 truncate">
                        {[device.maxResolution, device.ipAddress].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    {device.isCustomEndpoint && onRemoveCustomOutput && (
                      <button
                        type="button"
                        onClick={() => onRemoveCustomOutput(device.id)}
                        aria-label={`Remove ${device.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-white/55 hover:bg-rose-500/20 hover:text-rose-300 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectOutput(device.id)}
                      className="font-mono-tabular text-xs text-white/85"
                    >
                      {selected ? 'Active' : 'Select'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-white/10 pt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#9CA3AF]">
            <span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-white">
                Space
              </kbd>{' '}
              Play / Pause
            </span>
            <span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-white">
                ← / →
              </kbd>{' '}
              Seek 5s
            </span>
            <span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-white">
                ↑ / ↓
              </kbd>{' '}
              Volume
            </span>
            <span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-white">
                Q
              </kbd>{' '}
              Toggle Queue
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
