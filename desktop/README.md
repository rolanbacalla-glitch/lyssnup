# Verlune Desktop Wrapper (Silent Live VU / FFT)

Runs Verlune in a standalone desktop window with **zero Chrome "Sharing this tab / Stop sharing" bar** by handling `getDisplayMedia` natively via Electron's `setDisplayMediaRequestHandler({ audio: 'loopback' })`.

## Quick Start

```bash
cd desktop
npm install
npm start
```

By default this opens `https://lyssnup.rolanbacalla.online`. To launch against a local dev server or another host:

```bash
VERLUNE_URL=http://localhost:3000 npm start
```

> **Note on Spotify Web Playback SDK DRM:** Standard Electron builds do not bundle Google's Widevine CDM. For Chrome/Edge & PWA playback with Spotify DRM + silent Live VU/FFT, use the companion **Chrome Extension (`chrome-extension/`)** instead—or play Spotify via Spotify Connect on your speakers/desktop app while Electron captures OS loopback audio silently.
