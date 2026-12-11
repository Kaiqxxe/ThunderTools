const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  runCommand: (command, options = {}) => ipcRenderer.invoke('run-command', command, null, options),
  listDeletableUsers: () => ipcRenderer.invoke('list-deletable-users'),
  deleteLocalUser: (userName) => ipcRenderer.invoke('delete-local-user', userName),
  cancelCommand: () => ipcRenderer.send('cancel-command'),
  onSystemStats: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_, data) => callback(data);
    ipcRenderer.on('system-stats', listener);
    return () => ipcRenderer.removeListener('system-stats', listener);
  },
  setDashboardActive: (active) => ipcRenderer.send('telemetry:set-dashboard-active', Boolean(active)),
  getBlockedLocalUsers: () => ipcRenderer.invoke('get-blocked-local-users'),
  runTrackedCommand: (command, trackingId, options = {}) => ipcRenderer.invoke('run-command', command, trackingId, options),
  onCommandProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_, data) => callback(data);
    ipcRenderer.on('command-progress', listener);
    return () => ipcRenderer.removeListener('command-progress', listener);
  },
  runSpeedTest: () => ipcRenderer.invoke('run-speed-test'),
  cancelSpeedTest: () => ipcRenderer.send('cancel-speed-test'),
  onSpeedTestProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_, data) => callback(data);
    ipcRenderer.on('speed-test-progress', listener);
    return () => ipcRenderer.removeListener('speed-test-progress', listener);
  },
  saveTextFile: (options) => ipcRenderer.invoke('save-text-file', options),
  selectFolder: (options) => ipcRenderer.invoke('select-folder', options),
  getSystemDiagnostics: (options) => ipcRenderer.invoke('get-system-diagnostics', options),
  repairSystemIssues: (issueType) => ipcRenderer.invoke('repair-system-issues', issueType),
  onRepairProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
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
    if (typeof callback !== 'function') return () => {};
    const listener = (_, data) => callback(data);
    ipcRenderer.on('ai-analysis-progress', listener);
    return () => ipcRenderer.removeListener('ai-analysis-progress', listener);
  },
  resetSystemMaintenance: () => ipcRenderer.invoke('reset-system-maintenance'),
  installThermalDriver: () => ipcRenderer.invoke('install-thermal-driver'),
  getAdminStatus: () => ipcRenderer.invoke('get-admin-status'),
  relaunchAsAdmin: () => ipcRenderer.invoke('relaunch-as-admin'),
  relaunchApp: () => ipcRenderer.invoke('relaunch-app'),
  checkAppUpdate: (force = false) => ipcRenderer.invoke('check-app-update', force),
  openAppUpdateWindow: (info = null) => ipcRenderer.invoke('open-app-update-window', info),
  onAppUpdateStatusSync: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_, info) => callback(info);
    ipcRenderer.on('app:update-status-sync', listener);
    return () => ipcRenderer.removeListener('app:update-status-sync', listener);
  },
  installAppUpdate: () => ipcRenderer.invoke('install-app-update'),
  cancelAppUpdate: () => ipcRenderer.invoke('cancel-app-update'),
  openUpdateDownload: (url) => ipcRenderer.invoke('open-external-update-url', url),
  notifyNativeAppUpdate: (info) => ipcRenderer.invoke('notify-native-app-update', info),
  onTriggerUpdateAction: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_, info) => callback(info);
    ipcRenderer.on('app:trigger-update-action', listener);
    return () => ipcRenderer.removeListener('app:trigger-update-action', listener);
  },
  openExternalUrl: (url) => ipcRenderer.invoke('open-external-url', url),
  onAppUpdateProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_, data) => callback(data);
    ipcRenderer.on('app-update-progress', listener);
    return () => ipcRenderer.removeListener('app-update-progress', listener);
  },
  closeWindow: () => ipcRenderer.send('close-window'),
  setTitleBarTheme: (theme) => ipcRenderer.send('window:set-titlebar-theme', theme),
  openSpoolerAgentSettings: () => ipcRenderer.invoke('spooler-agent:open-settings'),
  onOpenSpoolerAgentSettings: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('spooler-agent:show-settings', listener);
    return () => ipcRenderer.removeListener('spooler-agent:show-settings', listener);
  },
  getSpoolerAgentSettings: () => ipcRenderer.invoke('spooler-agent:settings:get'),
  saveSpoolerAgentSettings: (settings) => ipcRenderer.invoke('spooler-agent:settings:save', settings),
  checkSpoolerAgent: () => ipcRenderer.invoke('spooler-agent:check'),
  restartSpoolerService: () => ipcRenderer.invoke('spooler-agent:restart-service'),
  repairSpoolerQueue: (action) => ipcRenderer.invoke('spooler-agent:repair', action),
  cancelSpoolerJob: (jobId) => ipcRenderer.invoke('spooler-agent:cancel-job', jobId),
  testPrinterConnection: (printerName = '', options = {}) => ipcRenderer.invoke('spooler-agent:test-connection', printerName, options),
  getSpoolerAgentState: () => ipcRenderer.invoke('spooler-agent:get-state'),
  onSpoolerAgentUpdate: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_, state) => callback(state);
    ipcRenderer.on('spooler-agent:update', listener);
    return () => ipcRenderer.removeListener('spooler-agent:update', listener);
  },

  // ── Módulo de Manutenção Preventiva de Cabeçotes CMYK & Widget Desktop ──
  printerMaintenance: {
    getState: () => ipcRenderer.invoke('printer-maintenance:get-state'),
    listPrinters: () => ipcRenderer.invoke('printer-maintenance:list-printers'),
    repairSpoolerEnvironment: () => ipcRenderer.invoke('printer-maintenance:repair-spooler-env'),
    checkPrinterOnline: (printerName) => ipcRenderer.invoke('printer-maintenance:check-online', printerName),
    getSystemMetrics: () => ipcRenderer.invoke('printer-maintenance:get-metrics'),
    updateSettings: (partial) => ipcRenderer.invoke('printer-maintenance:update-settings', partial),
    selectCustomFile: () => ipcRenderer.invoke('printer-maintenance:select-custom-file'),
    selectHeaderLogo: () => ipcRenderer.invoke('printer-maintenance:select-header-logo'),
    getCustomHeader: () => ipcRenderer.invoke('printer-maintenance:get-custom-header'),
    executeSilentPurge: (trigger = 'manual') => ipcRenderer.invoke('printer-maintenance:execute-purge', trigger),
    clearHistory: () => ipcRenderer.invoke('printer-maintenance:clear-history'),
    openPurgePreview: () => ipcRenderer.invoke('printer-maintenance:open-preview'),
    checkRecentPrintActivity: (opts = {}) => ipcRenderer.invoke('printer-maintenance:check-recent-activity', opts),
    enablePrintServiceLog: () => ipcRenderer.invoke('printer-maintenance:enable-print-log'),
    recordCalibrationVerdict: (payload) => ipcRenderer.invoke('printer-maintenance:record-calibration', payload),
    getReportSummary: () => ipcRenderer.invoke('printer-maintenance:get-report-summary'),
    exportReport: (opts = {}) => ipcRenderer.invoke('printer-maintenance:export-report', opts),
    onStateUpdate: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_, payload) => callback(payload);
      ipcRenderer.on('printer-maintenance:state-update', listener);
      return () => ipcRenderer.removeListener('printer-maintenance:state-update', listener);
    },
    onNavigateTab: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_, tabName) => callback(tabName);
      ipcRenderer.on('app:navigate-tab', listener);
      return () => ipcRenderer.removeListener('app:navigate-tab', listener);
    }
  }
})
