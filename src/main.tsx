import { StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './hooks/usePWAInstall';
import App from './App';
import { CrashKeeperBoundary } from './components/CrashKeeperBoundary';
import { ErrorBoundary } from './components/ErrorBoundary';
import { initCrashKeeper } from './services/crashKeeper';
import { debugLogger } from './services/debugLogger';
import { verifyDiagnosticsOwnerSession } from './services/diagnosticsAccess';
import { confirmBootHealthyIfStable } from './utils/bootRecoveryBridge';
import { lazyWithRetry, triggerGuardedChunkReload } from './utils/lazyWithRetry';

const StandaloneDiagnosticsPage = lazyWithRetry(() =>
  import('./components/StandaloneDiagnosticsPage').then((m) => ({
    default: m.StandaloneDiagnosticsPage,
  }))
);
const VisualizerLabApp = lazyWithRetry(() =>
  import('./components/visualizer-lab/VisualizerLabApp').then((m) => ({
    default: m.VisualizerLabApp,
  }))
);
const LegalDocumentPage = lazyWithRetry(() =>
  import('./components/LegalDocumentPage').then((m) => ({
    default: m.LegalDocumentPage,
  }))
);
import { handleBrowserOAuthCallbackIfPresent } from './services/spotifyService';
import { installTapGestureFeedback } from './utils/tapGestureFeedback';
import './index.css';

const glitchtipDsn = import.meta.env.VITE_GLITCHTIP_DSN;
if (glitchtipDsn) {
  void import('@sentry/react').then((Sentry) => {
    Sentry.init({
      dsn: glitchtipDsn,
      environment: import.meta.env.MODE,
    });
  });
}

debugLogger.installGlobalDiagnostics();
initCrashKeeper();
installTapGestureFeedback();

type RootRouteMode =
  | 'player'
  | 'lab'
  | 'diagnostics'
  | 'privacy'
  | 'terms'
  | 'cookies'
  | 'attribution'
  | 'accessibility';

function isPrivacyRoute(): boolean {
  const path = window.location.pathname.toLowerCase();
  return path === '/privacy' || path === '/privacy/' || path === '/privacy-policy';
}

function isTermsRoute(): boolean {
  const path = window.location.pathname.toLowerCase();
  return path === '/terms' || path === '/terms/' || path === '/terms-of-service';
}

function isCookiesRoute(): boolean {
  const path = window.location.pathname.toLowerCase();
  return path === '/cookies' || path === '/cookies/' || path === '/cookie-policy';
}

function isAttributionRoute(): boolean {
  const path = window.location.pathname.toLowerCase();
  return (
    path === '/attribution' ||
    path === '/attribution/' ||
    path === '/attributions' ||
    path === '/copyright' ||
    path === '/dmca'
  );
}

function isAccessibilityRoute(): boolean {
  const path = window.location.pathname.toLowerCase();
  return path === '/accessibility' || path === '/accessibility/';
}

function isVisualizerLabRoute(): boolean {
  const path = window.location.pathname;
  if (path === '/visualizer-lab' || path === '/visualizer-lab/') {
    return true;
  }
  const params = new URLSearchParams(window.location.search);
  return params.get('view') === 'visualizer-lab';
}

function isDiagnosticsRoute(): boolean {
  const path = window.location.pathname;
  if (path === '/diagnostics' || path === '/diagnostics/') {
    return true;
  }
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'diagnostics') {
    return true;
  }
  return window.location.hash === '#diagnostics';
}

function resolveRootRoute(): RootRouteMode {
  if (isPrivacyRoute()) return 'privacy';
  if (isTermsRoute()) return 'terms';
  if (isCookiesRoute()) return 'cookies';
  if (isAttributionRoute()) return 'attribution';
  if (isAccessibilityRoute()) return 'accessibility';
  if (isDiagnosticsRoute()) return 'diagnostics';
  if (isVisualizerLabRoute()) return 'lab';
  return 'player';
}

function navigateRootTo(path: string): void {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new Event('verlune:navigate'));
}

function OwnerDiagnosticsGate({ onExitToPlayer }: { onExitToPlayer: () => void }) {
  const [status, setStatus] = useState<'checking' | 'authorized' | 'denied'>('checking');

  useEffect(() => {
    let active = true;
    void verifyDiagnosticsOwnerSession().then((ok) => {
      if (!active) return;
      setStatus(ok ? 'authorized' : 'denied');
    });
    return () => {
      active = false;
    };
  }, []);

  if (status === 'checking') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#070709] text-white/70 text-sm">
        Verifying session…
      </div>
    );
  }

  if (status === 'denied') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#070709] text-white p-6">
        <div className="w-full max-w-md rounded-3xl border border-white/15 bg-white/[0.04] p-6 text-center space-y-4">
          <h1 className="font-display text-lg font-semibold text-white">
            Restricted Console
          </h1>
          <p className="text-sm text-[#9CA3AF]">
            This diagnostics console is only available when signed in with the authorised owner account in Settings.
          </p>
          <button
            type="button"
            onClick={onExitToPlayer}
            className="inline-flex h-10 items-center justify-center rounded-full bg-white px-5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
          >
            Return to Verlune
          </button>
        </div>
      </div>
    );
  }

  return (
    <Suspense fallback={<div className="min-h-screen bg-[#070709]" />}>
      <StandaloneDiagnosticsPage onExitToPlayer={onExitToPlayer} />
    </Suspense>
  );
}

