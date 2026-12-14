// @ts-check
/**
 * ThunderTools — Serviço Principal de Manutenção Preventiva de Cabeçotes CMYK
 * & Gerenciador do Widget Único de Desktop + System Tray
 *
 * Diretrizes críticas implementadas:
 * 1. Impressão 100% silenciosa (`webContents.print({ silent: true })`) em BrowserWindow oculta.
 * 2. Guarda de hardware WMI/CIM (`Win32_Printer` + serviço `Spooler`) antes de qualquer envio,
 *    abortando imediatamente caso `WorkOffline = True` ou erro físico para jamais travar a fila.
 * 3. Timer autônomo e determinístico baseado estritamente em `lastPurgeTimestamp` + `cycleIntervalDays`.
 * 4. Janela única de Widget Desktop (320x165px) sem bordas, transparente e `skipTaskbar: true`.
 * 5. Inicialização silenciosa com `--autostart` via `app.setLoginItemSettings`.
 */

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  screen,
  powerMonitor,
  nativeImage
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const { pathToFileURL } = require('url');
const { ThunderToolsConfigStore, VALID_INTERVAL_DAYS } = require('./thunderStore');
const { formatFriendlyError } = require('./errorTranslator');
const {
  PS_HARDWARE_TOPOLOGY_SNIPPET,
  evaluateRealAvailabilityBatch,
  reconcileRealHardwareAvailability
} = require('./printerReachability');

/** @typedef {import('./src/types/printerMaintenance').PrinterMaintenanceSettings} PrinterMaintenanceSettings */
/** @typedef {import('./src/types/printerMaintenance').PrinterHardwareInspection} PrinterHardwareInspection */
/** @typedef {import('./src/types/printerMaintenance').WindowsPrinterDevice} WindowsPrinterDevice */
/** @typedef {import('./src/types/printerMaintenance').PurgeCycleStatus} PurgeCycleStatus */
/** @typedef {import('./src/types/printerMaintenance').SystemMetrics} SystemMetrics */
/** @typedef {import('./src/types/printerMaintenance').SilentPurgeResult} SilentPurgeResult */
/** @typedef {import('./src/types/printerMaintenance').PurgeTriggerSource} PurgeTriggerSource */
/** @typedef {import('./src/types/printerMaintenance').PrinterMaintenanceBroadcastPayload} PrinterMaintenanceBroadcastPayload */
/** @typedef {import('./src/types/printerMaintenance').CustomHeader} CustomHeader */
/** @typedef {import('./src/types/printerMaintenance').SelectHeaderLogoResult} SelectHeaderLogoResult */
/** @typedef {import('./src/types/printerMaintenance').RecentPrintActivitySummary} RecentPrintActivitySummary */

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const AUTO_CHECK_INTERVAL_MS = 60 * 1000;          // Checagem determinística a cada 60s
const AUTO_OFFLINE_RETRY_COOLDOWN_MS = 15 * 60 * 1000; // Cooldown de 15 min se impressora estiver offline no modo AUTO
const WIDGET_TELEMETRY_INTERVAL_MS = 3500;         // Atualização leve de telemetria enquanto o widget está visível
const DISK_CACHE_TTL_MS = 20 * 1000;               // Cache de disco/spooler para evitar spawn excessivo de PowerShell
const HEALTH_CACHE_TTL_MS = 12 * 1000;             // Cache curto de status de hardware para UI reativa

const WIDGET_WIDTH = 320;
const WIDGET_HEIGHT = 165;

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.svg']);
const ALLOWED_CUSTOM_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.svg']);
const CUSTOM_IMAGE_MAX_BYTES = 32 * 1024 * 1024;

// ── Cabeçalho personalizado do teste de impressão (folha A4 de purga) ───────
// Nome e logomarca vivem em settings.customHeaderTitle / customHeaderLogoDataUrl
// (thunderStore.js). Null nos dois = cabeçalho padrão ThunderTools.
// A logomarca é guardada como data URL (nunca o caminho do arquivo) e o
// arquivo escolhido é limitado a 512 KB para não inflar o store nem o IPC.
const DEFAULT_HEADER_TITLE = 'ThunderTools';
const HEADER_LOGO_MAX_FILE_BYTES = 512 * 1024;
/** @type {Record<string, string>} */
const HEADER_LOGO_MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon'
};

/**
 * Escapa texto para injeção segura em HTML (título/nome da impressora).
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Valida que o arquivo personalizado de purga seja um arquivo local (nao-UNC) com extensao segura.
 * @param {string | null | undefined} rawPath
 */
function validateCustomPurgeFilePath(rawPath) {
  if (typeof rawPath !== 'string') {
    return { valid: false, resolvedPath: '', ext: '', size: 0, reason: 'O caminho do arquivo personalizado é inválido.' };
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.startsWith('\\\\') || trimmed.startsWith('//') || !path.isAbsolute(trimmed)) {
    return { valid: false, resolvedPath: '', ext: '', size: 0, reason: 'Selecione um arquivo local absoluto (caminhos de rede UNC não são permitidos).' };
  }
  const resolvedPath = path.resolve(trimmed);
  if (resolvedPath.startsWith('\\\\') || resolvedPath.startsWith('//')) {
    return { valid: false, resolvedPath: '', ext: '', size: 0, reason: 'Caminhos de rede UNC não são permitidos para impressão silenciosa.' };
  }
  const ext = path.extname(resolvedPath).toLowerCase();
  if (!ALLOWED_CUSTOM_EXTENSIONS.has(ext)) {
    return { valid: false, resolvedPath: '', ext, size: 0, reason: `Formato de arquivo não suportado para impressão silenciosa (${ext || 'desconhecido'}). Utilize PDF, PNG, JPG, WEBP, BMP ou SVG.` };
  }
  try {
    const stat = fs.statSync(resolvedPath);
    if (!stat.isFile()) {
      return { valid: false, resolvedPath: '', ext, size: 0, reason: 'O caminho selecionado não corresponde a um arquivo válido.' };
    }
    return { valid: true, resolvedPath, ext, size: stat.size, reason: '' };
  } catch (_) {
    return { valid: false, resolvedPath: '', ext, size: 0, reason: 'O arquivo personalizado de purga não foi encontrado no disco. Selecione um arquivo válido ou volte ao Documento Padrão ThunderTools.' };
  }
}

/**
 * Resolve o cabeçalho efetivo da folha de purga a partir das settings.
 * @param {PrinterMaintenanceSettings} settings
 * @returns {CustomHeader & { subtitle: string }}
 */
function resolveCustomHeader(settings) {
  const title = typeof settings.customHeaderTitle === 'string' && settings.customHeaderTitle.trim()
    ? settings.customHeaderTitle.trim().slice(0, 64)
    : DEFAULT_HEADER_TITLE;
  const logoDataUrl = typeof settings.customHeaderLogoDataUrl === 'string' && settings.customHeaderLogoDataUrl.trim()
    ? settings.customHeaderLogoDataUrl.trim()
    : null;
  return {
    title,
    logoDataUrl,
    subtitle: title === DEFAULT_HEADER_TITLE
      ? 'Purge & Calibration Matrix — Manutenção Preventiva de Cabeçotes'
      : 'Teste de impressão • Purge & Calibration Matrix'
  };
}

/** @type {Map<string, string>} */
const cachedDefaultCrestByRoot = new Map();
/** @type {Uint32Array | null} */
let pngCrc32Table = null;

/**
 * Calcula CRC-32 IEEE 802.3 para chunks PNG.
 * @param {Buffer} buf
 * @returns {number}
 */
function computePngCrc32(buf) {
  if (!pngCrc32Table) {
    pngCrc32Table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      pngCrc32Table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = pngCrc32Table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Monta um chunk PNG completo (tamanho + tipo + dados + CRC32).
 * @param {string} type
 * @param {Buffer} data
 * @returns {Buffer}
 */
function buildPngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(computePngCrc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Codifica um bitmap BGRA pré-multiplicado (Electron `nativeImage.toBitmap()`)
 * como PNG RGB 24-bit opaco sobre fundo `#FFFFFF` (sem canal alpha / SMask),
 * evitando blocos de rasterização/recorte no driver GDI/EMF do Windows.
 * @param {number} width
 * @param {number} height
 * @param {Buffer} bgraBuffer
 * @returns {Buffer}
 */
function encodeOpaqueRgbPngFromPremulBgra(width, height, bgraBuffer) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8 bits por canal
  ihdr[9] = 2; // ColorType 2 = RGB sem canal alpha
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0;
    for (let x = 0; x < width; x++) {
      const si = (y * width + x) * 4;
      const b = bgraBuffer[si];
      const g = bgraBuffer[si + 1];
      const r = bgraBuffer[si + 2];
      const a = bgraBuffer[si + 3];
      const invA = 255 - a;
      const di = rowOff + 1 + x * 3;
      raw[di] = Math.min(255, r + invA);
      raw[di + 1] = Math.min(255, g + invA);
      raw[di + 2] = Math.min(255, b + invA);
    }
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    buildPngChunk('IHDR', ihdr),
    buildPngChunk('IDAT', idat),
    buildPngChunk('IEND', Buffer.alloc(0))
  ]);
}

/**
 * Converte data URL de logomarca/imagem com transparência em PNG RGB opaco
 * sobre branco `#FFFFFF`. Se já for JPEG ou PNG RGB opaco, retorna intacta.
 * @param {string} dataUrl
 * @returns {string}
 */
function flattenDataUrlToOpaqueRgbPng(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return dataUrl;
  const lower = dataUrl.slice(0, 40).toLowerCase();
  if (lower.startsWith('data:image/jpeg') || lower.startsWith('data:image/svg+xml')) {
    return dataUrl;
  }
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (lower.startsWith('data:image/png;base64,') && commaIdx !== -1) {
      const rawPng = Buffer.from(dataUrl.slice(commaIdx + 1), 'base64');
      if (rawPng.length > 26 && rawPng[25] === 2) {
        return dataUrl; // Já é PNG RGB 24-bit sem alpha
      }
    }
    const img = nativeImage.createFromDataURL(dataUrl);
    if (!img || img.isEmpty()) return dataUrl;
    const { width, height } = img.getSize();
    if (!width || !height || width * height > 8000000) return dataUrl;
    const bitmap = img.toBitmap();
    if (!bitmap || bitmap.length < width * height * 4) return dataUrl;
    const rgbPng = encodeOpaqueRgbPngFromPremulBgra(width, height, bitmap);
    return `data:image/png;base64,${rgbPng.toString('base64')}`;
  } catch (_) {
    return dataUrl;
  }
}

/**
 * Carrega (com cache em memória) o brasão oficial opaco (PNG RGB 24-bit)
 * usado no cabeçalho padrão da folha A4 de purga.
 * @param {string} appRoot
 * @returns {string}
 */
function getDefaultPurgeCrestDataUrl(appRoot) {
  if (cachedDefaultCrestByRoot.has(appRoot)) {
    return /** @type {string} */ (cachedDefaultCrestByRoot.get(appRoot));
  }
  const crestPath = path.join(appRoot, 'assets', 'templates', 'purge-crest.png');
  if (fs.existsSync(crestPath)) {
    const b64 = fs.readFileSync(crestPath).toString('base64');
    const url = `data:image/png;base64,${b64}`;
    cachedDefaultCrestByRoot.set(appRoot, url);
    return url;
  }
  return '';
}

/**
 * Calcula a quantidade acumulada de impressões e o tempo de uso (contador de dias) da impressora.
 * @param {PrinterMaintenanceSettings} settings
 * @param {string} statsPrinterName
 * @param {number} [nowTs]
 * @param {boolean} [pendingPrint]
 * @returns {{ printCount: number; days: number; daysLabel: string }}
 */
function computePrinterUsageHeaderStats(settings, statsPrinterName, nowTs = Date.now(), pendingPrint = false) {
  const cleanName = typeof statsPrinterName === 'string' ? statsPrinterName.trim() : '';
  const statsMap = settings && settings.printerStats && typeof settings.printerStats === 'object'
    ? settings.printerStats
    : {};
  const entry = cleanName && statsMap[cleanName] ? statsMap[cleanName] : null;
  let printCount = entry ? Math.max(0, Math.floor(Number(entry.printCount) || 0)) : 0;
  let firstTrackedAt = entry && Number(entry.firstTrackedAt) > 0 ? Number(entry.firstTrackedAt) : 0;

  if (!entry && cleanName) {
    const history = Array.isArray(settings && settings.purgeHistory) ? settings.purgeHistory : [];
    const successes = history.filter(
      (h) => h && h.printerName === cleanName && h.outcome === 'success' && Number(h.timestamp) > 0
    );
    printCount = successes.length;
    const earliest = successes.reduce((min, h) => (h.timestamp < min ? h.timestamp : min), Infinity);
    if (Number.isFinite(earliest)) {
      firstTrackedAt = earliest;
    } else if (settings && settings.selectedPrinter === cleanName && Number(settings.lastPurgeTimestamp) > 0) {
      firstTrackedAt = Number(settings.lastPurgeTimestamp);
    }
  }

  const effectivePrints = printCount + (pendingPrint ? 1 : 0);
  const elapsedMs = firstTrackedAt > 0 ? Math.max(0, nowTs - firstTrackedAt) : 0;
  const days = Math.floor(elapsedMs / DAY_MS);
  const daysLabel = days === 1 ? '1 DIA' : `${days} DIAS`;

  return { printCount: effectivePrints, days, daysLabel };
}

/**
 * Metadata e HTML adicional determinístico por perfil de calibração/limpeza CMYK.
 * Todas as cores são hex opaco (#00FFFF, #FF00FF, #FFFF00, #000000, #FFFFFF) para
 * impedir qualquer canal alpha / SMask no driver GDI do Windows.
 *
 * @param {string | null | undefined} rawProfile
 * @returns {{ profile: string; label: string; bodyClass: string; sectionHtml: string }}
 */
