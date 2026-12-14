import { useEffect, useState } from 'react';
import {
  AudioWaveform,
  Check,
  Compass,
  Copy,
  Disc3,
  ExternalLink,
  HardDriveDownload,
  Keyboard,
  Laptop,
  MonitorDown,
  Radio,
  Share2,
  ShieldCheck,
  Smartphone,
  Speaker,
} from 'lucide-react';
import {
  usePWAInstall,
  type BrowserEngineHint,
  type DesktopOSPlatform,
} from '../hooks/usePWAInstall';
import { liveAudioBridge } from '../services/liveAudioBridge';

interface DesktopAppInstallViewProps {
  onOpenPlayer?: () => void;
  onShowToast?: (message: string) => void;
  onOpenWalkthrough?: () => void;
  variant?: 'page' | 'settings';
}

function getBrowserDisplayName(engine: BrowserEngineHint): string {
  switch (engine) {
    case 'edge':
      return 'Microsoft Edge';
    case 'chrome':
      return 'Google Chrome';
    case 'safari':
      return 'Apple Safari';
    case 'firefox':
      return 'Mozilla Firefox';
    default:
      return 'Chromium Browser';
  }
}

export function DesktopAppInstallView({
  onOpenPlayer,
  onShowToast,
  onOpenWalkthrough,
  variant = 'page',
}: DesktopAppInstallViewProps) {
  const isEmbedded = variant === 'settings';
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isEmbeddedFrame,
    swRegistered,
    detectedOS,
    browserEngine,
    install,
  } = usePWAInstall();

  const [selectedOS, setSelectedOS] = useState<DesktopOSPlatform>(detectedOS);
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [bridgeStatus, setBridgeStatus] = useState(() => ({
    extensionInstalled: liveAudioBridge.isExtensionInstalled(),
    captureActive: liveAudioBridge.isBridgeCaptureActive(),
    desktopWrapper: liveAudioBridge.isDesktopWrapper(),
  }));

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const unsubBridge = liveAudioBridge.subscribe(setBridgeStatus);
    liveAudioBridge.ping();
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      unsubBridge();
    };
  }, []);

  const appUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/install`
      : 'https://verlune.app/install';
  const rootAppUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://verlune.app';

  const handleNativeInstall = async () => {
    const outcome = await install();
    if (outcome === 'accepted') {
      const msg = 'Verlune installed as a standalone desktop app';
      setInstallFeedback(msg);
      onShowToast?.(msg);
    } else if (outcome === 'dismissed') {
      setInstallFeedback(
        'Install prompt dismissed. You can reopen it anytime from this page or your browser address bar.'
      );
    } else {
      setInstallFeedback(
        selectedOS === 'macos' && browserEngine === 'safari'
          ? 'In Safari on macOS, choose File → Add to Dock… from the top menu bar.'
          : 'Use the Install App icon in your browser address bar or follow the steps below.'
      );
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(rootAppUrl);
      setCopiedUrl(true);
      onShowToast?.('Copied Verlune app URL');
      window.setTimeout(() => setCopiedUrl(false), 2200);
    } catch {
      onShowToast?.('Unable to access clipboard');
    }
  };

  const isSecure =
    typeof window !== 'undefined'
      ? window.isSecureContext || window.location.hostname === 'localhost'
      : true;

  return (
    <div
      className={
        isEmbedded
          ? 'space-y-6'
          : 'mx-auto max-w-[1140px] px-4 sm:px-6 pt-5 sm:pt-7 pb-14 space-y-10'
      }
    >
      {/* Offline Banner (only shown when network drops) */}
      {!isOnline && (
        <div
          role="status"
          className="tvos-glass rounded-2xl px-4 py-3 text-xs text-amber-200 flex items-center justify-between gap-3"
        >
          <span>Offline Mode · Cached application shell active via Service Worker.</span>
          <span className="font-mono-tabular text-[#9CA3AF]">SW Ready</span>
        </div>
      )}

      {/* Hero Split: Value Proposition + Dynamic Windows / macOS Window Preview */}
      <section
        className={
          isEmbedded
            ? 'rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-[1.12fr_0.88fr] gap-6 items-stretch'
            : 'tvos-glass rounded-3xl p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-[1.12fr_0.88fr] gap-8 items-stretch'
        }
      >
        <div className="flex flex-col justify-between gap-6 min-w-0">
          <div className={`space-y-3 ${isEmbedded ? '' : 'sm:space-y-4 pr-12 md:pr-0'}`}>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF] font-medium">
              <span>Desktop App</span>
              <span aria-hidden="true">·</span>
              <span>Windows 11 / 10</span>
              <span aria-hidden="true">·</span>
              <span>macOS Sequoia / Sonoma</span>
            </div>

            {!isEmbedded && (
              <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-[-0.03em] leading-[1.08] text-white text-balance">
                Install Verlune as a standalone desktop app.
              </h1>
            )}

            <p className="text-sm leading-relaxed text-[#D1D5DB] max-w-[58ch]">
              Run Verlune in its own dedicated window pinned to the Windows Taskbar or macOS Dock—free of browser tabs, with hardware media keys, USB DAC sink selection, and network volume synchronisation.
            </p>
          </div>

          {/* Primary Action Row */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              {isInstalled ? (
                onOpenPlayer ? (
                  <button
                    type="button"
                    onClick={onOpenPlayer}
                    className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Check className="h-4 w-4" />
                    <span>Installed · Return to Player</span>
                  </button>
                ) : (
                  <span className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 px-5 py-2.5 text-sm font-semibold text-emerald-200 whitespace-nowrap shrink-0">
                    <Check className="h-4 w-4" />
                    <span>Installed on this device</span>
                  </span>
                )
              ) : isInstallable ? (
                <button
                  type="button"
                  onClick={() => void handleNativeInstall()}
                  className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors shadow-[0_8px_24px_rgba(255,255,255,0.22)] whitespace-nowrap shrink-0"
                >
                  <MonitorDown className="h-4 w-4" />
                  <span>
                    Install for {selectedOS === 'windows' ? 'Windows' : 'macOS'}
                  </span>
                </button>
              ) : isEmbeddedFrame ? (
                <a
                  href={appUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>Open Standalone Tab to Install</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleNativeInstall()}
                  className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
                >
                  <MonitorDown className="h-4 w-4" />
                  <span>
                    {selectedOS === 'macos' && browserEngine === 'safari'
                      ? 'Add to macOS Dock'
                      : `Install via ${getBrowserDisplayName(browserEngine)}`}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-xs font-medium text-white hover:bg-white/[0.12] transition-colors whitespace-nowrap shrink-0"
              >
                {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedUrl ? 'URL Copied' : 'Copy App URL'}</span>
              </button>

              {onOpenWalkthrough && (
                <button
                  type="button"
                  onClick={onOpenWalkthrough}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-xs font-medium text-white hover:bg-white/[0.12] transition-colors whitespace-nowrap shrink-0"
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span>Interactive Walkthrough</span>
                </button>
              )}

              {!isInstalled && !isEmbedded && onOpenPlayer && (
                <button
                  type="button"
                  onClick={onOpenPlayer}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/15 bg-transparent px-4 py-2.5 text-xs font-medium text-[#D1D5DB] hover:bg-white/[0.08] hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Back to Player</span>
                </button>
              )}
            </div>

            {installFeedback && (
              <p className="text-xs text-[#D1D5DB] leading-relaxed">{installFeedback}</p>
            )}

            {isEmbeddedFrame && !isInstallable && !isInstalled && (
              <p className="text-xs text-[#9CA3AF] leading-relaxed">
                Preview frames block desktop installer popups. Open the standalone tab button above in Chrome, Edge, or Safari to pin Verlune directly to your desktop.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-[#9CA3AF] font-mono-tabular">
              <span>{isSecure ? 'HTTPS Secure Origin' : 'Secure Origin Required'}</span>
              <span aria-hidden="true">·</span>
              <span>{swRegistered ? 'Offline Shell Ready' : 'Service Worker Registering'}</span>
              <span aria-hidden="true">·</span>
              <span>Detected: {detectedOS === 'windows' ? 'Windows' : 'macOS'}</span>
            </div>
          </div>
        </div>

        {/* Interactive macOS / Windows App Window Mockup */}
        <div className="tvos-glass-elevated rounded-2xl p-5 flex flex-col justify-between gap-4 border border-white/10">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#9CA3AF]">
              {selectedOS === 'macos' ? 'macOS Dock App Preview' : 'Windows Desktop Window Preview'}
            </span>
            <div className="inline-flex items-center rounded-lg bg-white/[0.06] border border-white/10 p-0.5">
              <button
                type="button"
                onClick={() => setSelectedOS('windows')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  selectedOS === 'windows'
                    ? 'bg-white text-[#070709] font-semibold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                Windows
              </button>
              <button
                type="button"
                onClick={() => setSelectedOS('macos')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  selectedOS === 'macos'
                    ? 'bg-white text-[#070709] font-semibold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                macOS
              </button>
            </div>
          </div>

          {/* Standalone Window Frame */}
          <div className="flex-1 rounded-xl border border-white/15 bg-[#090b10] overflow-hidden flex flex-col justify-between shadow-2xl min-h-[215px]">
            {/* Window Titlebar */}
            {selectedOS === 'macos' ? (
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10 bg-white/[0.03]">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#FF5F57]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#FEBC2E]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#28C840]" />
                </div>
                <span className="text-[11px] font-medium text-[#D1D5DB]">Verlune</span>
                <span className="w-10" aria-hidden="true" />
              </div>
            ) : (
              <div className="flex items-center justify-between pl-3.5 pr-2 py-2 border-b border-white/10 bg-white/[0.03]">
                <div className="flex items-center gap-2">
                  <img
                    src="/verlune-mark.svg"
                    alt="Verlune app icon"
                    className="h-4 w-4 rounded"
                  />
                  <span className="text-[11px] font-medium text-[#D1D5DB]">Verlune</span>
                </div>
                <div className="flex items-center gap-3 pr-1.5 text-[11px] text-[#9CA3AF] font-mono-tabular" aria-hidden="true">
                  <span>—</span>
                  <span>□</span>
                  <span>×</span>
                </div>
              </div>
            )}

            {/* Window Interior */}
            <div className="p-4 flex items-center gap-4">
              <img
                src="/verlune-mark.svg"
                alt="Verlune Desktop App Icon"
                className="h-14 w-14 rounded-2xl border border-white/15 shadow-lg shrink-0 object-cover"
              />
              <div className="min-w-0 space-y-1">
                <p className="font-display text-sm font-semibold text-white truncate">
                  Verlune Spatial Player
                </p>
                <p className="text-xs text-[#9CA3AF] truncate">
                  {selectedOS === 'macos'
                    ? '~/Applications/Verlune.app · CoreAudio & AirPlay 2'
                    : 'Start Menu & Taskbar · WASAPI & CastV2'}
                </p>
                <p className="font-mono-tabular text-[11px] text-[#D1D5DB]">
                  24-bit / 192 kHz · Standalone Window
                </p>
              </div>
            </div>

            {/* OS Dock / Taskbar Strip */}
            <div className="px-4 py-2.5 border-t border-white/10 bg-black/40 flex items-center justify-center gap-3">
              <span className="h-6 w-6 rounded-lg bg-white/[0.08] border border-white/10" aria-hidden="true" />
              <span className="h-6 w-6 rounded-lg bg-white/[0.08] border border-white/10" aria-hidden="true" />
              <div className="relative flex flex-col items-center">
                <img
                  src="/verlune-mark.svg"
                  alt="Pinned Verlune icon"
                  className="h-7 w-7 rounded-lg border border-white/35 shadow-md"
                />
                <span className="mt-1 h-0.5 w-2.5 rounded-full bg-white" aria-hidden="true" />
              </div>
              <span className="h-6 w-6 rounded-lg bg-white/[0.08] border border-white/10" aria-hidden="true" />
              <span className="h-6 w-6 rounded-lg bg-white/[0.08] border border-white/10" aria-hidden="true" />
            </div>
          </div>
        </div>
      </section>

      {/* Platform Switcher & Step-by-Step Instructions */}
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-white">
              Installation Guides by Platform
            </h2>
            <p className="text-sm text-[#9CA3AF]">
              Choose Windows or macOS for the fastest browser install path and OS desktop integration steps.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Choose desktop operating system"
            className="inline-flex items-center gap-1 rounded-xl bg-white/[0.06] border border-white/12 p-1 self-start sm:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedOS === 'windows'}
              onClick={() => setSelectedOS('windows')}
              className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                selectedOS === 'windows'
                  ? 'bg-white text-[#070709] shadow-sm'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              Windows 11 / 10
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={selectedOS === 'macos'}
              onClick={() => setSelectedOS('macos')}
              className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                selectedOS === 'macos'
                  ? 'bg-white text-[#070709] shadow-sm'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              macOS (Apple Silicon &amp; Intel)
            </button>
          </div>
        </div>

        {selectedOS === 'windows' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Windows: Microsoft Edge */}
            <article className="tvos-glass rounded-3xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-white">
                  01. Microsoft Edge (Recommended on Windows)
                </h3>
                <span className="text-xs font-mono-tabular text-[#9CA3AF] shrink-0">
                  Edge Built-in
                </span>
              </div>
              <ol className="space-y-3 text-sm text-[#D1D5DB] leading-relaxed list-decimal list-inside">
                <li>
                  Open Verlune in Microsoft Edge on Windows 10 or Windows 11.
                </li>
                <li>
                  Click the <strong>Install Verlune</strong> icon on the right side of the address bar, or open the top-right <strong>Settings and more (⋯)</strong> menu.
                </li>
                <li>
                  Select <strong>Apps → Install this site as an app</strong> and confirm <strong>Install</strong>.
                </li>
                <li>
                  In the post-install dialogue, enable <strong>Pin to taskbar</strong>, <strong>Pin to Start</strong>, and optionally <strong>Auto-start on device login</strong>.
                </li>
              </ol>
            </article>

            {/* Windows: Google Chrome & Brave */}
            <article className="tvos-glass rounded-3xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-white">
                  02. Google Chrome &amp; Chromium Browsers
                </h3>
                <span className="text-xs font-mono-tabular text-[#9CA3AF] shrink-0">
                  Chrome / Brave
                </span>
              </div>
              <ol className="space-y-3 text-sm text-[#D1D5DB] leading-relaxed list-decimal list-inside">
                <li>
                  Open Verlune in a standalone Google Chrome or Brave tab.
                </li>
                <li>
                  Click the <strong>Install</strong> button above when available, or click the monitor-download icon at the right edge of the Chrome address bar.
                </li>
                <li>
                  Alternatively, open Chrome’s top-right <strong>⋮</strong> menu and choose <strong>Cast, save, and share → Install page as app…</strong>
                </li>
                <li>
                  Verlune opens in a clean desktop window and appears inside Windows Start Menu search immediately.
                </li>
              </ol>
            </article>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* macOS: Apple Safari */}
            <article className="tvos-glass rounded-3xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-white">
                  01. Apple Safari (macOS Sonoma &amp; Sequoia)
                </h3>
                <span className="text-xs font-mono-tabular text-[#9CA3AF] shrink-0">
                  Safari 17+
                </span>
              </div>
              <ol className="space-y-3 text-sm text-[#D1D5DB] leading-relaxed list-decimal list-inside">
                <li>
                  Open Verlune in Safari on macOS 14 Sonoma or newer.
                </li>
                <li>
                  In the top macOS menu bar, click <strong>File → Add to Dock…</strong> (or click the <strong>Share</strong> button in Safari’s toolbar and choose <strong>Add to Dock</strong>).
                </li>
                <li>
                  Keep the name <strong>Verlune</strong> and click <strong>Add</strong>.
                </li>
                <li>
                  macOS generates a native web app bundle in <span className="font-mono-tabular text-xs text-white">~/Applications/Verlune.app</span>—launchable via Dock, Spotlight (<span className="font-mono-tabular text-xs text-white">⌘Space</span>), and App Switcher (<span className="font-mono-tabular text-xs text-white">⌘Tab</span>), with full AirPlay 2 support.
                </li>
              </ol>
            </article>

            {/* macOS: Chrome / Edge / Arc */}
            <article className="tvos-glass rounded-3xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-white">
                  02. Google Chrome &amp; Edge on macOS
                </h3>
                <span className="text-xs font-mono-tabular text-[#9CA3AF] shrink-0">
                  Chrome / Edge
                </span>
              </div>
              <ol className="space-y-3 text-sm text-[#D1D5DB] leading-relaxed list-decimal list-inside">
                <li>
                  Open Verlune in a dedicated Chrome or Microsoft Edge window on your Mac.
                </li>
                <li>
                  Click the <strong>Install Verlune</strong> button above or click the install icon inside the right side of the address bar.
                </li>
                <li>
                  Or open <strong>Cast, save, and share → Install Verlune…</strong> (Chrome) / <strong>Apps → Install Verlune</strong> (Edge).
                </li>
                <li>
                  Chrome creates a standalone <span className="font-mono-tabular text-xs text-white">.app</span> launcher under <strong>~/Applications/Chrome Apps</strong> with CoreAudio USB DAC sink selection and Google Cast support.
                </li>
              </ol>
            </article>
          </div>
        )}

        {/* iOS Companion Note (shown on iPhone/iPad) */}
        {isIOS && (
          <div className="tvos-glass rounded-3xl p-5 flex items-start gap-3">
            <Share2 className="h-5 w-5 text-white shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-display text-sm font-semibold text-white">
                Installing on iPhone or iPad
              </h3>
              <p className="text-xs text-[#D1D5DB] leading-relaxed">
                Tap the <strong>Share</strong> icon in Safari’s toolbar, scroll down, and tap <strong>Add to Home Screen</strong> to launch Verlune full-screen with portrait lock and hardware volume rocker sync.
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Capabilities Included in the Installed Desktop App */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
          Included in the Installed App
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="tvos-glass rounded-2xl p-5 space-y-2">
            <Laptop className="h-4 w-4 text-white" />
            <h3 className="font-display text-sm font-semibold text-white">
              Dedicated App Window
            </h3>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Runs cleanly outside browser tabs with Taskbar, Start Menu, Spotlight, and Dock icons.
            </p>
          </div>

          <div className="tvos-glass rounded-2xl p-5 space-y-2">
            <Speaker className="h-4 w-4 text-white" />
            <h3 className="font-display text-sm font-semibold text-white">
              Hardware Audio Sinks
            </h3>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Route audio directly to USB DACs, Chromecast, network servers (UPnP/OpenHome), AirPlay 2, and Roon zones.
            </p>
          </div>

          <div className="tvos-glass rounded-2xl p-5 space-y-2">
            <Keyboard className="h-4 w-4 text-white" />
            <h3 className="font-display text-sm font-semibold text-white">
              Media &amp; Volume Sync
            </h3>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Responds to laptop media keys, volume rockers, and connected network receiver dials.
            </p>
          </div>

          <div className="tvos-glass rounded-2xl p-5 space-y-2">
            <HardDriveDownload className="h-4 w-4 text-white" />
            <h3 className="font-display text-sm font-semibold text-white">
              Instant Shell &amp; Local Files
            </h3>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Service Worker caches the app interface for fast startup and offline local FLAC/WAV playback.
            </p>
          </div>
        </div>
      </section>

      {/* Silent Live VU & FFT (No Chrome Sharing Banner) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
              Automatic Built-In Live VU &amp; FFT (No Sharing Bar)
            </h2>
            <p className="text-sm text-[#9CA3AF]">
              Verlune now drives stereo VU meters and all FFT visualisers automatically right inside the player using track-matched sonic analysis—with zero extensions, zero setup, and zero Chrome &ldquo;Sharing this tab&rdquo; banners.
            </p>
          </div>
          {bridgeStatus.desktopWrapper ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-3.5 py-1.5 text-xs font-semibold text-emerald-200">
              <AudioWaveform className="h-3.5 w-3.5" />
              <span>Desktop Loopback Active</span>
            </span>
          ) : bridgeStatus.extensionInstalled ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-3.5 py-1.5 text-xs font-semibold text-emerald-200">
              <Check className="h-3.5 w-3.5" />
              <span>
                {bridgeStatus.captureActive
                  ? 'Optional PCM Bridge Active'
                  : 'Built-In Auto Sync Active'}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-3.5 py-1.5 text-xs font-semibold text-emerald-200">
              <Check className="h-3.5 w-3.5" />
              <span>Built-In Auto Sync Active</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <article className="tvos-glass rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-lg font-semibold text-white">
                Built-In Sonic Analysis Engine (Default)
              </h3>
              <span className="text-xs font-mono-tabular text-emerald-300 shrink-0">
                Automatic
              </span>
            </div>
            <p className="text-sm text-[#D1D5DB] leading-relaxed">
              Automatically combines track tempo, loudness, genre dynamics, and measured preview spectral profiles directly inside the browser so every Spotify &amp; radio stream animates with zero sharing bars or extra installs.
            </p>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Optional raw-PCM Chrome MV3 companion extension (.zip) remains available below only if you prefer direct extension tab audio capture (<span className="font-mono-tabular text-xs text-white">Alt+Shift+V</span>).
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <a
                href="/assets/verlune-audio-bridge.zip"
                download="verlune-audio-bridge.zip"
                className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-5 py-2.5 text-xs font-semibold text-white hover:bg-white/15 transition-colors"
              >
                <HardDriveDownload className="h-3.5 w-3.5" />
                <span>Optional Extension Package (.zip)</span>
              </a>
            </div>
          </article>

          <article className="tvos-glass rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-lg font-semibold text-white">
                Signed Electron Desktop App (`desktop/`)
              </h3>
              <span className="text-xs font-mono-tabular text-[#9CA3AF] shrink-0">
                macOS · Windows · Linux
              </span>
            </div>
            <p className="text-sm text-[#D1D5DB] leading-relaxed">
              Native Electron build with global system media keys, tray mini-player, silent OS loopback VU/FFT capture, and an optional zero-config bundled UPnP/DLNA &amp; Cast LAN bridge.
            </p>
            <div className="rounded-2xl bg-black/35 border border-white/10 p-4 font-mono-tabular text-xs text-[#E5E7EB] space-y-1.5 overflow-x-auto">
              <div>cd desktop &amp;&amp; npm install</div>
              <div>npm run start:local &nbsp;# Launch with bundled UPnP &amp; Cast bridge</div>
              <div>npm run dist:mac &nbsp;&nbsp;&nbsp;&nbsp;# Signed DMG &amp; ZIP (arm64 / x64)</div>
              <div>npm run dist:win &nbsp;&nbsp;&nbsp;&nbsp;# NSIS &amp; Portable .exe</div>
              <div>npm run dist:linux &nbsp;&nbsp;# AppImage &amp; .deb</div>
            </div>
          </article>
        </div>
      </section>

      {/* Mobile Distribution Strategy: PWA vs. Capacitor Evaluation */}
      <section className="tvos-glass rounded-3xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#9CA3AF]">
              <Smartphone className="h-4 w-4 text-white/80" aria-hidden="true" />
              <span>Mobile Architecture Evaluation</span>
              <span aria-hidden="true">·</span>
              <span>iOS &amp; Android</span>
            </div>
            <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
              PWA-First Launch with Ready Capacitor Blueprint
            </h2>
            <p className="text-sm text-[#D1D5DB] max-w-[68ch] leading-relaxed">
              Verlune launches mobile-ready as an installable PWA with Car Mode, screen wake lock, offline track pinning, and MediaSession lock-screen skip. A checked-in Capacitor config (<span className="font-mono-tabular text-xs text-white">capacitor.config.ts</span>) is ready whenever native CarPlay, Android Auto, or App Store packaging is prioritised.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-white/10 pt-5 text-xs">
          <div className="space-y-1.5">
            <p className="font-display text-sm font-semibold text-white">Included Now (PWA)</p>
            <p className="text-[#9CA3AF] leading-relaxed">
              Zero-install launch, Car Mode driving HUD, offline IndexedDB pinning, AirPlay 2 on iOS Safari, and lock-screen skip controls.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="font-display text-sm font-semibold text-white">Capacitor Trigger Criteria</p>
            <p className="text-[#9CA3AF] leading-relaxed">
              Native iOS AVAudioSession background lock, hardware volume rocker 2-way sync, CarPlay / Android Auto templates, and phone-native LAN discovery.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="font-display text-sm font-semibold text-white">Verdict</p>
            <p className="text-[#9CA3AF] leading-relaxed">
              Ship PWA + Signed Electron Desktop for v2.0 public launch; promote Capacitor blueprint for v2.1 native store beta.
            </p>
          </div>
        </div>
      </section>

      {/* Quiet Readiness Footer */}
      <section className="border-t border-white/10 pt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-[#9CA3AF]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5 text-[#D1D5DB]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Standalone Web App Standard</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <Disc3 className="h-3.5 w-3.5" />
            <span>Zero Extra Runtime Bloat</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <Radio className="h-3.5 w-3.5" />
            <span>Auto-Updates on Launch</span>
          </span>
        </div>

        {!isEmbedded && onOpenPlayer && (
          <button
            type="button"
            onClick={onOpenPlayer}
            className="text-xs font-medium text-white hover:underline whitespace-nowrap"
          >
            Open Verlune Web Player
          </button>
        )}
      </section>
    </div>
  );
}
