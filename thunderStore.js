// @ts-check
/**
 * ThunderTools — Persistência Estruturada e Atômica (Compatível com Schema electron-store)
 *
 * Mantém o schema `ThunderToolsStore` validado em JSON no diretório `userData` do Windows
 * com escrita atômica (arquivo temporário + rename) para evitar corrupção em quedas de energia,
 * preservando o tamanho ultraleve (~1 MB) do patch incremental `app.asar.gz`.
 */

const fs = require('fs');
const path = require('path');

/** @typedef {import('./src/types/printerMaintenance').ThunderToolsStore} ThunderToolsStore */
/** @typedef {import('./src/types/printerMaintenance').PrinterMaintenanceSettings} PrinterMaintenanceSettings */
/** @typedef {import('./src/types/printerMaintenance').PurgeHistoryEntry} PurgeHistoryEntry */
/** @typedef {import('./src/types/printerMaintenance').PurgeCycleIntervalDays} PurgeCycleIntervalDays */
/** @typedef {import('./src/types/printerMaintenance').PurgeProfile} PurgeProfile */
/** @typedef {import('./src/types/printerMaintenance').CalibrationVerdictEntry} CalibrationVerdictEntry */
/** @typedef {import('./src/types/printerMaintenance').CalibrationChannelStatus} CalibrationChannelStatus */

/** @type { ReadonlyArray<PurgeCycleIntervalDays> } */
const VALID_INTERVAL_DAYS = Object.freeze([5, 7, 10, 15]);
/** @type { ReadonlyArray<PurgeProfile> } */
const VALID_PURGE_PROFILES = Object.freeze(['standard', 'epson-ecotank', 'canon-megatank', 'hp-inktank', 'deep-clean']);
const MAX_PURGE_HISTORY = 40;
const MAX_CALIBRATION_LOGS = 25;

/**
 * Retorna os valores padrão estritos do schema `ThunderToolsStore`.
 * @returns {ThunderToolsStore}
 */
function createDefaultStoreData() {
  return {
    printerMaintenance: {
      selectedPrinter: null,
      cycleIntervalDays: 7,
      lastPurgeTimestamp: 0,
      autoPrintEnabled: false,
      documentMode: 'default',
      customFilePath: null,
      startWithWindows: false,
      widgetEnabled: false,
      verificationEnabled: true,
      hideWarnings: false,
      errorAlertsEnabled: true,
      customHeaderTitle: null,
      customHeaderLogoDataUrl: null,
      smartInkSaverEnabled: true,
      purgeProfile: 'standard',
      widgetPosition: null,
      purgeHistory: [],
      printerStats: {},
      calibrationLogs: []
    }
  };
}

/**
 * Normaliza e valida um registro de histórico de purga.
 * @param {any} item
 * @returns {PurgeHistoryEntry | null}
 */
function sanitizeHistoryEntry(item) {
  if (!item || typeof item !== 'object') return null;
  const timestamp = Number(item.timestamp);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;

  const validOutcomes = ['success', 'aborted_offline', 'error', 'smart_skip'];
  const validTriggers = ['manual', 'auto', 'widget', 'tray'];
  const outcome = validOutcomes.includes(item.outcome) ? item.outcome : 'error';
  const trigger = validTriggers.includes(item.trigger) ? item.trigger : 'manual';
  const documentMode = item.documentMode === 'custom' ? 'custom' : 'default';

  return {
    id: typeof item.id === 'string' && item.id.trim()
      ? item.id.trim()
      : `purge-${timestamp}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp,
    printerName: typeof item.printerName === 'string' && item.printerName.trim()
      ? item.printerName.trim()
      : 'Impressora não especificada',
    documentMode,
    customFileName: typeof item.customFileName === 'string' && item.customFileName.trim()
      ? item.customFileName.trim()
      : null,
    trigger,
    outcome,
    message: typeof item.message === 'string' ? item.message.slice(0, 320) : ''
  };
}

/**
 * Normaliza uma entrada de calibração/veredicto de qualidade CMYK.
 * @param {any} item
 * @returns {CalibrationVerdictEntry | null}
 */
function sanitizeCalibrationEntry(item) {
  if (!item || typeof item !== 'object') return null;
  const timestamp = Number(item.timestamp);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;

  /** @param {any} val @returns {CalibrationChannelStatus} */
  const normCh = (val) => (val === 'fail' ? 'fail' : (val === 'warn' ? 'warn' : 'ok'));
  const rawCh = (item.channels && typeof item.channels === 'object') ? item.channels : {};
  const channels = {
    c: normCh(rawCh.c),
    m: normCh(rawCh.m),
    y: normCh(rawCh.y),
    k: normCh(rawCh.k)
  };
  const values = [channels.c, channels.m, channels.y, channels.k];
  /** @type {CalibrationChannelStatus} */
  const overallStatus = values.includes('fail') ? 'fail' : (values.includes('warn') ? 'warn' : 'ok');
  const profile = VALID_PURGE_PROFILES.includes(item.profile) ? item.profile : 'standard';
  const photoDataUrl = (typeof item.photoDataUrl === 'string' &&
    item.photoDataUrl.trim().length <= 750000 &&
    /^data:image\/(png|jpe?g|webp|gif|bmp);base64,/i.test(item.photoDataUrl.trim()))
    ? item.photoDataUrl.trim()
    : null;

  return {
    id: typeof item.id === 'string' && item.id.trim()
      ? item.id.trim()
      : `cal-${timestamp}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp,
    printerName: typeof item.printerName === 'string' && item.printerName.trim()
      ? item.printerName.trim().slice(0, 160)
      : 'Impressora não especificada',
    profile,
    channels,
    overallStatus,
    note: typeof item.note === 'string' ? item.note.trim().slice(0, 320) : '',
    photoDataUrl
  };
}

