const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  nativeImage,
  session,
  shell,
} = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_URL = 'https://lyssnup.rolanbacalla.online';
const LOCAL_BRIDGE_URL = 'http://127.0.0.1:3000';

let mainWindow = null;
let tray = null;
let bridgeProcess = null;
let bridgeState = {
  enabled: false,
  running: false,
  url: LOCAL_BRIDGE_URL,
};
let nowPlayingState = {
  title: 'Verlune',
  artist: 'Ready to play',
  isPlaying: false,
};
let isQuitting = false;

function resolveTargetUrl() {
  const cliFlag = process.argv.find((arg) => arg.startsWith('--url='));
  const raw = cliFlag
    ? cliFlag.slice(6).trim()
    : (process.env.VERLUNE_URL || DEFAULT_URL).trim();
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

function shouldStartBundledBridge() {
  return (
    process.argv.includes('--with-bridge') ||
    process.env.VERLUNE_BUNDLED_BRIDGE === '1' ||
    process.env.VERLUNE_BUNDLED_BRIDGE === 'true'
  );
}

function resolveTrayIcon() {
  const candidates = [
    path.join(process.resourcesPath || '', 'icon-192.png'),
    path.join(__dirname, '..', 'public', 'icon-192.png'),
    path.join(__dirname, '..', 'public', 'apple-touch-icon.png'),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      const img = nativeImage.createFromPath(candidate);
      if (!img.isEmpty()) {
        return img.resize({ width: 18, height: 18 });
      }
    }
  }
  return nativeImage.createEmpty();
}

function sendMediaCommand(command) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('verlune:media-command', command);
}

function startBundledBridge() {
  const repoRoot = path.resolve(__dirname, '..');
  const serverEntry = path.join(repoRoot, 'server.ts');
  if (!fs.existsSync(serverEntry)) {
    return;
  }
  bridgeState = { enabled: true, running: false, url: LOCAL_BRIDGE_URL };
  const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  bridgeProcess = spawn(npxBin, ['tsx', serverEntry], {
    cwd: repoRoot,
    env: { ...process.env, PORT: '3000', HOST: '127.0.0.1' },
    stdio: 'ignore',
    windowsHide: true,
  });
  bridgeProcess.on('spawn', () => {
    bridgeState.running = true;
    rebuildTrayMenu();
  });
  bridgeProcess.on('exit', () => {
    bridgeState.running = false;
    bridgeProcess = null;
    rebuildTrayMenu();
  });
}

function stopBundledBridge() {
  if (!bridgeProcess) return;
  try {
    bridgeProcess.kill('SIGTERM');
  } catch {
    // Ignore cleanup errors
  }
  bridgeProcess = null;
  bridgeState.running = false;
}

function rebuildTrayMenu() {
  if (!tray) return;
  const trackSummary = nowPlayingState.artist
    ? `${nowPlayingState.title} — ${nowPlayingState.artist}`
    : nowPlayingState.title;

  tray.setToolTip(`Verlune · ${trackSummary.slice(0, 80)}`);

  const menu = Menu.buildFromTemplate([
    {
      label: trackSummary.slice(0, 48),
      enabled: false,
    },
    { type: 'separator' },
    {
      label: nowPlayingState.isPlaying ? 'Pause' : 'Play',
      click: () => sendMediaCommand('toggle-play'),
    },
    {
      label: 'Previous Track',
      click: () => sendMediaCommand('previous'),
    },
    {
      label: 'Next Track',
      click: () => sendMediaCommand('next'),
    },
    { type: 'separator' },
    {
      label: 'Toggle Living-Room Kiosk',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
        sendMediaCommand('toggle-kiosk');
      },
    },
    {
      label: bridgeState.running
        ? 'Local UPnP & Cast Bridge: Active'
        : 'Local UPnP & Cast Bridge: Standby',
      enabled: false,
    },
    { type: 'separator' },
    {
      label: mainWindow && mainWindow.isVisible() ? 'Hide Verlune' : 'Show Verlune',
      click: () => {
        if (!mainWindow) return;
        if (mainWindow.isVisible()) {
          mainWindow.hide();
        } else {
          mainWindow.show();
          mainWindow.focus();
        }
        rebuildTrayMenu();
      },
    },
    {
      label: 'Quit Verlune',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function registerGlobalMediaKeys() {
  const bindings = [
    ['MediaPlayPause', 'toggle-play'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'previous'],
    ['MediaStop', 'pause'],
  ];
  for (const [accelerator, command] of bindings) {
    try {
      globalShortcut.register(accelerator, () => sendMediaCommand(command));
    } catch {
      // OS or another player may already hold this media shortcut
    }
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function createWindow() {
  const targetUrl = resolveTargetUrl();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#070709',
    title: 'Verlune — Spatial Web Media Player',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Keep running in the tray mini-player when the user closes the window
  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
      rebuildTrayMenu();
    }
  });

  mainWindow.on('show', rebuildTrayMenu);
  mainWindow.on('hide', rebuildTrayMenu);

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

  // Open external links (Spotify/Google OAuth popups stay allowed; unrelated links open in OS browser)
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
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

  void mainWindow.loadURL(targetUrl);
}

ipcMain.on('verlune:now-playing', (_event, payload) => {
  if (!payload || typeof payload !== 'object') return;
  nowPlayingState = {
    title:
      typeof payload.title === 'string' && payload.title.trim()
        ? payload.title.trim().slice(0, 120)
        : 'Verlune',
    artist:
      typeof payload.artist === 'string' ? payload.artist.trim().slice(0, 120) : '',
    isPlaying: Boolean(payload.isPlaying),
  };
  rebuildTrayMenu();
});

ipcMain.handle('verlune:get-bridge-status', () => ({ ...bridgeState }));

app.whenReady().then(() => {
  if (shouldStartBundledBridge()) {
    startBundledBridge();
  }
  createWindow();

  tray = new Tray(resolveTrayIcon());
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
      mainWindow.focus();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  rebuildTrayMenu();
  registerGlobalMediaKeys();

  app.on('activate', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    } else {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  stopBundledBridge();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopBundledBridge();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
