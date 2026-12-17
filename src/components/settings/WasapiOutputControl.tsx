import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  HardDriveDownload,
  Info,
  KeyRound,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Unplug,
  X,
} from 'lucide-react';
import {
  formatSampleRateKhz,
  loadSavedWasapiCompanionConfig,
  wasapiEngineService,
  type WasapiEngineStatus,
  type WasapiShareMode,
} from '../../services/wasapiEngineService';
import { isRunningInDesktopWrapper } from '../../services/desktopBridgeService';

interface WasapiOutputControlProps {
  onShowToast?: (msg: string) => void;
}

interface WasapiDownloadInfo {
  filename: string;
  directBinaryAvailable: boolean;
  source: 'bundled' | 'configured' | 'github-release';
  downloadUrl: string;
  releaseUrl: string;
  workflowUrl: string;
}

const DEFAULT_DOWNLOAD_INFO: WasapiDownloadInfo = {
  filename: 'verlune-audio-engine.exe',
  directBinaryAvailable: false,
  source: 'github-release',
  downloadUrl: '/api/wasapi-engine/download',
  releaseUrl: 'https://github.com/rolanbacalla-glitch/verlune/releases/latest',
  workflowUrl:
    'https://github.com/rolanbacalla-glitch/verlune/actions/workflows/build-windows-wasapi.yml',
};

const SUGGESTED_LAUNCH_CMD =
  'verlune-audio-engine.exe --port 17821 --token verlune-local';

