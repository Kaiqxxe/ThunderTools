// @ts-check
/**
 * ThunderTools — Preload Isolado do Widget Único de Desktop (contextIsolation: true)
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widgetApi', {
  getState: () => ipcRenderer.invoke('printer-maintenance:get-state'),
  getSystemMetrics: () => ipcRenderer.invoke('printer-maintenance:get-metrics'),
  executeSilentPurge: () => ipcRenderer.invoke('printer-maintenance:execute-purge', 'widget'),
  openMainPrinterTab: () => ipcRenderer.invoke('printer-maintenance:focus-main-printer-tab'),
  hideWidget: () => ipcRenderer.invoke('printer-maintenance:update-settings', { widgetEnabled: false }),
  resumeVerification: () => ipcRenderer.invoke('printer-maintenance:update-settings', { verificationEnabled: true, widgetEnabled: true }),
  getSpoolerAgentState: () => ipcRenderer.invoke('spooler-agent:get-state'),
  checkSpoolerAgent: () => ipcRenderer.invoke('spooler-agent:check'),
  repairSpoolerQueue: (action) => ipcRenderer.invoke('spooler-agent:repair', action),
  openSpoolerAgentSettings: () => ipcRenderer.invoke('spooler-agent:open-settings'),
  listPrinters: () => ipcRenderer.invoke('printer-maintenance:list-printers'),
  selectPrinter: (printerName) => ipcRenderer.invoke('widget:select-printer', printerName),
  thunderIaDiagnose: (printerName = '') => ipcRenderer.invoke('spooler-agent:thunder-ia-diagnose', printerName),
  thunderIaApplyFix: (fixAction, printerName = '') => ipcRenderer.invoke('spooler-agent:thunder-ia-fix', fixAction, printerName),
  onSpoolerAgentUpdate: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_, state) => callback(state);
    ipcRenderer.on('spooler-agent:update', listener);
    return () => ipcRenderer.removeListener('spooler-agent:update', listener);
  },
  refreshPrinterHealth: (printerName = '') => ipcRenderer.invoke('printer-maintenance:check-online', printerName),
  onStateUpdate: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_, payload) => callback(payload);
    ipcRenderer.on('printer-maintenance:state-update', listener);
    return () => ipcRenderer.removeListener('printer-maintenance:state-update', listener);
  }
});
