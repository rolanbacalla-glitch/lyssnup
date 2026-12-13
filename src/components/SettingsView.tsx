import { memo, useEffect, useState } from 'react';
import { EqualizerPanel } from './EqualizerPanel';
import {
  Activity,
  AudioWaveform,
  Cast,
  Check,
  ChevronRight,
  Compass,
  Copy,
  Cpu,
  Database,
  Disc3,
  Eye,
  Info,
  Layers,
  Maximize2,
  Minimize2,
  Podcast,
  RefreshCw,
  Server,
  Share2,
  SlidersHorizontal,
  Speaker,
  Trash2,
  Volume2,
  Wifi,
  X,
} from 'lucide-react';
import { debugLogger, useDebugLogs } from '../services/debugLogger';
import type { GoogleCastStatus } from '../services/googleCastService';
import {
  buildShareableCurrentSetupUrl,
  buildShareablePresetUrl,
  CURATED_DECK_PRESETS,
} from '../utils/presetSharing';
import type {
  AudioSettings,
  NavTab,
  OutputDevice,
  ThemePresetId,
  Track,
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
    name: 'Verlune Spatial (Default)',
    subtitle: 'Original deep obsidian glass with breathing ambient mesh',
    swatches: ['#070709', '#16161B', '#1DB954'],
  },
  {
    id: 'glassmorphism',
    name: 'Liquid Glassmorphism',
    subtitle: 'Apple-inspired optical refraction, specular rims & vibrant dark glass',
    swatches: ['#070910', '#60A5FA', '#E0F2FE'],
  },
  {
    id: 'ambient-dark',
    name: 'Ambient Dark',
    subtitle: 'Obsidian tonal elevation with cyan & amber Hi-Fi accents',
    swatches: ['#0A0A0C', '#18181C', '#2CE2CE'],
  },
  {
    id: 'iridescent-glass',
    name: 'Iridescent Frosted Glass',
    subtitle: 'Smoked translucent frost with iridescent prism edges',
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
  currentTrack?: Track;
  castStatus?: GoogleCastStatus;
  onTriggerGoogleCast?: () => void;
  onDisconnectGoogleCast?: () => void;
  onUpdateSettings: (patch: Partial<AudioSettings>) => void;
  onSelectOutput: (id: string) => void;
  onScanOutputs?: (requestBrowserPrompt?: boolean) => void;
  onRefreshSpotifyDevices?: () => Promise<void> | void;
  onRemoveCustomOutput?: (id: string) => void;
  onTestPocketbase: () => void;
  onGoogleSignIn?: () => void;
  onSignOut?: () => void;
  onOpenVisualizerLab?: () => void;
  canAccessDiagnostics?: boolean;
  onOpenDiagnostics?: () => void;
  isOwnerPublicPreview?: boolean;
  onToggleOwnerPublicPreview?: () => void;
  onOpenOtherStreamingServices?: () => void;
  onSelectTab?: (tab: NavTab) => void;
  onOpenShortcuts?: () => void;
  onOpenWalkthrough?: () => void;
  onShowToast?: (message: string) => void;
}

