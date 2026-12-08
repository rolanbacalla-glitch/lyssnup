const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('__VERLUNE_DESKTOP__', {
  isElectron: true,
  silentLoopbackAvailable: true,
  platform: process.platform,
});
