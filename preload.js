const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  runCommand: (command, options = {}) => ipcRenderer.invoke('run-command', command, null, options),
  listDeletableUsers: () => ipcRenderer.invoke('list-deletable-users'),
  deleteLocalUser: (userName) => ipcRenderer.invoke('delete-local-user', userName),
  cancelCommand: () => ipcRenderer.send('cancel-command'),
  onSystemStats: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('system-stats', listener);
    return () => ipcRenderer.removeListener('system-stats', listener);
  },
  getBlockedLocalUsers: () => ipcRenderer.invoke('get-blocked-local-users'),
  runTrackedCommand: (command, trackingId, options = {}) => ipcRenderer.invoke('run-command', command, trackingId, options),
  onCommandProgress: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('command-progress', listener);
    return () => ipcRenderer.removeListener('command-progress', listener);
  },
  runSpeedTest: () => ipcRenderer.invoke('run-speed-test'),
  cancelSpeedTest: () => ipcRenderer.send('cancel-speed-test'),
  onSpeedTestProgress: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('speed-test-progress', listener);
    return () => ipcRenderer.removeListener('speed-test-progress', listener);
  },
  saveTextFile: (options) => ipcRenderer.invoke('save-text-file', options),
  selectFolder: (options) => ipcRenderer.invoke('select-folder', options),
  getSystemDiagnostics: (options) => ipcRenderer.invoke('get-system-diagnostics', options),
  repairSystemIssues: (issueType) => ipcRenderer.invoke('repair-system-issues', issueType),
  onRepairProgress: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('repair-progress', listener);
    return () => ipcRenderer.removeListener('repair-progress', listener);
  },
  setDiagnosticSchedule: (intervalHours) => ipcRenderer.invoke('set-diagnostic-schedule', intervalHours),
  getDiagnosticSchedule: () => ipcRenderer.invoke('get-diagnostic-schedule'),
  recordCompletedAiCommand: (cmd) => ipcRenderer.invoke('record-completed-ai-command', cmd),
  openCleanmgr: () => ipcRenderer.invoke('open-cleanmgr'),
  openStorageSense: () => ipcRenderer.invoke('open-storagesense'),
  exportSystemReportPDF: (reportType = 'technical', extraData = {}) => ipcRenderer.invoke('export-system-report-pdf', reportType, extraData),
  generateServiceOrderHtml: (extraData = {}) => ipcRenderer.invoke('generate-service-order-html', extraData),
  openFilePath: (targetPath) => ipcRenderer.invoke('open-file-path', targetPath),
  showItemInFolder: (targetPath) => ipcRenderer.invoke('show-item-in-folder', targetPath),
  checkInternetConnection: () => ipcRenderer.invoke('check-internet-connection'),
  getAiKeyStatus: () => ipcRenderer.invoke('get-ai-key-status'),
  saveAiUserKey: (key) => ipcRenderer.invoke('save-ai-user-key', key),
  getGeminiModels: () => ipcRenderer.invoke('get-gemini-models'),
  geminiAnalyze: (options) => ipcRenderer.invoke('gemini-analyze-diagnostics', options),
  onAiProgress: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('ai-analysis-progress', listener);
    return () => ipcRenderer.removeListener('ai-analysis-progress', listener);
  },
  resetSystemMaintenance: () => ipcRenderer.invoke('reset-system-maintenance'),
  installThermalDriver: () => ipcRenderer.invoke('install-thermal-driver'),
  getAdminStatus: () => ipcRenderer.invoke('get-admin-status'),
  relaunchAsAdmin: () => ipcRenderer.invoke('relaunch-as-admin'),
  checkAppUpdate: (force = false) => ipcRenderer.invoke('check-app-update', force),
  installAppUpdate: () => ipcRenderer.invoke('install-app-update'),
  cancelAppUpdate: () => ipcRenderer.invoke('cancel-app-update'),
  openUpdateDownload: (url) => ipcRenderer.invoke('open-external-update-url', url),
  onAppUpdateProgress: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('app-update-progress', listener);
    return () => ipcRenderer.removeListener('app-update-progress', listener);
  },
  closeWindow: () => ipcRenderer.send('close-window')
})
