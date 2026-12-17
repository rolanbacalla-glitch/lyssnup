const {
  app,
  BrowserWindow,
  dialog,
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
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const DEFAULT_URL = 'https://lyssnup.rolanbacalla.online';
const LOCAL_BRIDGE_URL = 'http://127.0.0.1:3000';
const MAX_WASAPI_RESTARTS = 3;

let mainWindow = null;
let tray = null;
let bridgeProcess = null;
let bridgeState = {
  enabled: false,
  running: false,
  url: LOCAL_BRIDGE_URL,
};
let wasapiProcess = null;
let wasapiRestartCount = 0;
let wasapiRestartTimer = null;
let wasapiState = {
  available: false,
  running: false,
  consent: 'prompt', // 'prompt' | 'granted' | 'declined'
  platform: process.platform,
  url: '',
  wsUrl: '',
  token: '',
  error: null,
};

function getWasapiConsentPath() {
  return path.join(app.getPath('userData'), 'wasapi-consent.json');
}

function readWasapiConsent() {
  try {
    const raw = fs.readFileSync(getWasapiConsentPath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.decision === 'granted' || parsed.decision === 'declined')) {
      return parsed.decision;
    }
  } catch {
    // No saved consent yet
  }
  return null;
}

function writeWasapiConsent(decision) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(
      getWasapiConsentPath(),
      JSON.stringify({ decision, updatedAt: new Date().toISOString() }, null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal persistence error
  }
}

async function promptForWasapiConsentIfNeeded() {
  if (process.platform !== 'win32') return;
  const binaryPath = resolveWasapiBinaryPath();
  if (!binaryPath) {
    wasapiState.available = false;
    return;
  }
  wasapiState.available = true;

  const saved = readWasapiConsent();
  if (saved === 'granted') {
    wasapiState.consent = 'granted';
    await startWasapiEngine();
    rebuildTrayMenu();
    return;
  }
  if (saved === 'declined') {
    wasapiState.consent = 'declined';
    wasapiState.running = false;
    rebuildTrayMenu();
    return;
  }

  wasapiState.consent = 'prompt';
  const result = await dialog.showMessageBox(mainWindow || undefined, {
    type: 'question',
    title: 'Windows WASAPI Audio Engine',
    message: 'Enable Windows WASAPI Audio Support?',
    detail:
      'Verlune requires a local Windows helper file (verlune-audio-engine.exe) to provide bit-perfect WASAPI Exclusive Mode and automatic sample-rate switching.\n\n' +
      'This helper runs locally on your machine (127.0.0.1 only) with a per-session token and does not send any data externally.\n\n' +
      'Would you like to allow Verlune to install and run this helper, or continue using standard audio? You can change this decision at any time from the tray menu or Settings.',
    buttons: ['Enable WASAPI Support', 'Use Standard Audio'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });

  if (result.response === 0) {
    writeWasapiConsent('granted');
    wasapiState.consent = 'granted';
    await startWasapiEngine();
  } else {
    writeWasapiConsent('declined');
    wasapiState.consent = 'declined';
    wasapiState.running = false;
    wasapiState.error = null;
  }
  rebuildTrayMenu();
}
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

function resolveWasapiBinaryPath() {
  const envOverride = (process.env.VERLUNE_WASAPI_BIN || '').trim();
  const exeName = process.platform === 'win32' ? 'verlune-audio-engine.exe' : 'verlune-audio-engine';
  const candidates = [
    envOverride,
    path.join(process.resourcesPath || '', 'wasapi-engine', exeName),
    path.join(process.resourcesPath || '', exeName),
    path.join(__dirname, 'resources', 'win', process.arch, exeName),
    path.join(__dirname, '..', 'native', 'wasapi-engine', 'target', 'release', exeName),
    path.join(__dirname, '..', 'native', 'wasapi-engine', 'target', 'debug', exeName),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function findAvailableLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 17821;
      server.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(port);
      });
    });
  });
}

function stopWasapiEngine() {
  if (wasapiRestartTimer) {
    clearTimeout(wasapiRestartTimer);
    wasapiRestartTimer = null;
  }
  if (!wasapiProcess) {
    wasapiState.running = false;
    return;
  }
  const proc = wasapiProcess;
  wasapiProcess = null;
  try {
    proc.kill('SIGTERM');
  } catch {
    // Ignore cleanup errors
  }
  wasapiState.running = false;
}

