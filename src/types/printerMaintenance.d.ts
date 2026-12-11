/**
 * ThunderTools — Tipagens TypeScript do módulo de Manutenção Preventiva
 * de Cabeçotes de Impressão Colorida & Widget Multi-Aba.
 *
 * Arquivo consumido apenas como tipagem (JSDoc `@ts-check` / `import('./src/types/printerMaintenance')`).
 * Não é executado em runtime. O schema validado em runtime vive em `thunderStore.js`
 * (`sanitizePrinterMaintenance`) e deve espelhar estes tipos — em especial
 * `customHeaderTitle` / `customHeaderLogoDataUrl` (cabeçalho personalizado
 * do teste de impressão, null = padrão ThunderTools).
 */

export type PurgeCycleIntervalDays = 5 | 7 | 10 | 15;

export type PurgeTriggerSource = 'manual' | 'auto' | 'widget' | 'tray';

export type PurgeOutcome = 'success' | 'aborted_offline' | 'error' | 'smart_skip';

export type DocumentMode = 'default' | 'custom';

export type PurgeProfile = 'standard' | 'epson-ecotank' | 'canon-megatank' | 'hp-inktank' | 'deep-clean';

export type CalibrationChannelStatus = 'ok' | 'warn' | 'fail';

export interface CalibrationVerdictEntry {
  id: string;
  timestamp: number;
  printerName: string;
  profile: PurgeProfile;
  channels: {
    c: CalibrationChannelStatus;
    m: CalibrationChannelStatus;
    y: CalibrationChannelStatus;
    k: CalibrationChannelStatus;
  };
  overallStatus: CalibrationChannelStatus;
  note: string;
  photoDataUrl: string | null;
}

export interface RecentPrintActivitySummary {
  success: boolean;
  checkedAt: number;
  logEnabled: boolean;
  hasRecentActivity: boolean;
  lastActivityTimestamp: number | null;
  lastDocumentName: string | null;
  lastUserName: string | null;
  recentRealPrintCount: number;
  recentPagesTotal: number;
  error?: string;
}

/**
 * Cabeçalho personalizado do teste de impressão (folha A4 de purga).
 * `null` em ambos os campos = cabeçalho padrão ThunderTools.
 */
export interface CustomHeader {
  /** Nome / marca a exibir no topo da folha A4. Máx. 64 caracteres. Null = "ThunderTools". */
  title: string | null;
  /**
   * Logomarca como data URL (`data:image/<png|jpeg|webp|svg+xml|gif|bmp|ico>;base64,...`).
   * Null = sem logomarca (só o nome). O arquivo original é limitado a 512 KB
   * no seletor do Main Process; a data URL nunca guarda o caminho do arquivo.
   */
  logoDataUrl: string | null;
}

/** Resultado do seletor de logomarca do cabeçalho (Main Process). */
export interface SelectHeaderLogoResult {
  canceled: boolean;
  /** Data URL da imagem escolhida. Só presente quando `canceled` é false. */
  dataUrl?: string | null;
  /** Nome do arquivo escolhido (só para exibição). */
  fileName?: string | null;
  /** Mensagem de erro legível, quando a escolha foi rejeitada (tipo/tamanho). */
  error?: string;
}

export interface PrinterUsageStats {
  printCount: number;
  firstTrackedAt: number;
}

export interface PrinterMaintenanceSettings {
  selectedPrinter: string | null;
  cycleIntervalDays: PurgeCycleIntervalDays;
  lastPurgeTimestamp: number;
  autoPrintEnabled: boolean;
  documentMode: DocumentMode;
  customFilePath: string | null;
  startWithWindows: boolean;
  widgetEnabled: boolean;
  verificationEnabled: boolean;
  hideWarnings: boolean;
  /** Habilita alertas e elevação do Widget em falhas de impressão/Spooler. */
  errorAlertsEnabled?: boolean;
  /** Nome personalizado do cabeçalho da folha de purga. Null = "ThunderTools". */
  customHeaderTitle: string | null;
  /** Logomarca do cabeçalho como data URL. Null = sem logomarca. */
  customHeaderLogoDataUrl: string | null;
  /** Economia inteligente de tinta via Event ID 307 (PrintService/Operational). */
  smartInkSaverEnabled?: boolean;
  /** Perfil de purga/calibração CMYK ou por linha de impressora tanque. */
  purgeProfile?: PurgeProfile;
  widgetPosition: { x: number; y: number } | null;
  purgeHistory: PurgeHistoryEntry[];
  printerStats?: Record<string, PrinterUsageStats>;
  calibrationLogs?: CalibrationVerdictEntry[];
}