/**
 * Normaliza e aplica validação estrita de tipos sobre `printerMaintenance`.
 * @param {Partial<PrinterMaintenanceSettings> | undefined | null} raw
 * @param {PrinterMaintenanceSettings} fallback
 * @returns {PrinterMaintenanceSettings}
 */
function sanitizePrinterMaintenance(raw, fallback) {
  const base = fallback || createDefaultStoreData().printerMaintenance;
  if (!raw || typeof raw !== 'object') {
    return { ...base, purgeHistory: Array.isArray(base.purgeHistory) ? [...base.purgeHistory] : [] };
  }

  const selectedPrinter = raw.selectedPrinter === null
    ? null
    : (typeof raw.selectedPrinter === 'string' && raw.selectedPrinter.trim()
        ? raw.selectedPrinter.trim()
        : (raw.selectedPrinter === undefined ? base.selectedPrinter : null));

  const parsedInterval = Number(raw.cycleIntervalDays);
  /** @type {PurgeCycleIntervalDays} */
  const cycleIntervalDays = VALID_INTERVAL_DAYS.includes(/** @type {any} */ (parsedInterval))
    ? /** @type {PurgeCycleIntervalDays} */ (parsedInterval)
    : base.cycleIntervalDays;

  const parsedTs = Number(raw.lastPurgeTimestamp);
  const lastPurgeTimestamp = Number.isFinite(parsedTs) && parsedTs >= 0
    ? Math.floor(parsedTs)
    : base.lastPurgeTimestamp;

  const autoPrintEnabled = typeof raw.autoPrintEnabled === 'boolean'
    ? raw.autoPrintEnabled
    : base.autoPrintEnabled;

  const documentMode = raw.documentMode === 'custom'
    ? 'custom'
    : (raw.documentMode === 'default' ? 'default' : base.documentMode);

  let customFilePath = base.customFilePath;
  if (raw.customFilePath === null) {
    customFilePath = null;
  } else if (typeof raw.customFilePath === 'string') {
    const trimmedCustom = raw.customFilePath.replace(/\0/g, '').trim();
    if (!trimmedCustom) {
      customFilePath = null;
    } else if (path.isAbsolute(trimmedCustom) && !/^(\\\\|\/\/)/.test(trimmedCustom)) {
      const ext = path.extname(trimmedCustom).toLowerCase();
      if (['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.svg'].includes(ext)) {
        customFilePath = trimmedCustom;
      }
    }
  }

  const startWithWindows = typeof raw.startWithWindows === 'boolean'
    ? raw.startWithWindows
    : base.startWithWindows;

  const widgetEnabled = typeof raw.widgetEnabled === 'boolean'
    ? raw.widgetEnabled
    : base.widgetEnabled;

  const verificationEnabled = typeof raw.verificationEnabled === 'boolean'
    ? raw.verificationEnabled
    : (base.verificationEnabled !== false);

  const hideWarnings = typeof raw.hideWarnings === 'boolean'
    ? raw.hideWarnings
    : Boolean(base.hideWarnings);

  const customHeaderTitle = raw.customHeaderTitle === null
    ? null
    : (typeof raw.customHeaderTitle === 'string'
        ? (raw.customHeaderTitle.trim().slice(0, 64) || null)
        : (raw.customHeaderTitle === undefined ? (base.customHeaderTitle || null) : null));

  const customHeaderLogoDataUrl = raw.customHeaderLogoDataUrl === null
    ? null
    : (typeof raw.customHeaderLogoDataUrl === 'string' &&
        raw.customHeaderLogoDataUrl.trim().length <= 740000 &&
        /^data:image\/(png|jpe?g|webp|svg\+xml|gif|bmp|x-icon|vnd\.microsoft\.icon);base64,/i.test(raw.customHeaderLogoDataUrl.trim())
        ? raw.customHeaderLogoDataUrl.trim()
        : (raw.customHeaderLogoDataUrl === undefined ? (base.customHeaderLogoDataUrl || null) : null));

  let widgetPosition = base.widgetPosition || null;
  if (raw.widgetPosition === null) {
    widgetPosition = null;
  } else if (raw.widgetPosition && typeof raw.widgetPosition === 'object') {
    const wx = Number(raw.widgetPosition.x);
    const wy = Number(raw.widgetPosition.y);
    if (Number.isFinite(wx) && Number.isFinite(wy)) {
      widgetPosition = { x: Math.round(wx), y: Math.round(wy) };
    }
  }

  let purgeHistory = Array.isArray(base.purgeHistory) ? [...base.purgeHistory] : [];
  if (Array.isArray(raw.purgeHistory)) {
    purgeHistory = raw.purgeHistory
      .map(sanitizeHistoryEntry)
      .filter(/** @returns {entry is PurgeHistoryEntry} */ (entry) => entry !== null)
      .slice(0, MAX_PURGE_HISTORY);
  }

  /** @type {Record<string, { printCount: number; firstTrackedAt: number }>} */
  const printerStats = {};
  const rawStatsSource = raw.printerStats !== undefined ? raw.printerStats : base.printerStats;
  if (rawStatsSource && typeof rawStatsSource === 'object' && !Array.isArray(rawStatsSource)) {
    for (const [key, val] of Object.entries(rawStatsSource)) {
      const cleanName = typeof key === 'string' ? key.replace(/\0/g, '').trim().slice(0, 160) : '';
      if (!cleanName || !val || typeof val !== 'object') continue;
      const printCount = Number.isFinite(Number(val.printCount)) && Number(val.printCount) >= 0
        ? Math.floor(Number(val.printCount))
        : 0;
      const firstTrackedAt = Number.isFinite(Number(val.firstTrackedAt)) && Number(val.firstTrackedAt) > 0
        ? Math.floor(Number(val.firstTrackedAt))
        : Date.now();
      printerStats[cleanName] = { printCount, firstTrackedAt };
    }
  }

  const smartInkSaverEnabled = typeof raw.smartInkSaverEnabled === 'boolean'
    ? raw.smartInkSaverEnabled
    : (base.smartInkSaverEnabled !== false);

  const errorAlertsEnabled = typeof raw.errorAlertsEnabled === 'boolean'
    ? raw.errorAlertsEnabled
    : (base.errorAlertsEnabled !== false);

  /** @type {PurgeProfile} */
  const purgeProfile = VALID_PURGE_PROFILES.includes(/** @type {any} */ (raw.purgeProfile))
    ? /** @type {PurgeProfile} */ (raw.purgeProfile)
    : (VALID_PURGE_PROFILES.includes(/** @type {any} */ (base.purgeProfile)) ? /** @type {PurgeProfile} */ (base.purgeProfile) : 'standard');

  let calibrationLogs = Array.isArray(base.calibrationLogs) ? [...base.calibrationLogs] : [];
  if (Array.isArray(raw.calibrationLogs)) {
    calibrationLogs = raw.calibrationLogs
      .map(sanitizeCalibrationEntry)
      .filter(/** @returns {entry is CalibrationVerdictEntry} */ (entry) => entry !== null)
      .slice(0, MAX_CALIBRATION_LOGS);
  }

  return {
    selectedPrinter,
    cycleIntervalDays,
    lastPurgeTimestamp,
    autoPrintEnabled,
    documentMode,
    customFilePath,
    startWithWindows,
    widgetEnabled,
    verificationEnabled,
    hideWarnings,
    errorAlertsEnabled,
    customHeaderTitle,
    customHeaderLogoDataUrl,
    smartInkSaverEnabled,
    purgeProfile,
    widgetPosition,
    purgeHistory,
    printerStats,
    calibrationLogs
  };
}

