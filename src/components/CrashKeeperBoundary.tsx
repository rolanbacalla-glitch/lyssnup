import { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  getCurrentReleaseId,
  recordCrashEvent,
  resetCacheAndReload,
  resetCrashLoopState,
  type CrashLoopState,
} from '../services/crashKeeper';
import { triggerSafeModeReset } from '../utils/bootRecoveryBridge';
import { isChunkLoadError, triggerGuardedChunkReload } from '../utils/lazyWithRetry';

interface CrashKeeperBoundaryProps {
  children: ReactNode;
}

interface CrashKeeperBoundaryState {
  hasError: boolean;
  errorSummary?: string;
  loopState?: CrashLoopState;
  resettingCache: boolean;
}

export class CrashKeeperBoundary extends Component<
  CrashKeeperBoundaryProps,
  CrashKeeperBoundaryState
> {
  state: CrashKeeperBoundaryState = {
    hasError: false,
    resettingCache: false,
  };

  static getDerivedStateFromError(): Partial<CrashKeeperBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const chunkError = isChunkLoadError(error);
    const loopState = recordCrashEvent({
      kind: chunkError ? 'chunk_load_error' : 'react_boundary',
      source: 'CrashKeeperBoundary',
      message: `${error.name}: ${error.message}`,
      severity: 'fatal',
      stack: error.stack,
      componentStack: info.componentStack ?? undefined,
    });

    if (chunkError && !loopState.isCrashLoop && triggerGuardedChunkReload()) {
      return;
    }

    this.setState({
      errorSummary: `${error.name}: ${error.message}`,
      loopState,
    });
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleSafeMode = (): void => {
    resetCrashLoopState();
    triggerSafeModeReset();
  };

  private handleResetCacheAndReload = (): void => {
    if (this.state.resettingCache) return;
    this.setState({ resettingCache: true });
    void resetCacheAndReload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isCrashLoop = Boolean(this.state.loopState?.isCrashLoop);
    const releaseId = getCurrentReleaseId();

    return (
      <div
        role="alert"
        className="min-h-screen flex items-center justify-center bg-[#070709] text-white p-6"
      >
        <div className="w-full max-w-lg rounded-3xl border border-white/15 bg-white/[0.04] p-6 text-center space-y-4 shadow-2xl">
          <h1 className="font-display text-xl font-bold tracking-tight text-white">
            {isCrashLoop ? 'Verlune keeps crashing' : 'Verlune ran into a problem'}
          </h1>
          <p className="text-sm text-[#9CA3AF]">
            {isCrashLoop
              ? 'Repeated crashes have been detected in this session. Try Safe Mode or Reset Cache & Reload to recover cleanly.'
              : 'An unexpected error interrupted playback. Sanitised diagnostics have been recorded to help keep Verlune reliable.'}
          </p>

          {this.state.errorSummary && (
            <pre className="max-h-32 overflow-auto rounded-xl bg-black/50 border border-white/10 p-3 text-left font-mono text-[11px] leading-snug text-white/80 whitespace-pre-wrap break-words">
              {this.state.errorSummary}
            </pre>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleSafeMode}
              className="inline-flex h-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] px-4 text-xs font-medium text-white hover:bg-white/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              Safe Mode
            </button>
            <button
              type="button"
              onClick={this.handleResetCacheAndReload}
              disabled={this.state.resettingCache}
              className={
                isCrashLoop
                  ? 'inline-flex h-10 items-center justify-center rounded-full bg-white px-5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80'
                  : 'inline-flex h-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] px-4 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80'
              }
            >
              {this.state.resettingCache ? 'Clearing Cache…' : 'Reset Cache & Reload'}
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className={
                isCrashLoop
                  ? 'inline-flex h-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] px-4 text-xs font-medium text-white hover:bg-white/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80'
                  : 'inline-flex h-10 items-center justify-center rounded-full bg-white px-5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80'
              }
            >
              Reload Verlune
            </button>
          </div>

          <p className="text-[11px] text-white/70 font-mono">
            Release: {releaseId}
          </p>
        </div>
      </div>
    );
  }
}