export interface ThunderToolsStore {
  printerMaintenance: PrinterMaintenanceSettings;
}

export interface PurgeHistoryEntry {
  id: string;
  timestamp: number;
  printerName: string;
  documentMode: DocumentMode;
  customFileName: string | null;
  trigger: PurgeTriggerSource;
  outcome: PurgeOutcome;
  message: string;
}

export interface PurgeCycleStatus {
  hasPrinter: boolean;
  neverPurged: boolean;
  isOverdue: boolean;
  cycleIntervalDays: PurgeCycleIntervalDays;
  lastPurgeTimestamp: number;
  nextPurgeTimestamp: number | null;
  daysRemaining: number;
  hoursRemaining: number;
  progressPercent: number;
}

export interface PrinterHardwareInspection {
  found: boolean;
  online: boolean;
  spoolerRunning: boolean;
  workOffline: boolean;
  printerStatus: number;
  printerState: number;
  detectedErrorState: number;
  statusLabel: string;
  /** Presente quando `online` é false (motivo legível do aborto). */
  reason?: string;
}

export interface WindowsPrinterDevice {
  name: string;
  driverName: string;
  portName: string;
  isDefault: boolean;
  workOffline: boolean;
  printerStatus: number;
  printerState: number;
  detectedErrorState: number;
  online: boolean;
  statusLabel: string;
  source: 'wmi' | 'registry';
}

export interface SystemMetrics {
  cpu: number;
  ram: number;
  freeDisk: number;
  /** Opcional: só presente nas versões que medem o disco total (statfs / WMI Size). */
  totalDisk?: number;
  /** Opcional: percentual de espaço livre em C:, quando medido. */
  freeDiskPercent?: number;
  uptimeHours: number;
  spoolerHealthy: boolean;
}

export interface SilentPurgeResult {
  success: boolean;
  timestamp?: number;
  abortedOffline?: boolean;
  error?: string;
}

export interface PrinterMaintenanceBroadcastPayload {
  settings: PrinterMaintenanceSettings;
  cycle: PurgeCycleStatus;
  printerHealth: PrinterHardwareInspection | null;
  metrics: SystemMetrics;
  isPurging: boolean;
  recentPrintActivity?: RecentPrintActivitySummary | null;
  lastAlert: {
    type: 'info' | 'success' | 'warning' | 'error';
    message: string;
    timestamp: number;
  } | null;
}

export interface WidgetBridgeApi {
  getState: () => Promise<PrinterMaintenanceBroadcastPayload>;
  getSystemMetrics: () => Promise<SystemMetrics>;
  executeSilentPurge: () => Promise<SilentPurgeResult>;
  openMainPrinterTab: () => Promise<{ success: boolean }>;
  hideWidget: () => Promise<{ success: boolean; state: PrinterMaintenanceBroadcastPayload }>;
  resumeVerification: () => Promise<{ success: boolean; state: PrinterMaintenanceBroadcastPayload }>;
  getSpoolerAgentState: () => Promise<any>;
  checkSpoolerAgent: () => Promise<{ success: boolean; state?: any; error?: string }>;
  repairSpoolerQueue: (action: string) => Promise<{ success: boolean; state?: any; message?: string }>;
  openSpoolerAgentSettings: () => Promise<{ success: boolean; error?: string }>;
  listPrinters: () => Promise<{ success: boolean; printers: WindowsPrinterDevice[] }>;
  selectPrinter: (printerName: string) => Promise<{ success: boolean; state?: PrinterMaintenanceBroadcastPayload; agentState?: any; error?: string }>;
  thunderIaDiagnose: (printerName?: string) => Promise<any>;
  thunderIaApplyFix: (fixAction: string, printerName?: string) => Promise<any>;
  onSpoolerAgentUpdate: (callback: (state: any) => void) => () => void;
  refreshPrinterHealth: (printerName?: string) => Promise<{ online: boolean; details: PrinterHardwareInspection }>;
  onStateUpdate: (callback: (payload: PrinterMaintenanceBroadcastPayload) => void) => () => void;
}