function buildPurgeProfileMetaAndHtml(rawProfile) {
  const profile = ['standard', 'epson-ecotank', 'canon-megatank', 'hp-inktank', 'deep-clean'].includes(String(rawProfile || ''))
    ? String(rawProfile)
    : 'standard';

  if (profile === 'standard') {
    return {
      profile,
      label: 'PADRÃO CMYK • UNIVERSAL',
      bodyClass: '',
      sectionHtml: ''
    };
  }

  /** @type {Record<string, string>} */
  const labelMap = {
    'epson-ecotank': 'EPSON ECOTANK • MICRO PIEZO',
    'canon-megatank': 'CANON MEGATANK • FINE TÉRMICO',
    'hp-inktank': 'HP INK TANK • SMART TANK',
    'deep-clean': 'LIMPEZA PROFUNDA • PURGA INTENSIVA CMYK'
  };

  if (profile === 'deep-clean') {
    return {
      profile,
      label: labelMap[profile],
      bodyClass: 'profile-has-extra profile-deep-clean',
      sectionHtml: `
    <section class="section">
      <div class="section-header">
        <span class="section-title">05. Modo Limpeza Profunda — Desobstrução Intensiva 100% CMYK</span>
        <span class="section-code">DEEP-PURGE MAX SATURATION</span>
      </div>
      <div class="profile-cal-box">
        <div class="profile-cal-grid">
          <div class="profile-cal-card">
            <div class="profile-cal-head"><span>CIANO INTENSO</span><span>C 100%</span></div>
            <div class="deep-fill-bar" style="background:#00FFFF !important;"></div>
          </div>
          <div class="profile-cal-card">
            <div class="profile-cal-head"><span>MAGENTA INTENSO</span><span>M 100%</span></div>
            <div class="deep-fill-bar" style="background:#FF00FF !important;"></div>
          </div>
          <div class="profile-cal-card">
            <div class="profile-cal-head"><span>AMARELO INTENSO</span><span>Y 100%</span></div>
            <div class="deep-fill-bar" style="background:#FFFF00 !important;"></div>
          </div>
          <div class="profile-cal-card">
            <div class="profile-cal-head"><span>PRETO INTENSO</span><span>K 100%</span></div>
            <div class="deep-fill-bar" style="background:#000000 !important;"></div>
          </div>
        </div>
      </div>
    </section>`
    };
  }

  const channelDefs = [
    { key: 'C', title: 'CANAL CIANO', color: '#00FFFF', sub: profile === 'canon-megatank' ? 'DYE-C' : 'NOZZLE-C' },
    { key: 'M', title: 'CANAL MAGENTA', color: '#FF00FF', sub: profile === 'canon-megatank' ? 'DYE-M' : 'NOZZLE-M' },
    { key: 'Y', title: 'CANAL AMARELO', color: '#FFFF00', sub: profile === 'canon-megatank' ? 'DYE-Y' : 'NOZZLE-Y' },
    { key: 'K', title: 'CANAL PRETO', color: '#000000', sub: profile === 'canon-megatank' ? 'PIGMENT-K' : 'NOZZLE-K' }
  ];

  /** @type {Record<string, string>} */
  const sectionHeaderMap = {
    'epson-ecotank': '05. Diagnóstico Específico Epson EcoTank — Micro Piezo Degrau a Degrau',
    'canon-megatank': '05. Diagnóstico Específico Canon MegaTank — Matriz FINE Pigmento + Dye',
    'hp-inktank': '05. Diagnóstico Específico HP Ink / Smart Tank — Malha Térmica de Resistores'
  };

  /** @type {Record<string, string>} */
  const sectionCodeMap = {
    'epson-ecotank': 'MICRO-PIEZO INDIVIDUAL NOZZLE',
    'canon-megatank': 'CANON FINE PG-K + DYE-CMY',
    'hp-inktank': 'HP THERMAL BLOCK DIAGNOSTIC'
  };

  const cardsHtml = channelDefs.map((ch) => {
    const patternSvg = profile === 'canon-megatank'
      ? `<rect x="0" y="0" width="160" height="44" fill="#FFFFFF"/><rect x="4" y="4" width="152" height="12" fill="${ch.color}"/><g stroke="${ch.color}" stroke-width="1.3"><line x1="6" y1="22" x2="154" y2="22"/><line x1="6" y1="28" x2="154" y2="28"/><line x1="6" y1="34" x2="154" y2="34"/><line x1="6" y1="40" x2="154" y2="40"/><line x1="20" y1="20" x2="20" y2="42"/><line x1="50" y1="20" x2="50" y2="42"/><line x1="80" y1="20" x2="80" y2="42"/><line x1="110" y1="20" x2="110" y2="42"/><line x1="140" y1="20" x2="140" y2="42"/></g>`
      : (profile === 'hp-inktank'
        ? `<rect x="0" y="0" width="160" height="44" fill="#FFFFFF"/><rect x="4" y="4" width="46" height="36" fill="${ch.color}"/><g fill="${ch.color}"><rect x="56" y="4" width="22" height="16"/><rect x="82" y="24" width="22" height="16"/><rect x="108" y="4" width="22" height="16"/><rect x="134" y="24" width="22" height="16"/></g><g stroke="${ch.color}" stroke-width="1.1"><line x1="56" y1="26" x2="78" y2="26"/><line x1="56" y1="32" x2="78" y2="32"/><line x1="56" y1="38" x2="78" y2="38"/><line x1="108" y1="26" x2="130" y2="26"/><line x1="108" y1="32" x2="130" y2="32"/><line x1="108" y1="38" x2="130" y2="38"/></g>`
        : `<rect x="0" y="0" width="160" height="44" fill="#FFFFFF"/><g stroke="${ch.color}" stroke-width="1.5"><line x1="4" y1="6" x2="36" y2="6"/><line x1="36" y1="12" x2="68" y2="12"/><line x1="68" y1="18" x2="100" y2="18"/><line x1="100" y1="24" x2="132" y2="24"/><line x1="132" y1="30" x2="156" y2="30"/><line x1="4" y1="22" x2="36" y2="22"/><line x1="36" y1="28" x2="68" y2="28"/><line x1="68" y1="34" x2="100" y2="34"/><line x1="100" y1="40" x2="132" y2="40"/><line x1="76" y1="6" x2="108" y2="6"/><line x1="108" y1="12" x2="140" y2="12"/></g>`);

    return `<div class="profile-cal-card"><div class="profile-cal-head"><span>${ch.title}</span><span>${ch.sub}</span></div><svg class="profile-cal-svg" viewBox="0 0 160 44" preserveAspectRatio="none">${patternSvg}</svg></div>`;
  }).join('');

  return {
    profile,
    label: labelMap[profile],
    bodyClass: 'profile-has-extra',
    sectionHtml: `
    <section class="section">
      <div class="section-header">
        <span class="section-title">${sectionHeaderMap[profile]}</span>
        <span class="section-code">${sectionCodeMap[profile]}</span>
      </div>
      <div class="profile-cal-box">
        <div class="profile-cal-grid">${cardsHtml}</div>
      </div>
    </section>`
  };
}

/**
 * Avalia eventos Event ID 307 (`Microsoft-Windows-PrintService/Operational`) e identifica
 * se houve impressão real do usuário para a impressora monitorada dentro da janela do ciclo.
 * Exclui documentos de purga gerados pelo próprio ThunderTools.
 *
 * @param {{
 *   events?: Array<any>;
 *   printerName: string;
 *   sinceTimestamp?: number;
 *   logEnabled?: boolean;
 * }} input
 * @returns {RecentPrintActivitySummary}
 */
function evaluateSmartInkActivityEvents({ events = [], printerName = '', sinceTimestamp = 0, logEnabled = true }) {
  const targetNorm = String(printerName || '').trim().toLowerCase();
  const cutoff = Number.isFinite(Number(sinceTimestamp)) && Number(sinceTimestamp) > 0 ? Number(sinceTimestamp) : 0;
  const list = Array.isArray(events) ? events : [];
  const filtered = [];

  for (const ev of list) {
    if (!ev || typeof ev !== 'object') continue;
    const evPrinter = String(ev.printerName || '').trim().toLowerCase();
    if (!targetNorm || !evPrinter) continue;
    const shortTarget = targetNorm.split('\\').pop() || targetNorm;
    const shortEv = evPrinter.split('\\').pop() || evPrinter;
    if (evPrinter !== targetNorm && shortEv !== shortTarget && !evPrinter.includes(targetNorm)) continue;

    const ts = Number(ev.timestamp || 0);
    if (!Number.isFinite(ts) || ts <= cutoff) continue;

    const doc = String(ev.documentName || '').trim();
    if (/thundertools|purge\s*&\s*calibration|tt-purge-|tt_purge/i.test(doc)) continue;

    const pages = Number.isFinite(Number(ev.pages)) ? Math.max(0, Number(ev.pages)) : 0;
    filtered.push({
      timestamp: ts,
      documentName: doc || 'Documento impresso',
      userName: String(ev.userName || '').trim() || 'Usuário Windows',
      printerName: String(ev.printerName || '').trim(),
      pages
    });
  }

  filtered.sort((a, b) => b.timestamp - a.timestamp);
  const latest = filtered[0] || null;
  const recentPagesTotal = filtered.reduce((sum, item) => sum + (item.pages || 0), 0);

  return {
    success: true,
    checkedAt: Date.now(),
    logEnabled: Boolean(logEnabled),
    hasRecentActivity: Boolean(latest),
    lastActivityTimestamp: latest ? latest.timestamp : null,
    lastDocumentName: latest ? latest.documentName : null,
    lastUserName: latest ? latest.userName : null,
    recentRealPrintCount: filtered.length,
    recentPagesTotal
  };
}

/**
 * Lê `assets/templates/purge-sheet.html` e injeta o cabeçalho (título, logomarca,
 * impressora, contagem de impressões, dias de uso, perfil e ciclo) substituindo os tokens `__TT_*__`.
 * @param {PrinterMaintenanceSettings} settings
 * @param {string} printerName
 * @param {string} appRoot
 * @param {{ pendingPrint?: boolean; nowTs?: number; statsPrinterName?: string; purgeProfile?: string }} [opts]
 * @returns {string} HTML pronto para impressão ou pré-visualização A4
 */
function buildPurgeSheetHtml(settings, printerName, appRoot, opts = {}) {
  const templatePath = path.join(appRoot, 'assets', 'templates', 'purge-sheet.html');
  if (!fs.existsSync(templatePath)) {
    throw new Error(`Template oficial de purga não encontrado em: ${templatePath}`);
  }
  const header = resolveCustomHeader(settings);
  const statsTarget = opts.statsPrinterName !== undefined
    ? opts.statsPrinterName
    : (settings.selectedPrinter || printerName || '');
  const usageStats = computePrinterUsageHeaderStats(
    settings,
    statsTarget,
    typeof opts.nowTs === 'number' ? opts.nowTs : Date.now(),
    Boolean(opts.pendingPrint)
  );
  const profileMeta = buildPurgeProfileMetaAndHtml(opts.purgeProfile || settings.purgeProfile);
  // Tanto a logomarca personalizada quanto o brasão oficial são sempre injetados
  // como imagem opaca sobre fundo branco (#FFFFFF, sem canal alpha / SMask)
  // para impedir artefatos de blocos/tiles na conversão Skia -> PDFium -> GDI.
  const rawLogo = header.logoDataUrl
    ? flattenDataUrlToOpaqueRgbPng(header.logoDataUrl)
    : getDefaultPurgeCrestDataUrl(appRoot);
  const logoSrc = rawLogo ? escapeHtml(rawLogo) : '';
  return fs.readFileSync(templatePath, 'utf8')
    .replaceAll('__TT_HEADER_TITLE__', escapeHtml(header.title))
    .replaceAll('__TT_HEADER_LOGO_SRC__', logoSrc)
    .replaceAll('__TT_FOOTER_BRAND__', escapeHtml(header.title))
    .replaceAll('__TT_PRINTER__', escapeHtml(printerName || 'Pré-visualização A4'))
    .replaceAll('__TT_PRINT_COUNT__', escapeHtml(String(usageStats.printCount)))
    .replaceAll('__TT_USAGE_DAYS__', escapeHtml(usageStats.daysLabel))
    .replaceAll('__TT_CYCLE_DAYS__', escapeHtml(String(settings.cycleIntervalDays || 7)))
    .replaceAll('__TT_PROFILE_BODY_CLASS__', profileMeta.bodyClass)
    .replaceAll('__TT_PROFILE_LABEL__', escapeHtml(profileMeta.label))
    .replaceAll('__TT_PROFILE_SECTION_HTML__', profileMeta.sectionHtml);
}

/**
 * Escapa aspas simples para literais single-quoted em PowerShell.
 * @param {string} value
 * @returns {string}
 */
function escapePsSingle(value) {
  return String(value || '').replace(/'/g, "''");
}

/**
 * Amostra instantânea dos contadores de tempo de todos os núcleos de CPU.
 * @returns {{ idle: number; total: number }}
 */
function sampleCpuTicks() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (let i = 0; i < cpus.length; i++) {
    const times = cpus[i].times;
    const coreTotal = times.user + times.nice + times.sys + times.idle + times.irq;
    idle += times.idle;
    total += coreTotal;
  }
  return { idle, total };
}

/**
 * Decodifica os códigos de estado do `Win32_Printer` em status legível em português
 * e determina se o dispositivo está apto a receber impressão sem prender a fila.
 *
 * @param {{
 *   spoolerRunning: boolean;
 *   found: boolean;
 *   workOffline?: boolean;
 *   printerStatus?: number;
 *   extendedPrinterStatus?: number;
 *   printerState?: number;
 *   detectedErrorState?: number;
 * }} raw
 * @returns {PrinterHardwareInspection}
 */
function evaluatePrinterHardwareState(raw) {
  const spoolerRunning = Boolean(raw.spoolerRunning);
  const found = Boolean(raw.found);
  const workOffline = Boolean(raw.workOffline);
  const printerStatus = Number(raw.printerStatus || 0);
  const extendedStatus = Number(raw.extendedPrinterStatus || 0);
  const printerState = Number(raw.printerState || 0);
  const detectedErrorState = Number(raw.detectedErrorState || 0);

  if (!spoolerRunning) {
    return {
      found,
      online: false,
      spoolerRunning: false,
      workOffline,
      printerStatus,
      printerState,
      detectedErrorState,
      statusLabel: 'Spooler Parado',
      reason: 'O serviço Spooler de Impressão do Windows está parado. Impressão abortada.'
    };
  }

  if (!found) {
    return {
      found: false,
      online: false,
      spoolerRunning: true,
      workOffline: true,
      printerStatus: 0,
      printerState: 0,
      detectedErrorState: 0,
      statusLabel: 'Não Encontrada',
      reason: 'A impressora selecionada não foi encontrada no Windows (removida ou renomeada).'
    };
  }

  // Bitmasks clássicos Win32 PRINTER_STATUS_*
  const isBitOffline = (printerState & 0x00000080) !== 0 || (printerState & 0x00000400) !== 0;
  const isBitPaused = (printerState & 0x00000001) !== 0;
  const isBitError = (printerState & 0x00000002) !== 0;
  const isBitPaperJam = (printerState & 0x00000008) !== 0;
  const isBitPaperOut = (printerState & 0x00000010) !== 0;
  const isBitUserIntervention = (printerState & 0x00001000) !== 0;
  const isBitNoToner = (printerState & 0x00040000) !== 0;
  const isBitDoorOpen = (printerState & 0x00400000) !== 0;

  if (workOffline || printerStatus === 7 || extendedStatus === 7 || detectedErrorState === 9 || isBitOffline) {
    return {
      found: true,
      online: false,
      spoolerRunning: true,
      workOffline: true,
      printerStatus,
      printerState,
      detectedErrorState,
      statusLabel: 'Offline',
      reason: 'A impressora está Offline ou desconectada. Purga abortada para não bloquear a fila do Windows.'
    };
  }

  if (isBitPaused || extendedStatus === 8) {
    return {
      found: true,
      online: false,
      spoolerRunning: true,
      workOffline: false,
      printerStatus,
      printerState,
      detectedErrorState,
      statusLabel: 'Pausada',
      reason: 'A fila da impressora está Pausada no Windows. Despause o dispositivo antes de imprimir.'
    };
  }

  if (isBitPaperOut || detectedErrorState === 4) {
    return {
      found: true,
      online: false,
      spoolerRunning: true,
      workOffline: false,
      printerStatus,
      printerState,
      detectedErrorState,
      statusLabel: 'Sem Papel',
      reason: 'A impressora reportou bandeja sem papel. Envio abortado para evitar travamento de fila.'
    };
  }

  if (isBitPaperJam || detectedErrorState === 8) {
    return {
      found: true,
      online: false,
      spoolerRunning: true,
      workOffline: false,
      printerStatus,
      printerState,
      detectedErrorState,
      statusLabel: 'Atolamento',
      reason: 'Atolamento de papel detectado no hardware da impressora.'
    };
  }

  if (isBitDoorOpen || detectedErrorState === 7) {
    return {
      found: true,
      online: false,
      spoolerRunning: true,
      workOffline: false,
      printerStatus,
      printerState,
      detectedErrorState,
      statusLabel: 'Tampa Aberta',
      reason: 'A tampa da impressora está aberta. Feche-a antes de executar a purga.'
    };
  }

  if (isBitNoToner || detectedErrorState === 6) {
    return {
      found: true,
      online: false,
      spoolerRunning: true,
      workOffline: false,
      printerStatus,
      printerState,
      detectedErrorState,
      statusLabel: 'Sem Tinta/Toner',
      reason: 'Nível crítico/esgotado de tinta reportado pelo hardware.'
    };
  }

  if (isBitError || isBitUserIntervention || printerStatus === 6 || extendedStatus === 6 || detectedErrorState === 10 || detectedErrorState === 11) {
    return {
      found: true,
      online: false,
      spoolerRunning: true,
      workOffline: false,
      printerStatus,
      printerState,
      detectedErrorState,
      statusLabel: 'Erro no Dispositivo',
      reason: 'A impressora reportou estado de erro físico ou intervenção necessária. Impressão abortada.'
    };
  }

  return {
    found: true,
    online: true,
    spoolerRunning: true,
    workOffline: false,
    printerStatus,
    printerState,
    detectedErrorState,
    statusLabel: (printerStatus === 4 || printerStatus === 5) ? 'Imprimindo / Aquecendo' : 'Online • Pronta'
  };
}

