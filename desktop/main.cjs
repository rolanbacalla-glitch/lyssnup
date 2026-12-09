const { app, BrowserWindow, desktopCapturer, session, shell } = require('electron');
const path = require('node:path');

const DEFAULT_URL = 'https://lyssnup.rolanbacalla.online';

function resolveTargetUrl() {
  const cliFlag = process.argv.find((arg) => arg.startsWith('--url='));
  const raw = cliFlag ? cliFlag.slice(6).trim() : (process.env.VERLUNE_URL || DEFAULT_URL).trim();
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Fallback below
  }
  return DEFAULT_URL;
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function createWindow() {
  const targetUrl = resolveTargetUrl();
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#070709',
    title: 'Verlune (Dev) — Spatial Web Media Player',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Silently grant display media requests with OS loopback audio and zero browser sharing banner
  session.defaultSession.setDisplayMediaRequestHandler(
    (_request, callback) => {
      desktopCapturer
        .getSources({ types: ['screen'] })
        .then((sources) => {
          const primaryScreen = sources[0];
          if (!primaryScreen) {
            callback({});
            return;
          }
          callback({
            video: primaryScreen,
            audio: 'loopback',
          });
        })
        .catch(() => {
          callback({});
        });
    },
    { useSystemPicker: false }
  );

  // Open external links (e.g. Spotify/Google OAuth popups stay allowed; unrelated links open in OS browser)
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      const targetOrigin = new URL(targetUrl).origin;
      const isAuthPopup =
        parsed.origin === targetOrigin ||
        parsed.hostname.endsWith('spotify.com') ||
        parsed.hostname.endsWith('google.com') ||
        parsed.hostname.endsWith('firebaseapp.com');
      if (isAuthPopup) {
        return { action: 'allow' };
      }
    } catch {
      // Ignore parse errors
    }
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  void win.loadURL(targetUrl);
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