export const SettingsView = memo(function SettingsView({
  settings,
  outputDevices,
  activeOutputId,
  pocketbaseOnline,
  authUser = null,
  authError = null,
  isSigningIn = false,
  isScanningOutputs = false,
  currentTrack,
  castStatus,
  onTriggerGoogleCast,
  onDisconnectGoogleCast,
  onUpdateSettings,
  onSelectOutput,
  onScanOutputs,
  onRefreshSpotifyDevices,
  onRemoveCustomOutput,
  onTestPocketbase,
  onGoogleSignIn,
  onSignOut,
  onOpenVisualizerLab: _onOpenVisualizerLab,
  canAccessDiagnostics = false,
  onOpenDiagnostics,
  isOwnerPublicPreview = false,
  onToggleOwnerPublicPreview,
  onOpenOtherStreamingServices,
  onSelectTab,
  onOpenShortcuts,
  onOpenWalkthrough,
  onShowToast,
}: SettingsViewProps) {
  const [spotifyCastPromptDevice, setSpotifyCastPromptDevice] = useState<string | null>(null);
  const [copiedPresetId, setCopiedPresetId] = useState<string | null>(null);
  const isSpotifyTrack = currentTrack?.source === 'spotify';
  const isCastDisabled = Boolean(isSpotifyTrack && !castStatus?.isConnected);

  useEffect(() => {
    if (!isSpotifyTrack) {
      setSpotifyCastPromptDevice(null);
    }
  }, [isSpotifyTrack]);

  const debugLogs = useDebugLogs();
  const diagCounts = debugLogs.reduce(
    (acc, item) => {
      acc[item.severity] += 1;
      return acc;
    },
    { fatal: 0, error: 0, warn: 0, info: 0 }
  );

  const handleQuickExportDiagnostics = () => {
    const bundle = debugLogger.buildExportBundle(null);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `verlune-diagnostics-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-[1040px] px-4 sm:px-6 pt-5 sm:pt-6 pb-10 sm:pb-12 space-y-8">
      <div className="space-y-1.5">
        <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
          Audio, PocketBase &amp; Spatial Settings
        </h1>
        <p className="hidden sm:block text-sm text-[#9CA3AF]">
          Tune Web Audio DSP parameters, theme presets, PocketBase database URL, UPnP bridge endpoint, and output routing.
        </p>
      </div>

      {/* Mobile Sources & Network Shortcuts (frees up main bottom bar for listening tabs) */}
      {onSelectTab && (
        <section
          aria-label="Sources and network shortcuts"
          className="sm:hidden tvos-glass rounded-2xl p-4 space-y-3"
        >
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Sources &amp; Network Setup
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Connect Spotify, UPnP media servers, and self-hosted Audiobookshelf.
            </p>
          </div>
          <div className="space-y-2">
            {(
              [
                {
                  tab: 'streaming' as const,
                  title: 'Streaming Sources',
                  subtitle: 'Spotify SDK & lossless bridges',
                  icon: AudioWaveform,
                },
                {
                  tab: 'upnp' as const,
                  title: 'UPnP & Local Servers',
                  subtitle: 'DLNA media libraries & folders',
                  icon: Server,
                },
                {
                  tab: 'podcasts' as const,
                  title: 'Podcasts & Audiobooks',
                  subtitle: 'RSS feeds, LibriVox & Audiobookshelf',
                  icon: Podcast,
                },
              ]
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.tab}
                  type="button"
                  onClick={() => onSelectTab(item.tab)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3 text-left active:scale-[0.99] transition-transform"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="h-4 w-4 text-white/85 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-display text-sm font-semibold text-white truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-[#9CA3AF] truncate">{item.subtitle}</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-[#9CA3AF] shrink-0" />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Theme Switcher & Vinyl Deck */}
      <section className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Appearance &amp; Theme Switcher
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Keep the default Verlune Spatial theme or switch between 4 curated audio player presets.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
          {THEME_PRESETS.map((preset) => {
            const active = (settings.theme ?? 'default') === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdateSettings({ theme: preset.id })}
                className={`rounded-2xl border p-4 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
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

        {/* Shareable Deck & Theme Presets */}
        <div className="border-t border-white/10 pt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Shareable Deck &amp; Theme Presets
              </h3>
              <p className="text-xs text-[#9CA3AF]">
                Apply complete theme, turntable, and visualizer rigs or copy a link that recreates your setup.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const url = buildShareableCurrentSetupUrl(settings);
                    await navigator.clipboard.writeText(url);
                    setCopiedPresetId('__current__');
                    onShowToast?.('Copied shareable link for your current deck & theme rig');
                    window.setTimeout(() => setCopiedPresetId(null), 2200);
                  } catch {
                    onShowToast?.('Unable to copy preset link to clipboard');
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
              >
                {copiedPresetId === '__current__' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Share2 className="h-3.5 w-3.5" />
                )}
                <span>
                  {copiedPresetId === '__current__' ? 'Rig Link Copied' : 'Share Current Setup'}
                </span>
              </button>

              {onOpenWalkthrough && (
                <button
                  type="button"
                  onClick={onOpenWalkthrough}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/[0.12] transition-colors whitespace-nowrap shrink-0"
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span>Product Tour</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {CURATED_DECK_PRESETS.map((rig) => {
              const isMatch =
                (settings.theme ?? 'default') === rig.settings.theme &&
                (settings.deckModel ?? 'direct-drive') === rig.settings.deckModel &&
                (settings.deckFinish ?? 'black') === rig.settings.deckFinish &&
                (settings.visualizerMode ?? 'analog-vu') === rig.settings.visualizerMode;
              return (
                <article
                  key={rig.id}
                  aria-label={rig.name}
                  className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition-colors ${
                    isMatch
                      ? 'border-white/50 bg-white/[0.11]'
                      : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {rig.swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="h-3 w-3 rounded-full border border-white/25"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                        {rig.settings.deckModel === 'direct-drive' ? 'Deck 2' : 'Deck 1'} ·{' '}
                        {rig.settings.deckFinish === 'silver' ? 'Silver' : 'Dark Grey'}
                      </span>
                    </div>
                    <p className="font-display text-xs font-bold text-white">{rig.name}</p>
                    <p className="text-[11px] text-[#9CA3AF] leading-relaxed line-clamp-2">
                      {rig.subtitle}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSettings(rig.settings);
                        onShowToast?.(`Applied "${rig.name}" rig preset`);
                      }}
                      className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        isMatch
                          ? 'bg-white text-[#070709]'
                          : 'bg-white/[0.08] text-white hover:bg-white/15'
                      }`}
                    >
                      {isMatch ? 'Active Rig' : 'Apply Rig'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Copy share link for ${rig.name}`}
                      onClick={async () => {
                        try {
                          const shareUrl = buildShareablePresetUrl(rig);
                          await navigator.clipboard.writeText(shareUrl);
                          setCopiedPresetId(rig.id);
                          onShowToast?.(`Copied share link for "${rig.name}"`);
                          window.setTimeout(() => setCopiedPresetId(null), 2000);
                        } catch {
                          onShowToast?.('Unable to copy preset link');
                        }
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/[0.04] text-white/80 hover:bg-white/12 hover:text-white transition-colors shrink-0"
                    >
                      {copiedPresetId === rig.id ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* Dedicated Vinyl Deck Settings Section */}
        <div className="border-t border-white/10 pt-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Disc3 className="h-4 w-4 text-white" />
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Vinyl Deck
              </h3>
              <p className="text-xs text-[#9CA3AF]">
                Choose between Deck 1 and Deck 2, plinth finish, and tonearm animation behavior.
              </p>
            </div>
          </div>

          {/* Deck 1 & Deck 2 Selection Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4" role="radiogroup" aria-label="Vinyl deck model">
            {(
              [
                {
                  id: 'studio' as const,
                  name: 'Deck 1',
                  tag: 'Studio',
                  subtitle: 'Bead-blasted studio reference plinth with machined platter, straight chrome tonearm, and rotary pitch dial.',
                },
                {
                  id: 'direct-drive' as const,
                  name: 'Deck 2',
                  tag: 'Direct-Drive',
                  subtitle: '1:1 direct-drive strobe platter with S-shaped tonearm, target light, and pitch fader.',
                },
              ]
            ).map((deck) => {
              const active = (settings.deckModel ?? 'direct-drive') === deck.id;
              return (
                <button
                  key={deck.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onUpdateSettings({ deckModel: deck.id })}
                  className={`flex items-center gap-3.5 rounded-2xl border p-3.5 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                    active
                      ? 'border-white/50 bg-white/[0.12] shadow-lg'
                      : 'border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.07]'
                  }`}
                >
                  {/* Miniature Deck Preview */}
                  <div
                    className={`relative h-14 w-[72px] shrink-0 overflow-hidden rounded-lg border border-white/15 ${
                      (settings.deckFinish ?? 'black') === 'silver'
                        ? 'bg-[#666C76]'
                        : 'bg-[#16171A]'
                    }`}
                  >
                    {deck.id === 'direct-drive' ? (
                      <div className="relative h-full w-full">
                        <img
                          src={
                            (settings.deckFinish ?? 'black') === 'silver'
                              ? '/assets/deck2/plinth-base-silver.webp'
                              : '/assets/deck2/plinth-base.webp'
                          }
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 h-full w-full object-fill"
                        />
                        <img
                          src="/assets/deck2/strobe-ring.webp"
                          alt=""
                          aria-hidden="true"
                          className="absolute left-[40.35%] top-[49.9%] aspect-square w-[74.8%] -translate-x-1/2 -translate-y-1/2 object-contain"
                        />
                        <img
                          src="/assets/deck2/vinyl-disc.webp"
                          alt=""
                          aria-hidden="true"
                          className="absolute left-[40.35%] top-[49.9%] aspect-square w-[66.9%] -translate-x-1/2 -translate-y-1/2 object-contain"
                        />
                        <img
                          src="/assets/deck2/tonearm.webp"
                          alt=""
                          aria-hidden="true"
                          className="absolute left-[56.84%] top-[3.77%] h-[80%] w-[40.26%] object-fill"
                        />
                      </div>
                    ) : (
                      <div className="relative h-full w-full">
                        <img
                          src={
                            (settings.deckFinish ?? 'black') === 'silver'
                              ? '/assets/deck1/plinth-base-silver.webp'
                              : '/assets/deck1/plinth-base.webp'
                          }
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 h-full w-full object-fill"
                        />
                        <img
                          src="/assets/deck1/tonearm.webp"
                          alt=""
                          aria-hidden="true"
                          style={{
                            transformOrigin: '33.69% 20.68%',
                            transform: 'rotate(32deg)',
                          }}
                          className="absolute left-[80.52%] top-[4.95%] h-[74.53%] w-[13.45%] object-fill drop-shadow-[1px_2px_2px_rgba(0,0,0,0.65)]"
                        />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className="font-display text-sm font-semibold text-white">
                          {deck.name}
                        </p>
                        <span className="text-[11px] font-medium text-[#9CA3AF]">
                          {deck.tag}
                        </span>
                      </div>
                      <span
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                          active
                            ? 'border-white bg-white text-[#070709]'
                            : 'border-white/25 bg-transparent text-transparent'
                        }`}
                      >
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#9CA3AF] line-clamp-2">
                      {deck.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3.5">
              <div>
                <p className="text-sm font-medium text-white">Plinth Finish</p>
                <p className="text-xs text-[#9CA3AF]">
                  Bead-blasted dark grey anodized or silver metallic deck
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-full bg-white/[0.06] border border-white/15 p-1 shrink-0">
                {(
                  [
                    { id: 'black' as const, label: 'Dark Grey' },
                    { id: 'silver' as const, label: 'Silver' },
                  ]
                ).map((finish) => {
                  const active = (settings.deckFinish ?? 'black') === finish.id;
                  return (
                    <button
                      key={finish.id}
                      type="button"
                      onClick={() => onUpdateSettings({ deckFinish: finish.id })}
                      className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-white text-[#070709]'
                          : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {finish.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3.5">
              <div>
                <p className="text-sm font-medium text-white">Tonearm Movement</p>
                <p className="text-xs text-[#9CA3AF]">
                  Track vinyl grooves and sweep smoothly between tracks
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Toggle tonearm movement"
                aria-checked={settings.tonearmMovementEnabled ?? true}
                onClick={() =>
                  onUpdateSettings({
                    tonearmMovementEnabled: !(settings.tonearmMovementEnabled ?? true),
                  })
                }
                className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                  (settings.tonearmMovementEnabled ?? true) ? 'bg-white' : 'bg-white/15'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full transition-transform ${
                    (settings.tonearmMovementEnabled ?? true)
                      ? 'translate-x-6 bg-[#070709]'
                      : 'translate-x-1 bg-white'
                  }`}
                />
              </button>
            </div>
          </div>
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

            <div className="space-y-2 border-t border-white/10 pt-4">
              <div>
                <p className="text-sm font-medium text-white">
                  Prevent Screen Idle (Mobile &amp; Tablet)
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  Keeps phone and tablet screens awake while Verlune is visible; automatically releases when you switch apps or lock the device
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'always', label: 'Always When Open' },
                    { id: 'playing', label: 'While Playing' },
                    { id: 'off', label: 'Off' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => onUpdateSettings({ keepScreenAwake: option.id })}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      (settings.keepScreenAwake ?? 'always') === option.id
                        ? 'bg-white text-[#070709]'
                        : 'bg-white/[0.06] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {option.label}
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

          return (
            <section className="tvos-glass rounded-3xl p-6 space-y-6 md:col-span-2">
              <div className="flex items-center gap-3">
                <Volume2 className="h-5 w-5 text-white" />
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    Visualiser Preferences
                  </h2>
                  <p className="text-xs text-[#9CA3AF]">
                    Choose where the visualiser renders, its colour mapping, and responsiveness. Switch effects live on Listen Now.
                  </p>
                </div>
              </div>

              {/* Display Surface / Dimensions & Color Mapping */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-8 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-white">
                      Display Surface &amp; Dimensions
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        {
                          id: 'strip-compact' as const,
                          label: 'Compact Strip (80 px · Mobile)',
                          icon: Minimize2,
                        },
                        {
                          id: 'strip-standard' as const,
                          label: 'Standard Strip (VU-Matched ~178 px)',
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
                            onUpdateSettings(
                              surface.id === 'deck-frame' &&
                                (activeModeId === 'analog-vu' || activeModeId === 'linear-vu-optical')
                                ? { visualizerSurface: surface.id, visualizerMode: 'ferrofluid' }
                                : surface.id !== 'strip-compact' &&
                                    activeModeId === 'linear-vu-optical'
                                  ? { visualizerSurface: surface.id, visualizerMode: 'analog-vu' }
                                  : { visualizerSurface: surface.id }
                            )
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

        {/* Equaliser & Tone Controls */}
        <EqualizerPanel />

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

          {canAccessDiagnostics && (
            <div className="pt-3 border-t border-white/10 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold text-white">
                      Owner Workspace
                    </p>
                    <span className="rounded-full border border-white/15 bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#D1D5DB]">
                      Private
                    </span>
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Other Streaming Services setup (TIDAL, Apple Music, Qobuz, Deezer, Amazon Music) is visible only inside your account.
                  </p>
                </div>

                {onOpenOtherStreamingServices && (
                  <button
                    type="button"
                    onClick={onOpenOtherStreamingServices}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Other Streaming Services</span>
                  </button>
                )}
              </div>

              {onToggleOwnerPublicPreview && (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Eye className="mt-0.5 h-4 w-4 shrink-0 text-[#D1D5DB]" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white">
                        Preview as Public User
                      </p>
                      <p className="text-[11px] text-[#9CA3AF]">
                        {isOwnerPublicPreview
                          ? 'Hiding owner-only streaming setup so you see the public Sources view.'
                          : 'Temporarily hide owner-only streaming setup without signing out.'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOwnerPublicPreview}
                    aria-label="Preview as Public User"
                    onClick={onToggleOwnerPublicPreview}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                      isOwnerPublicPreview
                        ? 'border-white bg-white'
                        : 'border-white/20 bg-white/10'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full transition-transform ${
                        isOwnerPublicPreview
                          ? 'translate-x-[23px] bg-[#070709]'
                          : 'translate-x-[3px] bg-white'
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>
          )}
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
                  disabled={isCastDisabled}
                  aria-disabled={isCastDisabled}
                  onClick={
                    castStatus?.isConnected && onDisconnectGoogleCast
                      ? onDisconnectGoogleCast
                      : isCastDisabled
                        ? undefined
                        : onTriggerGoogleCast
                  }
                  aria-pressed={Boolean(castStatus?.isConnected)}
                  title={
                    isCastDisabled
                      ? 'Spotify DRM tracks use Spotify Connect or Chrome Cast Tab'
                      : undefined
                  }
                  className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    castStatus?.isConnected
                      ? 'bg-white border-white text-[#070709] shadow-[0_6px_18px_rgba(255,255,255,0.28)]'
                      : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                  }`}
                >
                  <Cast className="h-3.5 w-3.5" />
                  <span>
                    {castStatus?.isConnected
                      ? `Casting: ${castStatus.deviceName || 'Google Cast'} (Tap to Stop)`
                      : isCastDisabled
                        ? 'Google Cast Unavailable (Spotify DRM)'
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

          {isSpotifyTrack && spotifyCastPromptDevice && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/[0.12] p-4"
            >
              <div className="flex items-start gap-3 min-w-0">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" />
                <div className="space-y-1 text-xs text-white/80">
                  <p className="font-display text-sm font-semibold text-white">
                    Use Spotify Connect / Cast Tab for {spotifyCastPromptDevice}
                  </p>
                  <p>
                    Spotify uses Widevine DRM and cannot cast directly to Chromecast receivers. Select a{' '}
                    <strong className="text-white">Spotify Connect</strong> speaker below, or use Chrome&apos;s{' '}
                    <span className="font-mono-tabular text-white">⋮ → Cast, save, and share → Cast… → Sources → Cast tab</span>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSpotifyCastPromptDevice(null)}
                aria-label="Dismiss Cast guidance"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/75 hover:bg-white/20 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
            {outputDevices.map((device) => {
              const selected = device.id === activeOutputId;
              const isCastReceiver =
                device.id === 'google-cast-active-session' ||
                device.id.startsWith('lan-cast-') ||
                device.category === 'chromecast' ||
                device.protocol === 'Chromecast Built-in';
              const handleSelect = () => {
                if (
                  isSpotifyTrack &&
                  isCastReceiver &&
                  !(device.id === 'google-cast-active-session' && castStatus?.isConnected)
                ) {
                  setSpotifyCastPromptDevice(device.name);
                  void onRefreshSpotifyDevices?.();
                  return;
                }
                onSelectOutput(device.id);
              };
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
                    onClick={handleSelect}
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
                      <p className="mt-0.5 font-mono-tabular text-[11px] text-[#9CA3AF] truncate">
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
                        className="verlune-dock-plain-icon flex h-7 w-7 items-center justify-center rounded-full text-[#9CA3AF] hover:text-rose-300 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSelect}
                      className="font-mono-tabular text-xs text-white/85"
                    >
                      {selected
                        ? 'Active'
                        : isSpotifyTrack && isCastReceiver
                          ? 'Connect / Tab'
                          : 'Select'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden sm:flex border-t border-white/10 pt-4 flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#9CA3AF]">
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
                M
              </kbd>{' '}
              Mute
            </span>
            <span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-white">
                Q
              </kbd>{' '}
              Toggle Queue
            </span>
            {canAccessDiagnostics && (
              <span>
                <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-white">
                  ⌘⇧D
                </kbd>{' '}
                Diagnostics
              </span>
            )}
            {onOpenShortcuts && (
              <button
                type="button"
                onClick={onOpenShortcuts}
                className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-white/85 hover:bg-white/15 hover:text-white transition-colors"
              >
                <kbd className="rounded bg-white/10 px-1 py-0.5 font-mono-tabular text-[10px] text-white">
                  ?
                </kbd>
                <span>All Shortcuts</span>
              </button>
            )}
          </div>
        </section>

        {/* Troubleshooting & Crash Diagnostics (Owner-Only: rolan.bacalla@gmail.com) */}
        {canAccessDiagnostics && (
          <section className="tvos-glass rounded-3xl p-4 sm:p-6 space-y-4 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <Activity className="h-5 w-5 mt-0.5 sm:mt-0 text-white shrink-0" />
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold text-white">
                    Troubleshooting &amp; Crash Recorder
                  </h2>
                  <p className="text-xs text-[#9CA3AF]">
                    Automatically captures React crashes, audio relay fallbacks, failed API requests, console warnings, and feature lifecycle events locally for debugging.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto sm:shrink-0">
                <button
                  type="button"
                  onClick={handleQuickExportDiagnostics}
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-white/20 bg-white/[0.08] px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap max-w-full"
                >
                  <span>Export JSON</span>
                </button>
                {onOpenDiagnostics && (
                  <button
                    type="button"
                    onClick={onOpenDiagnostics}
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap max-w-full"
                  >
                    <span>Open Diagnostics Console</span>
                  </button>
                )}
              </div>
            </div>

            <div className="border-t border-white/10 pt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#9CA3AF] font-mono-tabular">
              <span>
                {diagCounts.fatal} crashes · {diagCounts.error} errors · {diagCounts.warn} warnings · {diagCounts.info} implementations
              </span>
              <span>
                {debugLogs.length > 0
                  ? `Latest event: ${new Date(debugLogs[0].lastSeenAt).toLocaleTimeString([], { hour12: false })}`
                  : 'No events recorded yet'}
              </span>
            </div>
          </section>
        )}

        {/* Legal, Brand Assets & Compliance */}
        <footer className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 px-2 pt-2 pb-4 text-xs text-[#9CA3AF]">
          <span>Verlune Spatial Web Media Player</span>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href="/verlune-wordmark.svg"
              download="verlune-wordmark.svg"
              className="hover:text-white underline-offset-4 hover:underline transition-colors"
            >
              Wordmark SVG (White)
            </a>
            <a
              href="/verlune-wordmark-dark.svg"
              download="verlune-wordmark-dark.svg"
              className="hover:text-white underline-offset-4 hover:underline transition-colors"
            >
              Wordmark SVG (Dark)
            </a>
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                window.history.pushState(null, '', '/privacy');
                window.dispatchEvent(new Event('verlune:navigate'));
              }}
              className="hover:text-white underline-offset-4 hover:underline transition-colors"
            >
              Privacy Policy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                window.history.pushState(null, '', '/terms');
                window.dispatchEvent(new Event('verlune:navigate'));
              }}
              className="hover:text-white underline-offset-4 hover:underline transition-colors"
            >
              Terms of Service
            </a>
          </div>
        </footer>
      </div>
    </div>
  );
});