class PrinterMaintenanceService {
  /**
   * @param {{
   *   appRoot: string;
   *   runPowerShell: (script: string, timeoutMs?: number) => Promise<{ success: boolean; output: string }>;
   *   getMainWindow: () => Electron.BrowserWindow | null;
   *   openAndFocusMainWindow: (targetTab?: string) => void;
   *   requestAppQuit: () => void;
   *   log?: (msg: string) => void;
   * }} deps
   */
  constructor(deps) {
    this._appRoot = deps.appRoot;
    this._runPs = deps.runPowerShell;
    this._getMainWindow = deps.getMainWindow;
    this._openAndFocusMainWindow = deps.openAndFocusMainWindow;
    this._requestAppQuit = deps.requestAppQuit;
    this._onPrinterSelected = typeof deps.onPrinterSelected === 'function' ? deps.onPrinterSelected : null;
    this._onErrorAlertsChanged = typeof deps.onErrorAlertsChanged === 'function' ? deps.onErrorAlertsChanged : null;
    this._getAgentErrorAlertsEnabled = typeof deps.getAgentErrorAlertsEnabled === 'function' ? deps.getAgentErrorAlertsEnabled : null;
    this._getSpoolerAgentState = typeof deps.getSpoolerAgentState === 'function' ? deps.getSpoolerAgentState : null;
    this._onCheckAppUpdate = typeof deps.onCheckAppUpdate === 'function' ? deps.onCheckAppUpdate : null;
    this._log = typeof deps.log === 'function' ? deps.log : () => {};

    this._store = new ThunderToolsConfigStore({
      userDataPath: app.getPath('userData'),
      log: this._log
    });

    /** @type {Electron.BrowserWindow | null} */
    this._widgetWindow = null;
    /** @type {Electron.Tray | null} */
    this._tray = null;
    /** @type {string | null} */
    this._availableUpdateVersion = null;

    this._isPurging = false;
    this._isDisposed = false;

    /** @type {PrinterMaintenanceBroadcastPayload['lastAlert']} */
    this._lastAlert = null;

    // Controle de CPU delta sem bloqueio
    this._prevCpuSample = sampleCpuTicks();
    this._lastCpuPercent = 0;

    // Cache leve de Disco + Spooler
    this._diskCache = {
      freeDisk: 0,
      spoolerHealthy: true,
      updatedAt: 0
    };
    /** @type {Promise<{ freeDisk: number; spoolerHealthy: boolean }> | null} */
    this._diskInflight = null;

    // Cache curto de inspeção da impressora vinculada
    /** @type {{ printerName: string | null; data: PrinterHardwareInspection | null; updatedAt: number }} */
    this._printerHealthCache = {
      printerName: null,
      data: null,
      updatedAt: 0
    };

    /** @type {WindowsPrinterDevice[]} */
    this._lastPrintersList = [];
    /** @type {RecentPrintActivitySummary | null} */
    this._lastPrintActivity = null;

    // Cooldown para evitar spam de tentativas automáticas quando a impressora está desligada
    this._lastAutoOfflineAttemptAt = 0;
    this._autoOfflineLoggedForCurrentCycle = false;

    /** @type {NodeJS.Timeout | null} */
    this._schedulerTimer = null;
    /** @type {NodeJS.Timeout | null} */
    this._telemetryTimer = null;
    /** @type {NodeJS.Timeout | null} */
    this._bootCheckTimer = null;
    /** @type {NodeJS.Timeout | null} */
    this._widgetMoveSaveTimer = null;
    /** @type {NodeJS.Timeout | null} */
    this._temporaryAlertCloseTimer = null;
    this._temporaryAlertWindow = false;
    this._activeAgentAlertKey = '';
    this._dismissedAgentAlertKey = '';
    this._latestSpoolerAgentState = null;
  }

  /**
   * Inicializa store, IPC handlers, System Tray, Widget Desktop (se habilitado) e Timer Determinístico.
   * @param {{ isAutostart?: boolean }} [opts]
   */
  initialize(opts = {}) {
    const settings = this._store.load().printerMaintenance;
    this._log(`[PrinterMaintenance] Inicializando serviço (autostart=${Boolean(opts.isAutostart)}, printer=${settings.selectedPrinter || 'none'}, widget=${settings.widgetEnabled}, deferBg=${Boolean(opts.deferBackground)})`);

    this._registerIpcHandlers();
    if (!opts.deferBackground) {
      this.startBackgroundServices();
    }
  }

