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
