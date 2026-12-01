import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Airplay,
  Cast,
  Check,
  Cpu,
  Laptop,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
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

type FilterTab = 'all' | 'dac-local' | 'roon-raat' | 'airplay' | 'chromecast' | 'upnp-dlna';

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: 'all', label: 'All Zones' },
  { id: 'dac-local', label: 'USB DAC & Local' },
  { id: 'roon-raat', label: 'Roon RAAT' },
  { id: 'airplay', label: 'AirPlay 2' },
  { id: 'chromecast', label: 'Chromecast' },
  { id: 'upnp-dlna', label: 'UPnP / DLNA' },
];

const CATEGORY_ORDER: OutputDeviceCategory[] = [
  'this-computer',
  'usb-dac',
  'roon-raat',
  'airplay',
  'chromecast',
  'upnp-dlna',
];

const CATEGORY_HEADERS: Record<OutputDeviceCategory, { title: string; subtitle: string }> = {
  'this-computer': {
    title: 'Connected to This Computer',
    subtitle: 'CoreAudio / WASAPI / Web Audio Direct Hardware Sinks',
  },
  'usb-dac': {
    title: 'USB DACs & Digital Audio Interfaces',
    subtitle: 'Exclusive Bit-Perfect USB Audio Class 2.0 & S/PDIF Endpoints',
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
      colorClass: 'bg-violet-400 shadow-[0_0_10px_rgba(167,139,250,0.95)]',
      label: 'Lossless Bit-Perfect',
    };
  }
  if (q === 'enhanced') {
    return {
      colorClass: 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.95)]',
      label: 'Enhanced 64-bit DSP',
    };
  }
  return {
    colorClass: 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.95)]',
    label: 'High Quality Wireless',
  };
}