  /**
   * Inicia bandeja, registro de logon, Widget Desktop e timers em segundo plano.
   * Seguro para chamadas repetidas (idempotente).
   */
  startBackgroundServices() {
    if (this._backgroundServicesStarted || this._isDisposed) return;
    this._backgroundServicesStarted = true;
    const settings = this._store.getPrinterMaintenance();

    this.ensureTray();

    // Sincroniza registro de inicialização do Windows com o estado salvo (caso executável tenha mudado de caminho)
    if (settings.startWithWindows) {
      try {
        this._applyElectronLoginItem(true);
      } catch (err) {
        this._log(`[PrinterMaintenance] Falha ao sincronizar LoginItem no boot: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Se widgetEnabled e verificationEnabled estiverem ativos, abre o Widget Único
    if (settings.verificationEnabled && settings.widgetEnabled) {
      this.showWidgetWindow();
    }

    // Inicia timers apenas se a verificação periódica estiver ativa
    if (settings.verificationEnabled) {
      this._startBackgroundTimers();
    }

    // Reavalia imediatamente ao acordar de Suspensão / Hibernação do Windows
    try {
      powerMonitor.on('resume', () => {
        if (this._isDisposed || !this._store.getPrinterMaintenance().verificationEnabled) return;
        this._log('[PrinterMaintenance] Sistema retornou de suspensão; agendando verificação preventiva.');
        this._lastAutoOfflineAttemptAt = 0;
        setTimeout(() => {
          if (!this._isDisposed) this._evaluateAutonomousSchedule().catch(() => {});
        }, 8000);
      });
    } catch (_) {}
  }

  /**
   * Indica se o aplicativo deve continuar rodando em segundo plano na bandeja
   * quando o usuário fecha a janela principal.
   * @returns {boolean}
   */
  shouldKeepBackgroundAlive() {
    const s = this._store.getPrinterMaintenance();
    return Boolean(s.verificationEnabled && (s.widgetEnabled || s.startWithWindows || s.autoPrintEnabled));
  }

  /**
   * Retorna cópia das configurações atuais.
   * @returns {PrinterMaintenanceSettings}
   */
  getSettings() {
    return this._store.getPrinterMaintenance();
  }

  /**
   * Calcula de forma 100% determinística o estado do ciclo preventivo baseado exclusivamente
   * em `lastPurgeTimestamp` e `cycleIntervalDays` (Zero falsos positivos de contadores do Windows).
   *
   * @param {PrinterMaintenanceSettings} [settingsArg]
   * @returns {PurgeCycleStatus}
   */
  computeCycleStatus(settingsArg) {
    const settings = settingsArg || this._store.getPrinterMaintenance();
    const hasPrinter = Boolean(settings.selectedPrinter);
    const intervalDays = VALID_INTERVAL_DAYS.includes(settings.cycleIntervalDays)
      ? settings.cycleIntervalDays
      : 7;
    const cycleMs = intervalDays * DAY_MS;
    const lastTs = Number(settings.lastPurgeTimestamp || 0);
    const neverPurged = lastTs <= 0;

    if (neverPurged) {
      return {
        hasPrinter,
        neverPurged: true,
        isOverdue: true,
        cycleIntervalDays: intervalDays,
        lastPurgeTimestamp: 0,
        nextPurgeTimestamp: null,
        daysRemaining: 0,
        hoursRemaining: 0,
        progressPercent: 100
      };
    }

    const now = Date.now();
    const nextTs = lastTs + cycleMs;
    const remainingMs = nextTs - now;
    const elapsedMs = Math.max(0, now - lastTs);

    if (remainingMs <= 0) {
      return {
        hasPrinter,
        neverPurged: false,
        isOverdue: true,
        cycleIntervalDays: intervalDays,
        lastPurgeTimestamp: lastTs,
        nextPurgeTimestamp: nextTs,
        daysRemaining: 0,
        hoursRemaining: 0,
        progressPercent: 100
      };
    }

    const daysRemaining = Math.max(1, Math.ceil(remainingMs / DAY_MS));
    const hoursRemaining = Math.max(1, Math.ceil(remainingMs / HOUR_MS));
    const progressPercent = Math.min(99, Math.max(0, Math.round((elapsedMs / cycleMs) * 100)));

    return {
      hasPrinter,
      neverPurged: false,
      isOverdue: false,
      cycleIntervalDays: intervalDays,
      lastPurgeTimestamp: lastTs,
      nextPurgeTimestamp: nextTs,
      daysRemaining,
      hoursRemaining,
      progressPercent
    };
  }

  // ════════════════════════════════════════════════════════════════════════════
  // 1. HARDWARE GUARD (WMI/CIM Win32_Printer) & LISTAGEM DE DISPOSITIVOS
  // ════════════════════════════════════════════════════════════════════════════

  /**
   * Inspeciona detalhadamente o status físico da impressora via PowerShell CIM (`Win32_Printer`).
   * @param {string} printerName
   * @returns {Promise<PrinterHardwareInspection>}
   */
  async inspectPrinterHardware(printerName) {
    const cleanName = typeof printerName === 'string' ? printerName.trim() : '';
    if (!cleanName) {
      return {
        found: false,
        online: false,
        spoolerRunning: true,
        workOffline: true,
        printerStatus: 0,
        printerState: 0,
        detectedErrorState: 0,
        statusLabel: 'Não Vinculada',
        reason: 'Nenhuma impressora foi selecionada para manutenção.'
      };
    }

    const safePsName = escapePsSingle(cleanName);
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$spooler = Get-Service -Name 'Spooler'
$spoolerOk = ($null -ne $spooler -and $spooler.Status -eq 'Running')
if (-not $spoolerOk) {
  [PSCustomObject]@{ spoolerRunning = $false; envHealthy = $true; found = $false } | ConvertTo-Json -Compress
  exit 0
}
$envKey = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Print\\Environments\\Windows x64\\Print Processors\\winprint')
$envOk = ($null -ne $envKey)
if ($envKey) { $envKey.Close() }

$target = '${safePsName}'
$wqlTarget = $target.Replace('\\', '\\\\').Replace("'", "\\'")
$p = Get-CimInstance -ClassName Win32_Printer -Filter ("Name='" + $wqlTarget + "'") | Select-Object -First 1
if ($null -ne $p) {
  $pPort = [string]$p.PortName
  $pDriver = [string]$p.DriverName
  $tcpMap = @{}
  $wsdMap = @{}
  $wsdEnumMap = @{}
  $pnpPrinters = $null
  if ($pPort -notmatch '^(PORTPROMPT:|FILE:|SHRFAX:|XPSPORT:|NUL:?|TS\\d+|AD_Port|Microsoft)') {
    ${PS_HARDWARE_TOPOLOGY_SNIPPET}
  }
  [PSCustomObject]@{
    spoolerRunning = $true
    envHealthy = [bool]$envOk
    found = $true
    source = 'wmi'
    name = [string]$p.Name
    driverName = $pDriver
    portName = $pPort
    workOffline = [bool]$p.WorkOffline
    printerStatus = [int]$p.PrinterStatus
    extendedPrinterStatus = [int]$p.ExtendedPrinterStatus
    printerState = [int]$p.PrinterState
    detectedErrorState = [int]$p.DetectedErrorState
    tcpMap = $tcpMap
    wsdMap = $wsdMap
    wsdEnumMap = $wsdEnumMap
    pnpPrinters = if ($null -eq $pnpPrinters) { $null } else { @($pnpPrinters) }
  } | ConvertTo-Json -Compress -Depth 5
  exit 0
}

# Verifica se a impressora existe no Registro do Windows mas não subiu no WMI por falha do ambiente do Spooler
$regFound = $false
$regRoot = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Print\\Printers')
if ($regRoot) {
  foreach ($sub in $regRoot.GetSubKeyNames()) {
    $sk = $regRoot.OpenSubKey($sub)
    if ($sk) {
      $n = [string]$sk.GetValue('Name', $sub)
      if ($n -ieq $target -or $sub -ieq $target) { $regFound = $true }
      $sk.Close()
      if ($regFound) { break }
    }
  }
  $regRoot.Close()
}

[PSCustomObject]@{
  spoolerRunning = $true
  envHealthy = [bool]$envOk
  found = [bool]$regFound
  regOnly = [bool]$regFound
} | ConvertTo-Json -Compress
`;

    try {
      const res = await this._runPs(script, 10000);
      if (!res || !res.success || !res.output) {
        return {
          found: false,
          online: false,
          spoolerRunning: false,
          workOffline: true,
          printerStatus: 0,
          printerState: 0,
          detectedErrorState: 0,
          statusLabel: 'Falha WMI',
          reason: 'Não foi possível consultar o status WMI/CIM da impressora no Windows.'
        };
      }

      const parsed = JSON.parse(res.output);
      /** @type {PrinterHardwareInspection} */
      let evaluation;
      if (parsed && parsed.regOnly) {
        evaluation = {
          found: true,
          online: false,
          spoolerRunning: Boolean(parsed.spoolerRunning),
          workOffline: true,
          printerStatus: 7,
          printerState: 128,
          detectedErrorState: 9,
          statusLabel: parsed.envHealthy === false ? 'Erro Spooler (winprint)' : 'Inativa no Spooler',
          reason: parsed.envHealthy === false
            ? 'Impressora localizada no Registro, mas o ambiente x64 do Spooler (winprint) está corrompido (Erro 0x8007070D). Use o botão "Reparar Ambiente do Spooler".'
            : 'Impressora registrada no Windows, porém não inicializada pelo serviço de Spooler. Envio abortado.'
        };
      } else {
        evaluation = evaluatePrinterHardwareState(parsed);
        if (evaluation.online) {
          const [realEval] = await evaluateRealAvailabilityBatch(
            [{
              name: String(parsed.name || cleanName),
              driverName: String(parsed.driverName || ''),
              portName: String(parsed.portName || ''),
              baseEval: evaluation
            }],
            {
              tcpMap: parsed.tcpMap || {},
              wsdMap: parsed.wsdMap || {},
              wsdEnumMap: parsed.wsdEnumMap || {},
              pnpPrinters: parsed.pnpPrinters
            },
            (s, t) => this._runPs(s, t)
          );
          if (realEval) {
            evaluation = realEval;
          }
        }
      }
      this._printerHealthCache = {
        printerName: cleanName,
        data: evaluation,
        updatedAt: Date.now()
      };
      // Aproveita para sincronizar saúde do spooler no cache de telemetria
      this._diskCache.spoolerHealthy = evaluation.spoolerRunning;
      return evaluation;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this._log(`[PrinterMaintenance] Erro em inspectPrinterHardware("${cleanName}"): ${msg}`);
      return {
        found: false,
        online: false,
        spoolerRunning: false,
        workOffline: true,
        printerStatus: 0,
        printerState: 0,
        detectedErrorState: 0,
        statusLabel: 'Indisponível',
        reason: 'Erro ao validar disponibilidade de hardware da impressora.'
      };
    }
  }

  /**
   * Verifica via PowerShell CIM (`Get-CimInstance Win32_Printer`) se a impressora está Online e pronta.
   * Assinatura estrita exigida pela arquitetura.
   *
   * @param {string} printerName
   * @returns {Promise<boolean>}
   */
  async checkPrinterOnline(printerName) {
    const inspection = await this.inspectPrinterHardware(printerName);
    return Boolean(inspection.online);
  }

  /**
   * Lista todas as impressoras instaladas no Windows combinando 3 camadas:
   * 1. WMI/CIM (`Win32_Printer`) — fonte primária com telemetria completa de hardware
   * 2. API nativa Electron (`webContents.getPrintersAsync()`) — filas de sessão do usuário
   * 3. Windows Registry (`HKLM\...\Control\Print\Printers` + `HKCU\Printers\Connections`) — garante que
   *    todas as impressoras instaladas apareçam mesmo se `Print\Environments` estiver corrompido (0x8007070D).
   *
   * @returns {Promise<{ success: boolean; printers: WindowsPrinterDevice[]; spoolerRunning: boolean; spoolerEnvHealthy: boolean; error?: string }>}
   */
  async listWindowsPrinters() {
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$spooler = Get-Service -Name 'Spooler'
$spoolerOk = ($null -ne $spooler -and $spooler.Status -eq 'Running')
$envKey = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Print\\Environments\\Windows x64\\Print Processors\\winprint')
$envOk = ($null -ne $envKey)
if ($envKey) { $envKey.Close() }

$defaultPrinterName = ''
$winKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows')
if ($winKey) {
  $devVal = [string]$winKey.GetValue('Device', '')
  if ($devVal -and $devVal.Contains(',')) {
    $defaultPrinterName = $devVal.Split(',')[0].Trim()
  }
  $winKey.Close()
}

$map = @{}
if ($spoolerOk) {
  $cimList = @(Get-CimInstance -ClassName Win32_Printer)
  foreach ($p in $cimList) {
    if ($p -and $p.Name) {
      $n = [string]$p.Name
      $map[$n.ToLowerInvariant()] = [PSCustomObject]@{
        name = $n
        driverName = [string]$p.DriverName
        portName = [string]$p.PortName
        isDefault = [bool]($p.Default -or ($n -ieq $defaultPrinterName))
        workOffline = [bool]$p.WorkOffline
        printerStatus = [int]$p.PrinterStatus
        extendedPrinterStatus = [int]$p.ExtendedPrinterStatus
        printerState = [int]$p.PrinterState
        detectedErrorState = [int]$p.DetectedErrorState
        source = 'wmi'
      }
    }
  }
}

# Fallback/Complemento: Impressoras locais registradas em HKLM\\SYSTEM\\CurrentControlSet\\Control\\Print\\Printers
$regPrinters = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Print\\Printers')
if ($regPrinters) {
  foreach ($subName in $regPrinters.GetSubKeyNames()) {
    $sk = $regPrinters.OpenSubKey($subName)
    if ($sk) {
      $pName = [string]$sk.GetValue('Name', $subName)
      if (-not $pName) { $pName = $subName }
      $keyLower = $pName.ToLowerInvariant()
      if (-not $map.ContainsKey($keyLower)) {
        $attrs = [int]$sk.GetValue('Attributes', 0)
        $isOfflineAttr = (($attrs -band 0x400) -ne 0)
        $map[$keyLower] = [PSCustomObject]@{
          name = $pName
          driverName = [string]$sk.GetValue('Printer Driver', '')
          portName = [string]$sk.GetValue('Port', '')
          isDefault = [bool]($pName -ieq $defaultPrinterName)
          workOffline = [bool]($isOfflineAttr -or (-not $envOk) -or (-not $spoolerOk))
          printerStatus = if ($envOk -and $spoolerOk -and (-not $isOfflineAttr)) { 3 } else { 7 }
          extendedPrinterStatus = if ($envOk -and $spoolerOk -and (-not $isOfflineAttr)) { 2 } else { 7 }
          printerState = if ($envOk -and $spoolerOk -and (-not $isOfflineAttr)) { 0 } else { 128 }
          detectedErrorState = if ($envOk -and $spoolerOk -and (-not $isOfflineAttr)) { 0 } else { 9 }
          source = 'registry'
        }
      }
      $sk.Close()
    }
  }
  $regPrinters.Close()
}

# Conexões de impressoras compartilhadas por usuário em HKCU\\Printers\\Connections
$connKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Printers\\Connections')
if ($connKey) {
  foreach ($cSub in $connKey.GetSubKeyNames()) {
    $uncName = $cSub -replace ',', '\\'
    $keyLower = $uncName.ToLowerInvariant()
    if ($uncName -and (-not $map.ContainsKey($keyLower))) {
      $csk = $connKey.OpenSubKey($cSub)
      $srv = if ($csk) { [string]$csk.GetValue('Server', '') } else { '' }
      if ($csk) { $csk.Close() }
      $map[$keyLower] = [PSCustomObject]@{
        name = $uncName
        driverName = 'Impressora de Rede (SMB/RPC)'
        portName = $srv
        isDefault = [bool]($uncName -ieq $defaultPrinterName)
        workOffline = [bool]((-not $envOk) -or (-not $spoolerOk))
        printerStatus = if ($envOk -and $spoolerOk) { 3 } else { 7 }
        extendedPrinterStatus = if ($envOk -and $spoolerOk) { 2 } else { 7 }
        printerState = if ($envOk -and $spoolerOk) { 0 } else { 128 }
        detectedErrorState = if ($envOk -and $spoolerOk) { 0 } else { 9 }
        source = 'registry-network'
      }
    }
  }
  $connKey.Close()
}

${PS_HARDWARE_TOPOLOGY_SNIPPET}

$sorted = @($map.Values | Sort-Object @{Expression={ -not $_.isDefault }}, name)
[PSCustomObject]@{
  spoolerRunning = [bool]$spoolerOk
  spoolerEnvHealthy = [bool]$envOk
  printers = $sorted
  tcpMap = $tcpMap
  wsdMap = $wsdMap
  wsdEnumMap = $wsdEnumMap
  pnpPrinters = if ($null -eq $pnpPrinters) { $null } else { @($pnpPrinters) }
} | ConvertTo-Json -Compress -Depth 5
`;

    try {
      const res = await this._runPs(script, 12000);
      if (!res || !res.success || !res.output) {
        return {
          success: false,
          printers: [],
          spoolerRunning: false,
          spoolerEnvHealthy: true,
          error: (res && res.output) || 'Falha ao consultar dispositivos de impressão no Windows.'
        };
      }

      const parsed = JSON.parse(res.output);
      const spoolerRunning = Boolean(parsed && parsed.spoolerRunning);
      const spoolerEnvHealthy = parsed && typeof parsed.spoolerEnvHealthy === 'boolean'
        ? parsed.spoolerEnvHealthy
        : true;
      const rawList = Array.isArray(parsed && parsed.printers)
        ? parsed.printers
        : (parsed && parsed.printers ? [parsed.printers] : []);

      // Camada complementar: API nativa Chromium/Electron getPrintersAsync()
      const knownLower = new Set(rawList.map(item => String(item.name || '').toLowerCase()));
      const mainWin = this._getMainWindow();
      if (mainWin && !mainWin.isDestroyed() && mainWin.webContents && typeof mainWin.webContents.getPrintersAsync === 'function') {
        try {
          const electronPrinters = await mainWin.webContents.getPrintersAsync();
          if (Array.isArray(electronPrinters)) {
            for (const ep of electronPrinters) {
              if (ep && ep.name && !knownLower.has(ep.name.toLowerCase())) {
                knownLower.add(ep.name.toLowerCase());
                rawList.push({
                  name: ep.name,
                  driverName: (ep.options && (ep.options['printer-make-and-model'] || ep.description)) || '',
                  portName: '',
                  isDefault: Boolean(ep.isDefault),
                  workOffline: ep.status !== 0,
                  printerStatus: ep.status === 0 ? 3 : 7,
                  extendedPrinterStatus: ep.status === 0 ? 2 : 7,
                  printerState: ep.status || 0,
                  detectedErrorState: 0,
                  source: 'electron'
                });
              }
            }
          }
        } catch (_) {}
      }

      const baseItems = rawList
        .map((p) => {
          const isRegFallbackBrokenEnv = (p.source === 'registry' || p.source === 'registry-network') && !spoolerEnvHealthy;
          const baseEval = isRegFallbackBrokenEnv
            ? {
                found: true,
                spoolerRunning,
                workOffline: true,
                printerStatus: 7,
                printerState: 128,
                detectedErrorState: 9,
                online: false,
                statusLabel: 'Erro Spooler (winprint)',
                reason: 'Ambiente x64 do Spooler (winprint) corrompido.'
              }
            : evaluatePrinterHardwareState({
                spoolerRunning,
                found: true,
                workOffline: p.workOffline,
                printerStatus: p.printerStatus,
                extendedPrinterStatus: p.extendedPrinterStatus,
                printerState: p.printerState,
                detectedErrorState: p.detectedErrorState
              });
          return {
            raw: p,
            name: String(p.name || ''),
            driverName: String(p.driverName || ''),
            portName: String(p.portName || ''),
            baseEval
          };
        })
        .filter(item => Boolean(item.name));

      const realEvals = await evaluateRealAvailabilityBatch(
        baseItems.map(({ name, driverName, portName, baseEval }) => ({ name, driverName, portName, baseEval })),
        {
          tcpMap: (parsed && parsed.tcpMap) || {},
          wsdMap: (parsed && parsed.wsdMap) || {},
          wsdEnumMap: (parsed && parsed.wsdEnumMap) || {},
          pnpPrinters: parsed ? parsed.pnpPrinters : null
        },
        (s, t) => this._runPs(s, t)
      );

      /** @type {WindowsPrinterDevice[]} */
      const printers = baseItems.map((item, idx) => {
        const evalState = realEvals[idx] || item.baseEval;
        const p = item.raw;
        return {
          name: item.name,
          driverName: item.driverName,
          portName: item.portName,
          isDefault: Boolean(p.isDefault),
          workOffline: evalState.workOffline,
          printerStatus: evalState.printerStatus,
          printerState: evalState.printerState,
          detectedErrorState: evalState.detectedErrorState,
          online: evalState.online,
          statusLabel: evalState.statusLabel,
          reason: evalState.reason || '',
          portType: evalState.portType || '',
          resolvedIp: evalState.resolvedIp || '',
          source: p.source || 'wmi'
        };
      });

      this._lastPrintersList = printers;

      // Atualiza cache se a impressora selecionada estiver na lista e sincroniza UI
      const currentSelected = this._store.getPrinterMaintenance().selectedPrinter;
      if (currentSelected) {
        const foundSelected = printers.find(p => p.name === currentSelected);
        if (foundSelected) {
          this._printerHealthCache = {
            printerName: currentSelected,
            data: {
              found: true,
              online: foundSelected.online,
              spoolerRunning,
              workOffline: foundSelected.workOffline,
              printerStatus: foundSelected.printerStatus,
              printerState: foundSelected.printerState,
              detectedErrorState: foundSelected.detectedErrorState,
              statusLabel: foundSelected.statusLabel,
              reason: foundSelected.reason || ''
            },
            updatedAt: Date.now()
          };
          this.broadcastState({ refreshPrinterHealth: false }).catch(() => {});
        }
      }

      return { success: true, printers, spoolerRunning, spoolerEnvHealthy };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this._log(`[PrinterMaintenance] Erro ao listar impressoras: ${msg}`);
      return { success: false, printers: [], spoolerRunning: false, spoolerEnvHealthy: true, error: msg };
    }
  }

  /**
   * Reconstrói a estrutura padrão `HKLM\SYSTEM\CurrentControlSet\Control\Print\Environments`
   * quando o Windows apresenta Erro 0x8007070D / Event 367 (`winprint` ausente) e reinicia o Spooler.
   *
   * @returns {Promise<{ success: boolean; needsAdmin?: boolean; message?: string; error?: string }>}
   */
  async repairSpoolerEnvironment() {
    const script = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  [PSCustomObject]@{ ok = $false; needsAdmin = $true; msg = 'Permissão negada pelo Windows: o ThunderTools precisa estar rodando como Administrador para reconstruir HKLM\\SYSTEM\\CurrentControlSet\\Control\\Print\\Environments.' } | ConvertTo-Json -Compress
  exit 0
}
try {
  $neededDrivers = New-Object System.Collections.Generic.HashSet[string]([System.StringComparer]::OrdinalIgnoreCase)
  $rk = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Print\\Printers')
  if ($rk) {
    foreach ($sub in $rk.GetSubKeyNames()) {
      $sk = $rk.OpenSubKey($sub)
      if ($sk) {
        $dn = [string]$sk.GetValue('Printer Driver', '')
        if ($dn -and $dn.Trim()) { [void]$neededDrivers.Add($dn.Trim()) }
        $sk.Close()
      }
    }
    $rk.Close()
  }

  Stop-Service -Name 'Spooler' -Force -ErrorAction SilentlyContinue
  $base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Print\\Environments'
  if (-not (Test-Path $base)) { New-Item -Path $base -Force | Out-Null }

  # Ambiente Windows x64
  $x64 = Join-Path $base 'Windows x64'
  New-Item -Path $x64 -Force | Out-Null
  New-ItemProperty -Path $x64 -Name 'Directory' -Value 'x64' -PropertyType String -Force | Out-Null

  $drv64 = Join-Path $x64 'Drivers'
  New-Item -Path $drv64 -Force | Out-Null
  New-ItemProperty -Path $drv64 -Name 'Directory' -Value 'x64' -PropertyType String -Force | Out-Null

  $v3 = Join-Path $drv64 'Version-3'
  New-Item -Path $v3 -Force | Out-Null
  New-ItemProperty -Path $v3 -Name 'Directory' -Value '3' -PropertyType String -Force | Out-Null
  New-ItemProperty -Path $v3 -Name 'MajorVersion' -Value 3 -PropertyType DWord -Force | Out-Null
  New-ItemProperty -Path $v3 -Name 'MinorVersion' -Value 0 -PropertyType DWord -Force | Out-Null

  $v4 = Join-Path $drv64 'Version-4'
  New-Item -Path $v4 -Force | Out-Null
  New-ItemProperty -Path $v4 -Name 'Directory' -Value '4' -PropertyType String -Force | Out-Null
  New-ItemProperty -Path $v4 -Name 'MajorVersion' -Value 4 -PropertyType DWord -Force | Out-Null
  New-ItemProperty -Path $v4 -Name 'MinorVersion' -Value 0 -PropertyType DWord -Force | Out-Null

  $pp64 = Join-Path $x64 'Print Processors'
  New-Item -Path $pp64 -Force | Out-Null
  $wp64 = Join-Path $pp64 'winprint'
  New-Item -Path $wp64 -Force | Out-Null
  New-ItemProperty -Path $wp64 -Name 'Driver' -Value 'winprint.dll' -PropertyType String -Force | Out-Null

  # Registra processadores adicionais presentes em System32\\spool\\prtprocs\\x64
  $prtProcDir = Join-Path $env:SystemRoot 'System32\\spool\\prtprocs\\x64'
  if (Test-Path $prtProcDir) {
    Get-ChildItem -Path $prtProcDir -Filter '*.dll' -ErrorAction SilentlyContinue | ForEach-Object {
      $procName = [System.IO.Path]::GetFileNameWithoutExtension($_.Name)
      if ($procName -and $procName -ne 'winprint') {
        $pk = Join-Path $pp64 $procName
        New-Item -Path $pk -Force | Out-Null
        New-ItemProperty -Path $pk -Name 'Driver' -Value $_.Name -PropertyType String -Force | Out-Null
      }
    }
  }

  # Ambiente Windows NT x86 (compatibilidade 32 bits)
  $x86 = Join-Path $base 'Windows NT x86'
  New-Item -Path $x86 -Force | Out-Null
  New-ItemProperty -Path $x86 -Name 'Directory' -Value 'W32X86' -PropertyType String -Force | Out-Null
  $drv86 = Join-Path $x86 'Drivers\\Version-3'
  New-Item -Path $drv86 -Force | Out-Null
  New-ItemProperty -Path $drv86 -Name 'Directory' -Value '3' -PropertyType String -Force | Out-Null
  New-ItemProperty -Path $drv86 -Name 'MajorVersion' -Value 3 -PropertyType DWord -Force | Out-Null
  New-ItemProperty -Path $drv86 -Name 'MinorVersion' -Value 0 -PropertyType DWord -Force | Out-Null
  $wp86 = Join-Path $x86 'Print Processors\\winprint'
  New-Item -Path $wp86 -Force | Out-Null
  New-ItemProperty -Path $wp86 -Name 'Driver' -Value 'winprint.dll' -PropertyType String -Force | Out-Null

  Start-Service -Name 'Spooler' -ErrorAction Stop
  Start-Sleep -Milliseconds 900

  $restoredDrivers = 0
  foreach ($dName in $neededDrivers) {
    try {
      Add-PrinterDriver -Name $dName -ErrorAction Stop | Out-Null
      $restoredDrivers++
    } catch {}
  }

  if ($restoredDrivers -gt 0) {
    Restart-Service -Name 'Spooler' -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 1000
  }

  $count = @(Get-CimInstance -ClassName Win32_Printer -ErrorAction SilentlyContinue).Count
  [PSCustomObject]@{
    ok = $true
    wmiCount = [int]$count
    restoredDrivers = [int]$restoredDrivers
    msg = "Ambiente x64 (winprint.dll) reconstruído com sucesso! Drivers remontados: $restoredDrivers • Impressoras ativas no WMI: $count."
  } | ConvertTo-Json -Compress
} catch {
  try { Start-Service -Name 'Spooler' -ErrorAction SilentlyContinue } catch {}
  [PSCustomObject]@{ ok = $false; msg = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;
    const res = await this._runPs(script, 45000);
    if (!res || !res.output) {
      return { success: false, error: 'Falha ao executar reparo do ambiente do Spooler.' };
    }
    try {
      const parsed = JSON.parse(res.output);
      this._printerHealthCache = { printerName: null, data: null, updatedAt: 0 };
      await this.broadcastState({ refreshPrinterHealth: true });
      if (parsed.ok) {
        return { success: true, message: parsed.msg };
      }
      return { success: false, needsAdmin: Boolean(parsed.needsAdmin), error: parsed.msg };
    } catch (_) {
      return { success: false, error: res.output };
    }
  }

  // ════════════════════════════════════════════════════════════════════════════
  // 2. EXECUÇÃO 100% SILENCIOSA DA PURGA (HIDDEN BROWSERWINDOW)
  // ════════════════════════════════════════════════════════════════════════════

  /**
   * Executa a purga preventiva em uma `BrowserWindow` oculta (`show: false`)
   * utilizando `webContents.print({ silent: true })`, precedida por guarda WMI/CIM.
   *
   * @param {PurgeTriggerSource} [trigger='manual']
   * @returns {Promise<SilentPurgeResult>}
   */
  async executeSilentPurge(trigger = 'manual') {
    if (this._isPurging) {
      return {
        success: false,
        error: 'Já existe um envio silencioso de purga em execução.'
      };
    }

    const settings = this._store.getPrinterMaintenance();
    const printerName = settings.selectedPrinter;

    if (!printerName) {
      const errMsg = 'Selecione e vincule uma impressora antes de executar a purga preventiva.';
      this._setAlert('warning', errMsg);
      await this.broadcastState();
      return { success: false, error: errMsg };
    }

    // Validação prévia do documento antes de acionar hardware
    const isCustomMode = settings.documentMode === 'custom';
    const customPath = settings.customFilePath;
    let customFileCheck = { valid: false, resolvedPath: '', ext: '', size: 0, reason: '' };
    if (isCustomMode) {
      customFileCheck = validateCustomPurgeFilePath(customPath);
      if (!customFileCheck.valid) {
        const errMsg = customFileCheck.reason;
        this._setAlert('error', errMsg);
        this._store.appendPurgeHistory({
          timestamp: Date.now(),
          printerName,
          documentMode: 'custom',
          customFileName: customPath ? path.basename(String(customPath)) : null,
          trigger,
          outcome: 'error',
          message: errMsg
        });
        await this.broadcastState();
        return { success: false, error: errMsg };
      }
      if (IMAGE_EXTENSIONS.has(customFileCheck.ext) && customFileCheck.size > CUSTOM_IMAGE_MAX_BYTES) {
        const errMsg = 'A imagem personalizada excede o limite de 32 MB para impressão silenciosa.';
        this._setAlert('error', errMsg);
        await this.broadcastState();
        return { success: false, error: errMsg };
      }
    }

    this._isPurging = true;
    await this.broadcastState();

    /** @type {Electron.BrowserWindow | null} */
    let workerWin = null;
    /** @type {string | null} */
    let tempHtmlPath = null;

    try {
      // 1. Guarda obrigatória WMI/CIM contra fila presa no Spooler do Windows
      const inspection = await this.inspectPrinterHardware(printerName);
      if (!inspection.online) {
        const abortReason = inspection.reason || `A impressora "${printerName}" está Offline. Purga abortada para não travar a fila do Windows.`;
        this._log(`[PrinterMaintenance] Purga abortada (${trigger}): ${abortReason}`);
        this._setAlert('warning', abortReason);

        const shouldLogHistory = trigger !== 'auto' || !this._autoOfflineLoggedForCurrentCycle;
        if (shouldLogHistory) {
          this._store.appendPurgeHistory({
            timestamp: Date.now(),
            printerName,
            documentMode: settings.documentMode,
            customFileName: isCustomMode && customPath ? path.basename(customPath) : null,
            trigger,
            outcome: 'aborted_offline',
            message: abortReason
          });
          if (trigger === 'auto') {
            this._autoOfflineLoggedForCurrentCycle = true;
          }
        }

        return {
          success: false,
          abortedOffline: true,
          error: abortReason
        };
      }

      // 2. Criação de BrowserWindow 100% oculta para renderização e envio direto ao driver
      workerWin = new BrowserWindow({
        width: 794,
        height: 1123,
        show: false,
        skipTaskbar: true,
        backgroundColor: '#FFFFFF',
        paintWhenInitiallyHidden: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          plugins: isCustomMode && customFileCheck.ext === '.pdf',
          sandbox: false,
          webviewTag: false,
          allowRunningInsecureContent: false,
          experimentalFeatures: false,
          devTools: !app.isPackaged
        }
      });

      if (isCustomMode && customFileCheck.valid) {
        const ext = customFileCheck.ext;
        if (IMAGE_EXTENSIONS.has(ext)) {
          // Renderiza qualquer imagem (incluindo SVG) dentro de <img> isolado com CSP estrita,
          // achatando canal alpha sobre branco #FFFFFF para evitar artefatos GDI.
          const imgBuf = await fs.promises.readFile(customFileCheck.resolvedPath);
          const mime = HEADER_LOGO_MIME_BY_EXT[ext] || 'image/png';
          const rawDataUrl = `data:${mime};base64,${imgBuf.toString('base64')}`;
          const imgDataUrl = flattenDataUrlToOpaqueRgbPng(rawDataUrl);
          const imgHtml = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';"><style>@page { size: A4 portrait; margin: 10mm; } html, body { background: #FFFFFF !important; margin: 0 !important; padding: 0 !important; width: 100% !important; height: 100% !important; display: flex !important; align-items: center !important; justify-content: center !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; } img { max-width: 190mm !important; max-height: 275mm !important; width: auto !important; height: auto !important; object-fit: contain !important; background: #FFFFFF !important; }</style></head><body><img src="${imgDataUrl}" alt="Purge sheet"></body></html>`;
          tempHtmlPath = path.join(os.tmpdir(), `tt-purge-img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.html`);
          await fs.promises.writeFile(tempHtmlPath, imgHtml, 'utf8');
          await this._withTimeout(
            workerWin.loadFile(tempHtmlPath),
            15000,
            'Tempo esgotado ao carregar imagem personalizada para impressão.'
          );
          await this._withTimeout(
            workerWin.webContents.executeJavaScript(
              'Promise.all(Array.from(document.images).map(i => i.decode ? i.decode().catch(() => {}) : Promise.resolve())).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))'
            ),
            4000,
            'Tempo esgotado ao decodificar imagem personalizada.'
          ).catch(() => {});
        } else {
          // Carrega PDF validado estritamente via protocolo file:// normalizado para Windows
          const customFileUrl = pathToFileURL(customFileCheck.resolvedPath).href;
          await this._withTimeout(workerWin.loadURL(customFileUrl), 15000, 'Tempo esgotado ao carregar arquivo personalizado para impressão.');
          // Aguarda inicialização do visualizador PDF interno e flush gráfico antes do disparo
          await this._delay(1400);
          await this._withTimeout(
            workerWin.webContents.executeJavaScript('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))'),
            3000,
            'Timeout ao aguardar frame PDF'
          ).catch(() => {});
        }
      } else {
        // Template oficial com cabeçalho injetado (nome/logomarca personalizados
        // ou padrão ThunderTools). Carregado via arquivo temporário local para garantir
        // renderização completa sem limites de data: URI e com flush antes da impressão.
        const purgeHtml = buildPurgeSheetHtml(settings, printerName, this._appRoot, {
          pendingPrint: true,
          statsPrinterName: printerName
        });
        tempHtmlPath = path.join(os.tmpdir(), `tt-purge-sheet-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.html`);
        await fs.promises.writeFile(tempHtmlPath, purgeHtml, 'utf8');
        await this._withTimeout(
          workerWin.loadFile(tempHtmlPath),
          10000,
          'Tempo esgotado ao renderizar a Matriz Oficial de Purga ThunderTools.'
        );
        await this._withTimeout(
          workerWin.webContents.executeJavaScript(
            'Promise.resolve(window.__ttPurgeReady).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))'
          ),
          4000,
          'Tempo esgotado ao finalizar renderização da Matriz de Purga.'
        ).catch(() => {});
      }

      // 3. Disparo 100% silencioso para o driver específico da impressora vinculada
      const printOutcome = await this._withTimeout(
        new Promise((resolve) => {
          if (!workerWin || workerWin.isDestroyed()) {
            resolve({ ok: false, reason: 'Janela de renderização encerrada prematuramente.' });
            return;
          }
          workerWin.webContents.print(
            {
              silent: true,
              printBackground: true,
              color: true,
              pageSize: 'A4',
              deviceName: printerName
            },
            (success, failureReason) => {
              resolve({ ok: Boolean(success), reason: failureReason || '' });
            }
          );
        }),
        35000,
        'Tempo limite excedido ao aguardar resposta silenciosa do driver de impressão.'
      );

      if (!printOutcome.ok) {
        const errText = printOutcome.reason
          ? `O driver recusou o envio silencioso: ${printOutcome.reason}`
          : 'Falha ao enviar documento silenciosamente para o spooler da impressora.';
        this._log(`[PrinterMaintenance] Falha webContents.print (${printerName}): ${errText}`);
        this._setAlert('error', errText);
        this._store.appendPurgeHistory({
          timestamp: Date.now(),
          printerName,
          documentMode: settings.documentMode,
          customFileName: isCustomMode && customPath ? path.basename(customPath) : null,
          trigger,
          outcome: 'error',
          message: errText
        });
        return { success: false, error: errText };
      }

      // 4. Sucesso: atualiza lastPurgeTimestamp e reseta flags de ciclo
      const completedAt = Date.now();
      this._autoOfflineLoggedForCurrentCycle = false;
      this._lastAutoOfflineAttemptAt = 0;

      this._store.updatePrinterMaintenance({
        lastPurgeTimestamp: completedAt
      });
      this._store.recordPrinterPrint(printerName, completedAt);

      const docDesc = isCustomMode && customPath
        ? `Arquivo personalizado (${path.basename(customPath)})`
        : 'Purge & Calibration Matrix CMYK (A4)';
      const successMsg = `Purga preventiva enviada silenciosamente para "${printerName}" — ${docDesc}.`;

      this._store.appendPurgeHistory({
        timestamp: completedAt,
        printerName,
        documentMode: settings.documentMode,
        customFileName: isCustomMode && customPath ? path.basename(customPath) : null,
        trigger,
        outcome: 'success',
        message: successMsg
      });

      this._setAlert('success', `Purga concluída com sucesso em "${printerName}". Ciclo reiniciado!`);
      this._log(`[PrinterMaintenance] ${successMsg}`);

      return {
        success: true,
        timestamp: completedAt
      };
    } catch (err) {
      const errMsg = formatFriendlyError(err, 'Falha ao enviar folha de purga silenciosa.');
      this._log(`[PrinterMaintenance] Exceção em executeSilentPurge: ${errMsg}`);
      this._setAlert('error', errMsg);
      this._store.appendPurgeHistory({
        timestamp: Date.now(),
        printerName,
        documentMode: settings.documentMode,
        customFileName: isCustomMode && customPath ? path.basename(customPath) : null,
        trigger,
        outcome: 'error',
        message: errMsg
      });
      return { success: false, error: errMsg };
    } finally {
      if (workerWin && !workerWin.isDestroyed()) {
        try { workerWin.destroy(); } catch (_) {}
      }
      if (tempHtmlPath) {
        const tmpToRemove = tempHtmlPath;
        fs.promises.unlink(tmpToRemove).catch(() => {
          setTimeout(() => { fs.promises.unlink(tmpToRemove).catch(() => {}); }, 350);
        });
      }
      this._isPurging = false;
      this._refreshTrayMenu();
      await this.broadcastState();
    }
  }

