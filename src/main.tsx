import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { handleBrowserOAuthCallbackIfPresent } from './services/spotifyService';
import './index.css';

if (!handleBrowserOAuthCallbackIfPresent()) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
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