async function startWasapiEngine() {
  if (process.platform !== 'win32' && !process.env.VERLUNE_WASAPI_BIN) {
    wasapiState = {
      available: false,
      running: false,
      platform: process.platform,
      url: '',
      wsUrl: '',
      token: '',
      error: null,
    };
    return wasapiState;
  }

  const binaryPath = resolveWasapiBinaryPath();
  if (!binaryPath) {
    wasapiState = {
      available: false,
      running: false,
      platform: process.platform,
      url: '',
      wsUrl: '',
      token: '',
      error: 'Native Windows WASAPI engine binary not bundled in this build',
    };
    rebuildTrayMenu();
    return wasapiState;
  }

  stopWasapiEngine();

  try {
    const port = await findAvailableLoopbackPort();
    const token = crypto.randomBytes(32).toString('hex');
    const url = `http://127.0.0.1:${port}`;
    const wsUrl = `ws://127.0.0.1:${port}/ws`;

    wasapiState = {
      available: true,
      running: false,
      platform: process.platform,
      url,
      wsUrl,
      token,
      error: null,
    };

    const child = spawn(binaryPath, ['--port', String(port), '--token', token], {
      cwd: path.dirname(binaryPath),
      env: { ...process.env, VERLUNE_WASAPI_PORT: String(port), VERLUNE_WASAPI_TOKEN: token },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    wasapiProcess = child;

    let stdoutBuffer = '';
    child.stdout?.on('data', (chunk) => {
      stdoutBuffer += chunk.toString('utf8');
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || '';
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          if (parsed && parsed.event === 'ready') {
            wasapiState.running = true;
            wasapiState.error = null;
            wasapiRestartCount = 0;
            if (typeof parsed.url === 'string') wasapiState.url = parsed.url;
            if (typeof parsed.wsUrl === 'string') wasapiState.wsUrl = parsed.wsUrl;
            rebuildTrayMenu();
          }
        } catch {
          // Ignore non-JSON log lines
        }
      }
    });

    child.stderr?.on('data', (chunk) => {
      const text = chunk.toString('utf8').trim();
      if (text) {
        wasapiState.error = text.slice(0, 240);
      }
    });

    child.on('spawn', () => {
      wasapiState.running = true;
      rebuildTrayMenu();
    });

    child.on('error', (err) => {
      wasapiState.running = false;
      wasapiState.error = err instanceof Error ? err.message : String(err);
      rebuildTrayMenu();
    });

    child.on('exit', (code) => {
      if (wasapiProcess === child) {
        wasapiProcess = null;
      }
      wasapiState.running = false;
      if (!isQuitting && code !== 0) {
        wasapiState.error = `WASAPI engine exited unexpectedly (code ${code ?? 'unknown'})`;
        if (wasapiRestartCount < MAX_WASAPI_RESTARTS) {
          wasapiRestartCount += 1;
          const delayMs = 1000 * wasapiRestartCount;
          wasapiRestartTimer = setTimeout(() => {
            wasapiRestartTimer = null;
            void startWasapiEngine();
          }, delayMs);
        }
      }
      rebuildTrayMenu();
    });
  } catch (err) {
    wasapiState.running = false;
    wasapiState.error = err instanceof Error ? err.message : 'Failed to launch WASAPI engine';
    rebuildTrayMenu();
  }

  return { ...wasapiState };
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
    ...(process.platform === 'win32' || wasapiState.available
      ? [
          {
            label: wasapiState.running
              ? 'Windows WASAPI Engine: Active'
              : 'Windows WASAPI Engine: Standby',
            enabled: false,
          },
        ]
      : []),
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
    ['VolumeUp', 'volume-up'],
    ['VolumeDown', 'volume-down'],
    ['VolumeMute', 'toggle-mute'],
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
ipcMain.handle('verlune:get-wasapi-status', () => ({ ...wasapiState }));
ipcMain.handle('verlune:restart-wasapi', async () => {
  writeWasapiConsent('granted');
  wasapiState.consent = 'granted';
  wasapiRestartCount = 0;
  return startWasapiEngine();
});

app.whenReady().then(() => {
  if (shouldStartBundledBridge()) {
    startBundledBridge();
  }
  createWindow();
  void promptForWasapiConsentIfNeeded();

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
  stopWasapiEngine();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopBundledBridge();
  stopWasapiEngine();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
