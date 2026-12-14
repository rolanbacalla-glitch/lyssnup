import { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  debugLogger,
  type ServerDiagnosticsResponse,
} from '../services/debugLogger';
import { hasLocalDiagnosticsOwnerSession } from '../services/diagnosticsAccess';
import {
  isBootStabilityConfirmed,
  markEarlyBootCrashObserved,
  reportEarlyReactCrash,
  triggerSafeModeReset,
} from '../utils/bootRecoveryBridge';
import { isChunkLoadError, triggerGuardedChunkReload } from '../utils/lazyWithRetry';

interface ErrorBoundaryProps {
  children: ReactNode;
  onOpenStandaloneDiagnostics?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  detail?: string;
  componentStack?: string;
  copied?: boolean;
  showInspector?: boolean;
  serverData?: ServerDiagnosticsResponse | null;
  loadingServer?: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    copied: false,
    showInspector: false,
    serverData: null,
    loadingServer: false,
  };

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
    if (isChunkLoadError(error) && triggerGuardedChunkReload()) {
      return;
    }
    const detail = `${error.name}: ${error.message}\n${(error.stack ?? '').split('\n').slice(1, 7).join('\n')}`;
    this.setState({
      detail,
      componentStack: info.componentStack ?? undefined,
      copied: false,
    });
    debugLogger.crash('ErrorBoundary', `${error.name}: ${error.message}`, error, {
      componentStack: info.componentStack ?? undefined,
    });
    if (import.meta.env.VITE_GLITCHTIP_DSN) {
      void import('@sentry/react')
        .then((Sentry) => {
          Sentry.captureException(error, {
            contexts: { react: { componentStack: info.componentStack } },
          });
        })
        .catch(() => {
          // Ignore Sentry forwarding failure
        });
    }
    if (!isBootStabilityConfirmed()) {
      markEarlyBootCrashObserved();
      void reportEarlyReactCrash(
        'ErrorBoundary',
        `${error.name}: ${error.message}`,
        error.stack
      );
    }
  }

  componentDidMount(): void {
    window.addEventListener('keydown', this.handleCrashKeyDown);
  }

  componentWillUnmount(): void {
    window.removeEventListener('keydown', this.handleCrashKeyDown);
  }

  private handleCrashKeyDown = (e: KeyboardEvent): void => {
    if (!this.state.hasError || !hasLocalDiagnosticsOwnerSession()) return;
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      this.handleOpenStandaloneDiagnostics();
    }
  };

  private handleOpenStandaloneDiagnostics = (): void => {
    this.setState({ hasError: false });
    if (this.props.onOpenStandaloneDiagnostics) {
      this.props.onOpenStandaloneDiagnostics();
      return;
    }
    window.history.pushState(null, '', '/diagnostics');
    window.dispatchEvent(new Event('verlune:navigate'));
  };

  private handleToggleInspector = (): void => {
    const nextOpen = !this.state.showInspector;
    this.setState({ showInspector: nextOpen });
    if (nextOpen && !this.state.serverData && !this.state.loadingServer) {
      this.setState({ loadingServer: true });
      void debugLogger
        .fetchServerDiagnostics()
        .then((data) => {
          this.setState({ serverData: data, loadingServer: false });
        })
        .catch(() => {
          this.setState({ loadingServer: false });
        });
    }
  };

  private handleCopyCrashReport = async (): Promise<void> => {
    const markdown = debugLogger.buildMarkdownReport(this.state.serverData ?? null);
    try {
      await navigator.clipboard.writeText(markdown);
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 2500);
    } catch {
      // Clipboard fallback unavailable
    }
  };

  private handleDownloadCrashReport = (): void => {
    const bundle = debugLogger.buildExportBundle(this.state.serverData ?? null);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `verlune-crash-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const canAccessDiagnostics = hasLocalDiagnosticsOwnerSession();
    const recentLogs =
      canAccessDiagnostics && this.state.showInspector ? debugLogger.getSnapshot().slice(0, 25) : [];
    const snapshot =
      canAccessDiagnostics && this.state.showInspector ? debugLogger.getRuntimeSnapshot() : null;

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#070709] text-white p-6">
        <div className="tvos-glass-elevated w-full max-w-2xl rounded-3xl border border-white/15 p-6 text-center space-y-4 shadow-2xl">
          <h1 className="font-display text-xl font-bold tracking-tight text-white">
            Something went wrong
          </h1>
          <p className="text-sm text-[#9CA3AF]">
            {canAccessDiagnostics
              ? 'An unexpected error occurred and has been recorded in Verlune Diagnostics. You can inspect full diagnostics right here without opening Settings.'
              : 'An unexpected error occurred while loading the player. Please reload Verlune to continue.'}
          </p>
          {canAccessDiagnostics && this.state.detail && (
            <pre className="max-h-48 overflow-auto rounded-xl bg-black/50 border border-white/10 p-3 text-left font-mono-tabular text-[11px] leading-snug text-white/85 whitespace-pre-wrap break-words">
              {this.state.detail}
            </pre>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {canAccessDiagnostics && (
              <>
                <button
                  type="button"
                  onClick={this.handleToggleInspector}
                  className="inline-flex h-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] px-4 text-xs font-medium text-white hover:bg-white/15 transition-colors"
                >
                  {this.state.showInspector ? 'Hide Diagnostics' : 'Inspect Diagnostics'}
                </button>
                <button
                  type="button"
                  onClick={this.handleOpenStandaloneDiagnostics}
                  className="inline-flex h-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] px-4 text-xs font-medium text-white hover:bg-white/15 transition-colors"
                >
                  Open /diagnostics
                </button>
                <button
                  type="button"
                  onClick={() => void this.handleCopyCrashReport()}
                  className="inline-flex h-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] px-4 text-xs font-medium text-white hover:bg-white/15 transition-colors"
                >
                  {this.state.copied ? 'Crash Report Copied' : 'Copy Crash Report'}
                </button>
                <button
                  type="button"
                  onClick={this.handleDownloadCrashReport}
                  className="inline-flex h-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] px-4 text-xs font-medium text-white hover:bg-white/15 transition-colors"
                >
                  Download JSON
                </button>
              </>
            )}
            <button
              type="button"
              onClick={triggerSafeModeReset}
              className="inline-flex h-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] px-4 text-xs font-medium text-white hover:bg-white/15 transition-colors"
            >
              Safe Mode Reset
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-10 items-center justify-center rounded-full bg-white px-5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
            >
              Reload Verlune
            </button>
          </div>

          {canAccessDiagnostics && this.state.showInspector && (
            <div className="mt-4 space-y-3 rounded-2xl border border-white/10 bg-black/40 p-4 text-left">
              {snapshot && (
                <div className="text-[11px] font-mono-tabular text-[#9CA3AF] flex flex-wrap gap-x-4 gap-y-1">
                  <span>Theme: {snapshot.theme}</span>
                  <span>Viewport: {snapshot.viewport}</span>
                  <span>Track: {snapshot.activeTrackSummary}</span>
                  <span>Output: {snapshot.activeOutputSummary}</span>
                </div>
              )}

              {this.state.componentStack && (
                <div>
                  <p className="text-[11px] font-semibold text-white/85 mb-1">
                    React Component Stack
                  </p>
                  <pre className="max-h-32 overflow-auto rounded-xl bg-black/50 border border-white/10 p-2.5 font-mono-tabular text-[11px] text-[#D1D5DB] whitespace-pre-wrap break-words">
                    {this.state.componentStack}
                  </pre>
                </div>
              )}

              <div>
                <p className="text-[11px] font-semibold text-white/85 mb-1">
                  Recent Client Breadcrumbs ({recentLogs.length})
                </p>
                <div className="max-h-48 overflow-auto divide-y divide-white/10 rounded-xl bg-black/50 border border-white/10">
                  {recentLogs.map((item) => (
                    <div key={item.id} className="px-3 py-2 text-[11px] space-y-0.5">
                      <div className="font-mono-tabular text-[#9CA3AF]">
                        [{item.severity.toUpperCase()}] [{item.category}] {item.source} ·{' '}
                        {item.lastSeenAt}
                        {item.count > 1 ? ` (×${item.count})` : ''}
                      </div>
                      <div className="text-white/90 break-words">{item.message}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold text-white/85 mb-1">
                  Server Relay Logs{' '}
                  {this.state.loadingServer
                    ? '(loading...)'
                    : this.state.serverData
                      ? `(${this.state.serverData.entryCount})`
                      : '(unavailable)'}
                </p>
                {this.state.serverData && this.state.serverData.entries.length > 0 && (
                  <div className="max-h-36 overflow-auto divide-y divide-white/10 rounded-xl bg-black/50 border border-white/10">
                    {this.state.serverData.entries.slice(0, 12).map((srv) => (
                      <div key={srv.id} className="px-3 py-2 text-[11px] space-y-0.5">
                        <div className="font-mono-tabular text-[#9CA3AF]">
                          [{srv.severity.toUpperCase()}] {srv.source} · {srv.lastSeenAt}
                        </div>
                        <div className="text-white/90 break-words">{srv.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }
}