  // ════════════════════════════════════════════════════════════════════════════
  // 3. TELEMETRIA LEVE DO SISTEMA & AUTO-LAUNCH DO WINDOWS
  // ════════════════════════════════════════════════════════════════════════════

  /**
   * Coleta CPU (%), RAM (%), Espaço Livre no Drive C: (GB), Uptime (horas) e saúde do Spooler.
   * @returns {Promise<SystemMetrics>}
   */
  async getSystemMetrics() {
    // 1. CPU (%) via delta real de ticks os.cpus()
    let currentTicks = sampleCpuTicks();
    let totalDelta = currentTicks.total - this._prevCpuSample.total;
    let idleDelta = currentTicks.idle - this._prevCpuSample.idle;

    if (totalDelta <= 0) {
      await this._delay(150);
      currentTicks = sampleCpuTicks();
      totalDelta = currentTicks.total - this._prevCpuSample.total;
      idleDelta = currentTicks.idle - this._prevCpuSample.idle;
    }

    if (totalDelta > 0) {
      const busyRatio = Math.max(0, Math.min(1, 1 - (idleDelta / totalDelta)));
      this._lastCpuPercent = Math.round(busyRatio * 100);
      this._prevCpuSample = currentTicks;
    }

    // 2. RAM (%) via os.totalmem() / os.freemem()
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const ramPercent = totalMem > 0
      ? Math.max(0, Math.min(100, Math.round(((totalMem - freeMem) / totalMem) * 100)))
      : 0;

    // 3. Uptime (horas com 1 casa decimal)
    const uptimeHours = Math.round((os.uptime() / 3600) * 10) / 10;

    // 4. Espaço Livre em C: (GB) + Status do Spooler via PowerShell CIM com cache de 20s
    const diskAndSpooler = await this._getCachedDiskAndSpooler();

    return {
      cpu: this._lastCpuPercent,
      ram: ramPercent,
      freeDisk: diskAndSpooler.freeDisk,
      uptimeHours,
      spoolerHealthy: diskAndSpooler.spoolerHealthy
    };
  }

  /**
   * @returns {Promise<{ freeDisk: number; spoolerHealthy: boolean }>}
   */
  async _getCachedDiskAndSpooler() {
    const now = Date.now();
    if (this._diskCache.updatedAt > 0 && (now - this._diskCache.updatedAt) < DISK_CACHE_TTL_MS) {
      return {
        freeDisk: this._diskCache.freeDisk,
        spoolerHealthy: this._diskCache.spoolerHealthy
      };
    }

    if (this._diskInflight) {
      return this._diskInflight;
    }

    this._diskInflight = (async () => {
      const script = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$disk = Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DeviceID='C:'"
$freeGb = if ($null -ne $disk -and $disk.FreeSpace -gt 0) { [math]::Round($disk.FreeSpace / 1GB, 1) } else { 0 }
$sp = Get-Service -Name 'Spooler'
$spOk = ($null -ne $sp -and $sp.Status -eq 'Running')
[PSCustomObject]@{ freeGb = [double]$freeGb; spoolerOk = [bool]$spOk } | ConvertTo-Json -Compress
`;
      try {
        const res = await this._runPs(script, 8000);
        if (res && res.success && res.output) {
          const parsed = JSON.parse(res.output);
          this._diskCache = {
            freeDisk: Number.isFinite(Number(parsed.freeGb)) ? Number(parsed.freeGb) : this._diskCache.freeDisk,
            spoolerHealthy: Boolean(parsed.spoolerOk),
            updatedAt: Date.now()
          };
        }
      } catch (err) {
        this._log(`[PrinterMaintenance] Aviso na leitura de disco C: via PowerShell: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        this._diskInflight = null;
      }

      return {
        freeDisk: this._diskCache.freeDisk,
        spoolerHealthy: this._diskCache.spoolerHealthy
      };
    })();

