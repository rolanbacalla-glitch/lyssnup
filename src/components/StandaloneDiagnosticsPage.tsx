import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Info,
  Pause,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  debugLogger,
  useDebugLogs,
  type DebugCategory,
  type DebugLogEntry,
  type DebugSeverity,
  type SelfCheckItem,
  type ServerDiagnosticsResponse,
} from '../services/debugLogger';

interface StandaloneDiagnosticsPageProps {
  onExitToPlayer: () => void;
}

type StandaloneTab = 'client' | 'server' | 'system';
type SeverityFilter = 'all' | 'issues' | 'fatal' | 'error' | 'warn' | 'info';

const CATEGORY_LABELS: Record<DebugCategory, string> = {
  crash: 'Crash',
  playback: 'Playback',
  network: 'Network',
  integration: 'Integration',
  storage: 'Storage',
  console: 'Console',
  implementation: 'Implementation',
};

function formatClockTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

function severityLabel(severity: DebugSeverity): string {
  switch (severity) {
    case 'fatal':
      return 'Fatal Crash';
    case 'error':
      return 'Error';
    case 'warn':
      return 'Warning';
    case 'info':
      return 'Implementation';
  }
}

function SeverityGlyph({ severity }: { severity: DebugSeverity }) {
  if (severity === 'fatal' || severity === 'error') {
    return severity === 'fatal' ? (
      <ShieldAlert className="h-4 w-4 text-rose-500 shrink-0" aria-hidden="true" />
    ) : (
      <AlertOctagon className="h-4 w-4 text-rose-500 shrink-0" aria-hidden="true" />
    );
  }
  if (severity === 'warn') {
    return <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" aria-hidden="true" />;
  }
  return <Info className="h-4 w-4 text-sky-500 shrink-0" aria-hidden="true" />;
}

