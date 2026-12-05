import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as Sentry from '@sentry/react';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { VisualizerLabApp } from './components/visualizer-lab/VisualizerLabApp';
import { handleBrowserOAuthCallbackIfPresent } from './services/spotifyService';
import './index.css';

const glitchtipDsn = import.meta.env.VITE_GLITCHTIP_DSN;
if (glitchtipDsn) {
  Sentry.init({
    dsn: glitchtipDsn,
    environment: import.meta.env.MODE,
  });
}

function isVisualizerLabRoute(): boolean {
  const path = window.location.pathname;
  if (path === '/visualizer-lab' || path === '/visualizer-lab/') {
    return true;
  }
  const params = new URLSearchParams(window.location.search);
  return params.get('view') === 'visualizer-lab';
}

function RootShell() {
  const [inLab, setInLab] = useState<boolean>(() => isVisualizerLabRoute());

  useEffect(() => {
    const syncRoute = () => {
      setInLab(isVisualizerLabRoute());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('verlune:navigate', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('verlune:navigate', syncRoute);
    };
  }, []);

  if (inLab) {
    return (
      <VisualizerLabApp
        onExitToPlayer={() => {
          window.history.pushState(null, '', '/');
          window.dispatchEvent(new Event('verlune:navigate'));
        }}
      />
    );
  }

  return <App />;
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
}

if (!handleBrowserOAuthCallbackIfPresent()) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <RootShell />
      </ErrorBoundary>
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
