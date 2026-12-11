import { memo, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Cast,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderOpen,
  Library,
  LogIn,
  LogOut,
  Plus,
  Puzzle,
  Radio,
  RotateCcw,
  Server,
  Settings2,
  X,
} from 'lucide-react';
import type { SpotifyAdapterStatus } from '../audio/SpotifyAdapter';
import { liveAudioBridge } from '../services/liveAudioBridge';
import type { SpotifyConfigInfo } from '../services/spotifyService';
import {
  clearServiceSetup,
  loadSavedServiceSetups,
  OTHER_STREAMING_SERVICES,
  saveServiceSetup,
  type OtherStreamingServiceId,
  type SavedServiceSetup,
  type StreamingBridgeMethodId,
} from '../services/streamingSetupCatalog';
import type {
  SpotifyUserProfile,
  StreamingProviderId,
  StreamingProviderState,
  StreamingQualityTier,
} from '../types/media';
import { StreamingBrandLogo } from './StreamingBrandLogo';

interface StreamingViewProps {
  providers: StreamingProviderState[];
  spotifyUser: SpotifyUserProfile | null;
  spotifyConfig: SpotifyConfigInfo | null;
  spotifySdkStatus: SpotifyAdapterStatus;
  isSpotifyLoggingIn: boolean;
  isSpotifyRestoring?: boolean;
  spotifyAuthError: string | null;
  onSpotifyLogin: (clientId?: string) => Promise<void>;
  onSpotifyLogout: () => Promise<void>;
  onBrowseSpotifyLibrary: () => void;
  onOpenLiveRadio?: () => void;
  onOpenLocalLibrary?: () => void;
  onTriggerFilePicker?: () => void;
  onOpenUpnpSetup?: () => void;
  onOpenBridgeInstall?: () => void;
  onOpenOutputSettings?: () => void;
  onShowToast?: (message: string) => void;
  onUpdateProvider: (
    id: StreamingProviderId,
    patch: Partial<StreamingProviderState>
  ) => void;
  onChangeProviderQuality: (
    id: StreamingProviderId,
    tier: StreamingQualityTier
  ) => void;
  showOtherStreamingServices?: boolean;
}

