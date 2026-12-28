const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('semurniDesktop', {
  isDesktop: true,
  platform: process.platform,
  retryConnection: () => ipcRenderer.send('app:retry'),
  openSettings: () => ipcRenderer.send('app:open-settings'),
  getConfig: () => ipcRenderer.invoke('app:get-config'),
  saveConfig: (newUrl) => ipcRenderer.invoke('app:save-config', newUrl),
  resetConfig: () => ipcRenderer.invoke('app:reset-config'),
  openExternal: (url) => ipcRenderer.send('app:open-external', url),
});