function getCategoryIcon(cat: OutputDeviceCategory) {
  switch (cat) {
    case 'usb-dac':
      return Cpu;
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
  onAddCustomEndpoint,
  onRemoveCustomEndpoint,
  onClose,
  anchorRef,
  preferredPlacement = 'auto',
}: RoonOutputSelectorPopoverProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showSignalPath, setShowSignalPath] = useState(true);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [floatingStyle, setFloatingStyle] = useState<CSSProperties | null>(null);
  const [opensUpward, setOpensUpward] = useState(preferredPlacement === 'top');

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Compute strict viewport-clamped coordinates relative to the trigger button
  useLayoutEffect(() => {
    const updatePosition = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 12;

      // Mobile bottom sheet layout (< 640px)
      if (vw < 640) {
        setOpensUpward(true);
        setFloatingStyle({
          position: 'fixed',
          left: 10,
          right: 10,
          bottom: 12,
          maxHeight: Math.max(280, vh - 24),
        });
        return;
      }

      const maxWidth = Math.min(460, vw - margin * 2);
      const maxAllowedHeight = Math.min(580, vh - margin * 2);
      const rect = anchorRef?.current?.getBoundingClientRect();

      if (!rect) {
        setOpensUpward(false);
        setFloatingStyle({
          position: 'fixed',
          top: Math.max(margin, Math.round((vh - maxAllowedHeight) / 2)),
          right: margin,
          width: maxWidth,
          maxHeight: maxAllowedHeight,
        });
        return;
      }

      const gap = 10;
      const spaceAbove = rect.top - margin - gap;
      const spaceBelow = vh - rect.bottom - margin - gap;

      // Horizontal alignment: align right edge to trigger, clamped inside viewport
      let left = rect.right - maxWidth;
      left = Math.max(margin, Math.min(left, vw - maxWidth - margin));

      let top: number;
      let maxHeight: number;
      let upward = false;

      if (preferredPlacement === 'top' && spaceAbove >= 340) {
        upward = true;
        maxHeight = Math.min(maxAllowedHeight, spaceAbove);
        top = Math.max(margin, rect.top - gap - maxHeight);
      } else if (preferredPlacement === 'bottom' && spaceBelow >= 340) {
        upward = false;
        top = rect.bottom + gap;
        maxHeight = Math.min(maxAllowedHeight, vh - top - margin);
      } else if (spaceBelow >= 380 || (spaceBelow >= spaceAbove && spaceBelow >= 300)) {
        upward = false;
        top = rect.bottom + gap;
        maxHeight = Math.min(maxAllowedHeight, vh - top - margin);
      } else if (spaceAbove >= 380 || (spaceAbove > spaceBelow && spaceAbove >= 300)) {
        upward = true;
        maxHeight = Math.min(maxAllowedHeight, spaceAbove);
        top = Math.max(margin, rect.top - gap - maxHeight);
      } else {
        // Short viewport where trigger sits near the middle: center/clamp vertically so nothing ever clips
        upward = spaceAbove > spaceBelow;
        maxHeight = maxAllowedHeight;
        top = Math.max(margin, Math.round((vh - maxHeight) / 2));
      }

      setOpensUpward(upward);
      setFloatingStyle({
        position: 'fixed',
        top,
        left,
        width: maxWidth,
        maxHeight,
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchorRef, preferredPlacement]);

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
      if (activeTab === 'upnp-dlna' && cat !== 'upnp-dlna') return false;

      if (q) {
        const hay = `${dev.name} ${dev.protocol} ${dev.detail} ${dev.ipAddress || ''} ${dev.manufacturer || ''} ${dev.maxResolution || ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [outputDevices, activeTab, searchQuery]);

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

  const popoverContent = (
    <>
      {/* Subtle Backdrop to close menu when clicking outside */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 z-[90] bg-black/35 sm:bg-black/20 backdrop-blur-[1px]"
      />

      <motion.div
        ref={popoverRef}
        role="dialog"
        aria-label="Audio Zones and DAC Endpoints"
        initial={{ opacity: 0, y: opensUpward ? 10 : -10, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: opensUpward ? 8 : -8, scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 380, damping: 28 }}
        style={floatingStyle ?? undefined}
        className="fixed z-[100] flex flex-col overflow-hidden rounded-3xl bg-[#090A0F]/98 backdrop-blur-3xl border border-white/20 p-3.5 sm:p-4 text-left shadow-[0_28px_80px_rgba(0,0,0,0.95)]"
      >
        {/* Top Header: Pinned so title, Scan & Close button never scroll out of view */}
        <div className="shrink-0 flex items-center justify-between gap-2 pb-3 border-b border-white/10">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${activeSignalMeta.colorClass}`} />
            <h3 className="font-display text-sm font-bold text-white truncate">
              Audio Zones &amp; DAC Endpoints
            </h3>
            <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold text-white/80">
              {outputDevices.length} Zones
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[#9CA3AF] truncate">
            RAAT, USB DACs, AirPlay 2, Chromecast &amp; UPnP Renderers
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onScanDevices && (
            <motion.button
              type="button"
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.93 }}
              onClick={() => onScanDevices(true)}
              disabled={isScanning}
              title="Scan attached USB DACs, CoreAudio/WASAPI outputs & network zones"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-2.5 text-[11px] font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${isScanning ? 'animate-spin' : ''}`} />
              <span>Scan Hardware</span>
            </motion.button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close audio output selector"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-white/75 hover:bg-white/15 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        </div>

        {/* Single Clean Scrollable Body (prevents nested scrollbars and guarantees nothing overflows viewport) */}
        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
          {/* Live Google Cast Hardware Discovery & Session Hub */}
      {onTriggerGoogleCast && (
        <div
          className={`mt-3 rounded-2xl border p-3 transition-colors ${
            castStatus?.isConnected
              ? 'border-white/35 bg-white/12 shadow-[0_8px_24px_rgba(0,0,0,0.45)]'
              : 'border-white/15 bg-white/[0.05]'
          }`}
        >
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                  castStatus?.isConnected
                    ? 'border-white bg-white text-[#070709] shadow-[0_4px_14px_rgba(255,255,255,0.28)]'
                    : 'border-white/15 bg-white/[0.06] text-[#D1D5DB]'
                }`}
              >
                <Cast className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="font-display text-xs font-bold text-white truncate">
                    {castStatus?.isConnected
                      ? `Casting to ${castStatus.deviceName || 'Google Cast Receiver'}`
                      : 'Google Cast · Home Speakers & TV'}
                  </p>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono-tabular text-[9px] font-semibold uppercase shrink-0 ${
                      castStatus?.isConnected
                        ? 'bg-white text-[#070709]'
                        : 'bg-white/10 text-white/70'
                    }`}
                  >
                    {castStatus?.isConnected
                      ? 'Active'
                      : castStatus?.castState === 'NOT_CONNECTED'
                        ? 'Ready'
                        : 'Cast SDK'}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#9CA3AF] truncate">
                  {castStatus?.statusMessage ||
                    'Stream Live Radio, Local Audio & UPnP to Chromecast / Nest Audio'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <motion.button
                type="button"
                animate={{ scale: castStatus?.isConnected ? 1.05 : 1 }}
                whileHover={{ scale: castStatus?.isConnected ? 1.08 : 1.04 }}
                whileTap={{ scale: 0.94 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                onClick={
                  castStatus?.isConnected && onDisconnectGoogleCast
                    ? onDisconnectGoogleCast
                    : onTriggerGoogleCast
                }
                aria-pressed={Boolean(castStatus?.isConnected)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                  castStatus?.isConnected
                    ? 'bg-white text-[#070709] border-white shadow-[0_4px_14px_rgba(255,255,255,0.28)]'
                    : 'bg-white/[0.06] border-white/15 text-[#D1D5DB] hover:bg-white/15 hover:text-white'
                }`}
              >
                <Cast className="h-3.5 w-3.5" />
                <span>{castStatus?.isConnected ? 'Stop Cast' : 'Cast Audio'}</span>
              </motion.button>
            </div>
          </div>
        </div>
      )}

      {/* Roon Signal Path Inspector Card for Active Output Zone */}
      <div className="mt-3 rounded-2xl border border-white/12 bg-white/[0.04] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`h-2 w-2 shrink-0 rounded-full ${activeSignalMeta.colorClass}`} />
            <span className="font-mono-tabular text-[10px] font-semibold tracking-wider text-white/90 uppercase truncate">
              Signal Path · {activeSignalMeta.label}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowSignalPath((prev) => !prev)}
            className="text-[10px] font-medium text-white/60 hover:text-white transition-colors shrink-0"
          >
            {showSignalPath ? 'Hide Path' : 'Inspect Path'}
          </button>
        </div>

        {showSignalPath && (
          <div className="mt-2.5 space-y-1.5 border-t border-white/10 pt-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Source Stream</span>
              <span className="font-mono-tabular text-white font-medium truncate">
                {currentTrack.format} · {currentTrack.sampleRate} · {currentTrack.bitDepth}
                {currentTrack.bitrateKbps ? ` (${currentTrack.bitrateKbps} kbps)` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Transport Protocol</span>
              <span className="font-mono-tabular text-white/90 truncate">
                {activeDevice.protocol}
                {activeDevice.ipAddress ? ` (${activeDevice.ipAddress})` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Output Stage</span>
              <span className="font-mono-tabular text-emerald-300 truncate">
                {activeDevice.name} ({activeDevice.maxResolution || '24-bit / 192 kHz'})
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Search & Protocol Category Filter Pills */}
      <div className="mt-3 space-y-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#9CA3AF]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter DACs, AirPlay, Chromecast, Roon Ready or IP..."
            aria-label="Filter audio output zones"
            className="w-full rounded-xl border border-white/12 bg-black/50 pl-8 pr-8 py-1.5 text-xs text-white placeholder:text-white/40 focus:border-white/35 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 text-white/50 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Protocol Filter Bar with Shared Layout Transition */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1 no-scrollbar">
          {FILTER_TABS.map((tab) => {
            const isTabActive = activeTab === tab.id;
            return (
              <motion.button
                key={tab.id}
                type="button"
                layout
                animate={{ scale: isTabActive ? 1.05 : 1 }}
                whileTap={{ scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 420, damping: 26 }}
                onClick={() => setActiveTab(tab.id)}
                className={`relative rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                  isTabActive
                    ? 'bg-white text-[#070709] font-semibold shadow-sm'
                    : 'bg-white/[0.06] text-[#9CA3AF] hover:bg-white/12 hover:text-white'
                }`}
              >
                {tab.label}
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Categorized Zone List */}
      <div className="mt-2.5 space-y-3.5">
        {groupedDevices.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-6 text-center text-xs text-[#9CA3AF]">
            No audio zones match &ldquo;{searchQuery}&rdquo;. Click <strong>Scan Hardware</strong> or add a network endpoint below.
          </div>
        ) : (
          groupedDevices.map((group) => {
            const CatIcon = getCategoryIcon(group.category);
            return (
              <div key={group.category} className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/80">
                    <CatIcon className="h-3.5 w-3.5 text-white/65" />
                    <span>{group.header.title}</span>
                  </div>
                  <span className="font-mono-tabular text-[10px] text-white/45">
                    {group.devices.length}
                  </span>
                </div>

                <div className="space-y-1">
                  {group.devices.map((device) => {
                    const selected = device.id === activeOutputId;
                    const sig = getSignalDotMeta(device);

                    return (
                      <motion.div
                        key={device.id}
                        layout
                        animate={{
                          scale: selected ? 1.015 : 1,
                        }}
                        transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                        className={`group flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 transition-colors ${
                          selected
                            ? 'bg-white/15 border-white/35 text-white shadow-[0_8px_24px_rgba(0,0,0,0.5)]'
                            : 'bg-white/[0.03] border-white/8 text-[#9CA3AF] hover:bg-white/[0.08] hover:border-white/20 hover:text-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectOutput(device.id);
                          }}
                          className="min-w-0 flex-1 text-left focus-visible:outline-none"
                        >
                          <div className="flex items-center gap-2">
                            <span
                              title={sig.label}
                              className={`h-2 w-2 shrink-0 rounded-full ${sig.colorClass}`}
                            />
                            <p className="text-xs font-semibold text-white truncate">
                              {device.name}
                            </p>
                            {device.exclusiveMode && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 border border-violet-400/35 px-1.5 py-0.2 font-mono-tabular text-[9px] font-semibold text-violet-200 uppercase shrink-0">
                                <ShieldCheck className="h-2.5 w-2.5" />
                                <span>Bit-Perfect</span>
                              </span>
                            )}
                          </div>

                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono-tabular text-[10px] text-[#9CA3AF]">
                            <span className="text-white/75">{device.protocol}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">
                              {device.maxResolution || device.detail}
                            </span>
                            {device.ipAddress && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-white/60">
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
                              className="flex h-6 w-6 items-center justify-center rounded-full text-white/45 hover:bg-rose-500/20 hover:text-rose-300 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {selected ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 font-mono-tabular text-[10px] font-bold text-[#070709]">
                              <Check className="h-3 w-3 stroke-[2.5]" />
                              <span>ACTIVE</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSelectOutput(device.id)}
                              className="rounded-full bg-white/[0.08] px-2.5 py-1 text-[10px] font-medium text-white/80 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-white hover:text-[#070709] transition-all"
                            >
                              Enable
                            </button>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Footer: Add Custom Network / DAC Endpoint */}
      <div className="mt-3 border-t border-white/10 pt-2.5">
        <AnimatePresence initial={false}>
          {!showAddForm ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-white/85 hover:text-white transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Network Cast / AirPlay / Roon / DAC Endpoint</span>
              </button>
              <span className="font-mono-tabular text-[10px] text-white/45">
                RAAT · AirPlay 2 · Cast
              </span>
            </div>
          ) : (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              onSubmit={handleCreateCustom}
              className="space-y-2.5 overflow-hidden pt-1"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  Register Network or Hardware Audio Zone
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="text-[11px] text-[#9CA3AF] hover:text-white"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Zone Name (e.g. Chord Hugo TT2 / Office Cast)"
                  className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none sm:col-span-2"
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
                    } else if (proto === 'USB DAC / CoreAudio' || proto === 'ASIO / WASAPI Exclusive') {
                      setCustomPort('');
                      setCustomRes('32-bit / 384 kHz');
                    } else {
                      setCustomPort('9100');
                      setCustomRes('24-bit / 192 kHz');
                    }
                  }}
                  aria-label="Endpoint protocol"
                  className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white focus:border-white/40 focus:outline-none"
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
                  value={customRes}
                  onChange={(e) => setCustomRes(e.target.value)}
                  placeholder="Max Spec (24-bit / 192 kHz)"
                  className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-1.5 font-mono-tabular text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                />

                <input
                  type="text"
                  value={customIp}
                  onChange={(e) => setCustomIp(e.target.value)}
                  placeholder="IP / Host (192.168.1.x)"
                  className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-1.5 font-mono-tabular text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                />

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customPort}
                    onChange={(e) => setCustomPort(e.target.value)}
                    placeholder="Port"
                    className="w-20 rounded-xl border border-white/15 bg-black/60 px-2.5 py-1.5 font-mono-tabular text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="flex-1 rounded-xl bg-white py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                  >
                    Add Zone
                  </button>
                </div>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>
        </div>
      </motion.div>
    </>
  );

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(popoverContent, document.body);
}
