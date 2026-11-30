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
}