class ThunderToolsConfigStore {
  /**
   * @param {{ userDataPath: string; fileName?: string; log?: (msg: string) => void }} options
   */
  constructor(options) {
    this._userDataPath = options.userDataPath;
    this._fileName = options.fileName || 'thundertools-store.json';
    this._log = typeof options.log === 'function' ? options.log : () => {};
    this._filePath = path.join(this._userDataPath, this._fileName);
    /** @type {ThunderToolsStore} */
    this._data = createDefaultStoreData();
    this._loaded = false;
  }

  get path() {
    return this._filePath;
  }

  /**
   * Carrega o arquivo JSON do disco (caso exista) aplicando migração e validação de schema.
   * @returns {ThunderToolsStore}
   */
  load() {
    const defaults = createDefaultStoreData();
    try {
      if (fs.existsSync(this._filePath)) {
        const rawText = fs.readFileSync(this._filePath, 'utf8');
        if (rawText && rawText.trim()) {
          const parsed = JSON.parse(rawText);
          this._data = {
            printerMaintenance: sanitizePrinterMaintenance(
              parsed && parsed.printerMaintenance,
              defaults.printerMaintenance
            )
          };
        }
      } else {
        this._data = defaults;
        this._persist();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this._log(`[ThunderStore] Aviso ao ler store (${msg}). Restaurando schema padrão seguro.`);
      this._data = defaults;
      this._persist();
    }
    this._loaded = true;
    const activePrinter = this._data.printerMaintenance.selectedPrinter;
    if (activePrinter && !this._data.printerMaintenance.printerStats?.[activePrinter]) {
      this._ensurePrinterStatsEntry(activePrinter);
      this._persist();
    }
    return this.getStoreSnapshot();
  }

  _ensureLoaded() {
    if (!this._loaded) {
      this.load();
    }
  }

  _persist() {
    try {
      fs.mkdirSync(path.dirname(this._filePath), { recursive: true });
      const serialized = JSON.stringify(this._data, null, 2);
      const tmpPath = `${this._filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      try {
        fs.renameSync(tmpPath, this._filePath);
      } catch (_) {
        // Fallback em sistemas com antivírus mantendo lock momentâneo no rename
        fs.writeFileSync(this._filePath, serialized, 'utf8');
        try { fs.unlinkSync(tmpPath); } catch (__) {}
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this._log(`[ThunderStore] Erro ao persistir configurações: ${msg}`);
    }
  }

  /**
   * Retorna cópia imutável do store completo.
   * @returns {ThunderToolsStore}
   */
  getStoreSnapshot() {
    this._ensureLoaded();
    return {
      printerMaintenance: {
        ...this._data.printerMaintenance,
        widgetPosition: this._data.printerMaintenance.widgetPosition
          ? { ...this._data.printerMaintenance.widgetPosition }
          : null,
        purgeHistory: Array.isArray(this._data.printerMaintenance.purgeHistory)
          ? this._data.printerMaintenance.purgeHistory.map(item => ({ ...item }))
          : [],
        printerStats: this._clonePrinterStats(this._data.printerMaintenance.printerStats)
      }
    };
  }

  /**
   * @param {Record<string, { printCount: number; firstTrackedAt: number }> | undefined} stats
   * @returns {Record<string, { printCount: number; firstTrackedAt: number }>}
   */
  _clonePrinterStats(stats) {
    /** @type {Record<string, { printCount: number; firstTrackedAt: number }>} */
    const out = {};
    if (!stats || typeof stats !== 'object') return out;
    for (const [k, v] of Object.entries(stats)) {
      if (v && typeof v === 'object') {
        out[k] = {
          printCount: Number(v.printCount) || 0,
          firstTrackedAt: Number(v.firstTrackedAt) || 0
        };
      }
    }
    return out;
  }

  /**
   * Garante entrada inicial em `printerStats` (migrando histórico anterior quando existir).
   * @param {string} printerName
   * @param {number} [nowTs]
   * @returns {{ printCount: number; firstTrackedAt: number } | null}
   */
  _ensurePrinterStatsEntry(printerName, nowTs = Date.now()) {
    const cleanName = typeof printerName === 'string' ? printerName.replace(/\0/g, '').trim().slice(0, 160) : '';
    if (!cleanName) return null;
    if (!this._data.printerMaintenance.printerStats || typeof this._data.printerMaintenance.printerStats !== 'object') {
      this._data.printerMaintenance.printerStats = {};
    }
    const existing = this._data.printerMaintenance.printerStats[cleanName];
    if (existing) return existing;

    const history = Array.isArray(this._data.printerMaintenance.purgeHistory)
      ? this._data.printerMaintenance.purgeHistory
      : [];
    const matchedSuccess = history.filter(
      (h) => h && h.printerName === cleanName && h.outcome === 'success' && Number(h.timestamp) > 0
    );
    const earliestHistoryTs = matchedSuccess.reduce(
      (minTs, item) => (item.timestamp < minTs ? item.timestamp : minTs),
      Infinity
    );

    let firstTrackedAt = nowTs;
    if (Number.isFinite(earliestHistoryTs)) {
      firstTrackedAt = earliestHistoryTs;
    } else if (
      this._data.printerMaintenance.selectedPrinter === cleanName &&
      this._data.printerMaintenance.lastPurgeTimestamp > 0
    ) {
      firstTrackedAt = this._data.printerMaintenance.lastPurgeTimestamp;
    }

    const entry = {
      printCount: matchedSuccess.length,
      firstTrackedAt: Math.floor(firstTrackedAt)
    };
    this._data.printerMaintenance.printerStats[cleanName] = entry;
    return entry;
  }

  /**
   * Obtém `printerMaintenance` tipado.
   * @returns {PrinterMaintenanceSettings}
   */
  getPrinterMaintenance() {
    return this.getStoreSnapshot().printerMaintenance;
  }

  /**
   * Atualiza parcialmente `printerMaintenance` com validação estrita e gravação atômica.
   * @param {Partial<PrinterMaintenanceSettings>} partial
   * @returns {PrinterMaintenanceSettings}
   */
  updatePrinterMaintenance(partial) {
    this._ensureLoaded();
    const merged = {
      ...this._data.printerMaintenance,
      ...(partial || {})
    };
    this._data.printerMaintenance = sanitizePrinterMaintenance(merged, this._data.printerMaintenance);
    if (this._data.printerMaintenance.selectedPrinter) {
      this._ensurePrinterStatsEntry(this._data.printerMaintenance.selectedPrinter);
    }
    this._persist();
    return this.getPrinterMaintenance();
  }

  /**
   * Incrementa a contagem cumulativa de impressões da impressora e preserva sua data inicial de uso.
   * @param {string} printerName
   * @param {number} [completedAt]
   * @returns {PrinterMaintenanceSettings}
   */
  recordPrinterPrint(printerName, completedAt = Date.now()) {
    this._ensureLoaded();
    const entry = this._ensurePrinterStatsEntry(printerName, completedAt);
    if (entry) {
      entry.printCount = (Number(entry.printCount) || 0) + 1;
      if (!entry.firstTrackedAt || completedAt < entry.firstTrackedAt) {
        entry.firstTrackedAt = Math.floor(completedAt);
      }
      this._persist();
    }
    return this.getPrinterMaintenance();
  }

  /**
   * Registra um novo evento no histórico de purgas (mantendo até 40 entradas mais recentes).
   * @param {Omit<PurgeHistoryEntry, 'id'> & { id?: string }} entry
   * @returns {PrinterMaintenanceSettings}
   */
  appendPurgeHistory(entry) {
    this._ensureLoaded();
    const clean = sanitizeHistoryEntry({
      ...entry,
      timestamp: entry.timestamp || Date.now()
    });
    if (!clean) return this.getPrinterMaintenance();

    const current = Array.isArray(this._data.printerMaintenance.purgeHistory)
      ? this._data.printerMaintenance.purgeHistory
      : [];
    this._data.printerMaintenance.purgeHistory = [clean, ...current].slice(0, MAX_PURGE_HISTORY);
    this._persist();
    return this.getPrinterMaintenance();
  }

  /**
   * Registra um novo veredicto de calibração CMYK (mantendo até 25 registros mais recentes).
   * @param {Omit<CalibrationVerdictEntry, 'id' | 'overallStatus'> & { id?: string }} entry
   * @returns {PrinterMaintenanceSettings}
   */
  appendCalibrationLog(entry) {
    this._ensureLoaded();
    const clean = sanitizeCalibrationEntry({
      ...entry,
      timestamp: entry.timestamp || Date.now()
    });
    if (!clean) return this.getPrinterMaintenance();

    const current = Array.isArray(this._data.printerMaintenance.calibrationLogs)
      ? this._data.printerMaintenance.calibrationLogs
      : [];
    this._data.printerMaintenance.calibrationLogs = [clean, ...current].slice(0, MAX_CALIBRATION_LOGS);
    this._persist();
    return this.getPrinterMaintenance();
  }

  /**
   * Limpa o histórico de logs de purga preservando as demais configurações e o timestamp do ciclo.
   * @returns {PrinterMaintenanceSettings}
   */
  clearPurgeHistory() {
    this._ensureLoaded();
    this._data.printerMaintenance.purgeHistory = [];
    this._persist();
    return this.getPrinterMaintenance();
  }
}

module.exports = {
  ThunderToolsConfigStore,
  VALID_INTERVAL_DAYS,
  VALID_PURGE_PROFILES,
  createDefaultStoreData
};
