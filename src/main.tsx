import { StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { debugLogger } from './services/debugLogger';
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
installTapGestureFeedback();

type RootRouteMode = 'player' | 'lab' | 'diagnostics';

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
  if (isDiagnosticsRoute()) return 'diagnostics';
  if (isVisualizerLabRoute()) return 'lab';
  return 'player';
}

function navigateRootTo(path: string): void {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new Event('verlune:navigate'));
}

function RootShell() {
  const [routeMode, setRouteMode] = useState<RootRouteMode>(() => resolveRootRoute());

  useEffect(() => {
    (window as unknown as { __VERLUNE_APP_MOUNTED__?: boolean }).__VERLUNE_APP_MOUNTED__ = true;
    const syncRoute = () => {
      setRouteMode(resolveRootRoute());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('verlune:navigate', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('verlune:navigate', syncRoute);
    };
  }, []);

  // Rendered outside App and its ErrorBoundary so diagnostics work even when App crashes
  if (routeMode === 'diagnostics') {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#070709]" />}>
        <StandaloneDiagnosticsPage onExitToPlayer={() => navigateRootTo('/')} />
      </Suspense>
    );
  }

  return (
    <ErrorBoundary onOpenStandaloneDiagnostics={() => navigateRootTo('/diagnostics')}>
      {routeMode === 'lab' ? (
        <Suspense fallback={<div className="min-h-screen bg-[#070709]" />}>
          <VisualizerLabApp onExitToPlayer={() => navigateRootTo('/')} />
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
      <RootShell />
    </StrictMode>
  );

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Ignore service worker registration errors in unsupported contexts
      });
    });
  }
}