export function StandaloneDiagnosticsPage({
  onExitToPlayer,
}: StandaloneDiagnosticsPageProps) {
  const logs = useDebugLogs();
  const [activeTab, setActiveTab] = useState<StandaloneTab>('client');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<DebugCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [recordingEnabled, setRecordingEnabled] = useState<boolean>(() =>
    debugLogger.isEnabled()
  );
  const [serverData, setServerData] = useState<ServerDiagnosticsResponse | null>(null);
  const [isLoadingServer, setIsLoadingServer] = useState(false);
  const [selfChecks, setSelfChecks] = useState<SelfCheckItem[] | null>(null);
  const [isRunningCheck, setIsRunningCheck] = useState(false);
  const [copied, setCopied] = useState(false);

  const bootErrorsCount = useMemo(() => {
    if (typeof window === 'undefined') return 0;
    const bootErrors = (
      window as unknown as { __VERLUNE_BOOT_ERRORS__?: unknown[] }
    ).__VERLUNE_BOOT_ERRORS__;
    return Array.isArray(bootErrors) ? bootErrors.length : 0;
  }, []);

  const loadServerLogs = useCallback(async () => {
    setIsLoadingServer(true);
    try {
      const data = await debugLogger.fetchServerDiagnostics();
      setServerData(data);
    } finally {
      setIsLoadingServer(false);
    }
  }, []);

  useEffect(() => {
    void loadServerLogs();
  }, [loadServerLogs]);

  const counts = useMemo(() => {
    let fatal = 0;
    let error = 0;
    let warn = 0;
    let info = 0;
    for (const item of logs) {
      if (item.severity === 'fatal') fatal += 1;
      else if (item.severity === 'error') error += 1;
      else if (item.severity === 'warn') warn += 1;
      else info += 1;
    }
    return { fatal, error, warn, info, total: logs.length };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (severityFilter === 'issues') {
        if (entry.severity !== 'fatal' && entry.severity !== 'error' && entry.severity !== 'warn') {
          return false;
        }
      } else if (severityFilter !== 'all' && entry.severity !== severityFilter) {
        return false;
      }
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        entry.message.toLowerCase().includes(q) ||
        entry.source.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        (entry.stack?.toLowerCase().includes(q) ?? false) ||
        (entry.componentStack?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [categoryFilter, logs, searchQuery, severityFilter]);

  const filteredServerEntries = useMemo(() => {
    const entries = serverData?.entries ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (item) =>
        item.message.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q) ||
        (item.path?.toLowerCase().includes(q) ?? false)
    );
  }, [searchQuery, serverData?.entries]);

  const runtimeSnapshot = useMemo(() => debugLogger.getRuntimeSnapshot(), [logs.length]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleRecording = () => {
    const next = !recordingEnabled;
    debugLogger.setEnabled(next);
    setRecordingEnabled(next);
  };

  const handleRunSelfCheck = async () => {
    setIsRunningCheck(true);
    setActiveTab('system');
    try {
      const res = await debugLogger.runSelfCheck();
      setSelfChecks(res);
      void loadServerLogs();
    } finally {
      setIsRunningCheck(false);
    }
  };

  const handleCopyReport = async () => {
    const markdown = debugLogger.buildMarkdownReport(serverData);
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadJson = () => {
    const bundle = debugLogger.buildExportBundle(serverData);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `verlune-diagnostics-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleClear = async () => {
    if (activeTab === 'server') {
      await debugLogger.clearServerDiagnostics();
      await loadServerLogs();
    } else {
      debugLogger.clear();
    }
  };

  const handleDownloadRawServerText = async () => {
    const text = await debugLogger.fetchServerDiagnosticsText();
    if (!text) return;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `verlune-server-diagnostics-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const renderClientLogRow = (entry: DebugLogEntry) => {
    const isExpanded = expandedIds.has(entry.id);
    const hasDetails = Boolean(
      entry.stack || entry.componentStack || entry.context || entry.activeTrackSummary
    );

    return (
      <div
        key={entry.id}
        className="border-b border-white/10 last:border-b-0 transition-colors hover:bg-white/[0.03]"
      >
        <button
          type="button"
          onClick={() => hasDetails && toggleExpand(entry.id)}
          className={`w-full px-4 py-3 text-left flex items-start gap-3 ${
            hasDetails ? 'cursor-pointer' : 'cursor-default'
          }`}
        >
          <div className="mt-0.5">
            <SeverityGlyph severity={entry.severity} />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#9CA3AF]">
              <span className="font-mono-tabular">{formatClockTime(entry.lastSeenAt)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-white">{severityLabel(entry.severity)}</span>
              <span aria-hidden="true">·</span>
              <span>{CATEGORY_LABELS[entry.category]}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular truncate max-w-[220px]">{entry.source}</span>
              {entry.count > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular font-semibold text-amber-500">
                    ×{entry.count}
                  </span>
                </>
              )}
            </div>
            <p className="text-xs sm:text-[13px] text-white/95 break-words leading-relaxed">
              {entry.message}
            </p>
          </div>
          {hasDetails && (
            <span className="mt-0.5 text-[#9CA3AF] shrink-0">
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </span>
          )}
        </button>

        {isExpanded && hasDetails && (
          <div className="px-4 pb-3.5 pl-11 space-y-2.5 text-[11px]">
            {entry.activeTrackSummary && (
              <p className="text-[#9CA3AF]">
                <span className="font-semibold text-white/80">Active Track:</span>{' '}
                {entry.activeTrackSummary}
              </p>
            )}
            {entry.context && (
              <pre className="overflow-x-auto rounded-xl bg-black/45 border border-white/10 p-2.5 font-mono-tabular text-[11px] text-white/85 whitespace-pre-wrap break-words">
                {JSON.stringify(entry.context, null, 2)}
              </pre>
            )}
            {entry.stack && (
              <pre className="overflow-x-auto rounded-xl bg-black/45 border border-white/10 p-2.5 font-mono-tabular text-[11px] text-white/85 whitespace-pre-wrap break-words">
                {entry.stack}
              </pre>
            )}
            {entry.componentStack && (
              <pre className="overflow-x-auto rounded-xl bg-black/45 border border-white/10 p-2.5 font-mono-tabular text-[11px] text-[#D1D5DB] whitespace-pre-wrap break-words">
                {entry.componentStack}
              </pre>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="verlune-diagnostics-standalone min-h-screen bg-[#070709] text-white flex flex-col">
      <header className="border-b border-white/10 bg-[#0b0c10]/90 px-4 sm:px-8 py-4">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2.5">
              <Activity className="h-5 w-5 text-white shrink-0" />
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-[-0.02em] text-white truncate">
                Verlune Standalone Diagnostics
              </h1>
            </div>
            <p className="text-xs text-[#9CA3AF] font-mono-tabular">
              Direct recovery route (/diagnostics) · {counts.fatal} crashes · {counts.error}{' '}
              errors · {counts.warn} warnings · {counts.info} implementations
              {bootErrorsCount > 0 ? ` · ${bootErrorsCount} pre-boot` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:shrink-0">
            <button
              type="button"
              onClick={handleToggleRecording}
              className="verlune-chrome-btn inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white hover:bg-white/12 transition-colors whitespace-nowrap shrink-0"
            >
              {recordingEnabled ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>Recording On</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Paused</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onExitToPlayer}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Open Verlune Player</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 sm:px-8 py-5 gap-4">
        {/* Controls & Filters */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3">
            <div className="grid w-full grid-cols-3 sm:inline-flex sm:w-auto items-center gap-1 rounded-xl bg-black/35 border border-white/10 p-1">
              {(
                [
                  {
                    id: 'client',
                    shortLabel: `Client (${counts.total})`,
                    fullLabel: `Client Events (${counts.total})`,
                  },
                  {
                    id: 'server',
                    shortLabel: `Server (${serverData?.entryCount ?? 0})`,
                    fullLabel: `Server Relay (${serverData?.entryCount ?? 0})`,
                  },
                  {
                    id: 'system',
                    shortLabel: 'Self-Check',
                    fullLabel: 'Runtime & Self-Check',
                  },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center justify-center rounded-lg px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap min-w-0 truncate ${
                      active
                        ? 'bg-white text-[#070709] font-semibold'
                        : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    <span className="sm:hidden truncate">{tab.shortLabel}</span>
                    <span className="hidden sm:inline">{tab.fullLabel}</span>
                  </button>
                );
              })}
            </div>

            {activeTab !== 'system' && (
              <div className="relative w-full sm:flex-1 sm:min-w-[200px] sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#9CA3AF]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter message, stack, source..."
                  className="w-full rounded-xl bg-black/35 border border-white/15 pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#9CA3AF] focus:border-white/40 focus:outline-none"
                />
              </div>
            )}
          </div>

          {activeTab === 'client' && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'issues', label: 'Problems & Failures' },
                    { id: 'fatal', label: 'Crashes' },
                    { id: 'error', label: 'Errors' },
                    { id: 'warn', label: 'Warnings' },
                    { id: 'info', label: 'Implementations' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSeverityFilter(f.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      severityFilter === f.id
                        ? 'bg-white/20 text-white border border-white/30'
                        : 'bg-white/[0.04] text-[#9CA3AF] border border-transparent hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as DebugCategory | 'all')}
                className="rounded-lg bg-black/40 border border-white/15 px-2.5 py-1 text-[11px] text-white focus:outline-none"
              >
                <option value="all">All Categories</option>
                <option value="crash">Crash</option>
                <option value="playback">Playback</option>
                <option value="network">Network</option>
                <option value="integration">Integration</option>
                <option value="storage">Storage</option>
                <option value="console">Console</option>
                <option value="implementation">Implementation</option>
              </select>
            </div>
          )}
        </div>

        {/* Log Container */}
        <div className="flex-1 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02] flex flex-col min-h-[360px]">
          <div className="flex-1 overflow-y-auto">
            {activeTab === 'client' && (
              <>
                {filteredLogs.length === 0 ? (
                  <div className="flex min-h-[280px] flex-col items-center justify-center p-8 text-center space-y-2">
                    <CheckCircle2 className="h-8 w-8 text-emerald-400/80" />
                    <p className="font-display text-sm font-semibold text-white">
                      No matching client diagnostic events
                    </p>
                    <p className="max-w-md text-xs text-[#9CA3AF]">
                      Pre-React boot crashes, React ErrorBoundary captures, runtime exceptions, failed requests, and audio fallbacks are stored locally and shown here even if the main app cannot render.
                    </p>
                  </div>
                ) : (
                  <div>{filteredLogs.map(renderClientLogRow)}</div>
                )}
              </>
            )}

            {activeTab === 'server' && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-2.5 text-xs text-[#9CA3AF]">
                  <span className="font-mono-tabular">
                    {serverData
                      ? `Node ${serverData.nodeVersion} · Uptime ${serverData.uptimeSeconds}s · ${serverData.environment}`
                      : 'Connecting to /api/diagnostics...'}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void handleDownloadRawServerText()}
                      className="text-xs font-medium text-white/80 hover:text-white hover:underline"
                    >
                      Download Raw Text
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadServerLogs()}
                      disabled={isLoadingServer}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-white hover:underline disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${isLoadingServer ? 'animate-spin' : ''}`}
                      />
                      <span>Refresh</span>
                    </button>
                  </div>
                </div>

                {filteredServerEntries.length === 0 ? (
                  <div className="flex min-h-[260px] flex-col items-center justify-center p-8 text-center space-y-2">
                    <Server className="h-8 w-8 text-[#9CA3AF]/70" />
                    <p className="font-display text-sm font-semibold text-white">
                      No server relay events recorded
                    </p>
                    <p className="max-w-md text-xs text-[#9CA3AF]">
                      Persisted backend errors and relayed client fatal crash beacons appear here.
                    </p>
                  </div>
                ) : (
                  filteredServerEntries.map((item) => (
                    <div
                      key={item.id}
                      className="border-b border-white/10 px-5 py-3 space-y-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#9CA3AF]">
                        <span className="font-mono-tabular">
                          {formatClockTime(item.lastSeenAt)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-white uppercase">
                          {item.severity}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">{item.source}</span>
                        {item.statusCode && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">HTTP {item.statusCode}</span>
                          </>
                        )}
                        {item.path && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">{item.path}</span>
                          </>
                        )}
                        {item.count > 1 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular font-semibold text-amber-500">
                              ×{item.count}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-white/95 break-words">{item.message}</p>
                      {item.context && (
                        <pre className="overflow-x-auto rounded-xl bg-black/45 border border-white/10 p-2 font-mono-tabular text-[11px] text-white/85 whitespace-pre-wrap break-words">
                          {JSON.stringify(item.context, null, 2)}
                        </pre>
                      )}
                      {item.stack && (
                        <pre className="overflow-x-auto rounded-xl bg-black/45 border border-white/10 p-2 font-mono-tabular text-[11px] text-white/85 whitespace-pre-wrap break-words">
                          {item.stack}
                        </pre>
                      )}
                      {item.componentStack && (
                        <pre className="overflow-x-auto rounded-xl bg-black/45 border border-white/10 p-2 font-mono-tabular text-[11px] text-[#D1D5DB] whitespace-pre-wrap break-words">
                          {item.componentStack}
                        </pre>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'system' && (
              <div className="p-5 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-sm font-semibold text-white">
                      Out-of-Band Health &amp; Self-Check
                    </h2>
                    <p className="text-xs text-[#9CA3AF]">
                      Verify localStorage persistence, Web Audio initialization, and backend relay reachability without mounting the main app.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRunSelfCheck()}
                    disabled={isRunningCheck}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isRunningCheck ? 'animate-spin' : ''}`}
                    />
                    <span>{isRunningCheck ? 'Running Probes...' : 'Run Self-Check'}</span>
                  </button>
                </div>

                {selfChecks && (
                  <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-black/25">
                    {selfChecks.map((check) => (
                      <div
                        key={check.id}
                        className="flex items-center justify-between gap-4 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-white">{check.label}</p>
                          <p className="text-[#9CA3AF] break-words">{check.detail}</p>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 font-mono-tabular">
                          <span className="text-[11px] text-[#9CA3AF]">{check.durationMs}ms</span>
                          <span
                            className={`font-semibold uppercase text-[11px] ${
                              check.status === 'pass'
                                ? 'text-emerald-400'
                                : check.status === 'warn'
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                            }`}
                          >
                            {check.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 rounded-2xl border border-white/10 bg-black/25 p-4 text-xs">
                  <div className="flex justify-between gap-3">
                    <span className="text-[#9CA3AF]">Route</span>
                    <span className="font-mono-tabular text-white">{runtimeSnapshot.urlPath}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#9CA3AF]">Viewport</span>
                    <span className="font-mono-tabular text-white">{runtimeSnapshot.viewport}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#9CA3AF]">Online</span>
                    <span className="font-mono-tabular text-white">
                      {runtimeSnapshot.online ? 'Yes' : 'Offline'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#9CA3AF]">AudioContext API</span>
                    <span className="font-mono-tabular text-white">
                      {runtimeSnapshot.audioContextSupported ? 'Supported' : 'Unavailable'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#9CA3AF]">Service Worker</span>
                    <span className="font-mono-tabular text-white">
                      {runtimeSnapshot.serviceWorkerControlled ? 'Active' : 'Uncontrolled'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#9CA3AF]">DevTools Hook</span>
                    <span className="font-mono-tabular text-white">window.__VERLUNE_DEBUG__</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="verlune-chrome-btn inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copied ? 'Copied Report' : 'Copy Report'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadJson}
              className="verlune-chrome-btn inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRunSelfCheck()}
              disabled={isRunningCheck}
              className="verlune-chrome-btn inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRunningCheck ? 'animate-spin' : ''}`}
              />
              <span>Run Self-Check</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleClear()}
            className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/12 px-3.5 py-2 text-xs font-medium text-rose-500 hover:bg-rose-500/20 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{activeTab === 'server' ? 'Clear Server Logs' : 'Clear Client Logs'}</span>
          </button>
        </div>
      </main>
    </div>
  );
}
