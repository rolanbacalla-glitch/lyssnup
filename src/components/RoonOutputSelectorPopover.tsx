import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { airPlayController, type AirPlayStatus } from '../services/airPlayService';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Airplay,
  Cast,
  Check,
  Cpu,
  Info,
  Laptop,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Speaker,
  Trash2,
  X,
} from 'lucide-react';
import type { GoogleCastStatus } from '../services/googleCastService';
import type {
  OutputDevice,
  OutputDeviceCategory,
  OutputProtocolType,
  Track,
} from '../types/media';
import { formatTechnicalSpecOnly } from '../utils/audioSpecFormatter';
import {
  formatSampleRateKhz,
  wasapiEngineService,
  type WasapiEngineStatus,
  type WasapiShareMode,
} from '../services/wasapiEngineService';

interface RoonOutputSelectorPopoverProps {
  outputDevices: OutputDevice[];
  activeOutputId: string;
  currentTrack: Track;
  isScanning?: boolean;
  castStatus?: GoogleCastStatus;
  onTriggerGoogleCast?: () => void;
  onDisconnectGoogleCast?: () => void;
  onSelectOutput: (id: string) => void;
  onScanDevices?: (requestBrowserPrompt?: boolean) => void;
  onRefreshSpotifyDevices?: () => Promise<void> | void;
  onAddCustomEndpoint?: (params: {
    name: string;
    protocol: OutputProtocolType;
    ipAddress: string;
    port?: number;
    maxResolution?: string;
  }) => void;
  onRemoveCustomEndpoint?: (id: string) => void;
  onClose: () => void;
  alignClass?: string;
  anchorRef?: RefObject<HTMLElement | null>;
  preferredPlacement?: 'top' | 'bottom' | 'auto';
}

type FilterTab =
  | 'all'
  | 'dac-local'
  | 'roon-raat'
  | 'airplay'
  | 'chromecast'
  | 'spotify-connect'
  | 'upnp-dlna';

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: 'all', label: 'All Zones' },
  { id: 'dac-local', label: 'USB DAC & Local' },
  { id: 'roon-raat', label: 'Roon RAAT' },
  { id: 'airplay', label: 'AirPlay 2' },
  { id: 'chromecast', label: 'Chromecast' },
  { id: 'spotify-connect', label: 'Spotify Connect' },
  { id: 'upnp-dlna', label: 'UPnP / DLNA' },
];

const CATEGORY_ORDER: OutputDeviceCategory[] = [
  'this-computer',
  'usb-dac',
  'spotify-connect',
  'roon-raat',
  'airplay',
  'chromecast',
  'upnp-dlna',
];

const CATEGORY_HEADERS: Record<OutputDeviceCategory, { title: string; subtitle: string }> = {
  'this-computer': {
    title: 'This Device & Local Outputs',
    subtitle: 'System Default & Browser-Detected Local Sinks',
  },
  'usb-dac': {
    title: 'USB DACs & Digital Audio Interfaces',
    subtitle: 'Exclusive Bit-Perfect USB Audio Class 2.0 & S/PDIF Endpoints',
  },
  'spotify-connect': {
    title: 'Spotify Connect Network Players',
    subtitle: 'Active Spotify Connect Speakers, Streamers & Desktop Clients',
  },
  'roon-raat': {
    title: 'Roon Ready & RAAT Network Bridges',
    subtitle: 'Uncompressed Lossless TCP Audio Transport',
  },
  airplay: {
    title: 'Apple AirPlay 2 Endpoints',
    subtitle: '24-bit / 48 kHz ALAC Multi-Room Wireless Receivers',
  },
  chromecast: {
    title: 'Google Cast & Chromecast Built-in',
    subtitle: 'Up to 24-bit / 96–192 kHz Lossless Cast Audio Receivers',
  },
  'upnp-dlna': {
    title: 'UPnP / DLNA & OpenHome Renderers',
    subtitle: 'Network AVTransport Hi-Res Media Renderers',
  },
};