    return this._diskInflight;
  }

  /**
   * Configura a inicialização automática no login do Windows utilizando `app.setLoginItemSettings`
   * com a flag `--autostart` para subir silenciosamente em background + Tray + Widget.
   *
   * @param {boolean} enable
   */
  setLoginAutoLaunch(enable) {
    const active = Boolean(enable);
    this._applyElectronLoginItem(active);
    this._store.updatePrinterMaintenance({ startWithWindows: active });
    this._refreshTrayMenu();
    this._log(`[PrinterMaintenance] setLoginAutoLaunch(${active}) aplicado com --autostart`);
  }

  /**
   * @param {boolean} active
   */
  _applyElectronLoginItem(active) {
    if (process.platform !== 'win32') return;

    // Nunca sobrescreve autostart do Windows em modo dev, testes (--user-data-dir) ou builds unpacked locais
    const hasCustomUserData = process.argv.some(a => String(a || '').startsWith('--user-data-dir='));
    const isRepoUnpackedBuild = /[\\/](?:dist|dist-[^\\/]+)[\\/]win-unpacked[\\/]thundertools\.exe$/i.test(process.execPath);
    if (!app.isPackaged || hasCustomUserData || isRepoUnpackedBuild) {
      if (!app.isPackaged && !active) {
        try {
          app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args: [app.getAppPath(), '--autostart'] });
        } catch (_) {}
      }
      this._log('[PrinterMaintenance] Autostart do Windows reservado ao executável instalado.');
      return;
    }

    let targetExe = process.execPath;
    /** @type {string[]} */
    let launchArgs = ['--autostart'];

    const portableExe = process.env.PORTABLE_EXECUTABLE_FILE;
    if (portableExe && fs.existsSync(portableExe)) {
      targetExe = portableExe;
    }

    app.setLoginItemSettings({
      openAtLogin: active,
      path: targetExe,
      args: launchArgs
    });

    // Remove entrada legada pre-v2.1.5 (sem AppUserModelId) para evitar inicialização duplicada no login
    if (typeof this._runPs === 'function') {
      const cleanScript = `
$runPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
if (Test-Path $runPath) {
  $props = Get-ItemProperty -Path $runPath -ErrorAction SilentlyContinue
  if ($props -and $props.PSObject.Properties['electron.app.ThunderTools']) {
    Remove-ItemProperty -Path $runPath -Name 'electron.app.ThunderTools' -ErrorAction SilentlyContinue
  }
}`;
      this._runPs(cleanScript, 4000).catch(() => {});
    }
  }

  // ════════════════════════════════════════════════════════════════════════════
  // 4. WIDGET ÚNICO DE DESKTOP MULTI-ABA (320x165px FRAMELESS TRANSPARENT)
  // ════════════════════════════════════════════════════════════════════════════

  /**
   * Calcula posição segura na tela principal (ou valida posição salva dentro dos monitores ativos).
   * @returns {{ x: number; y: number }}
   */
  _resolveSafeWidgetPosition() {
    const saved = this._store.getPrinterMaintenance().widgetPosition;
    const displays = screen.getAllDisplays();

    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      const visibleOnAnyDisplay = displays.some((d) => {
        const wa = d.workArea;
        return (
          saved.x >= wa.x - 40 &&
          saved.y >= wa.y - 20 &&
          saved.x + WIDGET_WIDTH <= wa.x + wa.width + 40 &&
          saved.y + WIDGET_HEIGHT <= wa.y + wa.height + 40
        );
      });
      if (visibleOnAnyDisplay) {
        return { x: saved.x, y: saved.y };
      }
    }

    const primary = screen.getPrimaryDisplay().workArea;
    return {
      x: Math.max(primary.x + 16, primary.x + primary.width - WIDGET_WIDTH - 24),
      y: primary.y + 68
    };
  }

  /**
   * Indica se o Widget Desktop está autorizado e ativo no momento.
   * @returns {boolean}
   */
  _isWidgetPermittedAndActive() {
    if (this._isDisposed) return false;
    const settings = this._store.getPrinterMaintenance();
    return Boolean(settings.verificationEnabled && settings.widgetEnabled);
  }

  /**
   * Indica se há alerta ativo de impressora/Spooler que exige nível máximo `screen-saver`.
   * @param {boolean} [forceAlert]
   * @returns {boolean}
   */
  _isWidgetAlertTopActive(forceAlert = false) {
    if (forceAlert) return true;
    const settings = this._store.getPrinterMaintenance();
    const agentAlertsOn = settings.errorAlertsEnabled !== false &&
      (!this._getAgentErrorAlertsEnabled || this._getAgentErrorAlertsEnabled() !== false);
    if (!agentAlertsOn) return false;
    return Boolean(this._activeAgentAlertKey && this._dismissedAgentAlertKey !== this._activeAgentAlertKey);
  }

  /**
   * Mantém o Widget em nível `floating` (sempre visível mesmo ao minimizar a janela principal)
   * ou `screen-saver` durante alertas de impressão/Spooler.
   * @param {Electron.BrowserWindow} win
   * @param {boolean} [forceAlert]
   */
  _applyWidgetTopmostLevel(win, forceAlert = false) {
    if (!win || win.isDestroyed()) return;
    const alertTop = this._isWidgetAlertTopActive(forceAlert);
    try {
      win.setAlwaysOnTop(true, alertTop ? 'screen-saver' : 'floating');
    } catch (_) {
      try { win.setAlwaysOnTop(true); } catch (__) {}
    }
  }

  /**
   * Garante que o Widget permaneça visível quando a janela principal for minimizada ou ocultada.
   * Nunca abre o Widget se `widgetEnabled` estiver desativado pelo usuário.
   */
  ensureWidgetVisible() {
    if (!this._isWidgetPermittedAndActive()) return;
    const win = this._widgetWindow;
    if (!win || win.isDestroyed()) {
      this.showWidgetWindow();
      return;
    }
    try {
      if (win.isMinimized()) {
        win.restore();
      }
      this._applyWidgetTopmostLevel(win);
      if (!win.isVisible()) {
        win.showInactive();
      }
      win.moveTop();
    } catch (_) {}
  }

  /**
   * Cria ou exibe a janela única do Widget de Desktop (`[IMPRESSÃO]` / `[SISTEMA]`).
   * @param {{ alwaysOnTopAlert?: boolean }} [opts]
   */
  showWidgetWindow(opts = {}) {
    if (!this._isWidgetPermittedAndActive()) return;

    const shouldAlertTop = this._isWidgetAlertTopActive(Boolean(opts.alwaysOnTopAlert));

    if (this._widgetWindow && !this._widgetWindow.isDestroyed()) {
      if (this._widgetWindow.isMinimized()) {
        this._widgetWindow.restore();
      }
      this._applyWidgetTopmostLevel(this._widgetWindow, shouldAlertTop);
      if (!this._widgetWindow.isVisible()) {
        this._widgetWindow.showInactive();
      }
      this._widgetWindow.moveTop();
      this.broadcastState().catch(() => {});
      if (this._latestSpoolerAgentState && !this._widgetWindow.webContents.isDestroyed()) {
        this._widgetWindow.webContents.send('spooler-agent:update', this._latestSpoolerAgentState);
      }
      return;
    }

    const pos = this._resolveSafeWidgetPosition();

    const win = new BrowserWindow({
      x: pos.x,
      y: pos.y,
      width: WIDGET_WIDTH,
      height: WIDGET_HEIGHT,
      minWidth: WIDGET_WIDTH,
      maxWidth: WIDGET_WIDTH,
      minHeight: WIDGET_HEIGHT,
      maxHeight: WIDGET_HEIGHT,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      title: 'ThunderTools Widget',
      icon: path.join(this._appRoot, 'icon.ico'),
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(this._appRoot, 'widgetPreload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        webviewTag: false,
        allowRunningInsecureContent: false,
        experimentalFeatures: false,
        devTools: !app.isPackaged
      }
    });
    this._widgetWindow = win;
    this._applyWidgetTopmostLevel(win, shouldAlertTop);
    win.setMenuBarVisibility(false);

    win.webContents.on('render-process-gone', (_e, details) => {
      this._log(`[PrinterMaintenance] Renderizador do widget encerrou (${details?.reason || 'unknown'})`);
      if (this._widgetWindow === win) {
        this._widgetWindow = null;
      }
      try {
        if (!win.isDestroyed()) {
          win.destroy();
        }
      } catch (_) {}
    });

    // Persiste coordenadas ao arrastar o widget pela barra superior/inferior
    win.on('moved', () => {
      if (this._widgetWindow !== win || win.isDestroyed()) return;
      if (this._widgetMoveSaveTimer) clearTimeout(this._widgetMoveSaveTimer);
      this._widgetMoveSaveTimer = setTimeout(() => {
        if (this._widgetWindow !== win || win.isDestroyed()) return;
        const [x, y] = win.getPosition();
        this._store.updatePrinterMaintenance({ widgetPosition: { x, y } });
      }, 350);
    });

    // Evita que atalhos do sistema (ex.: Win+D / Win+M) minimizem ou ocultem o widget ativo
    let restoreAttemptsInBurst = 0;
    let restoreBurstResetAt = 0;
    const preserveWidgetVisibility = () => {
      if (this._widgetWindow !== win || win.isDestroyed() || !this._isWidgetPermittedAndActive()) return;
      const now = Date.now();
      if (now > restoreBurstResetAt) {
        restoreAttemptsInBurst = 0;
        restoreBurstResetAt = now + 2000;
      }
      if (restoreAttemptsInBurst >= 4) return;
      restoreAttemptsInBurst += 1;
      setImmediate(() => {
        if (this._widgetWindow !== win || win.isDestroyed() || !this._isWidgetPermittedAndActive()) return;
        try {
          if (win.isMinimized()) win.restore();
          this._applyWidgetTopmostLevel(win);
          if (!win.isVisible()) win.showInactive();
          win.moveTop();
        } catch (_) {}
      });
    };
    win.on('minimize', preserveWidgetVisibility);
    win.on('hide', preserveWidgetVisibility);

    win.webContents.on('did-finish-load', () => {
      if (this._widgetWindow !== win || win.isDestroyed()) return;
      if (this._latestSpoolerAgentState && !win.webContents.isDestroyed()) {
        win.webContents.send('spooler-agent:update', this._latestSpoolerAgentState);
      }
    });

    win.once('ready-to-show', () => {
      if (this._widgetWindow !== win || win.isDestroyed() || !this._isWidgetPermittedAndActive()) return;
      this._applyWidgetTopmostLevel(win);
      win.showInactive();
      win.moveTop();
      this.broadcastState().catch(() => {});
      if (this._latestSpoolerAgentState && !win.webContents.isDestroyed()) {
        win.webContents.send('spooler-agent:update', this._latestSpoolerAgentState);
      }
    });

    win.on('closed', () => {
      if (this._widgetWindow === win) {
        this._widgetWindow = null;
      }
      this._temporaryAlertWindow = false;
    });

    win.loadFile(path.join(this._appRoot, 'widget.html')).catch((err) => {
      this._log(`[PrinterMaintenance] Erro ao carregar widget.html: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  /**
   * Gera chave estável do alerta ativo para evitar reabertura repetida após dispensa manual pelo usuário.
   * @param {any} state
   * @returns {string}
   */
  _computeAgentAlertKey(state) {
    if (!state || state.status !== 'alert') return '';
    const diag = state.diagnostic || {};
    const jobIds = [...new Set([
      ...(Array.isArray(diag.stuckJobs) ? diag.stuckJobs : []),
      ...(Array.isArray(diag.erroredJobs) ? diag.erroredJobs : [])
    ].map(j => String((j && j.jobId) || '')).filter(Boolean))].sort().join(',');
    return [
      state.severity || 'error',
      state.action || '',
      diag.printerName || '',
      diag.intervention || '',
      diag.winprintHealthy === false ? 'no-winprint' : '',
      diag.spoolerRunning === false ? 'spooler-down' : '',
      jobIds
    ].join('|');
  }

  /**
   * Destaca o Widget já autorizado pelo usuário quando houver falha na impressão/Spooler.
   * Nunca abre o Widget automaticamente se `widgetEnabled` estiver desativado pelo usuário.
   * @param {any} state
   */
  syncAgentAlertState(state) {
    if (this._isDisposed) return;
    this._latestSpoolerAgentState = state || null;
    const settings = this._store.getPrinterMaintenance();
    const agentAlertsOn = settings.errorAlertsEnabled !== false &&
      (!this._getAgentErrorAlertsEnabled || this._getAgentErrorAlertsEnabled() !== false);

    if (!settings.verificationEnabled || !agentAlertsOn || !settings.widgetEnabled) {
      this._activeAgentAlertKey = '';
      if (this._widgetWindow && !this._widgetWindow.isDestroyed()) {
        if (!settings.verificationEnabled || !settings.widgetEnabled) {
          this._temporaryAlertWindow = false;
          this.closeWidgetWindow();
        } else {
          this._applyWidgetTopmostLevel(this._widgetWindow, false);
        }
      }
      if (this._tray && state && state.status === 'alert' && agentAlertsOn && settings.verificationEnabled) {
        try {
          const shortMsg = String(state.simple || 'Alerta no Spooler').slice(0, 96);
          this._tray.setToolTip(`ThunderTools • ⚠ ${shortMsg}`);
        } catch (_) {}
      }
      return;
    }

    if (state && state.status === 'alert') {
      const alertKey = this._computeAgentAlertKey(state);
      this._activeAgentAlertKey = alertKey;
      if (alertKey && alertKey === this._dismissedAgentAlertKey) {
        if (this._widgetWindow && !this._widgetWindow.isDestroyed()) {
          this._applyWidgetTopmostLevel(this._widgetWindow, false);
        }
        return;
      }
      this._dismissedAgentAlertKey = '';
      if (this._temporaryAlertCloseTimer) {
        clearTimeout(this._temporaryAlertCloseTimer);
        this._temporaryAlertCloseTimer = null;
      }

      const isWidgetOpen = Boolean(this._widgetWindow && !this._widgetWindow.isDestroyed());
      this._temporaryAlertWindow = false;
      if (!isWidgetOpen) {
        this.showWidgetWindow({ alwaysOnTopAlert: true });
      } else {
        this._applyWidgetTopmostLevel(this._widgetWindow, true);
        if (!this._widgetWindow.isVisible()) {
          this._widgetWindow.showInactive();
        }
        this._widgetWindow.moveTop();
      }
      return;
    }

    this._activeAgentAlertKey = '';
    this._dismissedAgentAlertKey = '';

    if (this._widgetWindow && !this._widgetWindow.isDestroyed()) {
      this._applyWidgetTopmostLevel(this._widgetWindow, false);
    }
  }

  /**
   * Oculta e destrói o widget de desktop quando desabilitado pelo usuário.
   */
  closeWidgetWindow() {
    if (this._temporaryAlertCloseTimer) {
      clearTimeout(this._temporaryAlertCloseTimer);
      this._temporaryAlertCloseTimer = null;
    }
    this._temporaryAlertWindow = false;
    if (this._widgetMoveSaveTimer) {
      clearTimeout(this._widgetMoveSaveTimer);
      this._widgetMoveSaveTimer = null;
    }
    const win = this._widgetWindow;
    this._widgetWindow = null;
    if (win && !win.isDestroyed()) {
      try {
        win.destroy();
      } catch (_) {}
    }
  }

  // ════════════════════════════════════════════════════════════════════════════
  // 5. SYSTEM TRAY (BANDEJA DO WINDOWS)
  // ════════════════════════════════════════════════════════════════════════════

  ensureTray() {
    if (this._tray) {
      this._refreshTrayMenu();
      return;
    }

    try {
      const iconPath = path.join(this._appRoot, 'icon.ico');
      const fallbackIconPath = path.join(this._appRoot, 'assets', 'app-icon-256.png');
      const resolvedIcon = fs.existsSync(iconPath) ? iconPath : fallbackIconPath;
      const trayImg = nativeImage.createFromPath(resolvedIcon);

      this._tray = new Tray(trayImg);
      this._tray.setToolTip('ThunderTools — Monitoramento & Manutenção Preventiva');

      this._tray.on('click', () => {
        this._openAndFocusMainWindow();
      });
      this._tray.on('double-click', () => {
        this._openAndFocusMainWindow();
      });

      this._refreshTrayMenu();
    } catch (err) {
      this._log(`[PrinterMaintenance] Aviso ao criar System Tray: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Atualiza o rótulo da versão disponível no menu do System Tray.
   * @param {string | null} version
   */
  setAvailableUpdateVersion(version) {
    const next = version ? String(version).trim() : null;
    if (this._availableUpdateVersion === next) return;
    this._availableUpdateVersion = next;
    this._refreshTrayMenu();
  }

  _refreshTrayMenu() {
    if (!this._tray) return;

    const settings = this._store.getPrinterMaintenance();
    const cycle = this.computeCycleStatus(settings);

    const verificationActive = settings.verificationEnabled !== false;
    let statusLine = 'Impressora: Não vinculada';
    if (!verificationActive) {
      statusLine = 'Verificação Colorida Parada';
    } else if (settings.selectedPrinter) {
      statusLine = cycle.isOverdue
        ? `⚠ Manutenção Vencida (${settings.selectedPrinter})`
        : `✓ Próxima purga em ${cycle.daysRemaining}d (${settings.selectedPrinter})`;
    }

    try {
      this._tray.setToolTip(`ThunderTools • ${statusLine}`);
      const menu = Menu.buildFromTemplate([
        {
          label: 'ThunderTools — TT-CORE Engine',
          enabled: false
        },
        {
          label: statusLine,
          enabled: false
        },
        { type: 'separator' },
        {
          label: 'Abrir Painel Principal',
          click: () => this._openAndFocusMainWindow()
        },
        {
          label: 'Configurar Manutenção de Impressão',
          click: () => this._openAndFocusMainWindow('impressao')
        },
        {
          label: '⚡ Executar Purga Silenciosa Agora',
          enabled: Boolean(settings.selectedPrinter) && !this._isPurging,
          click: () => {
            this.executeSilentPurge('tray').catch(() => {});
          }
        },
        {
          label: verificationActive ? '⏸ Parar Verificação Colorida' : '▶ Retomar Verificação Colorida',
          click: () => {
            const next = !verificationActive;
            this.applySettingsUpdate(next ? { verificationEnabled: true } : { verificationEnabled: false, widgetEnabled: false }).catch(() => {});
          }
        },
        { type: 'separator' },
        {
          label: 'Exibir Widget no Desktop',
          type: 'checkbox',
          checked: Boolean(settings.widgetEnabled),
          click: (menuItem) => {
            this.applySettingsUpdate({ widgetEnabled: Boolean(menuItem.checked) }).catch(() => {});
          }
        },
        {
          label: 'Iniciar com o Windows (--autostart)',
          type: 'checkbox',
          checked: Boolean(settings.startWithWindows),
          click: (menuItem) => {
            this.applySettingsUpdate({ startWithWindows: Boolean(menuItem.checked) }).catch(() => {});
          }
        },
        { type: 'separator' },
        ...(this._onCheckAppUpdate ? [
          {
            label: this._availableUpdateVersion
              ? `Atualizar para v${this._availableUpdateVersion}...`
              : 'Verificar Atualizações...',
            click: () => {
              this._onCheckAppUpdate();
            }
          },
          { type: 'separator' }
        ] : []),
        {
          label: 'Encerrar ThunderTools Completamente',
          click: () => {
            this._requestAppQuit();
          }
        }
      ]);
      this._tray.setContextMenu(menu);
    } catch (_) {}
  }

  // ════════════════════════════════════════════════════════════════════════════
  // 6. TIMERS AUTÔNOMOS, BROADCAST IPC & HANDLERS
  // ════════════════════════════════════════════════════════════════════════════

  _stopBackgroundTimers() {
    if (this._schedulerTimer) clearInterval(this._schedulerTimer);
    if (this._telemetryTimer) clearInterval(this._telemetryTimer);
    if (this._bootCheckTimer) clearTimeout(this._bootCheckTimer);
    this._schedulerTimer = null;
    this._telemetryTimer = null;
    this._bootCheckTimer = null;
  }

  _startBackgroundTimers() {
    this._stopBackgroundTimers();
    const settings = this._store.getPrinterMaintenance();
    if (!settings.verificationEnabled) return;

    // Avaliação inicial após estabilização do boot do sistema operacional (10s)
    this._bootCheckTimer = setTimeout(() => {
      if (!this._isDisposed) {
        this._evaluateAutonomousSchedule().catch(() => {});
      }
    }, 10000);

    // Loop determinístico do ciclo de manutenção a cada 60s
    this._schedulerTimer = setInterval(() => {
      if (!this._isDisposed) {
        this._evaluateAutonomousSchedule().catch(() => {});
      }
    }, AUTO_CHECK_INTERVAL_MS);

    // Loop de broadcast de telemetria em tempo real para o Widget (quando ativo)
    this._telemetryTimer = setInterval(() => {
      if (this._isDisposed) return;
      const widgetVisible = Boolean(this._widgetWindow && !this._widgetWindow.isDestroyed() && this._widgetWindow.isVisible());
      if (widgetVisible) {
        this.broadcastState({ refreshPrinterHealth: false }).catch(() => {});
      }
    }, WIDGET_TELEMETRY_INTERVAL_MS);
  }

  /**
   * Avalia se o modo técnico 100% automático deve disparar a purga silenciosa agora.
   */
  async _evaluateAutonomousSchedule() {
    if (this._isPurging || this._isDisposed) return;

    const settings = this._store.getPrinterMaintenance();
    const cycle = this.computeCycleStatus(settings);
    this._refreshTrayMenu();

    if (!settings.verificationEnabled || !settings.autoPrintEnabled || !settings.selectedPrinter || !cycle.isOverdue) {
      await this.broadcastState({ refreshPrinterHealth: false });
      return;
    }

    // Evita consultar WMI repetidamente a cada 60s quando a impressora está desligada;
    // revalida a cada 15 minutos até ela ficar online novamente.
    const now = Date.now();
    if (this._lastAutoOfflineAttemptAt > 0 && (now - this._lastAutoOfflineAttemptAt) < AUTO_OFFLINE_RETRY_COOLDOWN_MS) {
      return;
    }

    this._log(`[PrinterMaintenance] Ciclo vencido detectado em modo AUTO para "${settings.selectedPrinter}". Avaliando atividade e disponibilidade física...`);

    if (settings.smartInkSaverEnabled !== false) {
      try {
        const smartRes = await this.checkRecentPrintActivity(settings.selectedPrinter, {
          resetIfActive: true,
          source: 'auto'
        });
        if (smartRes && smartRes.resetPerformed) {
          this._log(`[PrinterMaintenance] Economia Inteligente: purga automática dispensada após impressão real recente (${smartRes.lastDocumentName || 'Event ID 307'}).`);
          return;
        }
      } catch (_) {}
    }

    const result = await this.executeSilentPurge('auto');
    if (result.abortedOffline) {
      this._lastAutoOfflineAttemptAt = Date.now();
    }
  }

  /**
   * Consulta o log `Microsoft-Windows-PrintService/Operational` (Event ID 307)
   * em busca de impressões reais concluídas desde a última purga/reinício.
   *
   * @param {string} [printerName]
   * @param {{ resetIfActive?: boolean; source?: PurgeTriggerSource }} [opts]
   */
  async checkRecentPrintActivity(printerName, opts = {}) {
    const settings = this._store.getPrinterMaintenance();
    const target = String(printerName || settings.selectedPrinter || '').trim();
    if (!target) {
      return {
        success: false,
        checkedAt: Date.now(),
        logEnabled: false,
        hasRecentActivity: false,
        lastActivityTimestamp: null,
        lastDocumentName: null,
        lastUserName: null,
        recentRealPrintCount: 0,
        recentPagesTotal: 0,
        resetPerformed: false,
        error: 'Nenhuma impressora vinculada para consultar Event ID 307.'
      };
    }

    const cycleMs = (settings.cycleIntervalDays || 7) * DAY_MS;
    const sinceMs = settings.lastPurgeTimestamp > 0
      ? settings.lastPurgeTimestamp
      : Math.max(0, Date.now() - cycleMs);

    const script = `$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$logInfo = Get-WinEvent -ListLog 'Microsoft-Windows-PrintService/Operational' -ErrorAction SilentlyContinue
$logEnabled = ($null -ne $logInfo -and [bool]$logInfo.IsEnabled)
$items = @()
if ($logEnabled) {
  $startLocal = [DateTimeOffset]::FromUnixTimeMilliseconds([int64]${Math.floor(sinceMs)}).LocalDateTime
  $events = Get-WinEvent -FilterHashtable @{
    LogName = 'Microsoft-Windows-PrintService/Operational'
    Id = 307
    StartTime = $startLocal
  } -MaxEvents 45 -ErrorAction SilentlyContinue
  foreach ($ev in $events) {
    $props = $ev.Properties
    $docName = if ($props -and $props.Count -ge 2) { [string]$props[1].Value } else { '' }
    $userName = if ($props -and $props.Count -ge 3) { [string]$props[2].Value } else { '' }
    $prName = if ($props -and $props.Count -ge 4) { [string]$props[3].Value } else { '' }
    $bytesVal = if ($props -and $props.Count -ge 6) { [int64]$props[5].Value } else { 0 }
    $pagesVal = if ($props -and $props.Count -ge 7) { [int]$props[6].Value } else { 0 }
    $tsMs = ([DateTimeOffset]$ev.TimeCreated).ToUnixTimeMilliseconds()
    $items += [PSCustomObject]@{
      timestamp = $tsMs
      documentName = $docName
      userName = $userName
      printerName = $prName
      bytes = $bytesVal
      pages = $pagesVal
    }
  }
}
[PSCustomObject]@{
  logEnabled = [bool]$logEnabled
  events = $items
} | ConvertTo-Json -Compress -Depth 4
`;

    try {
      const res = await this._runPs(script, 12000);
      if (!res || !res.success || !res.output) {
        const failSummary = {
          success: false,
          checkedAt: Date.now(),
          logEnabled: false,
          hasRecentActivity: false,
          lastActivityTimestamp: null,
          lastDocumentName: null,
          lastUserName: null,
          recentRealPrintCount: 0,
          recentPagesTotal: 0,
          resetPerformed: false,
          error: (res && res.output) || 'Falha ao consultar Microsoft-Windows-PrintService/Operational.'
        };
        this._lastPrintActivity = failSummary;
        return failSummary;
      }

      const parsed = JSON.parse(res.output);
      const rawEvents = Array.isArray(parsed && parsed.events)
        ? parsed.events
        : (parsed && parsed.events ? [parsed.events] : []);
      const evaluated = evaluateSmartInkActivityEvents({
        events: rawEvents,
        printerName: target,
        sinceTimestamp: sinceMs,
        logEnabled: Boolean(parsed && parsed.logEnabled)
      });

      let resetPerformed = false;
      if (
        opts.resetIfActive &&
        evaluated.hasRecentActivity &&
        evaluated.lastActivityTimestamp &&
        evaluated.lastActivityTimestamp > (settings.lastPurgeTimestamp || 0)
      ) {
        const activityTs = Math.min(Date.now(), evaluated.lastActivityTimestamp);
        const dtStr = new Date(activityTs).toLocaleString('pt-BR');
        this._store.updatePrinterMaintenance({ lastPurgeTimestamp: activityTs });
        this._store.appendPurgeHistory({
          timestamp: Date.now(),
          printerName: target,
          documentMode: settings.documentMode,
          customFileName: null,
          trigger: opts.source || 'auto',
          outcome: 'smart_skip',
          message: `Economia Inteligente (Event ID 307): impressão real "${evaluated.lastDocumentName}" detectada em ${dtStr}. Ciclo renovado sem gastar tinta/folha.`
        });
        this._setAlert(
          'info',
          `Economia Inteligente: impressão recente detectada em ${dtStr} (${evaluated.lastDocumentName}). Ciclo renovado sem purga.`
        );
        resetPerformed = true;
      }

      this._lastPrintActivity = evaluated;
      await this.broadcastState({ refreshPrinterHealth: false });
      return { ...evaluated, resetPerformed };
    } catch (err) {
      const errObj = {
        success: false,
        checkedAt: Date.now(),
        logEnabled: false,
        hasRecentActivity: false,
        lastActivityTimestamp: null,
        lastDocumentName: null,
        lastUserName: null,
        recentRealPrintCount: 0,
        recentPagesTotal: 0,
        resetPerformed: false,
        error: err instanceof Error ? err.message : String(err)
      };
      this._lastPrintActivity = errObj;
      return errObj;
    }
  }

  /**
   * Ativa o log operacional de impressão do Windows (`Event ID 307`) via `wevtutil`.
   */
  async enablePrintServiceLog() {
    const script = `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
wevtutil.exe sl "Microsoft-Windows-PrintService/Operational" /e:true | Out-Null
$info = Get-WinEvent -ListLog 'Microsoft-Windows-PrintService/Operational' -ErrorAction SilentlyContinue
[PSCustomObject]@{
  enabled = ($null -ne $info -and [bool]$info.IsEnabled)
} | ConvertTo-Json -Compress
`;
    try {
      const res = await this._runPs(script, 10000);
      if (!res || !res.success || !res.output) {
        const msg = (res && res.output) || 'Permissão de Administrador necessária para habilitar o log PrintService/Operational.';
        return { success: false, logEnabled: false, error: msg };
      }
      const parsed = JSON.parse(res.output);
      const logEnabled = Boolean(parsed && parsed.enabled);
      if (logEnabled) {
        await this.checkRecentPrintActivity().catch(() => {});
      }
      return {
        success: logEnabled,
        logEnabled,
        error: logEnabled ? '' : 'Não foi possível habilitar o log Microsoft-Windows-PrintService/Operational.'
      };
    } catch (err) {
      return {
        success: false,
        logEnabled: false,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  /**
   * Registra o veredicto técnico do comparativo CMYK e atualiza estado em broadcast.
   * @param {{
   *   printerName?: string;
   *   profile?: string;
   *   channels?: { c?: string; m?: string; y?: string; k?: string };
   *   note?: string;
   *   photoDataUrl?: string | null;
   * }} payload
   */
  async recordCalibrationVerdict(payload = {}) {
    const settings = this._store.getPrinterMaintenance();
    const printerName = String(payload.printerName || settings.selectedPrinter || '').trim() || 'Impressora não especificada';
    const updated = this._store.appendCalibrationLog({
      timestamp: Date.now(),
      printerName,
      profile: /** @type {any} */ (payload.profile || settings.purgeProfile || 'standard'),
      channels: {
        c: /** @type {any} */ ((payload.channels && payload.channels.c) || 'ok'),
        m: /** @type {any} */ ((payload.channels && payload.channels.m) || 'ok'),
        y: /** @type {any} */ ((payload.channels && payload.channels.y) || 'ok'),
        k: /** @type {any} */ ((payload.channels && payload.channels.k) || 'ok')
      },
      note: String(payload.note || '').trim(),
      photoDataUrl: payload.photoDataUrl || null
    });
    const latest = Array.isArray(updated.calibrationLogs) ? updated.calibrationLogs[0] : null;
    await this.broadcastState({ refreshPrinterHealth: false });
    return { success: true, entry: latest, calibrationLogs: updated.calibrationLogs || [] };
  }

  /**
   * Gera um resumo consolidado da impressora vinculada para inserção nos Laudos HTML/PDF
   * ou exportação dedicada ao cliente/locação.
   * @param {any} [spoolerAgentState]
   */
  getReportSummary(spoolerAgentState = null) {
    const settings = this._store.getPrinterMaintenance();
    const cycle = this.computeCycleStatus(settings);
    const printerName = settings.selectedPrinter || '';
    const stats = computePrinterUsageHeaderStats(settings, printerName, Date.now(), false);
    const listMatch = this._lastPrintersList.find(p => p.name === printerName) || null;
    const calLogs = Array.isArray(settings.calibrationLogs) ? settings.calibrationLogs : [];
    const latestCalibration = calLogs.find(c => !printerName || c.printerName === printerName) || calLogs[0] || null;
    const recentHistory = (Array.isArray(settings.purgeHistory) ? settings.purgeHistory : []).slice(0, 10);
    const connectionHealth = spoolerAgentState && spoolerAgentState.diagnostic
      ? (spoolerAgentState.diagnostic.connectionHealth || null)
      : null;

    return {
      printerName: printerName || null,
      driverName: listMatch ? listMatch.driverName : '',
      portName: (connectionHealth && connectionHealth.portName) || (listMatch ? listMatch.portName : ''),
      online: this._printerHealthCache.data ? this._printerHealthCache.data.online : (listMatch ? listMatch.online : null),
      statusLabel: this._printerHealthCache.data
        ? this._printerHealthCache.data.statusLabel
        : (listMatch ? listMatch.statusLabel : 'Não verificada'),
      printCount: stats.printCount,
      usageDays: stats.days,
      usageDaysLabel: stats.daysLabel,
      cycleIntervalDays: settings.cycleIntervalDays,
      lastPurgeTimestamp: settings.lastPurgeTimestamp,
      nextPurgeTimestamp: cycle.nextPurgeTimestamp,
      smartInkSaverEnabled: settings.smartInkSaverEnabled !== false,
      purgeProfile: settings.purgeProfile || 'standard',
      customHeaderTitle: settings.customHeaderTitle || null,
      customHeaderLogoDataUrl: settings.customHeaderLogoDataUrl || null,
      recentPrintActivity: this._lastPrintActivity || null,
      connectionHealth,
      latestCalibration,
      calibrationLogs: calLogs.slice(0, 6),
      purgeHistory: recentHistory
    };
  }

  /**
   * Exporta um Relatório Preventivo Dedicado da Impressora (HTML UTF-8 c/ BOM ou PDF A4)
   * dentro da pasta organizada `[Desktop]\Laudos Tecnicos - Auron IA`.
   * @param {{ format?: 'pdf' | 'html'; clientName?: string; techName?: string; contractRef?: string; notes?: string; spoolerAgentState?: any }} [opts]
   */
  async exportPrinterReport(opts = {}) {
    const format = opts.format === 'html' ? 'html' : 'pdf';
    const desktopPath = app.getPath('desktop');
    const laudosDir = path.join(desktopPath, 'Laudos Tecnicos - Auron IA');
    try {
      if (!fs.existsSync(laudosDir)) fs.mkdirSync(laudosDir, { recursive: true });
    } catch (_) {}

    const summary = this.getReportSummary(opts.spoolerAgentState || null);
    const stamp = new Date().toISOString().slice(0, 10);
    const slugPrinter = (summary.printerName || 'Impressora')
      .replace(/[\\/:*?"<>|]/g, '-')
      .replace(/\s+/g, '-')
      .slice(0, 28);
    const defaultName = `ThunderTools-Relatorio-Impressora-${slugPrinter}-${stamp}.${format}`;
    const defaultPath = path.join(laudosDir, defaultName);
    const parentWin = this._getMainWindow();

    const dialogOpts = {
      title: format === 'pdf'
        ? 'Salvar Relatório Preventivo de Impressora (PDF)'
        : 'Salvar Relatório Preventivo de Impressora (HTML)',
      defaultPath,
      filters: [
        format === 'pdf'
          ? { name: 'Documento PDF (*.pdf)', extensions: ['pdf'] }
          : { name: 'Documento HTML (*.html)', extensions: ['html'] }
      ]
    };

    const { canceled, filePath } = parentWin && !parentWin.isDestroyed()
      ? await dialog.showSaveDialog(parentWin, dialogOpts)
      : await dialog.showSaveDialog(dialogOpts);

    if (canceled || !filePath) {
      return { success: false, cancelled: true };
    }

    const { buildPrinterMaintenanceHtmlReport } = require('./serviceOrderReport');
    const htmlContent = buildPrinterMaintenanceHtmlReport(summary, {
      clientName: String(opts.clientName || '').trim(),
      techName: String(opts.techName || '').trim(),
      contractRef: String(opts.contractRef || '').trim(),
      notes: String(opts.notes || '').trim(),
      appVersion: app.getVersion()
    });

    if (format === 'html') {
      await fs.promises.writeFile(filePath, '\uFEFF' + htmlContent, 'utf8');
      return { success: true, format: 'html', filePath };
    }

    const tmpHtmlPath = path.join(os.tmpdir(), `tt-printer-report-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.html`);
    await fs.promises.writeFile(tmpHtmlPath, '\uFEFF' + htmlContent, 'utf8');

    const pdfWin = new BrowserWindow({
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: false,
        webviewTag: false,
        devTools: false
      }
    });

    try {
      await this._withTimeout(pdfWin.loadFile(tmpHtmlPath), 8000, 'Timeout ao carregar relatório HTML da impressora.');
      await this._withTimeout(
        pdfWin.webContents.executeJavaScript('document.fonts && document.fonts.ready ? document.fonts.ready.then(() => true) : true'),
        1500,
        'Timeout fontes'
      ).catch(() => {});
      const pdfBuf = await this._withTimeout(
        pdfWin.webContents.printToPDF({
          pageSize: 'A4',
          printBackground: true,
          preferCSSPageSize: true,
          margins: { top: 0, bottom: 0, left: 0, right: 0 }
        }),
        12000,
        'Tempo limite excedido ao gerar PDF do relatório da impressora.'
      );
      await fs.promises.writeFile(filePath, pdfBuf);
      return { success: true, format: 'pdf', filePath };
    } finally {
      if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy();
      fs.promises.unlink(tmpHtmlPath).catch(() => {});
    }
  }

  /**
   * Monta o estado consolidado de manutenção + telemetria.
   * @param {{ refreshPrinterHealth?: boolean }} [opts]
   * @returns {Promise<PrinterMaintenanceBroadcastPayload>}
   */
  async buildConsolidatedState(opts = {}) {
    const settings = this._store.getPrinterMaintenance();
    const cycle = this.computeCycleStatus(settings);
    const metrics = await this.getSystemMetrics();

    /** @type {PrinterHardwareInspection | null} */
    let printerHealth = null;
    if (settings.selectedPrinter && (settings.verificationEnabled || opts.refreshPrinterHealth)) {
      const cacheFresh = (
        this._printerHealthCache.printerName === settings.selectedPrinter &&
        this._printerHealthCache.data !== null &&
        (Date.now() - this._printerHealthCache.updatedAt) < HEALTH_CACHE_TTL_MS
      );

      if (opts.refreshPrinterHealth || !cacheFresh) {
        printerHealth = await this.inspectPrinterHardware(settings.selectedPrinter);
      } else {
        printerHealth = this._printerHealthCache.data;
      }
    }

    return {
      settings,
      cycle,
      printerHealth,
      metrics,
      isPurging: this._isPurging,
      recentPrintActivity: this._lastPrintActivity,
      lastAlert: this._lastAlert
    };
  }

  /**
   * Canal de broadcast IPC para emitir o status consolidado para a Janela Principal e para o Widget.
   * @param {{ refreshPrinterHealth?: boolean }} [opts]
   * @returns {Promise<PrinterMaintenanceBroadcastPayload>}
   */
  async broadcastState(opts = {}) {
    const payload = await this.buildConsolidatedState(opts);

    const mainWin = this._getMainWindow();
    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents && !mainWin.webContents.isDestroyed()) {
      try {
        mainWin.webContents.send('printer-maintenance:state-update', payload);
      } catch (_) {}
    }

    if (this._widgetWindow && !this._widgetWindow.isDestroyed() && this._widgetWindow.webContents && !this._widgetWindow.webContents.isDestroyed()) {
      try {
        this._widgetWindow.webContents.send('printer-maintenance:state-update', payload);
      } catch (_) {}
    }

    return payload;
  }

  /**
   * Aplica alterações nas configurações vindas da UI ou do Tray, acionando efeitos colaterais
   * (como `setLoginAutoLaunch`, abertura/fechamento do Widget e revalidação de hardware).
   *
   * @param {Partial<PrinterMaintenanceSettings>} partial
   * @returns {Promise<PrinterMaintenanceBroadcastPayload>}
   */
  async applySettingsUpdate(partial) {
    if (!partial || typeof partial !== 'object') {
      return this.buildConsolidatedState();
    }

    const prev = this._store.getPrinterMaintenance();
    const normalizedPartial = { ...partial };

    // Se o usuário religou o Widget enquanto a verificação estava parada, reativa a verificação junto
    if (normalizedPartial.verificationEnabled === undefined && normalizedPartial.widgetEnabled === true && !prev.verificationEnabled) {
      normalizedPartial.verificationEnabled = true;
    }

    // Se o usuário pediu explicitamente para parar a verificação, encerra o Widget junto (salvo se explicitamente mantido)
    if (normalizedPartial.verificationEnabled === false && normalizedPartial.widgetEnabled === undefined) {
      normalizedPartial.widgetEnabled = false;
    }

    // Aplica auto-launch no sistema operacional se alterado
    if (typeof normalizedPartial.startWithWindows === 'boolean' && normalizedPartial.startWithWindows !== prev.startWithWindows) {
      this._applyElectronLoginItem(normalizedPartial.startWithWindows);
    }

    // Se trocou de impressora, limpa cache de saúde e cooldown offline
    const printerChanged = normalizedPartial.selectedPrinter !== undefined && normalizedPartial.selectedPrinter !== prev.selectedPrinter;
    if (printerChanged) {
      this._printerHealthCache = { printerName: null, data: null, updatedAt: 0 };
      this._lastPrintActivity = null;
      this._lastAutoOfflineAttemptAt = 0;
      this._autoOfflineLoggedForCurrentCycle = false;
      this._lastAlert = null;
    }

    const updated = this._store.updatePrinterMaintenance(normalizedPartial);

    if (printerChanged && updated.selectedPrinter && this._onPrinterSelected) {
      try {
        this._onPrinterSelected(updated.selectedPrinter);
      } catch (_) {}
    }

    const alertsChanged = normalizedPartial.errorAlertsEnabled !== undefined &&
      updated.errorAlertsEnabled !== prev.errorAlertsEnabled;
    if (alertsChanged && this._onErrorAlertsChanged && !normalizedPartial._fromAgentSync) {
      try {
        this._onErrorAlertsChanged(updated.errorAlertsEnabled !== false);
      } catch (_) {}
    }

    if (!updated.verificationEnabled) {
      this._stopBackgroundTimers();
      this._lastAlert = null;
      this.closeWidgetWindow();
      this._log('[PrinterMaintenance] Verificação periódica de impressora colorida parada pelo usuário.');
    } else if (!prev.verificationEnabled) {
      this._log('[PrinterMaintenance] Verificação periódica de impressora colorida retomada.');
      this._startBackgroundTimers();
    }

    // Sincroniza visibilidade do Widget Único de Desktop
    if (updated.verificationEnabled && updated.widgetEnabled) {
      this._temporaryAlertWindow = false;
      if (this._temporaryAlertCloseTimer) {
        clearTimeout(this._temporaryAlertCloseTimer);
        this._temporaryAlertCloseTimer = null;
      }
      this.showWidgetWindow({
        alwaysOnTopAlert: Boolean(this._activeAgentAlertKey && this._dismissedAgentAlertKey !== this._activeAgentAlertKey)
      });
    } else {
      if (this._activeAgentAlertKey) {
        this._dismissedAgentAlertKey = this._activeAgentAlertKey;
      }
      this.closeWidgetWindow();
    }

    this._refreshTrayMenu();
    if (alertsChanged) {
      this.syncAgentAlertState(this._latestSpoolerAgentState);
    }
    const shouldRefreshHw = updated.verificationEnabled && (printerChanged || !prev.verificationEnabled);
    const nextState = await this.broadcastState({ refreshPrinterHealth: shouldRefreshHw });

    // Se o usuário acabou de ativar o modo AUTO com ciclo já vencido, agenda checagem rápida
    if (updated.autoPrintEnabled && !prev.autoPrintEnabled && nextState.cycle.isOverdue && updated.selectedPrinter) {
      this._lastAutoOfflineAttemptAt = 0;
      setTimeout(() => {
        if (!this._isDisposed) this._evaluateAutonomousSchedule().catch(() => {});
      }, 1500);
    }

    return nextState;
  }

  _registerIpcHandlers() {
    ipcMain.handle('printer-maintenance:get-state', async () => {
      return await this.buildConsolidatedState({ refreshPrinterHealth: false });
    });

    ipcMain.handle('printer-maintenance:list-printers', async () => {
      return await this.listWindowsPrinters();
    });

    ipcMain.handle('printer-maintenance:repair-spooler-env', async () => {
      return await this.repairSpoolerEnvironment();
    });

    ipcMain.handle('printer-maintenance:check-online', async (_, printerName) => {
      const target = typeof printerName === 'string' && printerName.trim()
        ? printerName.trim()
        : (this._store.getPrinterMaintenance().selectedPrinter || '');
      const details = await this.inspectPrinterHardware(target);
      await this.broadcastState({ refreshPrinterHealth: false });
      return { online: details.online, details };
    });

    ipcMain.handle('printer-maintenance:get-metrics', async () => {
      return await this.getSystemMetrics();
    });

    ipcMain.handle('printer-maintenance:update-settings', async (_, partial) => {
      try {
        const state = await this.applySettingsUpdate(partial || {});
        return { success: true, state };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this._log(`[PrinterMaintenance] Erro ao atualizar configurações: ${msg}`);
        const state = await this.buildConsolidatedState();
        return { success: false, state, error: msg };
      }
    });

    ipcMain.handle('printer-maintenance:select-custom-file', async () => {
      try {
        const parentWin = this._getMainWindow();
        const dialogOpts = {
          title: 'Selecionar Documento Personalizado de Purga CMYK (PDF ou Imagem)',
          properties: /** @type {Array<'openFile'>} */ (['openFile']),
          filters: [
            { name: 'Documentos e Imagens (PDF, PNG, JPG, WEBP)', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'svg'] },
            { name: 'Documento PDF (*.pdf)', extensions: ['pdf'] },
            { name: 'Imagens (*.png; *.jpg; *.jpeg; *.webp)', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'svg'] }
          ]
        };
        const result = parentWin && !parentWin.isDestroyed()
          ? await dialog.showOpenDialog(parentWin, dialogOpts)
          : await dialog.showOpenDialog(dialogOpts);

        if (result.canceled || !result.filePaths || !result.filePaths.length) {
          return { canceled: true, filePath: null };
        }

        const chosenPath = result.filePaths[0];
        const validation = validateCustomPurgeFilePath(chosenPath);
        if (!validation.valid) {
          return { canceled: true, filePath: null, error: validation.reason };
        }
        await this.applySettingsUpdate({
          documentMode: 'custom',
          customFilePath: validation.resolvedPath
        });

        return { canceled: false, filePath: validation.resolvedPath };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { canceled: true, filePath: null, error: msg };
      }
    });

    ipcMain.handle('printer-maintenance:execute-purge', async (_, trigger) => {
      const validSources = ['manual', 'auto', 'widget', 'tray'];
      const src = validSources.includes(trigger) ? trigger : 'manual';
      return await this.executeSilentPurge(src);
    });

    ipcMain.handle('printer-maintenance:clear-history', async () => {
      this._store.clearPurgeHistory();
      this._lastAlert = null;
      const state = await this.broadcastState({ refreshPrinterHealth: false });
      return { success: true, state };
    });

    ipcMain.handle('printer-maintenance:open-preview', async () => {
      try {
        const settings = this._store.getPrinterMaintenance();
        const previewWin = new BrowserWindow({
          width: 840,
          height: 920,
          title: 'ThunderTools — Pré-visualização Purge & Calibration Matrix (A4)',
          icon: path.join(this._appRoot, 'icon.ico'),
          backgroundColor: '#111827',
          autoHideMenuBar: true,
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webviewTag: false,
            allowRunningInsecureContent: false,
            experimentalFeatures: false,
            devTools: !app.isPackaged
          }
        });
        previewWin.setMenuBarVisibility(false);
        // Mesmo HTML injetado da impressão silenciosa via arquivo temporário local:
        // evita limite de tamanho em URL data: quando houver logomarcas customizadas.
        const previewHtml = buildPurgeSheetHtml(
          settings,
          settings.selectedPrinter || 'Pré-visualização A4',
          this._appRoot,
          { pendingPrint: false, statsPrinterName: settings.selectedPrinter || '' }
        );
        const tmpPreviewPath = path.join(os.tmpdir(), `tt-purge-preview-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.html`);
        await fs.promises.writeFile(tmpPreviewPath, previewHtml, 'utf8');
        previewWin.once('closed', () => {
          fs.promises.unlink(tmpPreviewPath).catch(() => {});
        });
        await previewWin.loadFile(tmpPreviewPath);
        return { success: true };
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    });

    ipcMain.handle('printer-maintenance:get-custom-header', async () => {
      const settings = this._store.getPrinterMaintenance();
      const header = resolveCustomHeader(settings);
      return {
        title: settings.customHeaderTitle,
        logoDataUrl: settings.customHeaderLogoDataUrl,
        effectiveTitle: header.title
      };
    });

    ipcMain.handle('printer-maintenance:select-header-logo', async () => {
      try {
        const parentWin = this._getMainWindow();
        const dialogOpts = {
          title: 'Escolher logomarca do cabeçalho do teste de impressão',
          properties: /** @type {Array<'openFile'>} */ (['openFile']),
          filters: [
            { name: 'Imagens (PNG, JPG, WEBP, SVG)', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'bmp', 'ico'] },
            { name: 'PNG (*.png)', extensions: ['png'] },
            { name: 'JPEG (*.jpg; *.jpeg)', extensions: ['jpg', 'jpeg'] }
          ]
        };
        const result = parentWin && !parentWin.isDestroyed()
          ? await dialog.showOpenDialog(parentWin, dialogOpts)
          : await dialog.showOpenDialog(dialogOpts);

        if (result.canceled || !result.filePaths || !result.filePaths.length) {
          return { canceled: true, dataUrl: null, fileName: null };
        }

        const chosenPath = result.filePaths[0];
        const ext = path.extname(chosenPath).toLowerCase();
        const mime = HEADER_LOGO_MIME_BY_EXT[ext];
        if (!mime) {
          return { canceled: true, dataUrl: null, fileName: null, error: `Formato não suportado (${ext || 'sem extensão'}). Use PNG, JPG, WEBP, SVG, GIF, BMP ou ICO.` };
        }
        const stat = fs.statSync(chosenPath);
        if (stat.size > HEADER_LOGO_MAX_FILE_BYTES) {
          return {
            canceled: true,
            dataUrl: null,
            fileName: path.basename(chosenPath),
            error: `Logomarca muito grande (${Math.round(stat.size / 1024)} KB). Use uma imagem de até 512 KB.`
          };
        }
        const base64 = fs.readFileSync(chosenPath).toString('base64');
        return {
          canceled: false,
          dataUrl: `data:${mime};base64,${base64}`,
          fileName: path.basename(chosenPath)
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { canceled: true, dataUrl: null, fileName: null, error: msg };
      }
    });

    ipcMain.handle('printer-maintenance:focus-main-printer-tab', async () => {
      this._openAndFocusMainWindow('impressao');
      return { success: true };
    });

    ipcMain.handle('printer-maintenance:check-recent-activity', async (_, opts = {}) => {
      try {
        const safeOpts = (opts && typeof opts === 'object') ? opts : {};
        return await this.checkRecentPrintActivity(safeOpts.printerName, {
          resetIfActive: Boolean(safeOpts.resetIfActive),
          source: safeOpts.source || 'manual'
        });
      } catch (err) {
        return {
          success: false,
          logEnabled: false,
          hasRecentActivity: false,
          error: formatFriendlyError(err, 'Não foi possível consultar o histórico Event ID 307.')
        };
      }
    });

    ipcMain.handle('printer-maintenance:enable-print-log', async () => {
      return await this.enablePrintServiceLog();
    });

    ipcMain.handle('printer-maintenance:record-calibration', async (_, payload = {}) => {
      try {
        return await this.recordCalibrationVerdict(payload || {});
      } catch (err) {
        return { success: false, error: formatFriendlyError(err, 'Não foi possível registrar o veredicto de calibração.') };
      }
    });

    ipcMain.handle('printer-maintenance:get-report-summary', async () => {
      const spState = this._getSpoolerAgentState ? this._getSpoolerAgentState() : null;
      return { success: true, summary: this.getReportSummary(spState) };
    });

    ipcMain.handle('printer-maintenance:export-report', async (_, opts = {}) => {
      try {
        const spState = this._getSpoolerAgentState ? this._getSpoolerAgentState() : null;
        return await this.exportPrinterReport({
          ...(opts && typeof opts === 'object' ? opts : {}),
          spoolerAgentState: spState
        });
      } catch (err) {
        return { success: false, error: formatFriendlyError(err, 'Não foi possível exportar o relatório da impressora.') };
      }
    });
  }

  /**
   * @param {'info' | 'success' | 'warning' | 'error'} type
   * @param {string} message
   */
  _setAlert(type, message) {
    this._lastAlert = {
      type,
      message,
      timestamp: Date.now()
    };
  }

  /**
   * @param {number} ms
   * @returns {Promise<void>}
   */
  _delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * @template T
   * @param {Promise<T>} promise
   * @param {number} timeoutMs
   * @param {string} errorMessage
   * @returns {Promise<T>}
   */
  _withTimeout(promise, timeoutMs, errorMessage) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(errorMessage));
      }, timeoutMs);
      promise.then(
        (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  dispose() {
    this._isDisposed = true;
    this._stopBackgroundTimers();
    if (this._widgetMoveSaveTimer) clearTimeout(this._widgetMoveSaveTimer);
    if (this._temporaryAlertCloseTimer) clearTimeout(this._temporaryAlertCloseTimer);
    this._widgetMoveSaveTimer = null;
    this._temporaryAlertCloseTimer = null;

    this.closeWidgetWindow();

    if (this._tray) {
      try { this._tray.destroy(); } catch (_) {}
      this._tray = null;
    }
  }
}

module.exports = {
  PrinterMaintenanceService,
  evaluatePrinterHardwareState,
  reconcileRealHardwareAvailability,
  computePrinterUsageHeaderStats,
  buildPurgeSheetHtml,
  buildPurgeProfileMetaAndHtml,
  evaluateSmartInkActivityEvents,
  flattenDataUrlToOpaqueRgbPng
};