export function WasapiOutputControl({ onShowToast }: WasapiOutputControlProps) {
  const [status, setStatus] = useState<WasapiEngineStatus>(() =>
    wasapiEngineService.getStatus()
  );
  const [isBusy, setIsBusy] = useState(false);
  const [dialogMode, setDialogMode] = useState<'closed' | 'approve' | 'info'>('closed');
  const [showCompanionForm, setShowCompanionForm] = useState(false);
  const [companionUrl, setCompanionUrl] = useState<string>(
    () => loadSavedWasapiCompanionConfig()?.url || 'http://127.0.0.1:17821'
  );
  const [companionToken, setCompanionToken] = useState<string>(
    () => loadSavedWasapiCompanionConfig()?.token || ''
  );
  const [downloadInfo, setDownloadInfo] = useState<WasapiDownloadInfo>(DEFAULT_DOWNLOAD_INFO);
  const [copiedLaunchCmd, setCopiedLaunchCmd] = useState(false);
  const [formNotice, setFormNotice] = useState<string | null>(null);

  const inDesktop = isRunningInDesktopWrapper();
  const isDialogOpen = dialogMode !== 'closed';

  useEffect(() => {
    const unsubscribe = wasapiEngineService.subscribeStatus(setStatus);
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!status.isWindowsClient) return;
    let cancelled = false;
    void fetch('/api/wasapi-engine/info')
      .then((res) => (res.ok ? (res.json() as Promise<Partial<WasapiDownloadInfo>>) : null))
      .then((data) => {
        if (!data || cancelled) return;
        setDownloadInfo({
          filename: data.filename || DEFAULT_DOWNLOAD_INFO.filename,
          directBinaryAvailable: Boolean(data.directBinaryAvailable),
          source:
            data.source === 'bundled' || data.source === 'configured'
              ? data.source
              : 'github-release',
          downloadUrl: data.downloadUrl || DEFAULT_DOWNLOAD_INFO.downloadUrl,
          releaseUrl: data.releaseUrl || DEFAULT_DOWNLOAD_INFO.releaseUrl,
          workflowUrl: data.workflowUrl || DEFAULT_DOWNLOAD_INFO.workflowUrl,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [status.isWindowsClient]);

  useEffect(() => {
    if (!isDialogOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDialogMode('closed');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDialogOpen]);

  // Windows WASAPI is strictly a Windows OS audio subsystem; hide completely on macOS, Linux, iOS, and Android.
  if (!status.isWindowsClient) {
    return null;
  }

  const handleToggleEnabled = async () => {
    if (!status.enabled) {
      // Open the Benefits & Trade-Offs dialogue so the user explicitly approves WASAPI before enabling.
      setDialogMode('approve');
      return;
    }

    setIsBusy(true);
    setFormNotice(null);
    setDialogMode('closed');
    setShowCompanionForm(false);
    try {
      await wasapiEngineService.setEnabled(false);
      onShowToast?.('Windows WASAPI support disabled');
    } finally {
      setIsBusy(false);
    }
  };

  const handleApproveAndEnable = async () => {
    setIsBusy(true);
    setFormNotice(null);
    try {
      const res = await wasapiEngineService.setEnabled(true);
      if (res.connected) {
        setDialogMode('closed');
        onShowToast?.(
          `Windows WASAPI enabled (${res.endpoints.length} endpoint${res.endpoints.length === 1 ? '' : 's'} detected)`
        );
      } else {
        // Keep dialogue in info state or show download card right in Settings
        setDialogMode(inDesktop ? 'closed' : 'info');
        onShowToast?.('Windows WASAPI support enabled — download the helper below to connect');
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleDisableFromDialog = async () => {
    setDialogMode('closed');
    setShowCompanionForm(false);
    setIsBusy(true);
    try {
      await wasapiEngineService.setEnabled(false);
      onShowToast?.('Windows WASAPI support disabled');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCopyLaunchCmd = async () => {
    try {
      await navigator.clipboard.writeText(SUGGESTED_LAUNCH_CMD);
      setCopiedLaunchCmd(true);
      onShowToast?.('Copied Windows WASAPI launch command');
      window.setTimeout(() => setCopiedLaunchCmd(false), 2200);
    } catch {
      onShowToast?.('Unable to copy command to clipboard');
    }
  };

  const handleSelectMode = async (mode: WasapiShareMode) => {
    setIsBusy(true);
    try {
      await wasapiEngineService.setMode(mode);
      onShowToast?.(
        mode === 'exclusive'
          ? 'Windows WASAPI set to Exclusive (Bit-Perfect)'
          : 'Windows WASAPI set to Shared (System Mixer)'
      );
    } catch (err) {
      onShowToast?.(
        err instanceof Error ? err.message : 'Unable to switch WASAPI output mode'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleDetectOrRestart = async () => {
    setIsBusy(true);
    setFormNotice(null);
    try {
      const res =
        inDesktop && status.available
          ? await wasapiEngineService.restartDesktopEngine()
          : await wasapiEngineService.discoverAndConnect(true);
      if (res.connected) {
        onShowToast?.(
          `Connected to Windows WASAPI Engine (${res.endpoints.length} endpoint${res.endpoints.length === 1 ? '' : 's'})`
        );
      } else {
        setFormNotice(
          res.error ||
            'No local Windows WASAPI engine detected. Launch Verlune Desktop on Windows or download & start verlune-audio-engine.exe above.'
        );
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleConnectCompanion = async (e: FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    setFormNotice(null);
    try {
      const res = await wasapiEngineService.connectCompanion(companionUrl, companionToken);
      if (res.connected) {
        setShowCompanionForm(false);
        onShowToast?.(
          `Connected to local WASAPI companion (${res.endpoints.length} endpoint${res.endpoints.length === 1 ? '' : 's'})`
        );
      } else {
        setFormNotice(res.error || 'Could not reach local WASAPI companion engine.');
      }
    } catch (err) {
      setFormNotice(err instanceof Error ? err.message : 'Invalid WASAPI companion details.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDisconnectCompanion = () => {
    wasapiEngineService.disconnectCompanion();
    setFormNotice('Disconnected local WASAPI companion.');
    onShowToast?.('Disconnected Windows WASAPI companion');
  };

  const dialogPortal =
    isDialogOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
            onClick={() => setDialogMode('closed')}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="wasapi-info-dialog-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-3xl border border-white/15 bg-[#0D0E12] p-6 text-white shadow-[0_24px_80px_rgba(0,0,0,0.75)] space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-violet-400/35 bg-violet-500/15 text-violet-200">
                    <Cpu className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3
                      id="wasapi-info-dialog-title"
                      className="font-display text-base font-semibold text-white"
                    >
                      {dialogMode === 'approve'
                        ? 'Enable Windows WASAPI Support?'
                        : status.connected
                          ? 'Windows WASAPI Support Enabled'
                          : 'Download Windows WASAPI Engine'}
                    </h3>
                    <p className="text-xs text-[#9CA3AF]">
                      Direct native DAC playback on Windows PCs
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDialogMode('closed')}
                  aria-label="Close WASAPI information dialogue"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.05] text-white/70 hover:bg-white/15 hover:text-white transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="text-xs sm:text-sm text-[#D1D5DB] leading-relaxed">
                WASAPI routes compatible audio directly to your Windows DAC through Verlune&apos;s
                native audio engine instead of the browser audio pipeline.
              </p>

              <div className="grid grid-cols-1 gap-3">
                <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3.5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span>Benefits</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#E5E7EB] leading-snug list-disc pl-4">
                    <li>
                      Bit-perfect Exclusive mode with automatic sample-rate switching (44.1–384 kHz).
                    </li>
                    <li>
                      Bypasses Windows mixer resampling for a cleaner hardware DAC signal path.
                    </li>
                    <li>
                      Syncs bi-directionally with your Windows Fn volume keys and taskbar slider.
                    </li>
                  </ul>
                </div>

                <div className="rounded-2xl border border-amber-400/20 bg-amber-500/[0.06] p-3.5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>Important Trade-Offs</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#E5E7EB] leading-snug list-disc pl-4">
                    <li>
                      Exclusive mode takes sole control of the chosen DAC while playing, so other
                      Windows apps stay silent on that output until you stop or switch to Shared mode.
                    </li>
                    <li>
                      In a browser, you must run{' '}
                      <code className="font-mono-tabular text-white">verlune-audio-engine.exe</code>{' '}
                      locally (or use Verlune Desktop, which bundles it automatically).
                    </li>
                    <li>
                      Embedded/DRM services (Spotify, YouTube Music, Mixcloud) remain on standard
                      browser audio.
                    </li>
                  </ul>
                </div>

                {status.enabled && !inDesktop && !status.connected && (
                  <div className="rounded-2xl border border-white/15 bg-white/[0.04] p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-white">
                      Download Local Helper File
                    </p>
                    <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                      Download{' '}
                      <code className="font-mono-tabular text-white">
                        {downloadInfo.filename}
                      </code>
                      , run it on Windows, then connect it in Settings below.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={downloadInfo.downloadUrl}
                        download={downloadInfo.filename}
                        className="inline-flex min-h-[36px] items-center gap-2 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                      >
                        <HardDriveDownload className="h-3.5 w-3.5" />
                        <span>Download {downloadInfo.filename}</span>
                      </a>
                      <a
                        href={downloadInfo.releaseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-white/85 hover:bg-white/12 transition-colors"
                      >
                        <span>Releases</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                {dialogMode === 'approve' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setDialogMode('closed')}
                      className="rounded-full border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-[#D1D5DB] hover:bg-white/12 hover:text-white transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleApproveAndEnable()}
                      className="rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors disabled:opacity-50"
                    >
                      {isBusy ? 'Enabling…' : 'Approve & Enable WASAPI'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleDisableFromDialog()}
                      className="rounded-full border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-[#D1D5DB] hover:bg-white/12 hover:text-white transition-colors"
                    >
                      Turn Off
                    </button>
                    <button
                      type="button"
                      onClick={() => setDialogMode('closed')}
                      className="rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                    >
                      Done
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="border-t border-white/10 pt-5 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <span
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
              status.enabled && status.connected
                ? 'border-violet-400/40 bg-violet-500/15 text-violet-200'
                : status.enabled
                  ? 'border-white/20 bg-white/[0.09] text-white'
                  : 'border-white/15 bg-white/[0.06] text-white/75'
            }`}
          >
            <Cpu className="h-4 w-4" />
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-white">Windows WASAPI Output</p>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-tabular text-[11px] font-medium ${
                  !status.enabled
                    ? 'bg-white/[0.05] text-[#9CA3AF] border border-white/10'
                    : status.connected
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
                      : 'bg-amber-500/15 text-amber-200 border border-amber-400/25'
                }`}
              >
                {!status.enabled
                  ? 'Off'
                  : status.connected
                    ? status.source === 'electron'
                      ? 'Desktop Engine Active'
                      : 'Companion Connected'
                    : 'Waiting for Engine'}
              </span>
              {status.enabled && (
                <button
                  type="button"
                  onClick={() => setDialogMode('info')}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[#9CA3AF] hover:text-white transition-colors"
                >
                  <Info className="h-3 w-3" />
                  <span>Benefits &amp; trade-offs</span>
                </button>
              )}
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Bit-perfect exclusive DAC playback with automatic sample-rate switching on Windows
              (44.1–384 kHz) for local files, UPnP/DLNA, radio, podcasts, and audiobooks.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-label="Enable Windows WASAPI support"
          aria-checked={status.enabled}
          disabled={isBusy}
          onClick={() => void handleToggleEnabled()}
          className={`relative mt-1 h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
            status.enabled ? 'bg-white' : 'bg-white/15'
          }`}
        >
          <span
            className={`block h-5 w-5 rounded-full transition-transform ${
              status.enabled ? 'translate-x-6 bg-[#070709]' : 'translate-x-1 bg-white'
            }`}
          />
        </button>
      </div>

      {status.enabled && (
        <div className="space-y-3.5 pl-0 sm:pl-12">
          {/* Download card shown once approved in Settings so browser users can grab verlune-audio-engine.exe */}
          {!inDesktop && (
            <div className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-semibold text-white">
                    Windows WASAPI Engine Helper ({downloadInfo.filename})
                  </p>
                  <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                    {status.connected
                      ? 'Connected to your local Windows WASAPI helper. You can re-download it below if needed.'
                      : 'Browsers require this local helper to unlock WASAPI Exclusive DAC audio. Download and start it on Windows, then connect below.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    href={downloadInfo.downloadUrl}
                    download={downloadInfo.filename}
                    className="inline-flex min-h-[36px] items-center gap-2 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap"
                  >
                    <HardDriveDownload className="h-3.5 w-3.5" />
                    <span>Download {downloadInfo.filename}</span>
                  </a>
                  <a
                    href={downloadInfo.releaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white/85 hover:bg-white/12 transition-colors whitespace-nowrap"
                  >
                    <span>GitHub Releases</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              {!status.connected && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2">
                  <code className="font-mono-tabular text-[11px] text-[#E5E7EB] break-all">
                    {SUGGESTED_LAUNCH_CMD}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyLaunchCmd()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/12 transition-colors shrink-0"
                  >
                    {copiedLaunchCmd ? (
                      <Check className="h-3 w-3 text-emerald-300" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedLaunchCmd ? 'Copied' : 'Copy Command'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Mode toggle: Exclusive vs Shared */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">Default WASAPI Share Mode</p>
              <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                Exclusive mode bypasses the Windows mixer and locks the DAC to each track&apos;s
                native sample rate; Shared mode mixes with other Windows apps.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-full border border-white/15 bg-black/40 p-1 shrink-0 self-start sm:self-center">
              {(
                [
                  { id: 'exclusive' as const, label: 'Exclusive (Bit-Perfect)' },
                  { id: 'shared' as const, label: 'Shared' },
                ] as const
              ).map((opt) => {
                const active = status.preferredMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSelectMode(opt.id)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                      active
                        ? 'bg-white text-[#070709]'
                        : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Engine Detection / Companion Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleDetectOrRestart()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? 'animate-spin' : ''}`} />
              <span>{inDesktop && status.available ? 'Restart Engine' : 'Detect Engine'}</span>
            </button>

            {status.source === 'companion' ? (
              <button
                type="button"
                onClick={handleDisconnectCompanion}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-white/85 hover:bg-rose-500/15 hover:text-rose-200 hover:border-rose-400/30 transition-colors whitespace-nowrap"
              >
                <Unplug className="h-3.5 w-3.5" />
                <span>Disconnect Companion</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowCompanionForm((prev) => !prev)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-white/85 hover:bg-white/12 transition-colors whitespace-nowrap"
              >
                <PlugZap className="h-3.5 w-3.5" />
                <span>{showCompanionForm ? 'Cancel' : 'Companion URL'}</span>
              </button>
            )}
          </div>

          {/* Discovered Windows Hardware Endpoints */}
          {status.connected && status.endpoints.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-black/25 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-white">Detected Windows WASAPI Endpoints</span>
                <span className="font-mono-tabular text-[#9CA3AF]">
                  v{status.engineVersion || '1.0.0'}
                </span>
              </div>
              <div className="space-y-1.5">
                {status.endpoints.map((ep) => (
                  <div
                    key={ep.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      <span className="font-medium text-white truncate">
                        {ep.name}
                        {ep.isDefault ? ' (Default)' : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono-tabular text-[11px] text-[#9CA3AF]">
                      <span>
                        Up to {ep.maxBitDepth}-bit / {formatSampleRateKhz(ep.maxSampleRate)}
                      </span>
                      {ep.exclusiveSupported && (
                        <span className="inline-flex items-center gap-1 text-violet-300">
                          <ShieldCheck className="h-3 w-3" />
                          <span>Exclusive</span>
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Optional Companion Connection Form (for Windows Chrome/Edge browser users) */}
          {showCompanionForm && (
            <form
              onSubmit={(e) => void handleConnectCompanion(e)}
              className="rounded-2xl border border-white/12 bg-black/35 p-4 space-y-3"
            >
              <p className="text-xs text-[#D1D5DB] leading-relaxed">
                Start{' '}
                <code className="font-mono-tabular text-white">{downloadInfo.filename}</code>{' '}
                locally and paste its loopback URL and session token below.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="url"
                  required
                  value={companionUrl}
                  onChange={(e) => setCompanionUrl(e.target.value)}
                  placeholder="http://127.0.0.1:17821"
                  aria-label="Local WASAPI engine loopback URL"
                  className="rounded-xl border border-white/15 bg-black/50 px-3 py-2 font-mono-tabular text-xs text-white placeholder:text-[#9CA3AF] focus:border-white/40 focus:outline-none"
                />
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#9CA3AF]" />
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={companionToken}
                    onChange={(e) => setCompanionToken(e.target.value)}
                    placeholder="Session token"
                    aria-label="Local WASAPI engine session token"
                    className="w-full rounded-xl border border-white/15 bg-black/50 pl-8 pr-3 py-2 font-mono-tabular text-xs text-white placeholder:text-[#9CA3AF] focus:border-white/40 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCompanionForm(false)}
                  className="rounded-full px-3.5 py-1.5 text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors disabled:opacity-50"
                >
                  {isBusy ? 'Connecting…' : 'Connect Engine'}
                </button>
              </div>
            </form>
          )}

          {(formNotice || status.error) && (
            <p className="text-xs text-amber-200/90 leading-relaxed" role="status">
              {formNotice || status.error}
            </p>
          )}
        </div>
      )}

      {dialogPortal}
    </div>
  );
}