function inferCategory(device: OutputDevice): OutputDeviceCategory {
  if (device.category) return device.category;
  const p = device.protocol.toLowerCase();
  if (p.includes('dac') || p.includes('asio') || p.includes('wasapi')) return 'usb-dac';
  if (p.includes('spotify')) return 'spotify-connect';
  if (p.includes('roon') || p.includes('raat')) return 'roon-raat';
  if (p.includes('airplay')) return 'airplay';
  if (p.includes('cast')) return 'chromecast';
  if (p.includes('upnp') || p.includes('dlna')) return 'upnp-dlna';
  return 'this-computer';
}

function getSignalDotMeta(device: OutputDevice): {
  colorClass: string;
  label: string;
} {
  const q = device.signalPathQuality;
  if (q === 'lossless' || device.exclusiveMode) {
    return {
      colorClass: 'bg-violet-400 shadow-[0_0_8px_rgba(167,139,250,0.85)]',
      label: 'Lossless Bit-Perfect',
    };
  }
  if (q === 'enhanced') {
    return {
      colorClass: 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]',
      label: 'Enhanced 64-bit DSP',
    };
  }
  return {
    colorClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]',
    label: 'High Quality Wireless',
  };
}

function getCategoryIcon(cat: OutputDeviceCategory) {
  switch (cat) {
    case 'usb-dac':
      return Cpu;
    case 'spotify-connect':
      return Speaker;
    case 'roon-raat':
      return Sparkles;
    case 'airplay':
      return Airplay;
    case 'chromecast':
      return Cast;
    case 'upnp-dlna':
      return Server;
    default:
      return Laptop;
  }
}