export const StreamingView = memo(function StreamingView({
  providers,
  spotifyUser,
  spotifyConfig,
  spotifySdkStatus,
  isSpotifyLoggingIn,
  isSpotifyRestoring = false,
  spotifyAuthError,
  onSpotifyLogin,
  onSpotifyLogout,
  onBrowseSpotifyLibrary,
  onOpenLiveRadio,
  onOpenLocalLibrary,
  onTriggerFilePicker,
  onOpenUpnpSetup,
  onOpenBridgeInstall,
  onOpenOutputSettings,
  onShowToast,
  onUpdateProvider,
  onChangeProviderQuality,
  showOtherStreamingServices = false,
}: StreamingViewProps) {
  const [modalProvider, setModalProvider] = useState<StreamingProviderState | null>(null);
  const [clientIdDraft, setClientIdDraft] = useState('');
  const [copiedUri, setCopiedUri] = useState(false);

  // Other Streaming Services Guided Setup state
  const [savedSetups, setSavedSetups] = useState<
    Partial<Record<OtherStreamingServiceId, SavedServiceSetup>>
  >(() => loadSavedServiceSetups());
  const [setupServiceId, setSetupServiceId] = useState<OtherStreamingServiceId | null>(null);
  const [selectedMethodId, setSelectedMethodId] = useState<StreamingBridgeMethodId>('audio-bridge');
  const [copiedOtherUri, setCopiedOtherUri] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState(() => ({
    extensionInstalled: liveAudioBridge.isExtensionInstalled(),
    captureActive: liveAudioBridge.isBridgeCaptureActive(),
    desktopWrapper: liveAudioBridge.isDesktopWrapper(),
  }));

  useEffect(() => {
    const unsub = liveAudioBridge.subscribe(setBridgeStatus);
    liveAudioBridge.ping();
    return unsub;
  }, []);

  useEffect(() => {
    if (!showOtherStreamingServices) {
      setSetupServiceId(null);
    }
  }, [showOtherStreamingServices]);

  useEffect(() => {
    if (!modalProvider && !setupServiceId) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalProvider(null);
        setSetupServiceId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modalProvider, setupServiceId]);

  const redirectUri =
    spotifyConfig?.redirectUri || `${window.location.origin}/`;

  const openModal = (provider: StreamingProviderState) => {
    setModalProvider(provider);
    setClientIdDraft(provider.clientId ?? '');
  };

  const openOtherServiceSetup = (serviceId: OtherStreamingServiceId) => {
    const spec =
      OTHER_STREAMING_SERVICES.find((s) => s.id === serviceId) ?? OTHER_STREAMING_SERVICES[0];
    const saved = savedSetups[spec.id];
    const defaultMethod = saved?.method ?? spec.recommendedMethod;
    setSetupServiceId(spec.id);
    setSelectedMethodId(defaultMethod);
    setCopiedOtherUri(false);
  };

  const handleSelectSetupServiceTab = (serviceId: OtherStreamingServiceId) => {
    const spec = OTHER_STREAMING_SERVICES.find((s) => s.id === serviceId);
    if (!spec) return;
    setSetupServiceId(spec.id);
    setSelectedMethodId(savedSetups[spec.id]?.method ?? spec.recommendedMethod);
    setCopiedOtherUri(false);
  };

  const handleCopyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyCustomUri = async (uri: string) => {
    try {
      await navigator.clipboard.writeText(uri);
      setCopiedOtherUri(true);
      onShowToast?.('Redirect URI copied to clipboard');
      window.setTimeout(() => setCopiedOtherUri(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const activeProviders = providers.filter((provider) => provider.id === 'spotify');
  const activeSetupSpec = setupServiceId
    ? OTHER_STREAMING_SERVICES.find((s) => s.id === setupServiceId) ?? null
    : null;
  const activeMethodSpec = activeSetupSpec
    ? activeSetupSpec.methods.find((m) => m.id === selectedMethodId) ?? activeSetupSpec.methods[0]
    : null;
  const configuredCount = Object.keys(savedSetups).length;

  return (
    <div className="mx-auto max-w-[1320px] px-4 sm:px-6 pt-5 sm:pt-6 pb-10 sm:pb-12 space-y-9">
      <div className="space-y-1.5">
        <h1 className="font-display text-xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
          Sources &amp; Integrations
        </h1>
        <p className="hidden sm:block text-sm text-[#9CA3AF]">
          Start listening immediately with built-in 1-click sources, or connect optional companion bridges for network libraries and external players.
        </p>
      </div>

      {/* Tier 1: Native 1-Click Sources */}
      <section aria-label="Native 1-Click Sources" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-400">
              Native · 1-Click Ready
            </p>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-white mt-0.5">
              Built-in Audio Sources
            </h2>
          </div>
          <span className="text-xs text-[#9CA3AF]">
            Works directly in your browser — no extra apps required
          </span>
        </div>

        {/* Native 1-Click Quick-Launch Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4">
          <button
            type="button"
            onClick={onOpenLiveRadio}
            className="tvos-glass group rounded-2xl p-4 sm:p-5 text-left flex flex-col justify-between gap-3 hover:border-white/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-400/25 text-emerald-300">
                <Radio className="h-5 w-5" />
              </div>
              <ChevronRight className="h-4 w-4 text-[#9CA3AF] group-hover:text-white group-hover:translate-x-0.5 transition-all" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Live Radio</h3>
              <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                Thousands of global &amp; local broadcasters with live track art and lyrics.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenLocalLibrary ?? onTriggerFilePicker}
            className="tvos-glass group rounded-2xl p-4 sm:p-5 text-left flex flex-col justify-between gap-3 hover:border-white/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-400/25 text-sky-300">
                <FolderOpen className="h-5 w-5" />
              </div>
              <ChevronRight className="h-4 w-4 text-[#9CA3AF] group-hover:text-white group-hover:translate-x-0.5 transition-all" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Local Hi-Res Files</h3>
              <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                Drop FLAC, WAV, ALAC, AIFF, DSD, or MP3 folders directly into the player.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenOutputSettings}
            className="tvos-glass group rounded-2xl p-4 sm:p-5 text-left flex flex-col justify-between gap-3 hover:border-white/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-300">
                <Cast className="h-5 w-5" />
              </div>
              <ChevronRight className="h-4 w-4 text-[#9CA3AF] group-hover:text-white group-hover:translate-x-0.5 transition-all" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Cast, AirPlay &amp; DACs</h3>
              <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                Route bit-perfect audio to USB DACs, Google Cast speakers, and AirPlay.
              </p>
            </div>
          </button>
        </div>

        {/* Native Spotify Integration Card */}
        <div className="grid grid-cols-1 max-w-2xl gap-4 sm:gap-6 items-start">
          {activeProviders.map((provider) => {
            return (
              <section
                key={provider.id}
                className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col gap-4 sm:gap-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/15 shadow-inner"
                      style={{ backgroundColor: `${provider.accentColor}22` }}
                    >
                      <StreamingBrandLogo brand={provider.id} size="lg" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-xl font-bold text-white">
                          {provider.name}
                        </h3>
                        <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-400">
                          Native SDK
                        </span>
                      </div>
                      <p className="text-xs text-[#9CA3AF]">
                        {provider.sdkLabel}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {provider.id === 'spotify' && (
                      <button
                        type="button"
                        onClick={onBrowseSpotifyLibrary}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-3.5 py-1.5 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] transition-colors whitespace-nowrap"
                      >
                        <Library className="h-3.5 w-3.5" />
                        <span>{spotifyUser ? 'Browse Library' : isSpotifyRestoring ? 'Restoring...' : 'Sign In'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openModal(provider)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                      <span>
                        {provider.status === 'disconnected' ? 'Connect' : 'Configure'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs border-y border-white/10 py-2.5">
                  <span className="text-[#9CA3AF]">Session Mode</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-white">
                    {provider.id === 'spotify' ? (
                      spotifyUser ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#1DB954]" />
                          <span>
                            {spotifyUser.displayName} (
                            {spotifyUser.product === 'premium' || spotifySdkStatus.sdkReady
                              ? 'Premium'
                              : spotifyUser.product === 'free'
                                ? 'Free'
                                : 'Connected'}
                            ){spotifySdkStatus.sdkReady ? ' · Web SDK Ready' : ''}
                          </span>
                        </>
                      ) : isSpotifyRestoring ? (
                        <span className="text-[#9CA3AF]">Restoring saved session…</span>
                      ) : (
                        <span>Not Signed In</span>
                      )
                    ) : (
                      <>
                        {provider.status !== 'disconnected' && (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        )}
                        {provider.accountLabel}
                      </>
                    )}
                  </span>
                </div>

                {/* Per-Provider Streaming Quality Selector */}
                {provider.availableQualities.length > 1 && (
                  <div className="space-y-2">
                    <span className="text-xs font-medium text-[#9CA3AF]">
                      Streaming Quality
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {provider.availableQualities.map((q) => {
                        const active = provider.selectedQuality === q.id;
                        return (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => onChangeProviderQuality(provider.id, q.id)}
                            className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors border ${
                              active
                                ? 'bg-white text-[#070709] border-white'
                                : 'bg-white/[0.05] text-[#9CA3AF] border-white/10 hover:text-white'
                            }`}
                          >
                            {q.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </section>

      {/* Tier 2: External Setup & Companion Bridges */}
      <section aria-label="External Setup and Companion Integrations" className="space-y-4 pt-2 border-t border-white/10">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#9CA3AF]">
              External Setup · Companion Tools
            </p>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-white mt-0.5">
              Network &amp; Companion Bridges
            </h2>
          </div>
          <span className="text-xs text-[#9CA3AF]">
            Optional add-ons for NAS drives, browser tab capture, and third-party services
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 items-start">
          {/* UPnP / DLNA Bridge Card */}
          <div className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/[0.07] border border-white/15 text-white">
                  <Server className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#9CA3AF]">
                    Local Companion Bridge
                  </p>
                  <h3 className="font-display text-lg font-bold text-white">
                    UPnP / DLNA Media Servers
                  </h3>
                </div>
              </div>
              {onOpenUpnpSetup && (
                <button
                  type="button"
                  onClick={onOpenUpnpSetup}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Configure</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Connect a local Node.js UPnP bridge to browse Synology, MinimServer, Plex DLNA, or local network drives over WebSockets.
            </p>
          </div>

          {/* Chrome Audio Bridge Extension Card */}
          <div className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/[0.07] border border-white/15 text-white">
                  <Puzzle className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#9CA3AF]">
                    Companion Chrome Extension
                  </p>
                  <h3 className="font-display text-lg font-bold text-white">
                    Verlune Audio Bridge
                  </h3>
                </div>
              </div>
              {onOpenBridgeInstall && (
                <button
                  type="button"
                  onClick={onOpenBridgeInstall}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{bridgeStatus.extensionInstalled ? 'Manage' : 'Install'}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              {bridgeStatus.captureActive
                ? 'Active — currently capturing live browser tab audio into Verlune’s DSP and visualizers.'
                : bridgeStatus.extensionInstalled
                  ? 'Installed — press Alt+Shift+V on any music tab to route live audio into Verlune.'
                  : 'Optional Chrome extension for visualizing and routing audio from external web players into Verlune.'}
            </p>
          </div>

          {/* Other Streaming Services Guided Setup Card (Owner-Only) */}
          {showOtherStreamingServices && (
            <section
              aria-label="Other Streaming Services Setup"
              className="tvos-glass rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 md:col-span-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-xl font-bold text-white">
                      Other Streaming Services
                    </h3>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#9CA3AF]">
                      External Setup · Owner Only
                    </span>
                  </div>
                  <p className="text-xs text-[#9CA3AF]">
                    TIDAL · Apple Music · Qobuz · Deezer · Amazon Music
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openOtherServiceSetup('tidal')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Set Up Service</span>
                </button>
              </div>

              <div className="flex items-center justify-between text-xs border-y border-white/10 py-2.5">
                <span className="text-[#9CA3AF]">Configured Bridges</span>
                <span className="font-mono-tabular font-medium text-white">
                  {configuredCount > 0
                    ? `${configuredCount} of ${OTHER_STREAMING_SERVICES.length} configured`
                    : bridgeStatus.extensionInstalled
                      ? 'Audio Bridge Extension Ready'
                      : 'Choose a service below'}
                </span>
              </div>

              <div className="divide-y divide-white/10 -my-2">
                {OTHER_STREAMING_SERVICES.map((service) => {
                  const saved = savedSetups[service.id];
                  const savedMethod = saved
                    ? service.methods.find((m) => m.id === saved.method)
                    : null;

                  return (
                    <button
                      key={service.id}
                      type="button"
                      onClick={() => openOtherServiceSetup(service.id)}
                      className="group w-full flex items-center justify-between gap-3 py-3 text-left transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-xl"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10"
                          style={{ backgroundColor: `${service.accentColor}1a` }}
                        >
                          <StreamingBrandLogo brand={service.brand} size="md" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">
                            {service.name}
                          </p>
                          <p className="text-xs text-[#9CA3AF] truncate">
                            {savedMethod
                              ? savedMethod.label
                              : `${service.maxQuality} · ${service.apiAccessLabel}`}
                          </p>
                        </div>
                      </div>

                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#D1D5DB] group-hover:text-white whitespace-nowrap shrink-0">
                        {saved ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Configured</span>
                          </>
                        ) : (
                          <>
                            <span>Set Up</span>
                            <ChevronRight className="h-3.5 w-3.5 text-[#9CA3AF] group-hover:translate-x-0.5 transition-transform" />
                          </>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </section>

      {/* Streaming SDK Connection Dialogue Pop-Out (Spotify) — Portaled above BottomControlDock */}
      {modalProvider &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="streaming-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setModalProvider(null);
            }}
            className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain touch-pan-y bg-[#070709]/92 backdrop-blur-2xl"
          >
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setModalProvider(null);
              }}
              className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-start sm:justify-center px-5 sm:px-8 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]"
            >
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                      style={{ backgroundColor: `${modalProvider.accentColor}22` }}
                    >
                      <StreamingBrandLogo brand={modalProvider.id} size="md" />
                    </div>
                    <div>
                      <h2
                        id="streaming-modal-title"
                        className="font-display text-xl font-bold text-white"
                      >
                        {modalProvider.name} Integration
                      </h2>
                      <p className="mt-0.5 text-xs text-[#9CA3AF]">
                        {modalProvider.sdkLabel}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalProvider(null)}
                    aria-label="Close modal"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {modalProvider.id === 'spotify' ? (
                  <div className="space-y-4">
                    {spotifyUser ? (
                      <div className="border-y border-[#1DB954]/30 py-4 space-y-2">
                        <p className="text-sm font-semibold text-white">
                          Signed in as {spotifyUser.displayName}
                        </p>
                        <p className="text-xs text-[#9CA3AF]">
                          Account tier:{' '}
                          {spotifyUser.product === 'premium' || spotifySdkStatus.sdkReady
                            ? 'Premium'
                            : spotifyUser.product === 'free'
                              ? 'Free'
                              : 'Connected'}{' '}
                          ·{' '}
                          {spotifySdkStatus.sdkReady
                            ? 'Web Playback SDK active in browser'
                            : 'Spotify Connect ready'}
                        </p>
                      </div>
                    ) : (
                      <>
                        {!spotifyConfig?.hasEnvClientId && (
                          <div className="space-y-1.5">
                            <label className="block text-xs font-medium text-[#9CA3AF]">
                              Spotify Client ID
                            </label>
                            <input
                              type="text"
                              value={clientIdDraft}
                              onChange={(e) => setClientIdDraft(e.target.value)}
                              placeholder="Paste your 32-character Spotify Client ID"
                              className="w-full rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 font-mono-tabular text-xs sm:text-sm text-white placeholder-[#9CA3AF] focus:border-[#1DB954]/60 focus:outline-none"
                            />
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <span className="block text-xs font-medium text-[#9CA3AF]">
                            Redirect URI for Spotify Developer Dashboard
                          </span>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 truncate rounded-xl bg-black/45 border border-white/15 px-3 py-2 font-mono-tabular text-[11px] text-emerald-300">
                              {redirectUri}
                            </code>
                            <button
                              type="button"
                              onClick={() => void handleCopyRedirectUri()}
                              className="inline-flex items-center gap-1 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs text-white hover:bg-white/20 shrink-0"
                            >
                              {copiedUri ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                              <span>{copiedUri ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>
                      </>
                    )}

                    {spotifyAuthError && (
                      <div className="flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2.5 text-xs text-rose-100">
                        <AlertCircle className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
                        <span>{spotifyAuthError}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
                      {spotifyUser ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              void onSpotifyLogout();
                              setModalProvider(null);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            <span>Sign out</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setModalProvider(null);
                              onBrowseSpotifyLibrary();
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-5 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760]"
                          >
                            <Library className="h-3.5 w-3.5" />
                            <span>Browse Spotify Library</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setModalProvider(null)}
                            className="rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isSpotifyLoggingIn}
                            onClick={() => {
                              onUpdateProvider('spotify', {
                                clientId: clientIdDraft.trim() || undefined,
                              });
                              void onSpotifyLogin(clientIdDraft.trim() || undefined).then(() => {
                                setModalProvider(null);
                              });
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-5 py-2 text-xs font-semibold text-[#04140A] hover:bg-[#1ed760] disabled:opacity-60"
                          >
                            <LogIn className="h-3.5 w-3.5" />
                            <span>
                              {isSpotifyLoggingIn ? 'Signing in...' : 'Sign in with Spotify'}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Guided Multi-Service Setup Dialogue Pop-Out (TIDAL, Apple Music, Qobuz, Deezer, Amazon Music)
          Portaled to document.body above BottomControlDock; full-window scrollable with no nested card box */}
      {showOtherStreamingServices &&
        activeSetupSpec &&
        activeMethodSpec &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="other-streaming-setup-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSetupServiceId(null);
            }}
            className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain touch-pan-y bg-[#070709]/92 backdrop-blur-2xl"
          >
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setSetupServiceId(null);
              }}
              className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-start sm:justify-center px-5 sm:px-8 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]"
            >
              <div className="space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/15"
                  style={{ backgroundColor: `${activeSetupSpec.accentColor}22` }}
                >
                  <StreamingBrandLogo brand={activeSetupSpec.brand} size="md" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="other-streaming-setup-title"
                    className="font-display text-xl font-bold text-white truncate"
                  >
                    Set Up {activeSetupSpec.name}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#9CA3AF] truncate">
                    {activeSetupSpec.maxQuality} · {activeSetupSpec.apiAccessLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSetupServiceId(null)}
                aria-label="Close setup modal"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Interactive Service Switcher Tabs */}
            <div
              role="tablist"
              aria-label="Select streaming service"
              className="flex items-center gap-1.5 overflow-x-auto pb-1"
            >
              {OTHER_STREAMING_SERVICES.map((service) => {
                const isSelected = service.id === activeSetupSpec.id;
                const isConfigured = Boolean(savedSetups[service.id]);
                return (
                  <button
                    key={service.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => handleSelectSetupServiceTab(service.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                      isSelected
                        ? 'bg-white text-[#070709] border-white'
                        : 'bg-white/[0.05] text-[#D1D5DB] border-white/10 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span>{service.name}</span>
                    {isConfigured && (
                      <Check
                        className={`h-3 w-3 ${isSelected ? 'text-[#04140A]' : 'text-emerald-400'}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Researched Platform Reality Note */}
            <p className="text-xs sm:text-sm leading-relaxed text-[#D1D5DB]">
              {activeSetupSpec.apiSummary}
            </p>

            {/* Playback Method Selector */}
            <div className="space-y-2.5">
              <span className="block text-xs font-medium text-[#9CA3AF]">
                Choose Connection Method
              </span>
              <div className="flex flex-wrap gap-2">
                {activeSetupSpec.methods.map((method) => {
                  const active = method.id === activeMethodSpec.id;
                  return (
                    <button
                      key={method.id}
                      type="button"
                      onClick={() => setSelectedMethodId(method.id)}
                      className={`rounded-xl px-3.5 py-2 text-left text-xs font-medium transition-colors border whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                        active
                          ? 'bg-white text-[#070709] border-white'
                          : 'bg-white/[0.05] text-[#D1D5DB] border-white/10 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {method.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Method Details & Steps */}
            <div className="border-y border-white/10 py-4 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">
                  {activeMethodSpec.label}
                </h3>
                <span className="font-mono-tabular text-xs text-[#9CA3AF]">
                  {activeMethodSpec.fidelityNote}
                </span>
              </div>
              <p className="text-xs text-[#9CA3AF]">
                {activeMethodSpec.summary}
              </p>

              {/* Live Bridge Detection Row when Audio Bridge is selected */}
              {activeMethodSpec.id === 'audio-bridge' && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs py-2 border-y border-white/10">
                  <span className="text-[#9CA3AF]">Verlune Audio Bridge Status</span>
                  <span className="font-medium text-white">
                    {bridgeStatus.captureActive
                      ? 'Active · Receiving live tab audio'
                      : bridgeStatus.extensionInstalled
                        ? 'Extension Installed · Ready for Alt+Shift+V'
                        : 'Extension not detected yet'}
                  </span>
                </div>
              )}

              {/* Copyable Callback URI & Server Env Checklist for Official Web SDKs */}
              {activeMethodSpec.id === 'web-sdk' && activeSetupSpec.redirectPath && (
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#9CA3AF]">
                    OAuth Redirect URI
                  </span>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-xl bg-black/45 border border-white/15 px-3 py-2 font-mono-tabular text-[11px] text-emerald-300">
                      {`${window.location.origin}${activeSetupSpec.redirectPath}`}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyCustomUri(
                          `${window.location.origin}${activeSetupSpec.redirectPath}`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-xs text-white hover:bg-white/20 shrink-0 whitespace-nowrap"
                    >
                      {copiedOtherUri ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedOtherUri ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              )}

              {activeMethodSpec.id === 'web-sdk' && activeSetupSpec.envVars && (
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#9CA3AF]">
                    Required Server Environment Variables (.env)
                  </span>
                  <div className="rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 font-mono-tabular text-[11px] text-[#E5E7EB] space-y-1">
                    {activeSetupSpec.envVars.map((envName) => (
                      <div key={envName}>{envName}=</div>
                    ))}
                  </div>
                </div>
              )}

              {/* Numbered Editorial Setup Checklist */}
              <ol className="space-y-2 text-xs text-[#E5E7EB]">
                {activeMethodSpec.steps.map((step, index) => (
                  <li key={step} className="flex items-start gap-2.5">
                    <span className="font-mono-tabular text-[#9CA3AF] shrink-0">
                      0{index + 1}.
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>

              {/* Direct Working Action Row */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {activeMethodSpec.actionKind === 'upnp' && onOpenUpnpSetup && (
                  <button
                    type="button"
                    onClick={() => {
                      setSetupServiceId(null);
                      onOpenUpnpSetup();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                  >
                    <span>{activeMethodSpec.actionLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )}

                {activeMethodSpec.actionKind === 'install' && onOpenBridgeInstall && (
                  <button
                    type="button"
                    onClick={() => {
                      setSetupServiceId(null);
                      onOpenBridgeInstall();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                  >
                    <span>{activeMethodSpec.actionLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )}

                {activeMethodSpec.actionKind === 'settings' && onOpenOutputSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      setSetupServiceId(null);
                      onOpenOutputSettings();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                  >
                    <span>{activeMethodSpec.actionLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )}

                {activeMethodSpec.actionKind === 'developer-portal' &&
                  activeSetupSpec.developerPortalUrl && (
                    <a
                      href={activeSetupSpec.developerPortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap"
                    >
                      <span>{activeMethodSpec.actionLabel}</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}

                <a
                  href={activeSetupSpec.webPlayerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/15 px-4 py-2 text-xs font-medium text-[#E5E7EB] hover:bg-white/15 hover:text-white transition-colors whitespace-nowrap"
                >
                  <span>Open {activeSetupSpec.name} Web Player</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            {/* Footer Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSetupServiceId(null)}
                  className="rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 whitespace-nowrap"
                >
                  Close
                </button>
                {savedSetups[activeSetupSpec.id] && (
                  <button
                    type="button"
                    onClick={() => {
                      const updated = clearServiceSetup(activeSetupSpec.id);
                      setSavedSetups(updated);
                      onShowToast?.(`Cleared ${activeSetupSpec.name} setup preference`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] border border-white/10 px-3.5 py-2 text-xs font-medium text-[#9CA3AF] hover:text-white hover:bg-white/10 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  const updated = saveServiceSetup(activeSetupSpec.id, activeMethodSpec.id);
                  setSavedSetups(updated);
                  onShowToast?.(
                    `Saved ${activeSetupSpec.name} setup (${activeMethodSpec.label})`
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Save Setup Preference</span>
              </button>
            </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
});
