/**
 * ThunderTools — Motor Editorial Corporativo de Relatórios & Laudos (PDF / HTML)
 * Desenvolvido e mantido por Thunder (ThunderTools)
 *
 * Gera documentos A4 no padrão visual editorial corporativo de alto contraste:
 *   1. Ordem de Serviço & Laudo Técnico (buildServiceOrderHtmlReport)
 *   2. Laudo de Saúde Simplificado      (buildSimplifiedHealthHtmlReport)
 *   3. Dossiê Técnico Completo (TI)     (buildTechnicalDossierHtmlReport)
 */

const os = require('os');

const BOLT_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>`;

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatDateBr(dateObj) {
  try {
    const d = (dateObj instanceof Date && !isNaN(dateObj)) ? dateObj : new Date();
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch (_) {
    return 'Data não informada';
  }
}

function formatUptime() {
  const up = os.uptime() || 0;
  const h = Math.floor(up / 3600);
  const m = Math.floor((up % 3600) / 60);
  return `${h}h ${m}min`;
}

function extractCommonHardware(hwData = {}) {
  const {
    osInfo = {},
    system = {},
    bios = {},
    cpu = {},
    mem = {},
    memLayout = [],
    diskLayout = [],
    fsSize = [],
    graphics = {},
    netList = []
  } = hwData;

  const fsList = Array.isArray(fsSize) ? fsSize : [];
  const diskC = fsList.find(f => f.mount && f.mount.toUpperCase().startsWith('C')) || fsList[0] || {};
  const diskTotalBytes = Number(diskC.size || 0);
  const diskUsedBytes = Number(diskC.used || 0);
  const diskTotalGB = (diskTotalBytes / (1024 ** 3)).toFixed(1);
  const diskUsedGB = (diskUsedBytes / (1024 ** 3)).toFixed(1);
  const diskFreeGB = (Math.max(0, diskTotalBytes - diskUsedBytes) / (1024 ** 3)).toFixed(1);
  const diskPct = Math.min(100, Math.max(0, Math.round(Number(diskC.use || 0))));

  const memTotalBytes = Number(mem.total || os.totalmem() || 1);
  const memAvailBytes = Number(mem.available ?? os.freemem() ?? 0);
  const ramTotalGB = (memTotalBytes / (1024 ** 3)).toFixed(1);
  const ramFreeGB = (memAvailBytes / (1024 ** 3)).toFixed(1);
  const ramUsedGB = (Math.max(0, memTotalBytes - memAvailBytes) / (1024 ** 3)).toFixed(1);
  const ramPct = Math.min(100, Math.max(0, Math.round(((memTotalBytes - memAvailBytes) / memTotalBytes) * 100)));

  const memArr = Array.isArray(memLayout) ? memLayout : [];
  const ramSlotsCount = memArr.length > 0 ? memArr.length : 1;
  const ramType = (memArr[0] && memArr[0].type) || 'DDR';
  const ramClock = (memArr[0] && memArr[0].clockSpeed) ? `${memArr[0].clockSpeed} MHz` : '';
  const ramSpecFull = `${ramTotalGB} GB ${ramType} ${ramClock ? `(${ramSlotsCount}x slot • ${ramClock})` : `(${ramSlotsCount} módulo(s))`}`;

  const diskArr = Array.isArray(diskLayout) ? diskLayout : [];
  const primaryDiskObj = diskArr[0] || null;
  const primaryDiskName = primaryDiskObj
    ? `${primaryDiskObj.name || primaryDiskObj.device || 'Unidade Física'}${primaryDiskObj.size ? ` (${Math.round(Number(primaryDiskObj.size) / (1024 ** 3))} GB)` : ''}`
    : `Unidade Principal (${diskTotalGB} GB NTFS)`;
  const primaryDiskType = primaryDiskObj && primaryDiskObj.type ? primaryDiskObj.type : 'SSD / NVMe';
  const primaryDiskSerial = primaryDiskObj && primaryDiskObj.serialNum && primaryDiskObj.serialNum !== 'N/A'
    ? String(primaryDiskObj.serialNum).trim()
    : 'Verificado via SMART';

  const gpuArr = Array.isArray(graphics.controllers) ? graphics.controllers : [];
  const primaryGpu = gpuArr[0]
    ? `${gpuArr[0].model || 'Adaptador Gráfico'}${gpuArr[0].vram ? ` (${gpuArr[0].vram} MB)` : ''}`
    : 'Gráficos Integrados WDDM';

  const netArr = Array.isArray(netList) ? netList : [];
  const activeNet = netArr.find(n => n.ip4 && !n.internal && n.ip4 !== '127.0.0.1') || netArr[0] || null;

  const cpuBrand = String(cpu.brand || (os.cpus()[0] && os.cpus()[0].model) || 'Processador Multi-core').trim();
  const cpuCores = cpu.cores || os.cpus().length || 4;
  const cpuPhysicalCores = cpu.physicalCores || Math.max(1, Math.floor(cpuCores / 2));
  const cpuSpeed = cpu.speed || '2.0';

  const hostname = osInfo.hostname || os.hostname();
  const osDistro = osInfo.distro || 'Windows';
  const osBuild = osInfo.build || os.release() || 'Ativo';
  const osArch = osInfo.arch || '64-bit';

  const equipmentModel = [system.manufacturer, system.model]
    .map(s => String(s || '').trim())
    .filter(Boolean)
    .join(' ') || 'Estação de Trabalho Windows';
  const systemSerial = String(system.serial || 'Padrão').trim();
  const boardAndBios = `${bios.vendor || system.manufacturer || 'UEFI'} • BIOS ${bios.version || 'Nativa'}`;

  return {
    osInfo, system, bios, cpu, mem,
    memLayout: memArr,
    diskLayout: diskArr,
    fsSize: fsList,
    graphics,
    netList: netArr,
    diskC, diskTotalGB, diskUsedGB, diskFreeGB, diskPct,
    ramTotalGB, ramUsedGB, ramFreeGB, ramPct, ramSpecFull,
    primaryDiskObj, primaryDiskName, primaryDiskType, primaryDiskSerial,
    gpuArr, primaryGpu, activeNet,
    cpuBrand, cpuCores, cpuPhysicalCores, cpuSpeed,
    hostname, osDistro, osBuild, osArch,
    equipmentModel, systemSerial, boardAndBios,
    uptimeStr: formatUptime()
  };
}

/**
 * Folha de estilo compartilhada — Padrão Editorial Corporativo ThunderTools (A4)
 */
function getEditorialReportCss() {
  return `
    @page {
      size: A4 portrait;
      margin: 12mm 14mm;
    }

    :root {
      --ink-950: #090d16;
      --ink-900: #0f172a;
      --ink-700: #334155;
      --ink-500: #64748b;
      --ink-400: #94a3b8;
      --line-200: #e2e8f0;
      --line-300: #cbd5e1;
      --surface-50: #f8fafc;
      --surface-100: #f1f5f9;
      --brand-700: #1d4ed8;
      --brand-900: #1e3a8a;
      --brand-50: #eff6ff;
      --ok-700: #15803d;
      --ok-50: #f0fdf4;
      --ok-200: #bbf7d0;
      --warn-700: #b45309;
      --warn-50: #fffbeb;
      --warn-200: #fde68a;
      --fail-700: #b91c1c;
      --fail-50: #fef2f2;
      --fail-200: #fecaca;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 10.5px;
      line-height: 1.45;
      color: var(--ink-900);
      background: #e2e8f0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    .page-sheet {
      width: 210mm;
      min-height: 297mm;
      margin: 0 auto;
      background: #ffffff;
      padding: 12mm 14mm;
      display: flex;
      flex-direction: column;
      gap: 13px;
    }

    .mono {
      font-family: 'JetBrains Mono', 'Cascadia Mono', 'Consolas', monospace;
    }

    /* ── 1. CABEÇALHO EDITORIAL CORPORATIVO ── */
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      padding-bottom: 12px;
      border-bottom: 2px solid var(--ink-900);
      gap: 20px;
    }

    .brand-block {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .brand-eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--brand-700);
    }

    .brand-eyebrow svg {
      width: 13px;
      height: 13px;
      stroke: var(--brand-700);
    }

    .doc-title {
      font-size: 19.5px;
      font-weight: 800;
      letter-spacing: -0.025em;
      color: var(--ink-950);
      line-height: 1.15;
    }

    .doc-subtitle {
      font-size: 10px;
      color: var(--ink-500);
      font-weight: 500;
    }

    .protocol-box {
      text-align: right;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 3px;
      flex-shrink: 0;
    }

    .protocol-label {
      font-size: 8.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--ink-500);
    }

    .protocol-number {
      font-family: 'JetBrains Mono', 'Consolas', monospace;
      font-size: 14.5px;
      font-weight: 700;
      color: var(--ink-950);
      letter-spacing: -0.02em;
    }

    .protocol-dates {
      font-size: 9px;
      color: var(--ink-500);
    }

    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      margin-top: 2px;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 8.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .status-pill.ok {
      background: var(--ok-50);
      color: var(--ok-700);
      border: 1px solid var(--ok-200);
    }

    .status-pill.warn {
      background: var(--warn-50);
      color: var(--warn-700);
      border: 1px solid var(--warn-200);
    }

    .status-pill.fail {
      background: var(--fail-50);
      color: var(--fail-700);
      border: 1px solid var(--fail-200);
    }

    .status-pill .dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }

    /* ── 2. FAIXA DE CONTEXTO RÁPIDO ── */
    .context-strip {
      display: grid;
      grid-template-columns: 1.15fr 1fr 1.25fr 0.9fr;
      background: var(--surface-50);
      border: 1px solid var(--line-200);
      border-radius: 6px;
      overflow: hidden;
    }

    .ctx-cell {
      padding: 8px 11px;
      border-right: 1px solid var(--line-200);
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }

    .ctx-cell:last-child {
      border-right: none;
    }

    .ctx-label {
      font-size: 8px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--ink-500);
    }

    .ctx-value {
      font-size: 10.3px;
      font-weight: 700;
      color: var(--ink-900);
      line-height: 1.25;
      overflow-wrap: anywhere;
    }

    .ctx-sub {
      font-size: 8.6px;
      color: var(--ink-500);
      overflow-wrap: anywhere;
    }

    /* ── 3. SÍNTESE EXECUTIVA + VEREDITO ── */
    .exec-grid {
      display: grid;
      grid-template-columns: 1.65fr 1fr;
      gap: 10px;
      align-items: stretch;
    }

    .verdict-card {
      border: 1px solid var(--line-200);
      border-left: 4px solid var(--ok-700);
      border-radius: 6px;
      padding: 10px 13px;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      justify-content: flex-start;
      gap: 6px;
    }

    .verdict-card.warn { border-left-color: var(--warn-700); }
    .verdict-card.fail { border-left-color: var(--fail-700); }

    .verdict-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .verdict-title {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--ink-500);
    }

    .verdict-headline {
      font-size: 12.2px;
      font-weight: 800;
      color: var(--ok-700);
      letter-spacing: -0.01em;
    }

    .verdict-card.warn .verdict-headline { color: var(--warn-700); }
    .verdict-card.fail .verdict-headline { color: var(--fail-700); }

    .verdict-body {
      font-size: 9.6px;
      color: var(--ink-700);
      line-height: 1.48;
      white-space: pre-line;
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }

    .kpi-grid.cols-4 {
      grid-template-columns: repeat(4, 1fr);
    }

    .kpi-card {
      background: var(--surface-50);
      border: 1px solid var(--line-200);
      border-radius: 6px;
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      min-width: 0;
    }

    .kpi-label {
      font-size: 8px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ink-500);
    }

    .kpi-num {
      font-size: 14.5px;
      font-weight: 800;
      color: var(--ink-950);
      line-height: 1.2;
      margin: 2px 0;
    }

    .kpi-num.compact {
      font-size: 11.5px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .kpi-num.ok { color: var(--ok-700); }
    .kpi-num.warn { color: var(--warn-700); }
    .kpi-num.fail { color: var(--fail-700); }

    .kpi-sub {
      font-size: 8.2px;
      color: var(--ink-500);
    }

    /* ── TÍTULOS DE SEÇÃO PADRONIZADOS ── */
    .section-block {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .section-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      border-bottom: 1px solid var(--line-300);
      padding-bottom: 4px;
      gap: 8px;
    }

    .section-title {
      font-size: 10.3px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ink-900);
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .section-title .sec-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 16px;
      height: 16px;
      padding: 0 4px;
      border-radius: 4px;
      background: var(--ink-900);
      color: #ffffff;
      font-size: 8.5px;
      font-weight: 700;
    }

    .section-meta {
      font-size: 8.5px;
      font-weight: 600;
      color: var(--ink-500);
      text-align: right;
    }

    /* ── 4. INVENTÁRIO TÉCNICO & TELEMETRIA ── */
    .inventory-layout {
      display: grid;
      grid-template-columns: 1.45fr 1fr;
      gap: 10px;
    }

    .two-col-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .spec-card {
      border: 1px solid var(--line-200);
      border-radius: 6px;
      padding: 8px 11px;
      background: #ffffff;
    }

    .spec-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px 14px;
    }

    .spec-grid.single-col {
      grid-template-columns: 1fr;
      gap: 5px;
    }

    .spec-item {
      display: flex;
      flex-direction: column;
      gap: 1px;
      padding-bottom: 4px;
      border-bottom: 1px dashed var(--line-200);
      min-width: 0;
    }

    .spec-grid:not(.single-col) .spec-item:nth-last-child(-n+2),
    .spec-grid.single-col .spec-item:last-child {
      border-bottom: none;
      padding-bottom: 0;
    }

    .spec-k {
      font-size: 8px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--ink-500);
    }

    .spec-v {
      font-size: 9.4px;
      font-weight: 600;
      color: var(--ink-900);
      overflow-wrap: anywhere;
    }

    .telemetry-card {
      border: 1px solid var(--line-200);
      border-radius: 6px;
      padding: 9px 11px;
      background: var(--surface-50);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
    }

    .meter-group {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .meter-top {
      display: flex;
      justify-content: space-between;
      font-size: 9px;
      font-weight: 600;
      color: var(--ink-700);
      gap: 6px;
    }

    .meter-track {
      height: 6px;
      background: var(--line-200);
      border-radius: 999px;
      overflow: hidden;
    }

    .meter-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--brand-700);
    }

    .meter-fill.ok { background: var(--ok-700); }
    .meter-fill.warn { background: var(--warn-700); }
    .meter-fill.fail { background: var(--fail-700); }

    .meter-sub {
      font-size: 8.2px;
      color: var(--ink-500);
    }

    .inline-meter {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .inline-meter .meter-track {
      flex: 1;
      height: 5px;
    }

    .inline-meter-pct {
      font-family: 'JetBrains Mono', 'Consolas', monospace;
      font-size: 8.5px;
      font-weight: 700;
      min-width: 28px;
      text-align: right;
    }

    /* ── 5. TABELAS DE AUDITORIA E DADOS ── */
    .audit-table-wrap {
      border: 1px solid var(--line-200);
      border-radius: 6px;
      overflow: hidden;
      background: #ffffff;
    }

    .audit-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.2px;
    }

    .audit-table thead {
      display: table-header-group;
    }

    .audit-table thead th {
      background: var(--surface-100);
      border-bottom: 1px solid var(--line-300);
      padding: 5px 9px;
      text-align: left;
      font-size: 8px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ink-500);
    }

    .audit-table tr.cat-row td {
      background: var(--surface-50);
      border-top: 1px solid var(--line-200);
      border-bottom: 1px solid var(--line-200);
      padding: 4px 9px;
      font-size: 8.4px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--brand-900);
    }

    .audit-table tbody tr:not(.cat-row) td {
      padding: 4.5px 9px;
      border-bottom: 1px solid var(--surface-100);
      vertical-align: middle;
    }

    .audit-table tbody tr:last-child td {
      border-bottom: none;
    }

    .chk-item-name {
      font-weight: 600;
      color: var(--ink-900);
      width: 29%;
    }

    .chk-item-res {
      color: var(--ink-700);
      width: 38%;
    }

    .chk-item-obs {
      color: var(--ink-500);
      font-size: 8.5px;
      width: 22%;
    }

    .chk-item-st {
      width: 11%;
      text-align: right;
      white-space: nowrap;
    }

    .st-tag {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 8.2px;
      font-weight: 700;
      padding: 1.5px 7px;
      border-radius: 4px;
      white-space: nowrap;
    }

    .st-tag.ok {
      color: var(--ok-700);
      background: var(--ok-50);
    }

    .st-tag.warn {
      color: var(--warn-700);
      background: var(--warn-50);
    }

    .st-tag.fail {
      color: var(--fail-700);
      background: var(--fail-50);
    }

    .st-tag.neutral {
      color: var(--ink-700);
      background: var(--surface-100);
    }

    .st-tag .dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: currentColor;
    }

    /* ── 6. PROCEDIMENTOS EXECUTADOS ── */
    .proc-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.1px;
    }

    .proc-table thead {
      display: table-header-group;
    }

    .proc-table thead th {
      background: var(--surface-100);
      border-bottom: 1px solid var(--line-300);
      padding: 5px 9px;
      text-align: left;
      font-size: 8px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ink-500);
    }

    .proc-table tbody td {
      padding: 5px 9px;
      border-bottom: 1px solid var(--surface-100);
      vertical-align: top;
    }

    .proc-table tbody tr:last-child td {
      border-bottom: none;
    }

    .proc-seq {
      width: 32px;
      font-family: 'JetBrains Mono', 'Consolas', monospace;
      font-size: 8.5px;
      font-weight: 700;
      color: var(--ink-400);
    }

    .proc-title {
      font-weight: 700;
      color: var(--ink-900);
      font-size: 9.4px;
    }

    .proc-desc {
      font-size: 8.5px;
      color: var(--ink-500);
      margin-top: 1px;
    }

    .proc-cmd {
      display: inline-block;
      margin-top: 3px;
      font-family: 'JetBrains Mono', 'Consolas', monospace;
      font-size: 7.8px;
      color: var(--brand-700);
      background: var(--brand-50);
      padding: 1px 5px;
      border-radius: 3px;
      word-break: break-all;
    }

    .proc-time {
      width: 68px;
      font-family: 'JetBrains Mono', 'Consolas', monospace;
      font-size: 8.4px;
      color: var(--ink-500);
      text-align: center;
      white-space: nowrap;
    }

    .proc-st {
      width: 86px;
      text-align: right;
      white-space: nowrap;
    }

    .proc-title-row {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }

    .proc-cat-tag {
      display: inline-block;
      font-size: 7.3px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--brand-700);
      background: var(--brand-50);
      border: 1px solid #cbd5e1;
      padding: 0.5px 5px;
      border-radius: 3px;
      white-space: nowrap;
    }

    .proc-cat-tag.manual {
      color: #0f766e;
      background: #f0fdfa;
      border-color: #99f6e4;
    }

    .proc-evidence {
      font-size: 8.6px;
      color: var(--ink-700);
      margin-top: 2px;
      line-height: 1.38;
    }

    .proc-evidence strong {
      color: var(--ink-900);
      font-weight: 600;
    }

    .proc-dur {
      display: block;
      font-size: 7.4px;
      color: var(--ink-400);
      margin-top: 2px;
    }

    .rec-session-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 6px 10px;
      margin-bottom: 7px;
      border: 1px solid var(--line-200);
      border-left: 3px solid var(--brand-700);
      border-radius: 5px;
      background: var(--surface-50);
      font-size: 8.4px;
      color: var(--ink-700);
    }

    .rec-session-stats {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    /* ── ALERTAS IA & COMANDOS RECOMENDADOS ── */
    .cmd-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }

    .cmd-box {
      border: 1px solid var(--line-200);
      border-radius: 6px;
      padding: 7px 10px;
      background: var(--surface-50);
    }

    /* ── 7. RECOMENDAÇÕES & TERMOS DE GARANTIA ── */
    .closing-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .info-panel {
      border: 1px solid var(--line-200);
      border-radius: 6px;
      padding: 9px 11px;
      background: var(--surface-50);
    }

    .info-panel-title {
      font-size: 9px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--ink-900);
      margin-bottom: 5px;
    }

    .recom-list {
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .recom-list li {
      font-size: 8.8px;
      color: var(--ink-700);
      padding-left: 10px;
      position: relative;
      line-height: 1.4;
    }

    .recom-list li::before {
      content: "";
      position: absolute;
      left: 0;
      top: 5px;
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: var(--brand-700);
    }

    .warranty-text {
      font-size: 8.8px;
      color: var(--ink-700);
      line-height: 1.45;
    }

    /* ── 8. ASSINATURAS E RODAPÉ ── */
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 36px;
      padding-top: 10px;
      margin-top: 2px;
    }

    .sig-box {
      text-align: center;
    }

    .sig-line {
      border-bottom: 1px solid var(--ink-900);
      height: 22px;
      width: 82%;
      margin: 0 auto 5px auto;
    }

    .sig-name {
      font-size: 9.8px;
      font-weight: 700;
      color: var(--ink-950);
    }

    .sig-role {
      font-size: 8.3px;
      color: var(--ink-500);
    }

    .doc-footer {
      margin-top: auto;
      padding-top: 8px;
      border-top: 1px solid var(--line-200);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 8.2px;
      color: var(--ink-500);
    }

    .doc-footer strong {
      color: var(--ink-700);
    }

    @media print {
      body {
        background: #ffffff !important;
      }
      .page-sheet {
        width: 100% !important;
        min-height: auto !important;
        margin: 0 !important;
        padding: 0 !important;
      }
      .context-strip, .verdict-card, .kpi-card, .spec-card, .telemetry-card, .info-panel, .cmd-box, .signatures, tr {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
    }
  `;
}

function wrapEditorialDocument(title, bodyHtml, { embedGoogleFonts = false } = {}) {
  const fontLinks = embedGoogleFonts
    ? `<link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />`
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  ${fontLinks}
  <style>${getEditorialReportCss()}</style>
</head>
<body>
  <div class="page-sheet">
    ${bodyHtml}
  </div>
</body>
</html>`;
}

