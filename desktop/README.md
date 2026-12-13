# Verlune Desktop App (`v2.0`)

Standalone Electron desktop wrapper for **macOS**, **Windows**, and **Linux** with:

- **Native Global Media Keys**: System-wide `Play/Pause`, `Next`, `Previous`, and `Stop` keys work even when Verlune is minimized or unfocused.
- **System Tray Mini-Player**: Live track title tooltip, Play/Pause/Prev/Next controls, Living-Room Kiosk shortcut, and background tray persistence on close.
- **Zero-Config Bundled UPnP/DLNA & Cast Bridge**: Optional local Express/LAN bridge (`--with-bridge` or `VERLUNE_BUNDLED_BRIDGE=1`) bound safely to `127.0.0.1:3000`.
- **Silent OS Loopback VU & FFT**: Native `setDisplayMediaRequestHandler({ audio: 'loopback' })` with zero browser tab-sharing banners.

## Quick Start

```bash
cd desktop
npm install
npm start
```

Launch with the local bundled UPnP/DLNA & Cast bridge:

```bash
npm run start:local
```

Or target any custom Verlune host:

```bash
VERLUNE_URL=http://localhost:3000 npm start
```

## Building Signed Installers (`electron-builder`)

```bash
# macOS (arm64 + x64 DMG & ZIP)
npm run dist:mac

# Windows (NSIS installer & portable .exe)
npm run dist:win

# Linux (AppImage & .deb)
npm run dist:linux
```

### Code Signing & Notarization Environment Variables

Set these in CI (never commit credentials to the repository):

- **macOS**: `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`
- **Windows**: `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` (or Azure Trusted Signing / DigiCert KeyLocker)