function RootShell() {
  const [routeMode, setRouteMode] = useState<RootRouteMode>(() => resolveRootRoute());

  useEffect(() => {
    (window as unknown as { __VERLUNE_APP_MOUNTED__?: boolean }).__VERLUNE_APP_MOUNTED__ = true;
    const bootSplash = document.getElementById('verlune-boot-splash');
    let splashRemoveTimer: number | undefined;
    if (bootSplash) {
      bootSplash.style.pointerEvents = 'none';
      bootSplash.style.opacity = '0';
      splashRemoveTimer = window.setTimeout(() => {
        bootSplash.remove();
      }, 220);
    }
    const stabilityTimer = window.setTimeout(() => {
      void confirmBootHealthyIfStable().then((revertInfo) => {
        if (revertInfo?.fromReleaseId) {
          debugLogger.warn(
            'implementation',
            'AutoRollback',
            `Recovered silently to release ${revertInfo.toReleaseId} after startup crash on ${revertInfo.fromReleaseId}`,
            {
              fromReleaseId: revertInfo.fromReleaseId,
              toReleaseId: revertInfo.toReleaseId,
              reason: revertInfo.reason,
            }
          );
        }
      });
    }, 6000);
    const syncRoute = () => {
      setRouteMode(resolveRootRoute());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('verlune:navigate', syncRoute);
    return () => {
      if (splashRemoveTimer !== undefined) window.clearTimeout(splashRemoveTimer);
      window.clearTimeout(stabilityTimer);
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('verlune:navigate', syncRoute);
    };
  }, []);

  if (
    routeMode === 'privacy' ||
    routeMode === 'terms' ||
    routeMode === 'cookies' ||
    routeMode === 'attribution' ||
    routeMode === 'accessibility'
  ) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#070709]" />}>
        <LegalDocumentPage
          documentType={routeMode}
          onNavigate={(path) => navigateRootTo(path)}
        />
      </Suspense>
    );
  }

  // Rendered outside App and its ErrorBoundary so diagnostics work for the verified owner even when App crashes
  if (routeMode === 'diagnostics') {
    return <OwnerDiagnosticsGate onExitToPlayer={() => navigateRootTo('/listen')} />;
  }

  return (
    <ErrorBoundary onOpenStandaloneDiagnostics={() => navigateRootTo('/diagnostics')}>
      {routeMode === 'lab' ? (
        <Suspense fallback={<div className="min-h-screen bg-[#070709]" />}>
          <VisualizerLabApp onExitToPlayer={() => navigateRootTo('/listen')} />
        </Suspense>
      ) : (
        <App />
      )}
    </ErrorBoundary>
  );
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const isEditableTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof Element)) return false;
    const tag = target.tagName;
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const type = (target as HTMLInputElement).type;
      return type !== 'range' && type !== 'button' && type !== 'checkbox' && type !== 'radio';
    }
    return Boolean(target.closest('[contenteditable="true"]'));
  };

  const blockContextMenu = (e: Event) => {
    e.preventDefault();
  };

  const blockRightMouseButton = (e: MouseEvent) => {
    if (e.button === 2) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const blockSelectStart = (e: Event) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  };

  const blockInternalDrag = (e: DragEvent) => {
    e.preventDefault();
  };

  document.addEventListener('contextmenu', blockContextMenu, { capture: true });
  document.addEventListener('mousedown', blockRightMouseButton, { capture: true });
  document.addEventListener('pointerdown', blockRightMouseButton as EventListener, { capture: true });
  document.addEventListener('mouseup', blockRightMouseButton, { capture: true });
  document.addEventListener('auxclick', blockRightMouseButton, { capture: true });
  document.addEventListener('selectstart', blockSelectStart, { capture: true });
  document.addEventListener('dragstart', blockInternalDrag, { capture: true });
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    triggerGuardedChunkReload();
  });
}

if (!handleBrowserOAuthCallbackIfPresent()) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <CrashKeeperBoundary>
        <RootShell />
      </CrashKeeperBoundary>
    </StrictMode>
  );

  if ('serviceWorker' in navigator) {
    if (import.meta.env.PROD) {
      const registerSw = () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {
          // Ignore service worker registration errors in unsupported contexts
        });
      };
      if (document.readyState === 'complete') {
        registerSw();
      } else {
        window.addEventListener('load', registerSw, { once: true });
      }
    } else {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => undefined);
    }
  }
}