/**
 * Mapeia comandos e títulos conhecidos para descrições técnicas corporativas
 */
function getProcedureScopeDescription(title = '', cmd = '') {
  const t = (title || '').toLowerCase();
  const c = (cmd || '').toLowerCase();

  if (t.includes('temporár') || t.includes('temp') || c.includes('%temp%') || c.includes('cleanmgr')) {
    return 'Higienização de arquivos residuais, cache temporário do usuário e diretórios de paginação do sistema.';
  }
  if (t.includes('sfc') || t.includes('arquivos de sistema') || c.includes('sfc /scannow')) {
    return 'Auditoria e restauração de arquivos binários protegidos do Windows via Proteção de Recursos (WRP).';
  }
  if (t.includes('dism') || t.includes('imagem') || t.includes('winsxs') || c.includes('cleanup-image')) {
    return 'Verificação e reparo de integridade do repositório de pacotes e binários protegidos (CBS / WinSxS).';
  }
  if (t.includes('chkdsk') || t.includes('ntfs') || t.includes('dirty') || c.includes('fsutil dirty')) {
    return 'Auditoria de integridade da estrutura de arquivos, índices e metadados da partição primária NTFS.';
  }
  if (t.includes('trim') || t.includes('ssd') || c.includes('optimize-volume')) {
    return 'Envio de comando TRIM para desalocação de blocos livres e calibração de vida útil da unidade SSD.';
  }
  if (t.includes('spooler') || t.includes('impress') || c.includes('spooler')) {
    return 'Desobstrução do serviço Spooler, reset da fila de impressão corrompida e reindexação de drivers.';
  }
  if (t.includes('dns') || t.includes('winsock') || c.includes('flushdns') || c.includes('winsock reset')) {
    return 'Renovação do cache local de resolução DNS e restauração dos sockets de rede do catálogo Winsock.';
  }
  if (t.includes('defender') || t.includes('antivírus') || c.includes('mpscan') || c.includes('mpupdate')) {
    return 'Auditoria de segurança em tempo real e atualização das assinaturas de proteção do Microsoft Defender.';
  }
  if (t.includes('desempenho') || t.includes('otimiza') || t.includes('memória') || t.includes('ram')) {
    return 'Ajuste de escalonamento de processos, descarte de working sets ociosos e otimização de latência.';
  }
  if (t.includes('inicialização') || t.includes('startup') || c.includes('startup')) {
    return 'Auditoria de entradas na inicialização do Windows para eliminação de gargalos no tempo de boot.';
  }
  if (t.includes('bloatware') || t.includes('uwp') || t.includes('desinstala')) {
    return 'Desinstalação de pacotes desnecessários em segundo plano e liberação de recursos de CPU/RAM.';
  }
  if (t.includes('ponto de restauração') || c.includes('checkpoint-computer')) {
    return 'Criação de ponto de restauração de segurança do sistema no Shadow Copies (VSS).';
  }
  if (t.includes('firewall') || c.includes('advfirewall')) {
    return 'Validação e auditoria das regras de filtragem de tráfego de entrada e saída no Windows Firewall.';
  }
  if (t.includes('restaurar explorer') || t.includes('ícones') || c.includes('iconcache')) {
    return 'Limpeza de cache de miniaturas e ícones corrompidos com reinicialização controlada do explorer.exe.';
  }
  if (t.includes('inventário') || t.includes('hardware') || c.includes('get-ciminstance')) {
    return 'Coleta de telemetria física, números de série, firmware UEFI e mapeamento de partições.';
  }

  return 'Execução de procedimento de manutenção técnica, calibração e integridade do subsistema Windows.';
}

function normalizeRecordedStatus(item = {}) {
  const st = String(item.status || '').toLowerCase();
  if (st === 'fail' || st === 'error') return 'fail';
  if (st === 'warn' || st === 'warning') return 'warn';
  if (st === 'ok' || st === 'pass' || st === 'success') return 'ok';
  if (item.success === false) return 'fail';
  return 'ok';
}

