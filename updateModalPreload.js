// @ts-check
/**
 * ThunderTools — Preload Isolado da Janela Central de Atualização (contextIsolation: true)
 */

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('updateModalApi', {
  getInitData: () => ipcRenderer.invoke('app-update-modal:get-data'),
  checkAppUpdate: (force = false) => ipcRenderer.invoke('check-app-update', force),
  installAppUpdate: () => ipcRenderer.invoke('install-app-update'),
  cancelAppUpdate: () => ipcRenderer.invoke('cancel-app-update'),
  openUpdateDownload: (url) => ipcRenderer.invoke('open-external-update-url', url),
  relaunchAsAdmin: () => ipcRenderer.invoke('relaunch-as-admin'),
  closeWindow: () => ipcRenderer.send('app-update-modal:close'),
  onData: (cb) => subscribe('app-update-modal:set-data', cb),
  onThemeChange: (cb) => subscribe('app-update-modal:theme', cb),
  onProgress: (cb) => subscribe('app-update-progress', cb)
});
