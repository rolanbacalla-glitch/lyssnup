const { contextBridge, ipcRenderer } = require('electron');

const VALID_MEDIA_COMMANDS = new Set([
  'toggle-play',
  'pause',
  'next',
  'previous',
  'toggle-kiosk',
]);

contextBridge.exposeInMainWorld('__VERLUNE_DESKTOP__', {
  isElectron: true,
  silentLoopbackAvailable: true,
  platform: process.platform,
  version: '2.0.0',
  onMediaCommand(callback) {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, command) => {
      if (typeof command === 'string' && VALID_MEDIA_COMMANDS.has(command)) {
        callback(command);
      }
    };
    ipcRenderer.on('verlune:media-command', listener);
    return () => ipcRenderer.removeListener('verlune:media-command', listener);
  },
  updateNowPlaying(meta) {
    if (!meta || typeof meta !== 'object') return;
    ipcRenderer.send('verlune:now-playing', {
      title: typeof meta.title === 'string' ? meta.title.slice(0, 120) : 'Verlune',
      artist: typeof meta.artist === 'string' ? meta.artist.slice(0, 120) : '',
      isPlaying: Boolean(meta.isPlaying),
    });
  },
  getBridgeStatus() {
    return ipcRenderer.invoke('verlune:get-bridge-status');
  },
  getWasapiStatus() {
    return ipcRenderer.invoke('verlune:get-wasapi-status');
  },
  restartWasapiEngine() {
    return ipcRenderer.invoke('verlune:restart-wasapi');
  },
});