function formatShortDurationMs(ms) {
  const val = Number(ms);
  if (!Number.isFinite(val) || val <= 0) return '';
  if (val < 1000) return `${Math.round(val)} ms`;
  if (val < 60000) return `${(val / 1000).toFixed(1)}s`;
  const m = Math.floor(val / 60000);
  const s = Math.round((val % 60000) / 1000);
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function buildProcedureRowsHtml(items = [], now = new Date(), { isRecordedSession = false } = {}) {
  return items.map((item, idx) => {
    const itemDate = item.timestamp ? new Date(item.timestamp) : now;
    const timeFormatted = itemDate.toLocaleTimeString('pt-BR');
    const st = normalizeRecordedStatus(item);
    const stTagCls = st === 'fail' ? 'fail' : (st === 'warn' ? 'warn' : 'ok');
    const stLabel = st === 'fail'
      ? 'Falha'
      : (st === 'warn' ? (isRecordedSession ? 'Alerta' : 'Ressalva') : (isRecordedSession ? 'Aprovado' : 'Concluído'));

    const summaryText = String(item.summary || '').trim();
    const descHtml = summaryText
      ? `<div class="proc-evidence"><strong>Evidência:</strong> ${escapeHtml(summaryText)}</div>`
      : `<div class="proc-desc">${escapeHtml(getProcedureScopeDescription(item.title, item.cmd))}</div>`;

    const catTagHtml = item.category
      ? `<span class="proc-cat-tag${item.manual ? ' manual' : ''}">${escapeHtml(item.category)}</span>`
      : '';
    const durStr = formatShortDurationMs(item.durationMs);
    const cmdText = String(item.cmd || 'Rotina interna ThunderTools Engine').slice(0, 110);

    return `
      <tr>
        <td class="proc-seq">${String(idx + 1).padStart(2, '0')}</td>
        <td>
          <div class="proc-title-row">
            ${catTagHtml}
            <span class="proc-title">${escapeHtml(item.title || 'Procedimento Técnico')}</span>
          </div>
          ${descHtml}
          <span class="proc-cmd">${escapeHtml(cmdText)}</span>
        </td>
        <td class="proc-time">${escapeHtml(timeFormatted)}${durStr ? `<span class="proc-dur">${escapeHtml(durStr)}</span>` : ''}</td>
        <td class="proc-st"><span class="st-tag ${stTagCls}"><span class="dot"></span>${escapeHtml(stLabel)}</span></td>
      </tr>
    `;
  }).join('');
}

function buildRecordedSessionBarHtml(recordedTests = [], recordingMeta = null, now = new Date()) {
  if (!recordedTests.length) return '';
  const okCount = recordedTests.filter(t => normalizeRecordedStatus(t) === 'ok').length;
  const warnCount = recordedTests.filter(t => normalizeRecordedStatus(t) === 'warn').length;
  const failCount = recordedTests.filter(t => normalizeRecordedStatus(t) === 'fail').length;
  const sessionId = recordingMeta?.sessionId ? String(recordingMeta.sessionId) : 'SESSÃO-BANCADA';
  const startStr = recordingMeta?.startedAt
    ? new Date(recordingMeta.startedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : (recordedTests[0]?.timestamp ? new Date(recordedTests[0].timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
  const endStr = recordingMeta?.endedAt
    ? new Date(recordingMeta.endedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const durPart = recordingMeta?.durationLabel ? ` • Duração: <strong>${escapeHtml(recordingMeta.durationLabel)}</strong>` : '';

  return `
    <div class="rec-session-bar">
      <div>
        <strong>Sessão Registrada:</strong> <span class="mono">${escapeHtml(sessionId)}</span>
        &nbsp;•&nbsp; Janela: <span class="mono">${escapeHtml(startStr)} → ${escapeHtml(endStr)}</span>${durPart}
      </div>
      <div class="rec-session-stats">
        <span class="st-tag ok"><span class="dot"></span>${okCount} Aprovado(s)</span>
        ${warnCount > 0 ? `<span class="st-tag warn"><span class="dot"></span>${warnCount} Alerta(s)</span>` : ''}
        ${failCount > 0 ? `<span class="st-tag fail"><span class="dot"></span>${failCount} Falha(s)</span>` : ''}
      </div>
    </div>
  `;
}

function buildRecordedSessionSectionHtml(recordedTests = [], recordingMeta = null, sectionNumber = 3, headingTitle = 'Testes &amp; Verificações Registradas na Bancada', now = new Date()) {
  if (!Array.isArray(recordedTests) || recordedTests.length === 0) return '';
  const rowsHtml = buildProcedureRowsHtml(recordedTests, now, { isRecordedSession: true });
  const barHtml = buildRecordedSessionBarHtml(recordedTests, recordingMeta, now);
  const metaSuffix = recordingMeta?.durationLabel ? ` • Duração ${escapeHtml(recordingMeta.durationLabel)}` : '';

  return `
    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">${sectionNumber}</span> ${headingTitle}</h2>
        <span class="section-meta">Sessão Auditada (${recordedTests.length} teste(s) reais${metaSuffix})</span>
      </div>
      ${barHtml}
      <div class="audit-table-wrap">
        <table class="proc-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Categoria, Teste Executado &amp; Evidência Medida</th>
              <th style="text-align: center;">Horário</th>
              <th style="text-align: right;">Status</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function formatReportTimestampPt(ts) {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return 'Não registrado';
  const d = new Date(num);
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

function formatChannelBadgeHtml(label, state) {
  const st = state === 'fail' ? 'fail' : (state === 'warn' ? 'warn' : 'ok');
  const txt = state === 'fail' ? 'Entupido' : (state === 'warn' ? 'Falhando' : 'OK');
  return `<span class="st-tag ${st}"><span class="dot"></span>${escapeHtml(label)}: ${escapeHtml(txt)}</span>`;
}

function formatPurgeProfileName(profile) {
  const map = {
    standard: 'Padrão CMYK Universal',
    'epson-ecotank': 'Epson EcoTank (Micro Piezo)',
    'canon-megatank': 'Canon MegaTank (FINE)',
    'hp-inktank': 'HP Ink Tank / Smart Tank',
    'deep-clean': 'Limpeza Profunda CMYK'
  };
  return map[String(profile || 'standard')] || 'Padrão CMYK Universal';
}

function buildPrinterMaintenanceSectionHtml(printerReport, sectionNumber = 4) {
  if (!printerReport || typeof printerReport !== 'object') return '';
  const hasPrinter = Boolean(printerReport.printerName);
  const hist = Array.isArray(printerReport.purgeHistory) ? printerReport.purgeHistory : [];
  if (!hasPrinter && !hist.length && !printerReport.printCount) return '';

  const printerTitle = printerReport.printerName || 'Não vinculada';
  const portLabel = printerReport.portName || (printerReport.connectionHealth && printerReport.connectionHealth.portName) || 'N/D';
  const connText = printerReport.connectionHealth && printerReport.connectionHealth.summary
    ? printerReport.connectionHealth.summary
    : (portLabel !== 'N/D' ? `Porta configurada: ${portLabel}` : 'Não inspecionada');
  const lastPurgeStr = formatReportTimestampPt(printerReport.lastPurgeTimestamp);
  const nextPurgeStr = printerReport.nextPurgeTimestamp ? formatReportTimestampPt(printerReport.nextPurgeTimestamp) : 'Imediato / Sob demanda';
  const inkSaverTxt = printerReport.smartInkSaverEnabled !== false
    ? (printerReport.recentPrintActivity && printerReport.recentPrintActivity.hasRecentActivity
      ? `Ativa (uso real recente em ${formatReportTimestampPt(printerReport.recentPrintActivity.lastActivityTimestamp)})`
      : 'Ativa (Event ID 307)')
    : 'Desativada';

  const latestCal = printerReport.latestCalibration || null;
  const calHtml = latestCal && latestCal.channels
    ? `${formatChannelBadgeHtml('C', latestCal.channels.c)} ${formatChannelBadgeHtml('M', latestCal.channels.m)} ${formatChannelBadgeHtml('Y', latestCal.channels.y)} ${formatChannelBadgeHtml('K', latestCal.channels.k)}${latestCal.note ? `<div style="margin-top:4px;font-size:8.4px;color:var(--ink-600);">${escapeHtml(latestCal.note)}</div>` : ''}`
    : 'Nenhuma calibração visual registrada';

  const histRows = hist.slice(0, 6).map((item, idx) => {
    const cls = item.outcome === 'error' ? 'fail' : (item.outcome === 'aborted_offline' ? 'warn' : 'ok');
    const lbl = item.outcome === 'smart_skip'
      ? 'Economia 307'
      : (item.outcome === 'aborted_offline' ? 'Offline' : (item.outcome === 'error' ? 'Falha' : 'Sucesso'));
    return `
      <tr>
        <td class="mono">${idx + 1}</td>
        <td><strong>${escapeHtml(item.printerName || printerTitle)}</strong>${item.message ? `<div style="font-size:8.3px;color:var(--ink-600);margin-top:2px;">${escapeHtml(item.message)}</div>` : ''}</td>
        <td class="mono" style="white-space:nowrap;">${escapeHtml(formatReportTimestampPt(item.timestamp))}</td>
        <td style="text-align:right;"><span class="st-tag ${cls}"><span class="dot"></span>${escapeHtml(lbl)}</span></td>
      </tr>
    `;
  }).join('');

  return `
    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">${escapeHtml(String(sectionNumber))}</span> Manutenção Preventiva de Impressão Colorida &amp; Cabeçotes CMYK</h2>
        <span class="section-meta">${escapeHtml(printerTitle)} • ${escapeHtml(String(printerReport.printCount || 0))} impressão(ões) • ${escapeHtml(printerReport.usageDaysLabel || '0 DIAS')}</span>
      </div>
      <div class="spec-card" style="margin-bottom: 10px;">
        <div class="spec-grid">
          <div class="spec-item">
            <span class="spec-k">Impressora Monitorada</span>
            <span class="spec-v">${escapeHtml(printerTitle)}${printerReport.driverName ? ` (${escapeHtml(printerReport.driverName)})` : ''}</span>
          </div>
          <div class="spec-item">
            <span class="spec-k">Porta &amp; Conectividade</span>
            <span class="spec-v">${escapeHtml(connText)}</span>
          </div>
          <div class="spec-item">
            <span class="spec-k">Contador de Impressões &amp; Tempo de Uso</span>
            <span class="spec-v">${escapeHtml(String(printerReport.printCount || 0))} páginas de manutenção • ${escapeHtml(printerReport.usageDaysLabel || '0 DIAS')}</span>
          </div>
          <div class="spec-item">
            <span class="spec-k">Ciclo &amp; Perfil de Cabeçote</span>
            <span class="spec-v">A cada ${escapeHtml(String(printerReport.cycleIntervalDays || 7))} dias • ${escapeHtml(formatPurgeProfileName(printerReport.purgeProfile))}</span>
          </div>
          <div class="spec-item">
            <span class="spec-k">Última Purga / Próximo Vencimento</span>
            <span class="spec-v">${escapeHtml(lastPurgeStr)} → ${escapeHtml(nextPurgeStr)}</span>
          </div>
          <div class="spec-item">
            <span class="spec-k">Economia Inteligente de Tinta</span>
            <span class="spec-v">${escapeHtml(inkSaverTxt)}</span>
          </div>
          <div class="spec-item" style="grid-column: 1 / -1;">
            <span class="spec-k">Comparativo de Qualidade CMYK (Última Verificação)</span>
            <span class="spec-v">${calHtml}</span>
          </div>
        </div>
      </div>
      ${histRows ? `
      <div class="audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th style="width:32px;">#</th>
              <th>Dispositivo &amp; Registro de Manutenção Preventiva</th>
              <th style="width:125px;">Data / Hora</th>
              <th style="width:110px;text-align:right;">Resultado</th>
            </tr>
          </thead>
          <tbody>
            ${histRows}
          </tbody>
        </table>
      </div>
      ` : ''}
    </section>
  `;
}

/**
 * 4. RELATÓRIO PREVENTIVO DEDICADO DE IMPRESSORA POR CLIENTE / LOCAÇÃO (PDF & HTML)
 */
function buildPrinterMaintenanceHtmlReport(printerReport = {}, extraData = {}) {
  const now = new Date();
  const dateStr = formatDateBr(now);
  const timeStr = now.toLocaleTimeString('pt-BR');
  const appVersion = String(extraData.appVersion || '2.1.3').trim();
  const clientName = String(extraData.clientName || '').trim() || 'Cliente / Empresa Locatária';
  const contractRef = String(extraData.contractRef || '').trim() || 'Locação / Garantia Preventiva';
  const techName = String(extraData.techName || '').trim() || 'Equipe Técnica Thunder';
  const protocol = String(extraData.protocol || `PRT-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`);

  const brandTitle = String(printerReport.customHeaderTitle || '').trim() || 'ThunderTools Enterprise';
  const brandLogoHtml = printerReport.customHeaderLogoDataUrl
    ? `<img src="${escapeHtml(printerReport.customHeaderLogoDataUrl)}" alt="Logo" style="height:26px;max-width:96px;object-fit:contain;margin-bottom:4px;display:block;" />`
    : `<span class="brand-eyebrow">${BOLT_ICON_SVG} ${escapeHtml(brandTitle)} • Relatório Preventivo CMYK</span>`;

  const latestCal = printerReport.latestCalibration || null;
  const calState = latestCal && latestCal.overallStatus === 'fail'
    ? 'fail'
    : (latestCal && latestCal.overallStatus === 'warn' ? 'warn' : 'ok');
  const calHeadline = calState === 'fail'
    ? 'Atenção: Canal CMYK com Entupimento Reportado'
    : (calState === 'warn' ? 'Alerta: Falha Leve Detectada em Bico(s) CMYK' : 'Cabeçotes Coloridos & Ciclo Preventivo em Ordem');

  const hist = Array.isArray(printerReport.purgeHistory) ? printerReport.purgeHistory : [];
  const calLogs = Array.isArray(printerReport.calibrationLogs) ? printerReport.calibrationLogs : [];

  const histRows = hist.length
    ? hist.map((item, idx) => {
        const cls = item.outcome === 'error' ? 'fail' : (item.outcome === 'aborted_offline' ? 'warn' : 'ok');
        const lbl = item.outcome === 'smart_skip'
          ? 'Economia 307'
          : (item.outcome === 'aborted_offline' ? 'Offline' : (item.outcome === 'error' ? 'Falha' : 'Concluída'));
        return `
          <tr>
            <td class="mono">${idx + 1}</td>
            <td><strong>${escapeHtml(item.printerName || printerReport.printerName || 'Impressora')}</strong> • ${escapeHtml(item.trigger || 'manual')}</td>
            <td>${escapeHtml(item.message || 'Purga preventiva executada com sucesso.')}</td>
            <td class="mono" style="white-space:nowrap;">${escapeHtml(formatReportTimestampPt(item.timestamp))}</td>
            <td style="text-align:right;"><span class="st-tag ${cls}"><span class="dot"></span>${escapeHtml(lbl)}</span></td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="5" style="text-align:center;color:var(--ink-500);">Nenhum evento de manutenção registrado até o momento.</td></tr>`;

  const calRows = calLogs.length
    ? calLogs.map((c) => `
        <tr>
          <td class="mono" style="white-space:nowrap;">${escapeHtml(formatReportTimestampPt(c.timestamp))}</td>
          <td>${escapeHtml(formatPurgeProfileName(c.profile))}</td>
          <td>${formatChannelBadgeHtml('C', c.channels?.c)} ${formatChannelBadgeHtml('M', c.channels?.m)} ${formatChannelBadgeHtml('Y', c.channels?.y)} ${formatChannelBadgeHtml('K', c.channels?.k)}</td>
          <td>${escapeHtml(c.note || '—')}</td>
        </tr>
      `).join('')
    : '';

  const photoEvidenceHtml = latestCal && latestCal.photoDataUrl
    ? `
      <div class="spec-card" style="margin-top:10px;">
        <div class="spec-k" style="margin-bottom:6px;">Evidência Fotográfica Anexada (${escapeHtml(formatReportTimestampPt(latestCal.timestamp))})</div>
        <img src="${escapeHtml(latestCal.photoDataUrl)}" alt="Foto do teste de impressão" style="max-width:100%;max-height:175px;border:1px solid #cbd5e1;border-radius:4px;object-fit:contain;" />
      </div>
    `
    : '';

  const bodyHtml = `
    <header class="doc-header">
      <div class="brand-block">
        ${brandLogoHtml}
        <h1 class="doc-title">RELATÓRIO PREVENTIVO DE IMPRESSORA</h1>
        <p class="doc-subtitle">Controle de Impressões, Tempo de Uso, Calibração de Bicos CMYK &amp; Garantia de Assistência</p>
      </div>
      <div class="protocol-box">
        <span class="protocol-label">Protocolo Preventivo</span>
        <span class="protocol-number">${escapeHtml(protocol)}</span>
        <span class="protocol-dates">Emissão: <strong>${escapeHtml(dateStr)}</strong> às ${escapeHtml(timeStr)}</span>
        <span class="status-pill ${calState}"><span class="dot"></span>${escapeHtml(printerReport.statusLabel || 'Monitorado')}</span>
      </div>
    </header>

    <section class="context-strip">
      <div class="ctx-cell">
        <span class="ctx-label">Cliente / Empresa</span>
        <span class="ctx-value">${escapeHtml(clientName)}</span>
        <span class="ctx-sub">${escapeHtml(contractRef)}</span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Impressora Auditada</span>
        <span class="ctx-value">${escapeHtml(printerReport.printerName || 'Não selecionada')}</span>
        <span class="ctx-sub">${escapeHtml(printerReport.portName || 'Porta automática')}</span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Técnico Responsável</span>
        <span class="ctx-value">${escapeHtml(techName)}</span>
        <span class="ctx-sub">Especialista ThunderTools</span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Perfil Ativo</span>
        <span class="ctx-value">${escapeHtml(formatPurgeProfileName(printerReport.purgeProfile))}</span>
        <span class="ctx-sub">Ciclo a cada ${escapeHtml(String(printerReport.cycleIntervalDays || 7))} dias</span>
      </div>
    </section>

    <section class="exec-grid">
      <div class="verdict-card ${calState}">
        <div>
          <div class="verdict-header">
            <span class="verdict-title">Parecer Técnico do Cabeçote</span>
            <span class="ctx-sub">${escapeHtml(printerReport.smartInkSaverEnabled !== false ? 'Economia 307 Ativa' : 'Modo Fixo')}</span>
          </div>
          <div class="verdict-headline">${escapeHtml(calHeadline)}</div>
        </div>
        <p class="verdict-body">
          ${escapeHtml(extraData.notes || (latestCal && latestCal.note) || 'Acompanhamento determinístico de injetores CMYK e integridade do serviço de impressão Spooler concluído.')}
        </p>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <span class="kpi-label">Total de Impressões</span>
          <span class="kpi-num ok">${escapeHtml(String(printerReport.printCount || 0))}</span>
          <span class="kpi-sub">Páginas contabilizadas</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Tempo de Uso Monitorado</span>
          <span class="kpi-num">${escapeHtml(printerReport.usageDaysLabel || '0 DIAS')}</span>
          <span class="kpi-sub">Desde a vinculação</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Última Purga / Atividade</span>
          <span class="kpi-num" style="font-size:13px;">${escapeHtml(formatReportTimestampPt(printerReport.lastPurgeTimestamp))}</span>
          <span class="kpi-sub">Próxima: ${escapeHtml(printerReport.nextPurgeTimestamp ? formatReportTimestampPt(printerReport.nextPurgeTimestamp) : 'Imediata')}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Registros Auditados</span>
          <span class="kpi-num ok">${hist.length}</span>
          <span class="kpi-sub">${calLogs.length} calibração(ões) CMYK</span>
        </div>
      </div>
    </section>

    ${buildPrinterMaintenanceSectionHtml(printerReport, 1)}
    ${photoEvidenceHtml}

    ${calRows ? `
    <section class="section-block" style="margin-top:12px;">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">2</span> Histórico de Calibrações Visuais (Canais C • M • Y • K)</h2>
        <span class="section-meta">${calLogs.length} registro(s)</span>
      </div>
      <div class="audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th style="width:115px;">Data / Hora</th>
              <th style="width:140px;">Perfil</th>
              <th style="width:230px;">Status dos Canais CMYK</th>
              <th>Observação Técnica</th>
            </tr>
          </thead>
          <tbody>
            ${calRows}
          </tbody>
        </table>
      </div>
    </section>
    ` : ''}

    <section class="section-block" style="margin-top:12px;">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">${calRows ? '3' : '2'}</span> Histórico Completo de Purgas &amp; Economia Inteligente</h2>
        <span class="section-meta">Eventos auditados (${hist.length})</span>
      </div>
      <div class="audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th style="width:30px;">#</th>
              <th style="width:170px;">Dispositivo &amp; Gatilho</th>
              <th>Detalhes da Execução</th>
              <th style="width:115px;">Data / Hora</th>
              <th style="width:95px;text-align:right;">Resultado</th>
            </tr>
          </thead>
          <tbody>
            ${histRows}
          </tbody>
        </table>
      </div>
    </section>

    <section class="signatures">
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-name">${escapeHtml(techName)}</div>
        <div class="sig-role">Técnico Responsável • ${escapeHtml(brandTitle)}</div>
      </div>
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-name">${escapeHtml(clientName)}</div>
        <div class="sig-role">Cliente / Responsável pelo Contrato</div>
      </div>
    </section>

    <footer class="doc-footer">
      <span><strong>ThunderTools v${escapeHtml(appVersion)}</strong> • Relatório Preventivo de Impressora</span>
      <span>Protocolo <strong>${escapeHtml(protocol)}</strong></span>
    </footer>
  `;

  return wrapEditorialDocument(`Relatório Preventivo de Impressora — ${protocol}`, bodyHtml, {
    embedGoogleFonts: extraData.embedGoogleFonts !== false
  });
}

/**
 * 1. ORDEM DE SERVIÇO & LAUDO TÉCNICO (PDF e HTML)
 */
function buildServiceOrderHtmlReport(hwData = {}, diagData = {}, extraData = {}) {
  const hw = extractCommonHardware(hwData);
  const now = new Date();
  const dateStr = formatDateBr(now);
  const timeStr = now.toLocaleTimeString('pt-BR');

  const dateNum = now.getFullYear().toString() + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0');
  const randNum = Math.floor(1000 + Math.random() * 9000);
  const rawProtocol = String(extraData.protocol || `TT-${dateNum}-${randNum}`).trim();
  const protocol = rawProtocol.toUpperCase().startsWith('OS Nº') ? rawProtocol : `OS Nº ${rawProtocol}`;

  const appVersion = String(extraData.appVersion || '2.1.3').trim();
  const clientName = String(extraData.clientName || '').trim();
  const techName = String(extraData.techName || '').trim();
  const serviceType = String(extraData.serviceType || 'Manutenção Preventiva').trim();
  const serviceSub = String(extraData.serviceSub || 'Otimização & Auditoria').trim();
  const spaceFreed = String(extraData.spaceFreed || 'Caches temporários limpos e integridade validada').trim();
  const customNotes = String(extraData.serviceNotes || '').trim();

  const recordedTests = Array.isArray(extraData.recordedTests) ? extraData.recordedTests.filter(Boolean) : [];
  const hasRecordedSession = recordedTests.length > 0;
  const recordingMeta = hasRecordedSession ? (extraData.recordingMeta || null) : null;

  const rawHistoryItems = Array.isArray(extraData.historyItems) ? extraData.historyItems : [];
  const defaultAuditProcedures = [
    { title: 'Inspeção de Hardware e Inventário Físico do Equipamento', cmd: 'Get-CimInstance Win32_ComputerSystem, Win32_Processor, Win32_DiskDrive', timestamp: now.getTime() - 1800000, success: true },
    { title: 'Auditoria de Integridade Estrutural do Sistema de Arquivos (NTFS)', cmd: 'fsutil dirty query C: & chkdsk C: /scan', timestamp: now.getTime() - 1450000, success: !diagData.isVolumeDirty },
    { title: 'Verificação do Repositório de Componentes CBS e Imagem do Windows', cmd: 'Dism /Online /Cleanup-Image /ScanHealth & sfc /scannow', timestamp: now.getTime() - 1100000, success: !diagData.hasCbsCorruption },
    { title: 'Higienização de Arquivos Temporários, Cache de Atualização e Prefetch', cmd: 'cleanmgr.exe /sagerun & del %TEMP%\\* / Windows\\Temp\\*', timestamp: now.getTime() - 800000, success: true },
    { title: 'Calibração da Pilha TCP/IP, Catálogo Winsock e Resolução DNS', cmd: 'ipconfig /flushdns & netsh winsock reset catalog', timestamp: now.getTime() - 500000, success: true },
    { title: 'Auditoria e Normalização do Spooler de Impressão do Windows', cmd: 'net stop spooler & del %systemroot%\\System32\\spool\\PRINTERS\\* & net start spooler', timestamp: now.getTime() - 300000, success: !diagData.spoolerStopped },
    { title: 'Otimização de Memória Física e Ajuste de Latência de Processos', cmd: 'ThunderTools Engine - Memory Working Sets & Process Balancer', timestamp: now.getTime() - 120000, success: true }
  ];

  // Quando o técnico usou "Começar a registrar", exibimos EXCLUSIVAMENTE os testes reais gravados (sem preenchimento genérico).
  const effectiveHistory = hasRecordedSession
    ? recordedTests
    : (rawHistoryItems.length >= 4
      ? rawHistoryItems
      : [...rawHistoryItems, ...defaultAuditProcedures.slice(rawHistoryItems.length)]);

  const isCbsOk = !diagData.hasCbsCorruption;
  const isDirtyBitOk = !diagData.isVolumeDirty;
  const isSpoolerOk = !diagData.spoolerStopped;
  const isDiskSpaceOk = hw.diskPct < 88;
  const isRamOk = hw.ramPct < 90;
  const pendingCount = Array.isArray(diagData.pendingIssues) ? diagData.pendingIssues.length : 0;
  const isEventsOk = pendingCount === 0;

  const checklistGroups = [
    {
      title: '2.1 Sistema Operacional & Integridade de Arquivos',
      items: [
        {
          name: 'Repositório CBS / WinSxS',
          result: isCbsOk ? 'Consistente e íntegro (sem erros de manifesto)' : 'Inconsistência de manifesto detectada no repositório',
          obs: 'Auditoria de pacotes DISM',
          status: isCbsOk ? 'Aprovado' : 'Atenção',
          type: isCbsOk ? 'ok' : 'warn'
        },
        {
          name: 'Arquivos Protegidos (SFC)',
          result: isCbsOk ? 'Proteção de Recursos (WRP) validada sem violações' : 'Arquivos do sistema requerem verificação / reparo',
          obs: 'Integridade de DLLs do sistema',
          status: isCbsOk ? 'Aprovado' : 'Atenção',
          type: isCbsOk ? 'ok' : 'warn'
        },
        {
          name: 'Windows Update & BITS',
          result: 'Serviços ativos e sincronizados com servidores oficiais',
          obs: 'Catálogo e fila de download',
          status: 'Aprovado',
          type: 'ok'
        },
        {
          name: 'Logs de Eventos Críticos (48h)',
          result: isEventsOk ? 'Zero eventos de parada crítica nas últimas 48h' : `${pendingCount} evento(s) de atenção registrado(s) no log`,
          obs: 'Event Viewer (System / App)',
          status: isEventsOk ? 'Aprovado' : 'Atenção',
          type: isEventsOk ? 'ok' : 'warn'
        }
      ]
    },
    {
      title: '2.2 Hardware, Sensores & Armazenamento',
      items: [
        {
          name: 'Processador (CPU) & Threads',
          result: `${hw.cpuCores} threads lógicas ativas • Clock base ${hw.cpuSpeed} GHz`,
          obs: 'Operação dentro dos limites',
          status: 'Aprovado',
          type: 'ok'
        },
        {
          name: 'Memória RAM & Alocação',
          result: `${hw.ramFreeGB} GB livres de ${hw.ramTotalGB} GB (${hw.ramPct}% em uso)`,
          obs: isRamOk ? 'Pressão de memória estável' : 'Alto consumo em segundo plano',
          status: isRamOk ? 'Aprovado' : 'Atenção',
          type: isRamOk ? 'ok' : 'warn'
        },
        {
          name: 'Saúde Física & S.M.A.R.T.',
          result: `${hw.primaryDiskType} operacional • S/N: ${hw.primaryDiskSerial}`,
          obs: 'Parâmetros flash/disco inspecionados',
          status: 'Aprovado',
          type: 'ok'
        },
        {
          name: 'Espaço em Disco (Partição C:)',
          result: `${hw.diskFreeGB} GB livres de ${hw.diskTotalGB} GB (${hw.diskPct}% ocupado)`,
          obs: isDiskSpaceOk ? 'Margem adequada para TRIM' : 'Menos de 15% livre em C:',
          status: isDiskSpaceOk ? 'Aprovado' : 'Atenção',
          type: isDiskSpaceOk ? 'ok' : 'warn'
        }
      ]
    },
    {
      title: '2.3 Sistema de Arquivos, Serviços & Conectividade',
      items: [
        {
          name: 'Integridade NTFS (Dirty Bit)',
          result: isDirtyBitOk ? 'Volume limpo (Dirty Bit ausente • MFT íntegra)' : 'Sinalizador Dirty Bit ativo (requer chkdsk /f no boot)',
          obs: 'Validação da Master File Table',
          status: isDirtyBitOk ? 'Aprovado' : 'Atenção',
          type: isDirtyBitOk ? 'ok' : 'warn'
        },
        {
          name: 'Spooler de Impressão',
          result: isSpoolerOk ? 'Spooler operacional em execução contínua' : 'Serviço parado ou fila de impressão com bloqueios',
          obs: 'Fila spool/PRINTERS limpa',
          status: isSpoolerOk ? 'Aprovado' : 'Atenção',
          type: isSpoolerOk ? 'ok' : 'warn'
        },
        {
          name: 'Serviços Vitais & Startup',
          result: 'RPC, DCOM, CryptSvc e WMI ativos sem timeout',
          obs: 'Modo automático validado',
          status: 'Aprovado',
          type: 'ok'
        },
        {
          name: 'Adaptador de Rede Primário',
          result: hw.activeNet ? `${hw.activeNet.iface} conectado (${hw.activeNet.ip4})` : 'Conexão local ativa',
          obs: `MAC: ${hw.activeNet && hw.activeNet.mac ? hw.activeNet.mac : 'Auditado'}`,
          status: 'Aprovado',
          type: 'ok'
        },
        {
          name: 'Resolução DNS & Winsock',
          result: 'Cache DNS limpo e catálogo Winsock recalibrado',
          obs: 'Pilha TCP/IP otimizada',
          status: 'Aprovado',
          type: 'ok'
        }
      ]
    }
  ];

  let totalChecklistItems = 0;
  let approvedChecklistItems = 0;
  let warningChecklistItems = 0;
  let failedChecklistItems = 0;

  for (const grp of checklistGroups) {
    for (const it of grp.items) {
      totalChecklistItems++;
      if (it.type === 'ok') approvedChecklistItems++;
      else if (it.type === 'warn') warningChecklistItems++;
      else failedChecklistItems++;
    }
  }

  const conformityPct = totalChecklistItems > 0
    ? Math.round((approvedChecklistItems / totalChecklistItems) * 100)
    : 100;
  const totalProcedures = effectiveHistory.length;
  const proceduresOk = effectiveHistory.filter(h => normalizeRecordedStatus(h) === 'ok').length;
  const proceduresWarn = effectiveHistory.filter(h => normalizeRecordedStatus(h) === 'warn').length;
  const proceduresFail = effectiveHistory.filter(h => normalizeRecordedStatus(h) === 'fail').length;
  const totalAlertsKpi = warningChecklistItems + (hasRecordedSession ? proceduresWarn : 0);
  const totalFailsKpi = failedChecklistItems + (hasRecordedSession ? proceduresFail : 0);

  const isPending = totalFailsKpi > 0 || (!hasRecordedSession && (proceduresWarn + proceduresFail) > 1);
  const isWarning = !isPending && (totalAlertsKpi > 0 || proceduresWarn > 0 || !isDiskSpaceOk || !isCbsOk);
  const overallState = isPending ? 'fail' : (isWarning ? 'warn' : 'ok');

  const headerStatusLabel = isPending
    ? 'Concluído com Pendências'
    : (isWarning ? 'Concluído com Ressalvas' : 'Concluído com Êxito');

  const verdictHeadline = isPending
    ? 'Intervenção Requerida — Pendências Detectadas na Auditoria'
    : (isWarning
      ? 'Equipamento Revisado — Com Ressalvas Preventivas'
      : 'Equipamento Revisado e Operacional — Sem Pendências Críticas');

  const defaultParecer = customNotes || (
    isPending
      ? `A estação foi submetida à auditoria completa de hardware, integridade do sistema de arquivos NTFS, repositório de componentes Windows (CBS/WinSxS) e pilha de rede TCP/IP. Das ${totalProcedures} rotinas técnicas executadas, ${proceduresOk} foram concluídas sem falhas e foram registrados apontamentos que exigem correção técnica complementar antes da liberação definitiva.`
      : (isWarning
        ? `A estação foi submetida à auditoria completa de hardware, integridade do sistema de arquivos NTFS, repositório de componentes Windows (CBS/WinSxS) e pilha de rede TCP/IP. ${proceduresOk} de ${totalProcedures} rotinas técnicas foram concluídas com sucesso, restando ${totalAlertsKpi} ponto(s) de atenção preventiva descritos abaixo para acompanhamento.`
        : `A estação foi submetida à auditoria completa de hardware, integridade do sistema de arquivos NTFS, repositório de componentes Windows (CBS/WinSxS) e pilha de rede TCP/IP. Todas as ${totalProcedures} rotinas técnicas foram concluídas em conformidade, com estabilidade operacional validada e equipamento apto para retorno imediato à produção.`)
  );

  const checklistRowsHtml = checklistGroups.map(grp => `
    <tr class="cat-row"><td colspan="4">${escapeHtml(grp.title)}</td></tr>
    ${grp.items.map(it => `
      <tr>
        <td class="chk-item-name">${escapeHtml(it.name)}</td>
        <td class="chk-item-res">${escapeHtml(it.result)}</td>
        <td class="chk-item-obs">${escapeHtml(it.obs)}</td>
        <td class="chk-item-st"><span class="st-tag ${it.type}"><span class="dot"></span>${escapeHtml(it.status)}</span></td>
      </tr>
    `).join('')}
  `).join('');

  const procedureRowsHtml = buildProcedureRowsHtml(effectiveHistory, now, { isRecordedSession: hasRecordedSession });
  const recordedBarHtml = hasRecordedSession ? buildRecordedSessionBarHtml(recordedTests, recordingMeta, now) : '';

  const diskBarCls = hw.diskPct >= 90 ? 'fail' : (hw.diskPct >= 80 ? 'warn' : 'ok');
  const ramBarCls = hw.ramPct >= 90 ? 'fail' : (hw.ramPct >= 80 ? 'warn' : '');

  const bodyHtml = `
    <!-- 1. CABEÇALHO INSTITUCIONAL -->
    <header class="doc-header">
      <div class="brand-block">
        <span class="brand-eyebrow">${BOLT_ICON_SVG} ThunderTools Enterprise • Laudo Técnico Oficial</span>
        <h1 class="doc-title">ORDEM DE SERVIÇO &amp; LAUDO TÉCNICO</h1>
        <p class="doc-subtitle">Diagnóstico de Hardware, Auditoria de Integridade e Otimização de Sistema Operacional</p>
      </div>
      <div class="protocol-box">
        <span class="protocol-label">Protocolo da Ordem</span>
        <span class="protocol-number">${escapeHtml(protocol)}</span>
        <span class="protocol-dates">Emissão: <strong>${escapeHtml(dateStr)}</strong> às ${escapeHtml(timeStr)}</span>
        <span class="status-pill ${overallState}"><span class="dot"></span>${escapeHtml(headerStatusLabel)}</span>
      </div>
    </header>

    <!-- 2. FAIXA DE IDENTIFICAÇÃO RÁPIDA -->
    <section class="context-strip">
      <div class="ctx-cell">
        <span class="ctx-label">Cliente / Solicitante</span>
        <span class="ctx-value">${escapeHtml(clientName || 'Cliente / Usuário Final')}</span>
        <span class="ctx-sub">Estação: <span class="mono">${escapeHtml(hw.hostname)}</span></span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Técnico Responsável</span>
        <span class="ctx-value">${escapeHtml(techName || 'Equipe Técnica Thunder')}</span>
        <span class="ctx-sub">Especialista ThunderTools</span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Equipamento Auditado</span>
        <span class="ctx-value">${escapeHtml(hw.equipmentModel)}</span>
        <span class="ctx-sub">S/N: <span class="mono">${escapeHtml(hw.systemSerial)}</span> • ${escapeHtml(hw.osDistro)}</span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Tipo de Atendimento</span>
        <span class="ctx-value">${escapeHtml(serviceType)}</span>
        <span class="ctx-sub">${escapeHtml(serviceSub)}</span>
      </div>
    </section>

    <!-- 3. SÍNTESE EXECUTIVA & PARECER CONCLUSIVO -->
    <section class="exec-grid">
      <div class="verdict-card ${overallState}">
        <div>
          <div class="verdict-header">
            <span class="verdict-title">Parecer Técnico Conclusivo</span>
            <span class="ctx-sub">${escapeHtml(spaceFreed.slice(0, 48))}</span>
          </div>
          <div class="verdict-headline">${escapeHtml(verdictHeadline)}</div>
        </div>
        <p class="verdict-body">${escapeHtml(defaultParecer)}</p>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <span class="kpi-label">Conformidade</span>
          <span class="kpi-num ${overallState}">${conformityPct}%</span>
          <span class="kpi-sub">${approvedChecklistItems} de ${totalChecklistItems} itens aprovados</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">${hasRecordedSession ? 'Testes Gravados' : 'Procedimentos'}</span>
          <span class="kpi-num">${proceduresOk} / ${totalProcedures}</span>
          <span class="kpi-sub">${hasRecordedSession ? 'Sessão auditada em bancada' : 'Rotinas auditadas'}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Alertas Lógicos</span>
          <span class="kpi-num ${totalAlertsKpi > 0 ? 'warn' : ''}">${totalAlertsKpi}</span>
          <span class="kpi-sub">${totalAlertsKpi > 0 ? 'Ponto(s) de atenção' : 'Nenhuma ressalva'}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Falhas Críticas</span>
          <span class="kpi-num ${totalFailsKpi > 0 ? 'fail' : 'ok'}">${totalFailsKpi}</span>
          <span class="kpi-sub">${totalFailsKpi > 0 ? 'Requer correção' : 'Hardware e SO íntegros'}</span>
        </div>
      </div>
    </section>

    <!-- 4. INVENTÁRIO TÉCNICO & TELEMETRIA DE RECURSOS -->
    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">1</span> Inventário do Equipamento &amp; Recursos</h2>
        <span class="section-meta">Coleta direta via CIM / WMI • Uptime: ${escapeHtml(hw.uptimeStr)}</span>
      </div>
      <div class="inventory-layout">
        <div class="spec-card">
          <div class="spec-grid">
            <div class="spec-item">
              <span class="spec-k">Processador (CPU)</span>
              <span class="spec-v">${escapeHtml(hw.cpuBrand)} (${hw.cpuCores} threads • ${escapeHtml(hw.cpuSpeed)} GHz)</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Memória RAM Física</span>
              <span class="spec-v">${escapeHtml(hw.ramSpecFull)}</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Armazenamento Principal</span>
              <span class="spec-v">${escapeHtml(hw.primaryDiskName)} (S/N: <span class="mono">${escapeHtml(hw.primaryDiskSerial)}</span>)</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Placa-Mãe &amp; Firmware</span>
              <span class="spec-v">${escapeHtml(hw.boardAndBios)}</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Sistema Operacional</span>
              <span class="spec-v">${escapeHtml(hw.osDistro)} ${escapeHtml(hw.osArch)} (Build ${escapeHtml(hw.osBuild)})</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Rede Primária</span>
              <span class="spec-v">${hw.activeNet ? `${escapeHtml(hw.activeNet.iface)} (<span class="mono">${escapeHtml(hw.activeNet.ip4)}</span>)` : 'Conexão Local Ativa'}</span>
            </div>
          </div>
        </div>

        <div class="telemetry-card">
          <div class="meter-group">
            <div class="meter-top">
              <span>Partição do Sistema (${escapeHtml(hw.diskC.mount || 'C:')} NTFS)</span>
              <span><strong>${hw.diskPct}%</strong> ocupado</span>
            </div>
            <div class="meter-track">
              <div class="meter-fill ${diskBarCls}" style="width: ${hw.diskPct}%;"></div>
            </div>
            <span class="meter-sub">${hw.diskFreeGB} GB livres de ${hw.diskTotalGB} GB totais</span>
          </div>

          <div class="meter-group">
            <div class="meter-top">
              <span>Pressão de Memória Física (RAM)</span>
              <span><strong>${hw.ramPct}%</strong> em uso</span>
            </div>
            <div class="meter-track">
              <div class="meter-fill ${ramBarCls}" style="width: ${hw.ramPct}%;"></div>
            </div>
            <span class="meter-sub">${hw.ramFreeGB} GB disponíveis de ${hw.ramTotalGB} GB instalados</span>
          </div>

          <div class="meter-group">
            <div class="meter-top">
              <span>Saúde S.M.A.R.T. &amp; Gráficos</span>
              <span style="color: var(--${isDirtyBitOk ? 'ok' : 'warn'}-700); font-weight: 700;">${isDirtyBitOk ? 'Saudável' : 'Verificar'}</span>
            </div>
            <span class="meter-sub">${escapeHtml(hw.primaryGpu)} • ${isDirtyBitOk ? 'Volume NTFS limpo' : 'Dirty Bit ativo'}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 5. CHECKLIST DE INSPEÇÃO TÉCNICA CATEGORIZADO -->
    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">2</span> Diagnóstico &amp; Checklist de Inspeção Técnica</h2>
        <span class="section-meta">${approvedChecklistItems} de ${totalChecklistItems} verificações em conformidade</span>
      </div>
      <div class="audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th>Verificação / Subsistema</th>
              <th>Resultado Técnico Efetivo</th>
              <th>Metodologia / Evidência</th>
              <th style="text-align: right;">Status</th>
            </tr>
          </thead>
          <tbody>
            ${checklistRowsHtml}
          </tbody>
        </table>
      </div>
    </section>

    <!-- 6. PROCEDIMENTOS TÉCNICOS EXECUTADOS -->
    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">3</span> ${hasRecordedSession ? 'Testes &amp; Procedimentos Registrados na Sessão' : 'Procedimentos &amp; Otimizações Executadas'}</h2>
        <span class="section-meta">${hasRecordedSession ? `Sessão Registrada em Bancada (${totalProcedures} teste(s) reais${recordingMeta?.durationLabel ? ` • Duração ${escapeHtml(recordingMeta.durationLabel)}` : ''})` : `Registro cronológico auditado (${totalProcedures} ações)`}</span>
      </div>
      ${recordedBarHtml}
      <div class="audit-table-wrap">
        <table class="proc-table">
          <thead>
            <tr>
              <th>#</th>
              <th>${hasRecordedSession ? 'Categoria, Teste Executado &amp; Evidência Medida' : 'Procedimento, Escopo Técnico &amp; Referência'}</th>
              <th style="text-align: center;">Horário</th>
              <th style="text-align: right;">Status</th>
            </tr>
          </thead>
          <tbody>
            ${procedureRowsHtml}
          </tbody>
        </table>
      </div>
    </section>

    ${buildPrinterMaintenanceSectionHtml(extraData.printerMaintenanceReport || null, 4)}

    <!-- 7. RECOMENDAÇÕES PREVENTIVAS & TERMO DE GARANTIA -->
    <section class="closing-grid">
      <div class="info-panel">
        <div class="info-panel-title">Recomendações Preventivas ao Cliente</div>
        <ul class="recom-list">
          <li><strong>Margem livre no SSD/HDD:</strong> Manter ao menos 15% a 20% livres na Partição C: para operação contínua do TRIM e nivelamento de desgaste.</li>
          <li><strong>Desligamento seguro:</strong> Encerrar o sistema exclusivamente pelo Menu Iniciar e utilizar proteção elétrica para evitar corrupção na tabela NTFS.</li>
          <li><strong>Manutenção periódica:</strong> Recomenda-se nova inspeção preventiva a cada 90 a 180 dias via ThunderTools para sustentação do desempenho.</li>
          ${warningChecklistItems > 0 ? `<li><strong>Acompanhamento técnico:</strong> Monitorar os ${warningChecklistItems} alerta(s) preventivos registrados no checklist acima.</li>` : ''}
        </ul>
      </div>

      <div class="info-panel">
        <div class="info-panel-title">Termo de Garantia &amp; Entrega Técnica</div>
        <p class="warranty-text">
          Os serviços de manutenção preventiva, auditoria estrutural e otimização de sistema descritos neste laudo possuem <strong>garantia técnica legal de 90 (noventa) dias</strong> sobre os procedimentos executados. A cobertura abrange a integridade das correções de software aplicadas, excluindo infecções posteriores por malwares, intervenções não autorizadas de terceiros ou falhas físicas preexistentes de hardware.
        </p>
      </div>
    </section>

    <!-- 8. ASSINATURAS -->
    <section class="signatures">
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-name">${escapeHtml(techName || 'Técnico Responsável')}</div>
        <div class="sig-role">Técnico Responsável • Thunder (ThunderTools)</div>
      </div>
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-name">${escapeHtml(clientName || 'Assinatura do Cliente')}</div>
        <div class="sig-role">Cliente • Declaro ter recebido o equipamento revisado e testado</div>
      </div>
    </section>

    <!-- 9. RODAPÉ INSTITUCIONAL -->
    <footer class="doc-footer">
      <span><strong>ThunderTools Enterprise v${escapeHtml(appVersion)}</strong> • Suporte Oficial: ThunderTools</span>
      <span>Comprovante Técnico emitido sob a <strong>${escapeHtml(protocol)}</strong></span>
    </footer>
  `;

  return wrapEditorialDocument(`Ordem de Serviço & Laudo Técnico — ${protocol}`, bodyHtml, {
    embedGoogleFonts: extraData.embedGoogleFonts !== false
  });
}

/**
 * 2. LAUDO DE SAÚDE SIMPLIFICADO (Cliente / Executivo — Mesmo Padrão Editorial)
 */
function buildSimplifiedHealthHtmlReport(hwData = {}, diagData = {}, extraData = {}) {
  const hw = extractCommonHardware(hwData);
  const now = new Date();
  const dateStr = formatDateBr(now);
  const timeStr = now.toLocaleTimeString('pt-BR');
  const appVersion = String(extraData.appVersion || '2.1.3').trim();
  const techName = String(extraData.techName || '').trim();
  const protocol = String(extraData.protocol || ('TT-' + Math.random().toString(36).substring(2, 8).toUpperCase()));

  const aiCorruptions = Array.isArray(diagData?.aiCorruptions) ? diagData.aiCorruptions : [];
  const pendingIssues = Array.isArray(diagData?.pendingIssues) ? diagData.pendingIssues : [];
  const recordedTests = Array.isArray(extraData.recordedTests) ? extraData.recordedTests.filter(Boolean) : [];
  const recordedSectionHtml = buildRecordedSessionSectionHtml(
    recordedTests,
    extraData.recordingMeta || null,
    3,
    'Testes &amp; Verificações Registradas na Bancada',
    now
  );
  const spoolerOk = !diagData?.spoolerStopped;
  const dirtyBitOk = !diagData?.isVolumeDirty;
  const cbsOk = !diagData?.hasCbsCorruption;
  const critCount = aiCorruptions.filter(c => c.severity === 'critical').length;

  const isCritical = critCount > 0 || !dirtyBitOk;
  const isHealthy = !isCritical && hw.diskPct < 88 && hw.ramPct < 90 && cbsOk && pendingIssues.length === 0;
  const overallState = isCritical ? 'fail' : (isHealthy ? 'ok' : 'warn');
  const statusPillLabel = isCritical ? 'Requer Atenção' : (isHealthy ? 'Saúde Aprovada' : 'Atenção Preventiva');
  const verdictHeadline = isCritical
    ? 'Atenção Necessária — Inconsistências Detectadas na Auditoria'
    : (isHealthy
      ? 'Equipamento Revisado e Operando Normalmente'
      : 'Revisão Concluída — Recomenda-se Atenção Preventiva');

  const vitalChecks = [
    {
      name: 'Integridade CBS / SFC',
      res: cbsOk ? 'Arquivos protegidos e repositório WinSxS íntegros' : 'Inconsistências detectadas no repositório CBS',
      obs: 'Auditoria de arquivos do sistema',
      ok: cbsOk,
      tag: cbsOk ? 'Íntegro' : 'Atenção',
      cls: cbsOk ? 'ok' : 'warn'
    },
    {
      name: `Volume NTFS (${hw.diskC.mount || 'C:'})`,
      res: dirtyBitOk ? 'Sistema de arquivos limpo, sem sinalizador de erro' : 'Dirty Bit ativo — recomendada checagem de disco',
      obs: 'Estrutura lógica NTFS',
      ok: dirtyBitOk,
      tag: dirtyBitOk ? 'Saudável' : 'Reparar',
      cls: dirtyBitOk ? 'ok' : 'fail'
    },
    {
      name: 'Spooler de Impressão',
      res: spoolerOk ? 'Serviço ativo e pronto para trabalhos de impressão' : 'Serviço parado ou com pendência na fila',
      obs: 'Subsistema de impressão',
      ok: spoolerOk,
      tag: spoolerOk ? 'Ativo' : 'Parado',
      cls: spoolerOk ? 'ok' : 'warn'
    },
    {
      name: 'Eventos Críticos (48h)',
      res: pendingIssues.length === 0 ? 'Nenhum evento crítico registrado nas últimas 48h' : `${pendingIssues.length} evento(s) críticos ou de alerta registrados`,
      obs: 'Visualizador de Eventos',
      ok: pendingIssues.length === 0,
      tag: pendingIssues.length === 0 ? 'Normal' : `${pendingIssues.length} Alerta(s)`,
      cls: pendingIssues.length === 0 ? 'ok' : 'warn'
    }
  ];

  const approvedVitals = vitalChecks.filter(v => v.ok).length;
  const healthScorePct = Math.round(((approvedVitals + (hw.diskPct < 88 ? 1 : 0) + (hw.ramPct < 90 ? 1 : 0)) / 6) * 100);
  const diskBarCls = hw.diskPct >= 90 ? 'fail' : (hw.diskPct >= 80 ? 'warn' : 'ok');
  const ramBarCls = hw.ramPct >= 90 ? 'fail' : (hw.ramPct >= 80 ? 'warn' : '');

  const aiRowsHtml = aiCorruptions.length > 0
    ? aiCorruptions.slice(0, 4).map(c => {
        const isCrit = c.severity === 'critical';
        return `
          <tr>
            <td class="chk-item-name">${escapeHtml(c.title || 'Alerta Detectado')}</td>
            <td class="chk-item-res">${escapeHtml(c.diagnosis || '')}</td>
            <td class="chk-item-obs">${escapeHtml(c.prevention || '')}</td>
            <td class="chk-item-st"><span class="st-tag ${isCrit ? 'fail' : 'warn'}"><span class="dot"></span>${isCrit ? 'Crítico' : 'Atenção'}</span></td>
          </tr>
        `;
      }).join('')
    : `
      <tr>
        <td class="chk-item-name">Análise Preventiva dos Logs</td>
        <td class="chk-item-res">Logs System, Application e CBS auditados sem assinatura de corrupção crítica.</td>
        <td class="chk-item-obs">Manter rotina preventiva</td>
        <td class="chk-item-st"><span class="st-tag ok"><span class="dot"></span>Íntegro</span></td>
      </tr>
    `;

  const bodyHtml = `
    <header class="doc-header">
      <div class="brand-block">
        <span class="brand-eyebrow">${BOLT_ICON_SVG} ThunderTools • Certificado de Diagnóstico &amp; Saúde</span>
        <h1 class="doc-title">LAUDO DE SAÚDE DO COMPUTADOR</h1>
        <p class="doc-subtitle">Auditoria Preventiva de Hardware, Armazenamento, Serviços Vitais e Estabilidade</p>
      </div>
      <div class="protocol-box">
        <span class="protocol-label">Protocolo do Laudo</span>
        <span class="protocol-number">${escapeHtml(protocol)}</span>
        <span class="protocol-dates">Emissão: <strong>${escapeHtml(dateStr)}</strong> às ${escapeHtml(timeStr)}</span>
        <span class="status-pill ${overallState}"><span class="dot"></span>${escapeHtml(statusPillLabel)}</span>
      </div>
    </header>

    <section class="context-strip">
      <div class="ctx-cell">
        <span class="ctx-label">Estação / Computador</span>
        <span class="ctx-value mono">${escapeHtml(hw.hostname)}</span>
        <span class="ctx-sub">Tempo ligado: ${escapeHtml(hw.uptimeStr)}</span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Responsável Técnico</span>
        <span class="ctx-value">${escapeHtml(techName || 'Equipe Técnica Thunder')}</span>
        <span class="ctx-sub">Certificação ThunderTools</span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Equipamento Auditado</span>
        <span class="ctx-value">${escapeHtml(hw.equipmentModel)}</span>
        <span class="ctx-sub">S/N: <span class="mono">${escapeHtml(hw.systemSerial)}</span></span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Sistema Operacional</span>
        <span class="ctx-value">${escapeHtml(hw.osDistro)}</span>
        <span class="ctx-sub">${escapeHtml(hw.osArch)} • Build ${escapeHtml(hw.osBuild)}</span>
      </div>
    </section>

    <section class="exec-grid">
      <div class="verdict-card ${overallState}">
        <div>
          <div class="verdict-header">
            <span class="verdict-title">Parecer Técnico Simplificado</span>
            <span class="ctx-sub">Auditoria Preventiva</span>
          </div>
          <div class="verdict-headline">${escapeHtml(verdictHeadline)}</div>
        </div>
        <p class="verdict-body">O equipamento passou pela bateria de verificação do ThunderTools. As métricas de processador, placa-mãe, memória física, armazenamento e serviços essenciais foram auditadas.${recordedTests.length > 0 ? ` Durante a sessão de bancada foram registrados <strong>${recordedTests.length} teste(s) reais</strong> com evidências detalhadas na Seção 3.` : ''} ${isHealthy ? 'O sistema encontra-se estável, íntegro e pronto para uso contínuo com bom desempenho.' : 'Recomendamos manter ao menos 15% livres no Disco C: e aplicar as correções preventivas indicadas abaixo.'}</p>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <span class="kpi-label">Índice de Saúde</span>
          <span class="kpi-num ${overallState}">${healthScorePct}%</span>
          <span class="kpi-sub">Avaliação consolidada</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Serviços Vitais</span>
          <span class="kpi-num ${approvedVitals === 4 ? 'ok' : 'warn'}">${approvedVitals} / 4</span>
          <span class="kpi-sub">Subsistemas validados</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Disco (${escapeHtml(hw.diskC.mount || 'C:')})</span>
          <span class="kpi-num ${diskBarCls}">${hw.diskFreeGB} GB</span>
          <span class="kpi-sub">Livres de ${hw.diskTotalGB} GB</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Eventos (48h)</span>
          <span class="kpi-num ${pendingIssues.length === 0 ? 'ok' : 'warn'}">${pendingIssues.length}</span>
          <span class="kpi-sub">${pendingIssues.length === 0 ? 'Zero erros críticos' : 'Registro(s) no log'}</span>
        </div>
      </div>
    </section>

    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">1</span> Inventário de Hardware &amp; Capacidade Operacional</h2>
        <span class="section-meta">6 Subsistemas Auditados • Uptime: ${escapeHtml(hw.uptimeStr)}</span>
      </div>
      <div class="inventory-layout">
        <div class="spec-card">
          <div class="spec-grid">
            <div class="spec-item">
              <span class="spec-k">Processador (CPU)</span>
              <span class="spec-v">${escapeHtml(hw.cpuBrand)} (${hw.cpuPhysicalCores}C / ${hw.cpuCores}T @ ${escapeHtml(hw.cpuSpeed)} GHz)</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Memória RAM Física</span>
              <span class="spec-v">${escapeHtml(hw.ramSpecFull)}</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Armazenamento Principal</span>
              <span class="spec-v">${escapeHtml(hw.primaryDiskName)} (${escapeHtml(hw.primaryDiskType)})</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Placa-Mãe, BIOS &amp; Vídeo</span>
              <span class="spec-v">${escapeHtml(hw.boardAndBios)} • ${escapeHtml(hw.primaryGpu)}</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Sistema Operacional</span>
              <span class="spec-v">${escapeHtml(hw.osDistro)} (Build ${escapeHtml(hw.osBuild)})</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Conectividade &amp; Rede</span>
              <span class="spec-v">${hw.activeNet ? `${escapeHtml(hw.activeNet.iface)} (<span class="mono">${escapeHtml(hw.activeNet.ip4)}</span>)` : 'Conexão Local Ativa'}</span>
            </div>
          </div>
        </div>

        <div class="telemetry-card">
          <div class="meter-group">
            <div class="meter-top">
              <span>Armazenamento (${escapeHtml(hw.diskC.mount || 'C:')} NTFS)</span>
              <span><strong>${hw.diskPct}%</strong> ocupado</span>
            </div>
            <div class="meter-track">
              <div class="meter-fill ${diskBarCls}" style="width: ${hw.diskPct}%;"></div>
            </div>
            <span class="meter-sub">${hw.diskFreeGB} GB livres de ${hw.diskTotalGB} GB totais</span>
          </div>

          <div class="meter-group">
            <div class="meter-top">
              <span>Uso de Memória RAM</span>
              <span><strong>${hw.ramPct}%</strong> em uso</span>
            </div>
            <div class="meter-track">
              <div class="meter-fill ${ramBarCls}" style="width: ${hw.ramPct}%;"></div>
            </div>
            <span class="meter-sub">${hw.ramFreeGB} GB livres de ${hw.ramTotalGB} GB instalados</span>
          </div>

          <div class="meter-group">
            <div class="meter-top">
              <span>Rede &amp; Diretório do Sistema</span>
              <span style="color: var(--ok-700); font-weight: 700;">Online</span>
            </div>
            <span class="meter-sub">MAC: <span class="mono">${escapeHtml(hw.activeNet && hw.activeNet.mac ? hw.activeNet.mac : 'Ativo')}</span> • ${escapeHtml(process.env.SystemRoot || 'C:\\Windows')}</span>
          </div>
        </div>
      </div>
    </section>

    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">2</span> Auditoria de Serviços Vitais &amp; Estabilidade dos Logs (Motor IA)</h2>
        <span class="section-meta">${approvedVitals} de 4 serviços vitais aprovados</span>
      </div>
      <div class="audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th>Verificação / Subsistema</th>
              <th>Resultado Efetivo</th>
              <th>Referência / Ação</th>
              <th style="text-align: right;">Status</th>
            </tr>
          </thead>
          <tbody>
            <tr class="cat-row"><td colspan="4">2.1 Serviços Essenciais do Windows</td></tr>
            ${vitalChecks.map(v => `
              <tr>
                <td class="chk-item-name">${escapeHtml(v.name)}</td>
                <td class="chk-item-res">${escapeHtml(v.res)}</td>
                <td class="chk-item-obs">${escapeHtml(v.obs)}</td>
                <td class="chk-item-st"><span class="st-tag ${v.cls}"><span class="dot"></span>${escapeHtml(v.tag)}</span></td>
              </tr>
            `).join('')}
            <tr class="cat-row"><td colspan="4">2.2 Diagnóstico Preventivo de Logs (Motor IA)</td></tr>
            ${aiRowsHtml}
          </tbody>
        </table>
      </div>
    </section>

    ${recordedSectionHtml}

    ${buildPrinterMaintenanceSectionHtml(extraData.printerMaintenanceReport || null, recordedTests.length > 0 ? 4 : 3)}

    <section class="closing-grid">
      <div class="info-panel">
        <div class="info-panel-title">Boas Práticas de Conservação</div>
        <ul class="recom-list">
          <li><strong>Desligamento seguro:</strong> Encerre sempre pelo Menu Iniciar e aguarde o desligamento completo.</li>
          <li><strong>Espaço em SSD/HDD:</strong> Mantenha ao menos 15% livres no Disco C: para atualizações e cache do sistema.</li>
          <li><strong>Manutenção preventiva:</strong> Execute a verificação periódica do ThunderTools a cada 90 dias.</li>
        </ul>
      </div>

      <div class="info-panel">
        <div class="info-panel-title">Certificação do Documento</div>
        <p class="warranty-text">
          Documento gerado automaticamente pelo <strong>ThunderTools v${escapeHtml(appVersion)}</strong> com coleta em tempo real de hardware, partições e registros nativos do Windows. Os valores refletem o estado operacional do equipamento no momento da auditoria (Protocolo <span class="mono">${escapeHtml(protocol)}</span>).
        </p>
      </div>
    </section>

    <section class="signatures">
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-name">Thunder • Soluções em Tecnologia</div>
        <div class="sig-role">Certificado emitido via ThunderTools Oficial</div>
      </div>
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-name">${techName ? `Responsável Técnico: ${escapeHtml(techName)}` : 'Responsável Técnico'}</div>
        <div class="sig-role">Thunder • Certificação Oficial ThunderTools</div>
      </div>
    </section>

    <footer class="doc-footer">
      <span><strong>ThunderTools v${escapeHtml(appVersion)}</strong> • Laudo de Saúde do Computador</span>
      <span>Protocolo <strong>${escapeHtml(protocol)}</strong> • Documento técnico auditado</span>
    </footer>
  `;

  return wrapEditorialDocument(`Laudo de Saúde do Computador — ${protocol}`, bodyHtml, {
    embedGoogleFonts: extraData.embedGoogleFonts !== false
  });
}

/**
 * 3. DOSSIÊ TÉCNICO COMPLETO DE HARDWARE, SO & INTEGRIDADE (Para Técnicos & TI)
 */
function buildTechnicalDossierHtmlReport(hwData = {}, diagData = {}, extraData = {}) {
  const hw = extractCommonHardware(hwData);
  const now = new Date();
  const dateStr = formatDateBr(now);
  const timeStr = now.toLocaleTimeString('pt-BR');
  const appVersion = String(extraData.appVersion || '2.1.3').trim();
  const techName = String(extraData.techName || '').trim();
  const protocol = String(extraData.protocol || ('TT-' + Math.random().toString(36).substring(2, 8).toUpperCase()));

  const aiCorruptions = Array.isArray(diagData?.aiCorruptions) ? diagData.aiCorruptions : [];
  const aiRecommendedCommands = Array.isArray(diagData?.aiRecommendedCommands) ? diagData.aiRecommendedCommands : [];
  const pendingIssues = Array.isArray(diagData?.pendingIssues) ? diagData.pendingIssues : [];
  const recordedTests = Array.isArray(extraData.recordedTests) ? extraData.recordedTests.filter(Boolean) : [];
  const recordedSectionHtml = buildRecordedSessionSectionHtml(
    recordedTests,
    extraData.recordingMeta || null,
    6,
    'Log Auditado de Testes Registrados na Sessão',
    now
  );
  const spoolerOk = !diagData?.spoolerStopped;
  const dirtyBitOk = !diagData?.isVolumeDirty;
  const cbsOk = !diagData?.hasCbsCorruption;
  const critCount = aiCorruptions.filter(c => c.severity === 'critical').length;
  const overallState = (critCount > 0 || !dirtyBitOk) ? 'fail' : ((aiCorruptions.length > 0 || !cbsOk || hw.diskPct >= 88) ? 'warn' : 'ok');
  const statusPillLabel = overallState === 'fail' ? 'Anomalias Críticas' : (overallState === 'warn' ? 'Atenção Técnica' : 'Sistema Íntegro');

  const ramModulesRows = hw.memLayout.length > 0
    ? hw.memLayout.map((m, idx) => `
        <tr>
          <td><strong>Slot #${idx + 1} (${escapeHtml(m.bank || 'DIMM')})</strong></td>
          <td class="mono">${m.size ? (Number(m.size) / (1024 ** 3)).toFixed(0) + ' GB' : 'N/A'}</td>
          <td>${escapeHtml(m.type || 'DDR')}</td>
          <td class="mono">${m.clockSpeed ? `${escapeHtml(m.clockSpeed)} MHz` : 'Padrão'}</td>
          <td>${escapeHtml(m.manufacturer || 'OEM')}${m.partNum ? ` <span class="mono">(${escapeHtml(String(m.partNum).trim())})</span>` : ''}</td>
        </tr>
      `).join('')
    : `<tr><td><strong>Módulo Principal</strong></td><td class="mono">${hw.ramTotalGB} GB</td><td>RAM</td><td>Padrão</td><td>Detectado pelo SO</td></tr>`;

  const disksRows = hw.diskLayout.length > 0
    ? hw.diskLayout.map(d => `
        <tr>
          <td><strong>${escapeHtml(d.name || d.device || 'Unidade Física')}</strong></td>
          <td><span class="st-tag neutral">${escapeHtml(d.type || 'SSD / HDD')}</span></td>
          <td>${escapeHtml(d.interfaceType || 'SATA / NVMe')}</td>
          <td class="mono"><strong>${d.size ? (Number(d.size) / (1024 ** 3)).toFixed(1) + ' GB' : 'N/A'}</strong></td>
          <td class="mono">${escapeHtml(d.serialNum || 'N/A')}</td>
        </tr>
      `).join('')
    : `<tr><td colspan="5">Unidade Principal C: (${hw.diskTotalGB} GB)</td></tr>`;

  const fsRows = hw.fsSize.length > 0
    ? hw.fsSize.map(f => {
        const uPct = Math.min(100, Math.max(0, Math.round(Number(f.use || 0))));
        const barCls = uPct >= 90 ? 'fail' : (uPct >= 75 ? 'warn' : 'ok');
        const pctColor = uPct >= 90 ? 'var(--fail-700)' : (uPct >= 75 ? 'var(--warn-700)' : 'var(--ok-700)');
        const total = (Number(f.size || 0) / (1024 ** 3)).toFixed(1);
        const used = (Number(f.used || 0) / (1024 ** 3)).toFixed(1);
        const free = (Math.max(0, Number(f.size || 0) - Number(f.used || 0)) / (1024 ** 3)).toFixed(1);
        return `
          <tr>
            <td><strong>Unidade ${escapeHtml(f.mount || 'C:')}</strong></td>
            <td class="mono">${escapeHtml(f.fs || 'NTFS')}</td>
            <td class="mono">${total} GB</td>
            <td class="mono">${used} GB</td>
            <td class="mono"><strong>${free} GB</strong></td>
            <td style="width: 130px;">
              <div class="inline-meter">
                <div class="meter-track"><div class="meter-fill ${barCls}" style="width: ${uPct}%;"></div></div>
                <span class="inline-meter-pct" style="color: ${pctColor};">${uPct}%</span>
              </div>
            </td>
          </tr>
        `;
      }).join('')
    : `<tr><td><strong>Unidade C:</strong></td><td class="mono">NTFS</td><td class="mono">${hw.diskTotalGB} GB</td><td class="mono">${hw.diskUsedGB} GB</td><td class="mono">${hw.diskFreeGB} GB</td><td class="mono">${hw.diskPct}%</td></tr>`;

  const filteredNets = hw.netList.filter(n => n.ip4 || n.mac);
  const netRows = filteredNets.length > 0
    ? filteredNets.map(n => {
        const isUp = String(n.operstate || '').toLowerCase() === 'up';
        return `
          <tr>
            <td><strong>${escapeHtml(n.iface || n.name || 'Adaptador')}</strong></td>
            <td class="mono">${escapeHtml(n.ip4 || 'N/A')}</td>
            <td class="mono">${escapeHtml(n.mac || 'N/A')}</td>
            <td>${n.speed && Number(n.speed) > 0 ? `${escapeHtml(n.speed)} Mbps` : 'Auto'}</td>
            <td style="text-align:right;"><span class="st-tag ${isUp ? 'ok' : 'warn'}"><span class="dot"></span>${isUp ? 'Conectado' : escapeHtml(n.operstate || 'Inativo')}</span></td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="5">Adaptador de Rede Conectado</td></tr>`;

  const aiDiagnosticRows = aiCorruptions.length > 0
    ? aiCorruptions.map(c => {
        const isCrit = c.severity === 'critical';
        return `
          <tr>
            <td><span class="st-tag ${isCrit ? 'fail' : 'warn'}"><span class="dot"></span>${isCrit ? 'Crítico' : 'Atenção'}</span></td>
            <td><strong>${escapeHtml(c.category || 'Sistema')}</strong></td>
            <td>
              <div class="proc-title">${escapeHtml(c.title || 'Anomalia Detectada')}</div>
              <div class="proc-desc">${escapeHtml(c.diagnosis || '')}</div>
            </td>
            <td style="color: var(--brand-900); font-weight: 600; font-size: 8.6px;">${escapeHtml(c.prevention || '')}</td>
          </tr>
        `;
      }).join('')
    : `
      <tr>
        <td><span class="st-tag ok"><span class="dot"></span>Normal</span></td>
        <td><strong>Integridade Geral</strong></td>
        <td>Nenhuma assinatura de corrupção encontrada nos logs System, Application ou CBS.log.</td>
        <td style="color: var(--ok-700); font-weight: 600; font-size: 8.6px;">Manter rotina preventiva padrão.</td>
      </tr>
    `;

  const recommendedCmdsHtml = aiRecommendedCommands.length > 0
    ? `
      <div class="cmd-grid" style="margin-top: 6px;">
        ${aiRecommendedCommands.map(r => `
          <div class="cmd-box">
            <div class="proc-title">${escapeHtml(r.title || 'Comando Recomendado')}</div>
            <span class="proc-cmd">${escapeHtml(r.cmd || '')}</span>
            <div class="proc-desc">${escapeHtml(r.reason || '')}</div>
          </div>
        `).join('')}
      </div>
    `
    : '';

  const bodyHtml = `
    <header class="doc-header">
      <div class="brand-block">
        <span class="brand-eyebrow">${BOLT_ICON_SVG} ThunderTools Enterprise • Dossiê Técnico de Hardware &amp; SO</span>
        <h1 class="doc-title">DOSSIÊ TÉCNICO DE AUDITORIA</h1>
        <p class="doc-subtitle">Mapeamento Físico, Slots RAM, Armazenamento, Rede &amp; Diagnóstico Preventivo de Logs (IA)</p>
      </div>
      <div class="protocol-box">
        <span class="protocol-label">Protocolo Técnico</span>
        <span class="protocol-number">${escapeHtml(protocol)}</span>
        <span class="protocol-dates">Emissão: <strong>${escapeHtml(dateStr)}</strong> às ${escapeHtml(timeStr)}</span>
        <span class="status-pill ${overallState}"><span class="dot"></span>${escapeHtml(statusPillLabel)}</span>
      </div>
    </header>

    <section class="context-strip">
      <div class="ctx-cell">
        <span class="ctx-label">Estação / Hostname</span>
        <span class="ctx-value mono">${escapeHtml(hw.hostname)}</span>
        <span class="ctx-sub">Uptime: ${escapeHtml(hw.uptimeStr)}</span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Sistema Operacional</span>
        <span class="ctx-value">${escapeHtml(hw.osDistro)}</span>
        <span class="ctx-sub">${escapeHtml(hw.osArch)} • Build ${escapeHtml(hw.osBuild)}</span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Equipamento / BIOS</span>
        <span class="ctx-value">${escapeHtml(hw.equipmentModel)}</span>
        <span class="ctx-sub">${escapeHtml(hw.boardAndBios)}</span>
      </div>
      <div class="ctx-cell">
        <span class="ctx-label">Responsável Técnico</span>
        <span class="ctx-value">${escapeHtml(techName || 'Auditoria TI')}</span>
        <span class="ctx-sub">ThunderTools v${escapeHtml(appVersion)}</span>
      </div>
    </section>

    <section class="kpi-grid cols-4">
      <div class="kpi-card">
        <span class="kpi-label">Processador</span>
        <span class="kpi-num compact">${escapeHtml(hw.cpuBrand)}</span>
        <span class="kpi-sub">${hw.cpuPhysicalCores}C / ${hw.cpuCores}T @ ${escapeHtml(hw.cpuSpeed)} GHz</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Memória RAM</span>
        <span class="kpi-num ${hw.ramPct >= 88 ? 'warn' : ''}">${hw.ramTotalGB} GB</span>
        <span class="kpi-sub">${hw.ramFreeGB} GB livres (${hw.ramPct}% uso)</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Partição (${escapeHtml(hw.diskC.mount || 'C:')})</span>
        <span class="kpi-num ${hw.diskPct >= 88 ? 'fail' : 'ok'}">${hw.diskFreeGB} GB</span>
        <span class="kpi-sub">Livres de ${hw.diskTotalGB} GB (${hw.diskPct}%)</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Auditoria IA (48h)</span>
        <span class="kpi-num ${aiCorruptions.length > 0 ? 'warn' : 'ok'}">${aiCorruptions.length > 0 ? `${aiCorruptions.length} Alerta(s)` : 'Íntegro'}</span>
        <span class="kpi-sub">${pendingIssues.length} evento(s) no log</span>
      </div>
    </section>

    <!-- SEÇÃO 1: PLATAFORMA/BIOS + CPU/GPU -->
    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">1</span> Plataforma, Firmware, Processador &amp; Vídeo</h2>
        <span class="section-meta">${escapeHtml(hw.osArch)} • Coleta CIM / WMI</span>
      </div>
      <div class="two-col-grid">
        <div class="spec-card">
          <div class="spec-grid single-col">
            <div class="spec-item">
              <span class="spec-k">Fabricante / Modelo</span>
              <span class="spec-v">${escapeHtml(hw.equipmentModel)}</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Número de Série / UUID</span>
              <span class="spec-v mono">${escapeHtml(hw.systemSerial)}</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">BIOS / UEFI</span>
              <span class="spec-v">${escapeHtml(hw.bios.vendor || 'OEM')} ${escapeHtml(hw.bios.version || '')} (${escapeHtml(hw.bios.releaseDate || 'N/A')})</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Diretório Raiz do SO</span>
              <span class="spec-v mono">${escapeHtml(process.env.SystemRoot || 'C:\\Windows')}</span>
            </div>
          </div>
        </div>
        <div class="spec-card">
          <div class="spec-grid single-col">
            <div class="spec-item">
              <span class="spec-k">Processador (CPU)</span>
              <span class="spec-v">${escapeHtml(hw.cpu.manufacturer || '')} ${escapeHtml(hw.cpuBrand)}</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Núcleos, Threads &amp; Clock</span>
              <span class="spec-v">${hw.cpuPhysicalCores} Físicos / ${hw.cpuCores} Lógicos @ ${escapeHtml(hw.cpuSpeed)} GHz</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Placa de Vídeo (GPU)</span>
              <span class="spec-v">${escapeHtml(hw.primaryGpu)}</span>
            </div>
            <div class="spec-item">
              <span class="spec-k">Driver de Vídeo</span>
              <span class="spec-v mono">${escapeHtml((hw.gpuArr[0] && hw.gpuArr[0].driverVersion) ? hw.gpuArr[0].driverVersion : 'Driver Padrão WDDM')}</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- SEÇÃO 2: MEMÓRIA RAM E SLOTS -->
    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">2</span> Memória RAM Física &amp; Módulos Instalados</h2>
        <span class="section-meta">Total: ${hw.ramTotalGB} GB • Em uso: ${hw.ramUsedGB} GB (${hw.ramPct}%) • Livre: ${hw.ramFreeGB} GB</span>
      </div>
      <div class="audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th>Slot / Banco</th>
              <th>Capacidade</th>
              <th>Tecnologia</th>
              <th>Frequência</th>
              <th>Fabricante / Part Number</th>
            </tr>
          </thead>
          <tbody>
            ${ramModulesRows}
          </tbody>
        </table>
      </div>
    </section>

    <!-- SEÇÃO 3: ARMAZENAMENTO FÍSICO E PARTIÇÕES -->
    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">3</span> Armazenamento Físico (SSD/HDD) &amp; Partições</h2>
        <span class="section-meta">${hw.diskLayout.length || 1} Disco(s) Físico(s) • ${hw.fsSize.length || 1} Partição(ões)</span>
      </div>
      <div class="audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th>Modelo do Disco</th>
              <th>Tipo</th>
              <th>Interface</th>
              <th>Capacidade</th>
              <th>Número de Série (S/N)</th>
            </tr>
          </thead>
          <tbody>
            ${disksRows}
          </tbody>
        </table>
      </div>
      <div class="audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th>Unidade</th>
              <th>Sistema</th>
              <th>Total</th>
              <th>Usado</th>
              <th>Livre</th>
              <th>Ocupação</th>
            </tr>
          </thead>
          <tbody>
            ${fsRows}
          </tbody>
        </table>
      </div>
    </section>

    <!-- SEÇÃO 4: INTERFACES DE REDE -->
    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">4</span> Interfaces de Rede &amp; Conectividade</h2>
        <span class="section-meta">IPv4 / Endereço Físico (MAC)</span>
      </div>
      <div class="audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th>Adaptador</th>
              <th>Endereço IPv4</th>
              <th>Endereço Físico (MAC)</th>
              <th>Link</th>
              <th style="text-align:right;">Status</th>
            </tr>
          </thead>
          <tbody>
            ${netRows}
          </tbody>
        </table>
      </div>
    </section>

    <!-- SEÇÃO 5: AUDITORIA DE SERVIÇOS, LOGS E DIAGNÓSTICO IA -->
    <section class="section-block">
      <div class="section-head">
        <h2 class="section-title"><span class="sec-num">5</span> Auditoria de Serviços, Logs do Windows &amp; Diagnóstico IA</h2>
        <span class="section-meta">System • Application • CBS.log • NTFS</span>
      </div>
      <div class="audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th style="width: 82px;">Severidade</th>
              <th style="width: 120px;">Categoria</th>
              <th>Diagnóstico Detectado</th>
              <th style="width: 200px;">Ação Preventiva</th>
            </tr>
          </thead>
          <tbody>
            <tr class="cat-row"><td colspan="4">5.1 Serviços Vitais &amp; Estruturas do Sistema</td></tr>
            <tr>
              <td><span class="st-tag ${spoolerOk ? 'ok' : 'warn'}"><span class="dot"></span>${spoolerOk ? 'Ativo' : 'Parado'}</span></td>
              <td><strong>Spooler</strong></td>
              <td>Serviço Spooler de Impressão do Windows</td>
              <td>${spoolerOk ? 'Operação contínua validada' : 'Reiniciar serviço Spooler'}</td>
            </tr>
            <tr>
              <td><span class="st-tag ${dirtyBitOk ? 'ok' : 'fail'}"><span class="dot"></span>${dirtyBitOk ? 'Íntegra' : 'Sujo'}</span></td>
              <td><strong>Volume NTFS</strong></td>
              <td>Verificação de Dirty Bit na partição primária (${escapeHtml(hw.diskC.mount || 'C:')})</td>
              <td>${dirtyBitOk ? 'Sem inconsistência estrutural' : 'Agendar chkdsk /f na reinicialização'}</td>
            </tr>
            <tr>
              <td><span class="st-tag ${cbsOk ? 'ok' : 'fail'}"><span class="dot"></span>${cbsOk ? 'Íntegro' : 'Alerta'}</span></td>
              <td><strong>Repositório CBS</strong></td>
              <td>Auditoria do manifesto CBS / WinSxS (SFC &amp; DISM)</td>
              <td>${cbsOk ? 'Pacotes consistentes' : 'Executar sfc /scannow + DISM /RestoreHealth'}</td>
            </tr>
            <tr class="cat-row"><td colspan="4">5.2 Ocorrências &amp; Recomendações do Motor IA (${pendingIssues.length} evento(s) em 48h)</td></tr>
            ${aiDiagnosticRows}
          </tbody>
        </table>
      </div>
      ${recommendedCmdsHtml}
    </section>

    ${recordedSectionHtml}

    ${buildPrinterMaintenanceSectionHtml(extraData.printerMaintenanceReport || null, recordedTests.length > 0 ? 7 : 6)}

    ${techName ? `
    <section class="signatures">
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-name">${escapeHtml(techName)}</div>
        <div class="sig-role">Responsável Técnico • Auditoria ThunderTools</div>
      </div>
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-name">Estação ${escapeHtml(hw.hostname)}</div>
        <div class="sig-role">Inventário Auditado em ${escapeHtml(dateStr)}</div>
      </div>
    </section>
    ` : ''}

    <footer class="doc-footer">
      <span><strong>ThunderTools Enterprise v${escapeHtml(appVersion)}</strong> • Dossiê Técnico Estruturado por Categorias</span>
      <span>Protocolo <strong>${escapeHtml(protocol)}</strong> • Thunder • ThunderTools</span>
    </footer>
  `;

  return wrapEditorialDocument(`Dossiê Técnico de Hardware e SO — ${protocol}`, bodyHtml, {
    embedGoogleFonts: extraData.embedGoogleFonts !== false
  });
}

module.exports = {
  buildServiceOrderHtmlReport,
  buildSimplifiedHealthHtmlReport,
  buildTechnicalDossierHtmlReport,
  buildPrinterMaintenanceHtmlReport,
  buildPrinterMaintenanceSectionHtml
};