export function RoonOutputSelectorPopover({
  outputDevices,
  activeOutputId,
  currentTrack,
  isScanning = false,
  castStatus,
  onTriggerGoogleCast,
  onDisconnectGoogleCast,
  onSelectOutput,
  onScanDevices,
  onRefreshSpotifyDevices,
  onAddCustomEndpoint,
  onRemoveCustomEndpoint,
  onClose,
}: RoonOutputSelectorPopoverProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showSignalPath, setShowSignalPath] = useState(true);
  const [isRefreshingSpotify, setIsRefreshingSpotify] = useState(false);
  const [spotifyCastPromptDevice, setSpotifyCastPromptDevice] = useState<string | null>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const refreshSpotifyRef = useRef(onRefreshSpotifyDevices);
  refreshSpotifyRef.current = onRefreshSpotifyDevices;

  // Close on Escape key & lock background page scroll while dialog window is open
  const [airPlay, setAirPlay] = useState<AirPlayStatus>(airPlayController.getStatus());
  useEffect(() => airPlayController.subscribe(setAirPlay), []);
  const [wasapiStatus, setWasapiStatus] = useState<WasapiEngineStatus>(() =>
    wasapiEngineService.getStatus()
  );
  useEffect(() => wasapiEngineService.subscribeStatus(setWasapiStatus), []);
  const isSpotifyTrack = currentTrack.source === 'spotify';
  const airPlayDisabled = isSpotifyTrack && Boolean(currentTrack.spotifyUri);
  const castDisabled = isSpotifyTrack && !castStatus?.isConnected;

  // Auto-refresh Spotify Connect devices whenever Audio Zones opens
  useEffect(() => {
    const refresh = refreshSpotifyRef.current;
    if (!refresh) return;
    let cancelled = false;
    setIsRefreshingSpotify(true);
    void Promise.resolve(refresh()).finally(() => {
      if (!cancelled) setIsRefreshingSpotify(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isSpotifyTrack) {
      setSpotifyCastPromptDevice(null);
    }
  }, [isSpotifyTrack]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // Add Custom Network / Hardware Zone form state
  const [customName, setCustomName] = useState('');
  const [customProtocol, setCustomProtocol] = useState<OutputProtocolType>('Roon Ready (RAAT)');
  const [customIp, setCustomIp] = useState('192.168.1.');
  const [customPort, setCustomPort] = useState('9100');
  const [customRes, setCustomRes] = useState('24-bit / 192 kHz');

  const activeDevice =
    outputDevices.find((d) => d.id === activeOutputId) ?? outputDevices[0];
  const activeSignalMeta = getSignalDotMeta(activeDevice);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return outputDevices.filter((dev) => {
      const cat = inferCategory(dev);
      if (activeTab === 'dac-local' && cat !== 'this-computer' && cat !== 'usb-dac') {
        return false;
      }
      if (activeTab === 'roon-raat' && cat !== 'roon-raat') return false;
      if (activeTab === 'airplay' && cat !== 'airplay') return false;
      if (activeTab === 'chromecast' && cat !== 'chromecast') return false;
      if (activeTab === 'spotify-connect' && cat !== 'spotify-connect') return false;
      if (activeTab === 'upnp-dlna' && cat !== 'upnp-dlna') return false;

      if (q) {
        const hay = `${dev.name} ${dev.protocol} ${dev.detail} ${dev.ipAddress || ''} ${dev.manufacturer || ''} ${dev.maxResolution || ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [outputDevices, activeTab, searchQuery]);

  const spotifyConnectCount = useMemo(
    () => outputDevices.filter((dev) => inferCategory(dev) === 'spotify-connect').length,
    [outputDevices]
  );

  const isChromecastDevice = (device: OutputDevice) =>
    device.id === 'google-cast-active-session' ||
    device.id.startsWith('lan-cast-') ||
    inferCategory(device) === 'chromecast';

  const triggerSpotifyRefresh = () => {
    const refresh = refreshSpotifyRef.current;
    if (!refresh) return;
    setIsRefreshingSpotify(true);
    void Promise.resolve(refresh()).finally(() => {
      setIsRefreshingSpotify(false);
    });
  };

  const handleSelectZone = (device: OutputDevice) => {
    if (
      isSpotifyTrack &&
      isChromecastDevice(device) &&
      !(device.id === 'google-cast-active-session' && castStatus?.isConnected)
    ) {
      setSpotifyCastPromptDevice(device.name);
      triggerSpotifyRefresh();
      bodyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    onSelectOutput(device.id);
  };

  const groupedDevices = useMemo(() => {
    const map = new Map<OutputDeviceCategory, OutputDevice[]>();
    CATEGORY_ORDER.forEach((c) => map.set(c, []));

    filteredDevices.forEach((dev) => {
      const cat = inferCategory(dev);
      const list = map.get(cat) ?? [];
      list.push(dev);
      map.set(cat, list);
    });

    return CATEGORY_ORDER.map((cat) => ({
      category: cat,
      header: CATEGORY_HEADERS[cat],
      devices: map.get(cat) ?? [],
    })).filter((g) => g.devices.length > 0);
  }, [filteredDevices]);

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !onAddCustomEndpoint) return;
    const parsedPort = Number.parseInt(customPort, 10);
    onAddCustomEndpoint({
      name: customName.trim(),
      protocol: customProtocol,
      ipAddress: customIp.trim() || '192.168.1.100',
      port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : undefined,
      maxResolution: customRes.trim() || '24-bit / 192 kHz',
    });
    setCustomName('');
    setShowAddForm(false);
  };

  const modalContent = (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-6">
      {/* Backdrop matching StreamingView SDK Connection Modal */}
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={onClose}
        className="verlune-modal-backdrop fixed inset-0 bg-black/70 backdrop-blur-md"
      />

      {/* Centered Popout Modal Window on tablet/desktop, native bottom sheet on <640px phones */}
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="audio-zones-modal-title"
        initial={{ opacity: 0, scale: 0.98, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 24 }}
        transition={{ type: 'spring', stiffness: 360, damping: 32 }}
        className="tvos-glass-elevated relative z-10 flex w-full max-w-3xl max-h-[90dvh] sm:max-h-[88vh] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl text-left shadow-2xl"
      >
        {/* Mobile sheet drag handle */}
        <div className="sm:hidden shrink-0 flex justify-center pt-2.5 pb-0.5">
          <span className="h-1 w-10 rounded-full bg-white/25" aria-hidden="true" />
        </div>

        {/* Pinned Modal Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 sm:gap-4 border-b border-white/10 px-4 py-3.5 sm:px-6 sm:py-5">
          <div className="flex items-center gap-3 sm:gap-3.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white">
              <Speaker className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="audio-zones-modal-title"
                className="font-display text-lg sm:text-xl font-bold tracking-[-0.02em] text-white truncate"
              >
                Audio Zones &amp; DAC Endpoints
              </h2>
              <p className="mt-0.5 text-xs text-[#9CA3AF] truncate">
                <span className="font-mono-tabular text-white/80">{outputDevices.length} Zones</span>
                <span aria-hidden="true" className="mx-1.5 text-white/30">·</span>
                <span>RAAT, USB DACs, AirPlay 2, Chromecast &amp; UPnP Renderers</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onScanDevices && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => onScanDevices(true)}
                disabled={isScanning}
                title="Scan attached USB DACs, CoreAudio/WASAPI outputs & network zones"
                className="inline-flex h-10 sm:h-9 items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Scan Hardware</span>
                <span className="sm:hidden">Scan</span>
              </motion.button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close audio output selector"
              className="flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 hover:text-white transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div
          ref={bodyScrollRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-5 py-4 sm:px-6 sm:py-5 space-y-5"
        >
          {/* Spotify Cast Receiver Guidance Prompt */}
          <AnimatePresence>
            {isSpotifyTrack && spotifyCastPromptDevice && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16 }}
                role="alert"
                className="rounded-2xl border border-amber-400/35 bg-amber-500/[0.12] p-4 text-left"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-300/30 bg-amber-400/15 text-amber-200">
                      <Info className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 space-y-1.5">
                      <p className="font-display text-sm font-semibold text-white">
                        Use Spotify Connect / Cast Tab for {spotifyCastPromptDevice}
                      </p>
                      <p className="text-xs leading-relaxed text-white/80">
                        Spotify streams are Widevine DRM-protected, so browsers and Verlune cannot send raw audio streams to Chromecast receivers directly.
                      </p>
                      <ul className="space-y-1 text-xs text-white/80">
                        <li>
                          <strong className="text-white">Option 1 — Spotify Connect:</strong> Pick this speaker under{' '}
                          <span className="font-medium text-white">Spotify Connect</span> (open the Spotify app once on your phone or speaker if it isn&apos;t awake yet).
                        </li>
                        <li>
                          <strong className="text-white">Option 2 — Cast Tab in Chrome:</strong> Open Chrome&apos;s{' '}
                          <span className="font-mono-tabular text-white">⋮ → Cast, save, and share → Cast… → Sources → Cast tab</span> and choose{' '}
                          <span className="font-medium text-white">{spotifyCastPromptDevice}</span>.
                        </li>
                      </ul>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('spotify-connect');
                            triggerSpotifyRefresh();
                          }}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                        >
                          <Speaker className="h-3.5 w-3.5" />
                          <span>
                            Show Spotify Connect ({spotifyConnectCount})
                          </span>
                        </button>
                        {onRefreshSpotifyDevices && (
                          <button
                            type="button"
                            onClick={triggerSpotifyRefresh}
                            disabled={isRefreshingSpotify}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/20 bg-white/[0.08] px-3 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50 transition-colors"
                          >
                            <RefreshCw className={`h-3 w-3 ${isRefreshingSpotify ? 'animate-spin' : ''}`} />
                            <span>{isRefreshingSpotify ? 'Refreshing…' : 'Refresh Speakers'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSpotifyCastPromptDevice(null)}
                    aria-label="Dismiss Cast guidance"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/75 hover:bg-white/20 hover:text-white transition-colors"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* AirPlay (Safari / iOS / macOS) */}
          {airPlay.isSupported && (
            <div
              className={`flex items-center justify-between gap-3 rounded-2xl border p-4 transition-colors ${
                airPlay.isActive ? 'border-white/35 bg-white/[0.1]' : 'border-white/12 bg-white/[0.04]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                    airPlay.isActive
                      ? 'border-white bg-white text-[#070709]'
                      : 'border-white/15 bg-white/[0.06] text-white'
                  }`}
                >
                  <Airplay className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-sm font-semibold text-white truncate">
                    {airPlay.isActive ? 'Playing via AirPlay' : 'AirPlay'}
                  </p>
                  <p className="mt-0.5 text-xs text-white/75">
                    {airPlayDisabled
                      ? 'Unavailable for Spotify DRM streams'
                      : 'HomePod, Apple TV, AirPlay speakers & more'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={airPlayDisabled}
                onClick={() =>
                  airPlay.isActive
                    ? airPlayController.stop()
                    : airPlayController.showPicker(currentTrack)
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/25 bg-white/[0.08] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Airplay className="h-3.5 w-3.5" />
                <span>{airPlay.isActive ? 'Stop AirPlay' : 'Choose Device'}</span>
              </button>
            </div>
          )}

          {/* Windows WASAPI Native Engine Control Strip (Windows OS only) */}
          {wasapiStatus.isWindowsClient && (wasapiStatus.connected || wasapiStatus.enabled) && (
            <div
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border p-4 transition-colors ${
                wasapiStatus.connected && activeDevice?.isNativeWasapi
                  ? 'border-violet-400/40 bg-violet-500/[0.09]'
                  : 'border-white/12 bg-white/[0.04]'
              }`}
            >
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                    wasapiStatus.connected
                      ? 'border-violet-300/40 bg-violet-400/20 text-violet-200'
                      : 'border-white/15 bg-white/[0.06] text-white/80'
                  }`}
                >
                  <Cpu className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-sm font-semibold text-white truncate">
                    {wasapiStatus.connected
                      ? 'Windows WASAPI Audio Engine'
                      : 'Windows WASAPI Exclusive Ready'}
                  </p>
                  <p className="mt-0.5 text-xs text-white/75 leading-relaxed">
                    {wasapiStatus.connected
                      ? `${wasapiStatus.endpoints.length} native hardware endpoint${wasapiStatus.endpoints.length === 1 ? '' : 's'} · ${
                          wasapiStatus.preferredMode === 'exclusive'
                            ? 'Exclusive mode bypasses Windows mixer with automatic sample-rate switching'
                            : 'Shared mode mixes cleanly with other Windows apps'
                        }`
                      : 'Use the Verlune Windows Desktop app or connect a local WASAPI companion under Settings → Playback & DSP for bit-perfect exclusive DAC output.'}
                  </p>
                </div>
              </div>

              {wasapiStatus.connected ? (
                <div
                  role="group"
                  aria-label="Windows WASAPI output mode"
                  className="inline-flex items-center rounded-full border border-white/15 bg-black/40 p-1 shrink-0 self-start sm:self-center"
                >
                  {(['exclusive', 'shared'] as WasapiShareMode[]).map((mode) => {
                    const active = wasapiStatus.preferredMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          void wasapiEngineService
                            .setMode(mode, activeDevice?.wasapiDeviceId)
                            .catch(() => undefined);
                        }}
                        className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#070709]'
                            : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {mode === 'exclusive' ? 'Exclusive' : 'Shared'}
                      </button>
                    );
                  })}
                </div>
              ) : (
                onScanDevices && (
                  <button
                    type="button"
                    onClick={() => onScanDevices(false)}
                    disabled={isScanning}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/20 bg-white/[0.08] px-3.5 text-xs font-semibold text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                    <span>Detect Engine</span>
                  </button>
                )
              )}
            </div>
          )}

          {/* Top Overview Grid: Google Cast Hub + Signal Path Inspector side-by-side on desktop */}
          <div className={`grid grid-cols-1 ${onTriggerGoogleCast ? 'md:grid-cols-2' : ''} gap-3.5`}>
            {onTriggerGoogleCast && (
              <div
                className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition-colors ${
                  castStatus?.isConnected
                    ? 'border-white/35 bg-white/[0.1]'
                    : 'border-white/12 bg-white/[0.04]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                        castStatus?.isConnected
                          ? 'border-white bg-white text-[#070709]'
                          : 'border-white/15 bg-white/[0.06] text-[#D1D5DB]'
                      }`}
                    >
                      <Cast className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-display text-sm font-semibold text-white truncate">
                        {castStatus?.isConnected
                          ? `Casting to ${castStatus.deviceName || 'Google Cast'}`
                          : 'Google Cast'}
                      </p>
                      <p className="mt-0.5 text-xs text-[#9CA3AF]">
                        <span className="font-mono-tabular text-white/75">
                          {castStatus?.isConnected
                            ? 'Active Session'
                            : castDisabled
                              ? 'Unavailable for Spotify DRM'
                              : castStatus?.castState === 'NOT_CONNECTED'
                                ? 'Devices Ready'
                                : 'Cast Sender SDK'}
                        </span>
                        <span aria-hidden="true" className="mx-1.5 text-white/30">·</span>
                        <span>Home Speakers &amp; TV</span>
                      </p>
                    </div>
                  </div>

                  <motion.button
                    type="button"
                    disabled={castDisabled}
                    aria-disabled={castDisabled}
                    whileHover={castDisabled ? undefined : { scale: 1.03 }}
                    whileTap={castDisabled ? undefined : { scale: 0.95 }}
                    onClick={
                      castStatus?.isConnected && onDisconnectGoogleCast
                        ? onDisconnectGoogleCast
                        : castDisabled
                          ? undefined
                          : onTriggerGoogleCast
                    }
                    aria-pressed={Boolean(castStatus?.isConnected)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                      castStatus?.isConnected
                        ? 'bg-white text-[#070709] border-white shadow-[0_4px_14px_rgba(255,255,255,0.28)]'
                        : 'bg-white/[0.08] border-white/15 text-white hover:bg-white/15'
                    }`}
                  >
                    <Cast className="h-3.5 w-3.5" />
                    <span>
                      {castStatus?.isConnected
                        ? 'Stop Cast'
                        : castDisabled
                          ? 'Spotify DRM'
                          : 'Cast Audio'}
                    </span>
                  </motion.button>
                </div>

                <p className="text-xs text-[#9CA3AF] leading-relaxed">
                  {castDisabled
                    ? 'Spotify streams use Widevine DRM. Select a Spotify Connect speaker below or use Chrome’s ⋮ → Cast → Cast tab.'
                    : castStatus?.statusMessage ||
                      'Stream Live Radio, Local Audio & UPnP to Chromecast or Nest Audio devices on your network.'}
                </p>
              </div>
            )}

            {/* Signal Path Inspector Card */}
            <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${activeSignalMeta.colorClass}`} />
                  <span className="font-display text-sm font-semibold text-white truncate">
                    Signal Path
                  </span>
                  <span aria-hidden="true" className="text-white/30">·</span>
                  <span className="text-xs text-[#9CA3AF] truncate">
                    {activeSignalMeta.label}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSignalPath((prev) => !prev)}
                  className="text-xs font-medium text-white/65 hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {showSignalPath ? 'Hide' : 'Inspect'}
                </button>
              </div>

              {showSignalPath && (
                <div className="space-y-1.5 border-t border-white/10 pt-2.5 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#9CA3AF] shrink-0">Source</span>
                    <span className="font-mono-tabular text-white font-medium truncate">
                      {formatTechnicalSpecOnly(currentTrack, { includeStreamType: true }) ||
                        currentTrack.qualityBadge ||
                        'Standard Stream'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#9CA3AF] shrink-0">Transport</span>
                    <span className="font-mono-tabular text-white/90 truncate">
                      {activeDevice.protocol}
                      {activeDevice.ipAddress ? ` (${activeDevice.ipAddress})` : ''}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#9CA3AF] shrink-0">Output</span>
                    <span className="font-mono-tabular text-emerald-300 truncate">
                      {activeDevice.name}
                    </span>
                  </div>
                  {activeDevice.isNativeWasapi &&
                    wasapiStatus.activePlayback &&
                    wasapiStatus.activePlayback.outputSampleRate > 0 && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#9CA3AF] shrink-0">Hardware Clock</span>
                        <span className="font-mono-tabular text-violet-300 truncate">
                          {wasapiStatus.activePlayback.outputBitDepth}-bit /{' '}
                          {formatSampleRateKhz(wasapiStatus.activePlayback.outputSampleRate)}
                          {wasapiStatus.activePlayback.bitPerfectVerified
                            ? ' · Bit-Perfect'
                            : ' · Resampled'}
                        </span>
                      </div>
                    )}
                  {activeDevice.isNativeWasapi &&
                    wasapiStatus.activePlayback?.fallbackReason && (
                      <p className="pt-1 text-[11px] leading-snug text-amber-200/90">
                        {wasapiStatus.activePlayback.fallbackReason}
                      </p>
                    )}
                </div>
              )}
            </div>
          </div>

          {/* Search & Protocol Category Filter Controls */}
          <div className="space-y-3">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#9CA3AF]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter DACs, AirPlay, Chromecast, Roon Ready or IP address..."
                aria-label="Filter audio output zones"
                className="w-full rounded-xl border border-white/15 bg-black/45 pl-10 pr-9 py-2.5 text-sm text-white placeholder:text-[#9CA3AF] focus:border-white/40 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-3 text-[#9CA3AF] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="-mx-5 px-5 sm:mx-0 sm:px-0 flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar">
              {FILTER_TABS.map((tab) => {
                const isTabActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                      isTabActive
                        ? 'bg-white text-[#070709] font-semibold shadow-sm'
                        : 'bg-white/[0.06] text-[#9CA3AF] hover:bg-white/12 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Categorized Zone Grid */}
          <div className="space-y-5">
            {groupedDevices.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-8 text-center text-sm text-[#9CA3AF]">
                {searchQuery.trim() ? (
                  <>
                    No detected audio zones match &ldquo;{searchQuery.trim()}&rdquo;. Click{' '}
                    <strong className="text-white">Scan Hardware</strong> or add a custom network endpoint below.
                  </>
                ) : (
                  <>
                    No{' '}
                    <span className="text-white/90">
                      {FILTER_TABS.find((t) => t.id === activeTab)?.label ?? 'matching'}
                    </span>{' '}
                    devices detected right now. Click{' '}
                    <strong className="text-white">Scan Hardware</strong> or add a custom network endpoint below.
                  </>
                )}
              </div>
            ) : (
              groupedDevices.map((group) => {
                const CatIcon = getCategoryIcon(group.category);
                return (
                  <section key={group.category} className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <CatIcon className="h-4 w-4 text-white/70 shrink-0" />
                        <h3 className="font-display text-xs sm:text-sm font-semibold text-white truncate">
                          {group.header.title}
                        </h3>
                        <span className="hidden sm:inline text-xs text-white/30" aria-hidden="true">
                          ·
                        </span>
                        <span className="hidden sm:inline text-xs text-[#9CA3AF] truncate">
                          {group.header.subtitle}
                        </span>
                      </div>
                      <span className="font-mono-tabular text-xs text-[#9CA3AF] shrink-0">
                        {group.category === 'spotify-connect' && isRefreshingSpotify
                          ? 'Syncing…'
                          : group.devices.length}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {group.devices.map((device) => {
                        const selected = device.id === activeOutputId;
                        const sig = getSignalDotMeta(device);

                        return (
                          <div
                            key={device.id}
                            className={`group flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 transition-colors min-w-0 ${
                              selected
                                ? 'bg-white/[0.14] border-white/40 text-white shadow-[0_8px_24px_rgba(0,0,0,0.4)]'
                                : 'bg-white/[0.03] border-white/10 text-[#9CA3AF] hover:bg-white/[0.08] hover:border-white/25 hover:text-white'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectZone(device)}
                              className="min-w-0 flex-1 text-left focus-visible:outline-none"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  title={sig.label}
                                  className={`h-2 w-2 shrink-0 rounded-full ${sig.colorClass}`}
                                />
                                <p className="text-sm font-semibold text-white truncate">
                                  {device.name}
                                </p>
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono-tabular text-[11px] text-[#9CA3AF]">
                                <span className="text-white/80">{device.protocol}</span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">
                                  {device.maxResolution || device.detail}
                                </span>
                                {device.exclusiveMode && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-1 text-violet-300">
                                      <ShieldCheck className="h-3 w-3 shrink-0" />
                                      <span>Bit-Perfect</span>
                                    </span>
                                  </>
                                )}
                                {device.ipAddress && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-[#9CA3AF]">
                                      {device.ipAddress}
                                      {device.port ? `:${device.port}` : ''}
                                    </span>
                                  </>
                                )}
                              </div>
                            </button>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {device.isCustomEndpoint && onRemoveCustomEndpoint && (
                                <button
                                  type="button"
                                  onClick={() => onRemoveCustomEndpoint(device.id)}
                                  title="Remove custom endpoint"
                                  aria-label={`Remove ${device.name}`}
                                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-rose-500/20 hover:text-rose-300 transition-colors"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}

                              {selected ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-mono-tabular text-[11px] font-bold text-[#070709] whitespace-nowrap">
                                  <Check className="h-3 w-3 stroke-[2.5]" />
                                  <span>Active</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleSelectZone(device)}
                                  className="rounded-full bg-white/[0.08] border border-white/10 px-3 py-1 text-xs font-medium text-white/85 hover:bg-white hover:text-[#070709] hover:border-white transition-colors whitespace-nowrap"
                                >
                                  {isSpotifyTrack && isChromecastDevice(device)
                                    ? 'Connect / Tab'
                                    : 'Select'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })
            )}
          </div>
        </div>

        {/* Pinned Modal Footer: Add Custom Endpoint & Close */}
        <div className="verlune-modal-footer shrink-0 border-t border-white/10 bg-black/25 px-4 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:py-4">
          <AnimatePresence initial={false} mode="wait">
            {!showAddForm ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Network or DAC Endpoint</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
                >
                  Done
                </button>
              </div>
            ) : (
              <motion.form
                key="add-custom-endpoint-form"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.16 }}
                onSubmit={handleCreateCustom}
                className="space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-white">
                    Register Network or Hardware Audio Zone
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="text-xs text-[#9CA3AF] hover:text-white"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                  <input
                    type="text"
                    required
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Zone Name (e.g. Chord Hugo TT2 / Office Cast)"
                    className="sm:col-span-3 rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-[#9CA3AF] focus:border-white/40 focus:outline-none"
                  />

                  <select
                    value={customProtocol}
                    onChange={(e) => {
                      const proto = e.target.value as OutputProtocolType;
                      setCustomProtocol(proto);
                      if (proto === 'AirPlay 2') {
                        setCustomPort('7000');
                        setCustomRes('24-bit / 48 kHz ALAC');
                      } else if (proto === 'Chromecast Built-in') {
                        setCustomPort('8009');
                        setCustomRes('24-bit / 96 kHz FLAC');
                      } else if (proto === 'UPnP / DLNA Renderer') {
                        setCustomPort('49152');
                        setCustomRes('24-bit / 192 kHz WAV');
                      } else if (
                        proto === 'USB DAC / CoreAudio' ||
                        proto === 'ASIO / WASAPI Exclusive'
                      ) {
                        setCustomPort('');
                        setCustomRes('32-bit / 384 kHz');
                      } else {
                        setCustomPort('9100');
                        setCustomRes('24-bit / 192 kHz');
                      }
                    }}
                    aria-label="Endpoint protocol"
                    className="sm:col-span-3 rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-white focus:border-white/40 focus:outline-none"
                  >
                    <option value="Roon Ready (RAAT)">Roon Ready (RAAT)</option>
                    <option value="AirPlay 2">Apple AirPlay 2</option>
                    <option value="Chromecast Built-in">Google Chromecast Built-in</option>
                    <option value="UPnP / DLNA Renderer">UPnP / DLNA Renderer</option>
                    <option value="USB DAC / CoreAudio">USB DAC / CoreAudio</option>
                    <option value="ASIO / WASAPI Exclusive">ASIO / WASAPI Exclusive</option>
                  </select>

                  <input
                    type="text"
                    value={customIp}
                    onChange={(e) => setCustomIp(e.target.value)}
                    placeholder="IP / Host (192.168.1.x)"
                    className="sm:col-span-2 rounded-xl border border-white/15 bg-black/50 px-3 py-2 font-mono-tabular text-xs text-white placeholder:text-[#9CA3AF] focus:border-white/40 focus:outline-none"
                  />

                  <input
                    type="text"
                    value={customPort}
                    onChange={(e) => setCustomPort(e.target.value)}
                    placeholder="Port"
                    className="sm:col-span-1 rounded-xl border border-white/15 bg-black/50 px-3 py-2 font-mono-tabular text-xs text-white placeholder:text-[#9CA3AF] focus:border-white/40 focus:outline-none"
                  />

                  <input
                    type="text"
                    value={customRes}
                    onChange={(e) => setCustomRes(e.target.value)}
                    placeholder="Max Spec (24-bit / 192 kHz)"
                    className="sm:col-span-2 rounded-xl border border-white/15 bg-black/50 px-3 py-2 font-mono-tabular text-xs text-white placeholder:text-[#9CA3AF] focus:border-white/40 focus:outline-none"
                  />

                  <button
                    type="submit"
                    className="sm:col-span-1 rounded-xl bg-white py-2 px-3 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
                  >
                    Add Zone
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(modalContent, document.body);
}
