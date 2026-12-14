import { initDashboardController, updateDashboardMetrics } from './dashboardController.js';
import { showRamInfoModal } from './ramInfoModal.js';
import { initAccessibleModals } from './modalManager.js';
import reportRecorder from './reportRecorder.js';
import {
  initGlobalSearch,
  showServiceOrderModal,
  initHardwareSummaryStrip,
  showSmartCareModal,
  showPrivacyDebloatModal,
  showPortsProcessAuditModal,
  showHostsManagerModal,
  showFullStartupManagerModal,
  showRestorePointsModal,
  showUwpBloatwareModal,
  initProgramsBatchController,
  showPrinterManagerModal,
  showWindowsUpdatePauseModal,
  showInstalledUpdatesModal,
  showTopProcessesModal,
  showVisualEffectsModal,
  showSmartHealthModal,
  showStorageScannerModal,
  showWifiPasswordsModal,
  showDnsBenchmarkModal,
  showLanScannerModal,
  showBatteryHealthModal,
  showAdvancedRebootModal,
  showBsodAnalyzerModal,
  showUltimatePerformanceModal,
  showConfirmActionModal,
  runPs,
  runPsJson
} from './proFeatures.js';

// Módulos pesados de modais/abas carregados sob demanda (lazy import) para boot ultrarrápido
let _aiTabModulePromise = null;
async function ensureAiDiagnosticsTabInitialized() {
  if (!_aiTabModulePromise) _aiTabModulePromise = import('./aiDiagnosticsTab.js');
  const { initAiDiagnosticsTab } = await _aiTabModulePromise;
  initAiDiagnosticsTab({ toast, addToHistory, showServiceOrderModal });
}
window.ensureThunderIaReady = ensureAiDiagnosticsTabInitialized;

let _printerMaintModulePromise = null;
async function openPrinterMaintenanceWindow(focusPrinter = false) {
  if (!_printerMaintModulePromise) _printerMaintModulePromise = import('./printerMaintenanceTab.js');
  const mod = await _printerMaintModulePromise;
  await mod.showPrinterMaintenanceModal({ toast, addToHistory, focusPrinter });
}

let _spoolerAgentSettingsModulePromise = null;
async function openSpoolerAgentSettingsModal() {
  if (!_spoolerAgentSettingsModulePromise) _spoolerAgentSettingsModulePromise = import('./spoolerAgentSettingsModal.js');
  const mod = await _spoolerAgentSettingsModulePromise;
  await mod.showSpoolerAgentSettingsModal();
}

if (window.api && typeof window.api.onOpenSpoolerAgentSettings === 'function') {
  window.api.onOpenSpoolerAgentSettings(() => openSpoolerAgentSettingsModal());
}

const container = document.getElementById('toast-container')
const AUTO_CLOSE = 8000
let isCommandRunning = false;
const globalCancelBtn = document.getElementById('cancel-btn');

function createLucideIcons(root = document) {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    const target = (root && root.nodeType) ? root : document
    window.lucide.createIcons({ root: target })
  }
}

const LONG_SERVICE_MATCHERS = [
  cmd => /sfc\s+\/scannow/i.test(cmd),
  cmd => /\bdism\b/i.test(cmd), // Inclui StartComponentCleanup
  cmd => cmd.includes('Optimize-Volume'), // Adicionado para otimizar SSD
  cmd => /chkdsk/i.test(cmd)
]

// ── LocalStorage para Histórico e Favoritos ────────────────────────────────────

const HISTORY_KEY = 'thundertools_history'
const FAVORITES_KEY = 'thundertools_favorites'
const THEME_KEY = 'thundertools_theme'

function getHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
  } catch {
    return []
  }
}

function saveHistory(history) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 50))) // Máximo 50 itens
}

function addToHistory(title, cmd, success, icon = 'file-text', extraMeta = null) {
  const history = getHistory()
  const summary = extraMeta && typeof extraMeta === 'object' && extraMeta.summary
    ? reportRecorder.cleanEvidenceText(extraMeta.summary, 240)
    : ''
  history.unshift({
    title,
    cmd,
    success,
    summary,
    timestamp: Date.now(),
    icon
  })
  saveHistory(history)
  renderHistory()

  // Se o modo "Começar a registrar" estiver ativo, grava o teste com evidências para o laudo
  if (reportRecorder.isRecording()) {
    const inferredStatus = (extraMeta && extraMeta.status)
      || (success === 'cancelled' ? 'warn' : (success === false ? 'fail' : 'ok'));
    reportRecorder.recordTest({
      title,
      cmd,
      success,
      icon,
      summary: summary || (cmd && cmd !== title ? '' : ''),
      category: (extraMeta && extraMeta.category) || '',
      status: inferredStatus,
      durationMs: (extraMeta && extraMeta.durationMs) || null
    });
  }
}

function getFavorites() {
  try {
    return JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]')
  } catch {
    return []
  }
}

function saveFavorites(favorites) {
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites))
}

function toggleFavorite(cmd, title, desc, icon, special = '') {
  const favorites = getFavorites()
  const index = favorites.findIndex(f => f.cmd === cmd)
  
  if (index >= 0) {
    favorites.splice(index, 1)
  } else {
    favorites.push({ cmd, title, desc, icon, special })
  }
  
  saveFavorites(favorites)
  updateFavoriteButtons()
  renderFavorites()
  document.dispatchEvent(new CustomEvent('tt:favorites-changed'))
}

function isFavorite(cmd) {
  return getFavorites().some(f => f.cmd === cmd)
}

function hydrateTabIcons(tabEl) {
  if (!tabEl || tabEl.dataset.iconsHydrated === 'true') return
  tabEl.dataset.iconsHydrated = 'true'
  createLucideIcons(tabEl)
}

function hydrateVisibleIcons() {
  const headerEl = document.querySelector('header')
  const sidebarEl = document.querySelector('.sidebar')
  const activeTab = document.querySelector('.tab-content.active')
  const statusBar = document.getElementById('status-bar')
  if (headerEl) createLucideIcons(headerEl)
  if (sidebarEl) createLucideIcons(sidebarEl)
  if (activeTab) hydrateTabIcons(activeTab)
  if (statusBar) createLucideIcons(statusBar)
}

function scheduleIdleTabIconHydration() {
  const pendingTabs = Array.from(document.querySelectorAll('.tab-content:not(.active)'))
  let idx = 0
  const step = (deadline) => {
    while (idx < pendingTabs.length && (!deadline || deadline.timeRemaining() > 8)) {
      hydrateTabIcons(pendingTabs[idx++])
    }
    if (idx < pendingTabs.length) {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(step, { timeout: 2500 })
      } else {
        setTimeout(() => step(null), 120)
      }
    }
  }
  setTimeout(() => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(step, { timeout: 2500 })
    } else {
      step(null)
    }
  }, 600)
}

function updateFavoriteButtons() {
  const favSet = new Set(getFavorites().map(f => f.cmd))
  document.querySelectorAll('.tool-btn').forEach(btn => {
    const cmd = btn.dataset.cmd
    if (!cmd) return
    const title = btn.querySelector('.btn-title')?.textContent || ''

    if (!btn.closest('#favorites-list') && !btn.querySelector('.btn-more-info')) {
      const infoDetails = getToolMoreInfoDetails(cmd, title)
      if (infoDetails) {
        const infoBtn = document.createElement('button')
        infoBtn.className = 'btn-more-info'
        infoBtn.type = 'button'
        infoBtn.title = 'Mais informações'
        infoBtn.setAttribute('aria-label', `Mais informações sobre ${title || 'ferramenta'}`)
        infoBtn.innerHTML = '<i data-lucide="info" style="width:14px;height:14px"></i>'
        infoBtn.addEventListener('click', (ev) => {
          ev.stopPropagation()
          showToolInfoModal(infoDetails.title || title || 'Mais informações', infoDetails)
        })
        const utilsSlot = btn.querySelector('.tool-card-utils')
        if (utilsSlot) utilsSlot.appendChild(infoBtn)
        else btn.appendChild(infoBtn)
        const parentTab = btn.closest('.tab-content')
        if (parentTab && parentTab.dataset.iconsHydrated === 'true') {
          createLucideIcons(infoBtn)
        }
      }
    }
    
    const favBtn = btn.querySelector('.btn-favorite')
    if (favBtn) {
      const isFav = favSet.has(cmd)
      favBtn.classList.toggle('active', isFav)
      favBtn.setAttribute('aria-pressed', isFav ? 'true' : 'false')
    }
  })
}

// Converte nomes de ícones antigos/inexistentes (salvos no histórico) para ícones válidos do Lucide
const LEGACY_ICON_ALIASES = { 'file-shield': 'file-lock' }
function resolveLegacyIconName(name) {
  return name ? (LEGACY_ICON_ALIASES[name] || name) : name
}

function renderSafeIconMarkup(iconValue, fallbackName = 'zap') {
  const raw = String(iconValue || '').trim()
  if (/^assets\/[a-z0-9_\/.-]+\.(?:png|jpg|jpeg|webp|svg)$/i.test(raw) && !raw.includes('..')) {
    return `<img src="${escapeHtml(raw)}" alt="">`
  }
  const safeLucide = /^[a-z0-9-]+$/i.test(raw) ? resolveLegacyIconName(raw) : fallbackName
  return `<i data-lucide="${escapeHtml(safeLucide)}"></i>`
}

let currentHistoryFilter = 'all'

function findMatchingToolButton(cmd) {
  if (!cmd) return null
  const allCards = document.querySelectorAll('.tab-content:not(#tab-favoritos) .tool-btn[data-cmd]')
  for (const el of allCards) {
    if (el.dataset.cmd === cmd) return el
  }
  return null
}

function initHistoryFilterControls() {
  const pillsBox = document.getElementById('history-filter-pills')
  if (!pillsBox || pillsBox.dataset.bound === 'true') return
  pillsBox.dataset.bound = 'true'
  pillsBox.querySelectorAll('[data-history-filter]').forEach((pill) => {
    pill.addEventListener('click', () => {
      currentHistoryFilter = pill.dataset.historyFilter || 'all'
      pillsBox.querySelectorAll('[data-history-filter]').forEach((p) => {
        p.classList.toggle('is-active', p === pill)
      })
      renderHistory()
    })
  })
}

function renderHistory() {
  const historyList = document.getElementById('history-list')
  if (!historyList) return
  initHistoryFilterControls()

  const history = getHistory()

  if (history.length === 0) {
    historyList.innerHTML = '<div class="tt-empty-list-state">Nenhum comando executado ainda</div>'
    return
  }

  const filtered = history.filter((item) => {
    if (currentHistoryFilter === 'success') return item.success === true
    if (currentHistoryFilter === 'error') return item.success === false || item.success === 'cancelled'
    return true
  })

  if (filtered.length === 0) {
    historyList.innerHTML = '<div class="tt-empty-list-state">Nenhum registro corresponde ao filtro selecionado</div>'
    return
  }

  historyList.innerHTML = filtered.map((item, idx) => {
    const date = new Date(item.timestamp)
    const timeStr = date.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })

    const statusClass = item.success === 'cancelled' ? 'warning' : (item.success ? 'success' : 'error')
    const statusLabel = item.success === 'cancelled' ? 'Cancelado' : (item.success ? 'Sucesso' : 'Erro')
    const fallbackIcon = item.success === 'cancelled' ? 'ban' : (item.success ? 'check' : 'x')
    const canRerun = Boolean(item.cmd && findMatchingToolButton(item.cmd))

    return `
      <div class="history-item">
        <div class="history-item-icon">
          ${renderSafeIconMarkup(item.icon, fallbackIcon)}
        </div>
        <div class="history-item-content">
          <div class="history-item-title">${escapeHtml(item.title)}</div>
          <div class="history-item-time">${escapeHtml(timeStr)}</div>
        </div>
        <div class="history-item-actions">
          <div class="history-item-status ${statusClass}">
            <span class="history-status-dot" aria-hidden="true"></span>
            <span>${statusLabel}</span>
          </div>
          ${canRerun ? `<button type="button" class="tt-history-rerun-btn" data-rerun-idx="${idx}" title="Executar ferramenta novamente"><i data-lucide="rotate-ccw" style="width:12px;height:12px"></i><span>Repetir</span></button>` : ''}
        </div>
      </div>
    `
  }).join('')

  historyList.querySelectorAll('.tt-history-rerun-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.rerunIdx)
      const entry = filtered[idx]
      const targetCard = entry ? findMatchingToolButton(entry.cmd) : null
      if (!targetCard) return
      const tabKey = String(targetCard.closest('.tab-content')?.id || '').replace(/^tab-/, '')
      if (tabKey) activateAppTab(tabKey)
      setTimeout(() => {
        targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' })
        const trigger = targetCard.querySelector('.tool-card-trigger') || targetCard
        trigger.click()
      }, 60)
    })
  })

  createLucideIcons(historyList) // Escopado apenas à lista de histórico
}

function renderFavorites() {
  const favoritesList = document.getElementById('favorites-list')
  if (!favoritesList) return
  
  const favorites = getFavorites()
  
  if (favorites.length === 0) {
    favoritesList.innerHTML = '<div class="tt-empty-list-state">Nenhuma ferramenta favoritada ainda</div>'
    return
  }
  
  favoritesList.innerHTML = favorites.map(fav => {
    const inferredSpecial = fav.special || (fav.cmd === 'ADD_STARTUP_ENTRY' ? 'add-startup-entry' : '');
    const specialAttr = inferredSpecial ? ` data-special="${escapeHtml(inferredSpecial)}"` : '';
    const safeCmd = escapeHtml(fav.cmd);
    const safeTitle = escapeHtml(fav.title);
    const safeDesc = escapeHtml(fav.desc);
    return `
    <article class="tool-btn" data-cmd="${safeCmd}"${specialAttr} style="width: calc(50% - 6px);">
      <button type="button" class="tool-card-trigger">
        <span class="btn-icon">${renderSafeIconMarkup(fav.icon, 'star')}</span>
        <span class="btn-text">
          <span class="btn-title">${safeTitle}</span>
          <span class="btn-desc">${safeDesc}</span>
        </span>
      </button>
      <div class="tool-card-actions">
        <div class="tool-card-utils">
          <button type="button" class="remove-favorite" data-cmd="${safeCmd}" title="Remover dos favoritos" aria-label="Remover ${safeTitle} dos favoritos">
            <i data-lucide="x" style="width:13px;height:13px"></i>
          </button>
        </div>
        <span class="tool-card-run-hint" aria-hidden="true">Executar →</span>
      </div>
    </article>
  `;
  }).join('')
  
  createLucideIcons(favoritesList)
  attachToolButtonListeners()
}

function parseDetailsModalItems(title, output, formattedMsg, cmd = '') {
  const raw = String(output || '').trim()
  const tLower = String(title || '').toLowerCase()
  const cLower = String(cmd || '').toLowerCase()

  // 1. Info da BIOS / Placa-Mãe
  if (cLower.includes('win32_bios') || tLower.includes('bios')) {
    const getVal = (re) => (raw.match(re) || [])[1]?.trim() || ''
    const mfr = getVal(/Manufacturer\s*:\s*(.+)/i) || 'Não identificado'
    const serial = getVal(/SerialNumber\s*:\s*(.+)/i) || 'Não disponível'
    const version = getVal(/SMBIOSBIOSVersion\s*:\s*(.+)/i) || getVal(/Version\s*:\s*(.+)/i) || 'Padrão OEM'
    const release = getVal(/ReleaseDate\s*:\s*(.+)/i) || 'N/D'
    const board = getVal(/BaseBoard\s*:\s*(.+)/i) || mfr
    const status = getVal(/Status\s*:\s*(.+)/i) || 'OK'

    return {
      headerIcon: 'cpu',
      pill: 'Firmware UEFI / SMBIOS',
      subtitle: 'Identificação de firmware da placa-mãe, versão SMBIOS e número de série gravado no hardware:',
      summaryCards: [
        { icon: 'factory', iconClass: 'ip', label: 'Fabricante', value: mfr, copy: mfr },
        { icon: 'package', iconClass: 'gw', label: 'Versão da BIOS', value: version, copy: version },
        { icon: 'key-round', iconClass: 'dns', label: 'Nº de Série (Service Tag)', value: serial, copy: serial }
      ],
      cards: [
        {
          icon: 'cpu',
          name: `${mfr} — Firmware BIOS (${version})`,
          searchBlob: `${mfr} ${serial} ${version} ${release} ${board} ${status}`.toLowerCase(),
          chips: [
            { icon: 'check-circle-2', text: `Status: ${status}`, cls: 'chip-status-ok' },
            { icon: 'shield-check', text: 'SMBIOS Ativo', cls: 'chip-default' },
            ...(release && release !== 'N/D' ? [{ icon: 'calendar', text: `Data: ${release}`, cls: 'chip-admin' }] : [])
          ],
          meta: [
            { label: 'Fabricante da BIOS', value: mfr, copy: mfr },
            { label: 'Versão SMBIOS', value: version, copy: version },
            { label: 'Número de Série / Tag', value: serial, copy: serial, mono: true },
            { label: 'Placa-Mãe (BaseBoard)', value: board, copy: board },
            ...(release && release !== 'N/D' ? [{ label: 'Data de Lançamento', value: release }] : []),
            { label: 'Integridade de Hardware', value: status === 'OK' ? 'Operacional (OK)' : status }
          ]
        }
      ]
    }
  }

  // 2. Chave do Windows / Licenciamento OEM
  if (cLower.includes('oa3xoriginalproductkey') || cLower.includes('softwarelicensingservice') || tLower.includes('chave do windows')) {
    const keyMatch = raw.match(/[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}/i)
    const productKey = keyMatch ? keyMatch[0].toUpperCase() : null
    const isDigital = /Licenca Digital|Volume|Nenhuma chave/i.test(raw) || !productKey

    return {
      headerIcon: 'key-round',
      pill: productKey ? 'Chave OEM Detectada' : 'Licença Digital',
      subtitle: 'Verificação da tabela ACPI MSDM (OA3xOriginalProductKey) e status de licenciamento do Windows:',
      summaryCards: [
        { icon: 'key-round', iconClass: 'ip', label: 'Chave OEM (BIOS)', value: productKey || 'Licença Digital Microsoft', copy: productKey || '' },
        { icon: 'shield-check', iconClass: 'gw', label: 'Tipo de Ativação', value: productKey ? 'OEM Gravada na Placa-Mãe' : 'Vinculada ao Hardware / Conta' }
      ],
      cards: [
        {
          icon: 'key-round',
          name: productKey ? productKey : 'Ativação por Licença Digital (Sem Chave Física OEM)',
          searchBlob: `${productKey || ''} licenca digital windows oem bios`.toLowerCase(),
          chips: [
            { icon: 'check-circle-2', text: productKey ? 'Chave OEM Encontrada' : 'Licença Digital Ativa', cls: 'chip-status-ok' },
            { icon: 'cpu', text: 'Tabela MSDM / SMBIOS' }
          ],
          meta: [
            { label: 'Chave do Produto (25 dígitos)', value: productKey || 'Não gravada na BIOS (Ativação Digital)', copy: productKey || '', mono: !!productKey },
            { label: 'Origem da Licença', value: productKey ? 'Firmware UEFI / Placa-Mãe (OA3)' : 'Servidores de Ativação Microsoft (HWID)' }
          ]
        }
      ]
    }
  }

  // 3. Info de Memória RAM
  if (cLower.includes('memorychip') || cLower.includes('win32_physicalmemory') || tLower.includes('memória ram')) {
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^Capacity|^----/i.test(l))
    let totalBytes = 0
    const cards = lines.map((line, idx) => {
      const p = line.split(/\s{2,}/)
      const bytes = parseInt(p[0], 10) || 0
      totalBytes += bytes
      const capGB = bytes ? `${(bytes / 1073741824).toFixed(0)} GB` : (p[0] || 'Módulo RAM')
      const speed = p[1]?.trim() ? `${p[1].trim()} MHz` : 'Velocidade Padrão'
      const mfr = p[2]?.trim() || 'Fabricante OEM'
      return {
        icon: 'memory-stick',
        name: `Slot #${idx + 1} — ${capGB} (${mfr})`,
        searchBlob: `${capGB} ${speed} ${mfr} slot ${idx + 1}`.toLowerCase(),
        chips: [
          { icon: 'zap', text: speed, cls: 'chip-status-ok' },
          { icon: 'cpu', text: capGB, cls: 'chip-admin' }
        ],
        meta: [
          { label: 'Capacidade do Módulo', value: capGB },
          { label: 'Frequência / Clock', value: speed },
          { label: 'Fabricante', value: mfr, copy: mfr }
        ]
      }
    })
    const totalGB = totalBytes ? `${(totalBytes / 1073741824).toFixed(0)} GB` : `${cards.length} Módulo(s)`
    return {
      headerIcon: 'memory-stick',
      pill: `${cards.length} pente(s) instalado(s)`,
      subtitle: 'Especificações físicas dos módulos de memória RAM instalados nos slots da placa-mãe:',
      summaryCards: [
        { icon: 'memory-stick', iconClass: 'ip', label: 'Capacidade Total Física', value: totalGB },
        { icon: 'layers', iconClass: 'gw', label: 'Slots Populacionados', value: `${cards.length} módulo(s) ativo(s)` },
        { icon: 'zap', iconClass: 'dns', label: 'Frequência Principal', value: cards[0]?.meta?.[1]?.value || 'Automática' }
      ],
      cards
    }
  }

  // 4. Info dos Discos Físicos
  if (cLower.includes('diskdrive') || cLower.includes('win32_diskdrive') || tLower.includes('info dos discos')) {
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^Model|^----/i.test(l))
    const cards = lines.map((line, idx) => {
      const p = line.split(/\s{2,}/)
      const model = p[0]?.trim() || `Unidade Física #${idx + 1}`
      const size = p[1]?.trim() ? `${p[1].trim()} GB` : 'N/D'
      const status = p[2]?.trim() || 'OK'
      const isOk = /^OK$/i.test(status)
      const isSsd = /ssd|nvme|solid/i.test(model)
      return {
        icon: 'hard-drive',
        name: model,
        searchBlob: `${model} ${size} ${status}`.toLowerCase(),
        chips: [
          { icon: isOk ? 'check-circle-2' : 'alert-triangle', text: `S.M.A.R.T.: ${status}`, cls: isOk ? 'chip-status-ok' : 'chip-status-warn' },
          { icon: 'database', text: size, cls: 'chip-admin' },
          { icon: 'zap', text: isSsd ? 'SSD / NVMe' : 'Unidade de Armazenamento' }
        ],
        meta: [
          { label: 'Modelo da Unidade', value: model, copy: model },
          { label: 'Capacidade Total', value: size },
          { label: 'Saúde S.M.A.R.T.', value: isOk ? 'Saudável (OK)' : status }
        ]
      }
    })
    return {
      headerIcon: 'hard-drive',
      pill: `${cards.length} unidade(s) física(s)`,
      subtitle: 'Unidades de armazenamento físico detectadas e diagnóstico de integridade S.M.A.R.T.:',
      summaryCards: [
        { icon: 'hard-drive', iconClass: 'ip', label: 'Unidades Detectadas', value: `${cards.length} Disco(s)` },
        { icon: ' cpu', iconClass: 'gw', label: 'Disco Principal', value: cards[0]?.name || 'N/D' },
        { icon: 'shield-check', iconClass: 'dns', label: 'Status Geral', value: cards.every(c => c.chips[0]?.cls === 'chip-status-ok') ? '100% Saudável (OK)' : 'Requer Atenção' }
      ],
      cards
    }
  }

  // 5. Espaço Livre em Disco
  if (cLower.includes('get-psdrive') || tLower.includes('espaço livre')) {
    const usado = (raw.match(/Usado\s*:\s*([\d.]+)/i) || [])[1]
    const livre = (raw.match(/Livre\s*:\s*([\d.]+)/i) || raw.match(/Free\s*:\s*([\d.]+)/i) || [])[1]
    const total = (raw.match(/Total\s*:\s*([\d.]+)/i) || [])[1]
    const pct = (usado && total) ? Math.round((parseFloat(usado) / parseFloat(total)) * 100) : null
    return {
      headerIcon: 'pie-chart',
      pill: pct !== null ? `${pct}% em uso` : 'Volume C:',
      subtitle: 'Alocação de capacidade, espaço livre disponível e taxa de ocupação da partição do sistema (C:):',
      summaryCards: [
        { icon: 'check-circle-2', iconClass: 'gw', label: 'Espaço Livre (C:)', value: livre ? `${livre} GB` : 'N/D' },
        { icon: 'hard-drive', iconClass: 'ip', label: 'Espaço Ocupado', value: usado ? `${usado} GB` : 'N/D' },
        { icon: 'database', iconClass: 'dns', label: 'Capacidade Total', value: total ? `${total} GB` : 'N/D' }
      ],
      cards: [
        {
          icon: 'hard-drive',
          name: `Volume do Sistema (Disco Local C:)`,
          searchBlob: `disco c usado ${usado} livre ${livre} total ${total}`.toLowerCase(),
          chips: [
            { icon: 'check-circle-2', text: `Livre: ${livre || '—'} GB`, cls: 'chip-status-ok' },
            ...(pct !== null ? [{ icon: 'activity', text: `Ocupação: ${pct}%`, cls: pct > 85 ? 'chip-status-warn' : 'chip-admin' }] : [])
          ],
          meta: [
            { label: 'Espaço Disponível', value: livre ? `${livre} GB` : 'N/D' },
            { label: 'Espaço Utilizado', value: usado ? `${usado} GB` : 'N/D' },
            { label: 'Tamanho Total da Partição', value: total ? `${total} GB` : 'N/D' },
            ...(pct !== null ? [{ label: 'Percentual de Uso', value: `${pct}% (${100 - pct}% livre)` }] : [])
          ]
        }
      ]
    }
  }

  // 6. Usuários do Sistema
  if (cLower.includes('net user') || tLower.includes('usuários')) {
    const lines = raw.split(/\r?\n/).filter(l => {
      const t = l.trim()
      return t && !/^-+$/.test(t) && !/conclu.*do|completed|.*xito|success|contas de usu|user accounts/i.test(t)
    })
    const users = lines.flatMap(l => l.match(/\S+/g) || []).filter(u => !isInternalWindowsUser(u))
    return {
      headerIcon: 'users',
      pill: `${users.length} conta(s) ativa(s)`,
      subtitle: 'Contas de usuário locais configuradas neste computador (excluindo contas internas do Windows):',
      summaryCards: [
        { icon: 'users', iconClass: 'ip', label: 'Total de Contas Locais', value: `${users.length} Usuário(s)` },
        { icon: 'user-check', iconClass: 'gw', label: 'Conta Principal', value: users[0] || 'Padrão' }
      ],
      cards: users.map((u, idx) => ({
        icon: 'user',
        name: u,
        searchBlob: u.toLowerCase(),
        chips: [
          { icon: 'check-circle-2', text: 'Conta Local Ativa', cls: 'chip-status-ok' },
          { icon: 'shield', text: idx === 0 ? 'Usuário Principal' : 'Conta Local', cls: 'chip-admin' }
        ],
        meta: [
          { label: 'Nome da Conta', value: u, copy: u },
          { label: 'Tipo de Perfil', value: 'Conta Local do Windows' }
        ]
      }))
    }
  }

  // 7. Listar Impressoras
  if (cLower.includes('get-printer') || tLower.includes('impressora')) {
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^Name|^----/i.test(l))
    const cards = lines.map(line => {
      const p = line.split(/\s{2,}/)
      const name = p[0] || line
      const driver = p[1] || 'Driver Padrão'
      const port = p[2] || 'Porta Local / Rede'
      return {
        icon: 'printer',
        name,
        searchBlob: `${name} ${driver} ${port}`.toLowerCase(),
        chips: [
          { icon: 'check-circle-2', text: 'Instalada', cls: 'chip-status-ok' },
          { icon: 'plug', text: port, cls: 'chip-admin' }
        ],
        meta: [
          { label: 'Nome da Fila / Impressora', value: name, copy: name },
          { label: 'Driver Utilizado', value: driver },
          { label: 'Porta / Endereço', value: port, copy: port, mono: true }
        ]
      }
    })
    return {
      headerIcon: 'printer',
      pill: `${cards.length} impressora(s)`,
      subtitle: 'Dispositivos e filas de impressão instalados no Spooler do Windows:',
      summaryCards: [
        { icon: 'printer', iconClass: 'ip', label: 'Filas Instaladas', value: `${cards.length} Impressora(s)` },
        { icon: 'check-circle-2', iconClass: 'gw', label: 'Spooler de Impressão', value: 'Ativo e Operacional' }
      ],
      cards
    }
  }

  // 8. Credenciais de Rede (cmdkey /list)
  if (cLower.includes('cmdkey') || tLower.includes('credencia')) {
    const rawLines = raw.split(/\r?\n/).filter(l => l.trim() && !/Atualmente armazenadas|Currently stored/i.test(l))
    const entries = []
    let current = null
    for (const line of rawLines) {
      const trimmed = line.trim()
      if (/^(Target|Destino)\s*:/i.test(trimmed)) {
        if (current) entries.push(current)
        current = { target: trimmed.split(':').slice(1).join(':').trim(), info: [] }
      } else if (current) {
        current.info.push(trimmed)
      }
    }
    if (current) entries.push(current)

    const cards = entries.map(e => {
      const cleanTarget = e.target.replace(/^.*?target=/i, '').trim()
      const userLine = e.info.find(i => /^(User|Usu[aá]rio)\s*:/i.test(i))
      const typeLine = e.info.find(i => /^(Type|Tipo)\s*:/i.test(i))
      const userVal = userLine ? userLine.split(':').slice(1).join(':').trim() : 'Conta do Sistema'
      const typeVal = typeLine ? typeLine.split(':').slice(1).join(':').trim() : 'Credencial do Windows'
      return {
        icon: 'key-round',
        name: cleanTarget,
        searchBlob: `${cleanTarget} ${userVal} ${typeVal}`.toLowerCase(),
        chips: [
          { icon: 'shield', text: typeVal, cls: 'chip-admin' },
          { icon: 'user', text: userVal, cls: 'chip-status-ok' }
        ],
        meta: [
          { label: 'Destino / Servidor (Target)', value: cleanTarget, copy: cleanTarget, mono: true },
          { label: 'Usuário Associado', value: userVal, copy: userVal },
          { label: 'Tipo de Cofre', value: typeVal }
        ]
      }
    })
    return {
      headerIcon: 'key-round',
      pill: `${cards.length} credencial(is)`,
      subtitle: 'Credenciais armazenadas no Cofre de Credenciais do Windows:',
      summaryCards: [
        { icon: 'key-round', iconClass: 'ip', label: 'Credenciais Salvas', value: `${cards.length} Registro(s)` },
        { icon: 'lock', iconClass: 'gw', label: 'Cofre do Windows', value: 'Protegido (LSASS)' }
      ],
      cards
    }
  }

  // 9. Fallback estruturado universal (transforma linhas de formattedMsg ou pares Chave: Valor em cards modernos)
  const cleanHtmlLines = String(formattedMsg || output || '')
    .split(/<br\s*\/?>|\r?\n/i)
    .map(l => l.replace(/<[^>]*>/g, '').replace(/[🟢🔴🟡⚪🖨️👤🗑️🔋📄💾💚💻📦⚙️🔧🧠🕒🌐🏭🔑🔍🚪🔳📊⚡🖥️🟠]/gu, '').trim())
    .filter(Boolean)

  const metaItems = []
  cleanHtmlLines.forEach((line, i) => {
    const colonIdx = line.indexOf(':')
    if (colonIdx > 0 && colonIdx < 42) {
      const k = line.slice(0, colonIdx).trim()
      const v = line.slice(colonIdx + 1).trim()
      if (v) metaItems.push({ label: k, value: v, copy: v.length <= 64 ? v : '' })
    } else {
      metaItems.push({ label: `Item #${i + 1}`, value: line })
    }
  })

  return {
    headerIcon: 'terminal',
    pill: 'Concluído',
    subtitle: 'Relatório estruturado e diagnóstico detalhado retornado pelo sistema:',
    summaryCards: metaItems.slice(0, 3).map((m, idx) => ({
      icon: idx === 0 ? 'check-circle-2' : idx === 1 ? 'layers' : 'activity',
      iconClass: idx === 0 ? 'gw' : idx === 1 ? 'ip' : 'dns',
      label: m.label,
      value: m.value,
      copy: m.copy || ''
    })),
    cards: [
      {
        icon: 'check-circle-2',
        name: `${title} — Diagnóstico do Sistema`,
        searchBlob: cleanHtmlLines.join(' ').toLowerCase(),
        chips: [
          { icon: 'check-circle-2', text: 'Execução Concluída', cls: 'chip-status-ok' },
          { icon: 'list', text: `${metaItems.length} parâmetro(s)`, cls: 'chip-admin' }
        ],
        meta: metaItems.length ? metaItems : [{ label: 'Saída', value: 'Operação concluída com sucesso.' }]
      }
    ]
  }
}

function showDetailsModal(title, output, formattedMsg, cmd = '', icon = '') {
  const existing = document.getElementById('details-structured-overlay')
  if (existing) existing.remove()

  const parsedData = parseDetailsModalItems(title, output, formattedMsg, cmd)
  const headerIcon = icon || parsedData.headerIcon || 'cpu'
  const rawText = String(output || formattedMsg || 'Nenhuma saída registrada.').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').trim()

  const overlay = document.createElement('div')
  overlay.className = 'modal-overlay'
  overlay.id = 'details-structured-overlay'

  // Mapeia classes semânticas para as variantes oficiais de .details-chip
  const chipClassMap = {
    'chip-status-ok': 'status-ready',
    'chip-status-warn': 'status-warn',
    'chip-admin': 'network',
    'chip-default': 'virtual'
  }
  const resolveChipClass = (cls) => chipClassMap[cls] || cls || 'virtual'

  const copyBtnHtml = (value, label) => value ? `
    <button type="button" class="netinfo-mac-copy-btn details-inline-copy" data-copy="${escapeHtml(value)}" title="Copiar ${escapeHtml(label)}">
      <i data-lucide="copy"></i>
    </button>` : ''

  // Faixa HUD de resumo — mesma estrutura do modal "Informações de Rede"
  const summaryStripHtml = (parsedData.summaryCards && parsedData.summaryCards.length > 0)
    ? `<div class="netinfo-summary-card">
        ${parsedData.summaryCards.map(sc => `
          <div class="netinfo-summary-cell">
            <div class="netinfo-summary-label"><i data-lucide="${escapeHtml((sc.icon || 'info').trim())}"></i> ${escapeHtml(sc.label)}</div>
            <div class="netinfo-summary-val" title="${escapeHtml(sc.value)}">${escapeHtml(sc.value)}${copyBtnHtml(sc.copy, sc.label)}</div>
          </div>
        `).join('')}
      </div>`
    : ''

  const renderCardsHtml = (cardsList) => {
    if (!cardsList || !cardsList.length) {
      return `
        <div class="details-empty-state">
          <i data-lucide="inbox" style="width:32px;height:32px;opacity:0.45"></i>
          <div>Nenhum registro encontrado para o filtro informado.</div>
        </div>`
    }
    return `<div class="details-cards-grid">
      ${cardsList.map(card => `
        <div class="details-result-card">
          <div class="result-card-top">
            <div class="result-card-icon-wrap">
              <i data-lucide="${escapeHtml(card.icon || headerIcon)}" style="width:19px;height:19px"></i>
            </div>
            <div class="result-card-info">
              <div class="result-card-name">${escapeHtml(card.name)}</div>
              ${card.chips && card.chips.length ? `
                <div class="result-card-chips">
                  ${card.chips.map(ch => `
                    <span class="details-chip ${escapeHtml(resolveChipClass(ch.cls))}">
                      <i data-lucide="${escapeHtml(ch.icon || 'circle')}"></i> ${escapeHtml(ch.text)}
                    </span>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          </div>
          ${card.meta && card.meta.length ? `
            <div class="result-card-meta-grid">
              ${card.meta.map(m => `
                <div class="result-meta-item">
                  <span class="meta-field-label">${escapeHtml(m.label)}</span>
                  <span class="meta-field-value"${m.mono ? ' style="font-family: monospace; letter-spacing: 0.5px;"' : ''}>${escapeHtml(m.value)}${copyBtnHtml(m.copy, m.label)}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </div>
      `).join('')}
    </div>`
  }

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true">
      <button class="modal-close-icon-btn" id="modal-x-close" title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header">
        <div class="details-header-lead">
          <div class="details-header-icon-box">
            <i data-lucide="${escapeHtml(headerIcon)}" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>${escapeHtml(title)}</span>
              <span class="details-count-pill" id="details-count-pill">${escapeHtml(parsedData.pill || 'Concluído')}</span>
            </div>
            <div class="details-modal-desc">${escapeHtml(parsedData.subtitle)}</div>
          </div>
        </div>
      </div>

      ${summaryStripHtml}

      <div class="details-toolbar">
        <div class="details-search-box">
          <i data-lucide="search" style="width:14px;height:14px"></i>
          <input type="text" id="details-search-input" placeholder="Filtrar informações exibidas..." autocomplete="off">
        </div>
        <div class="details-view-toggles">
          <button type="button" class="details-toggle-btn active" id="details-toggle-cards">
            <i data-lucide="layout-grid" style="width:13px;height:13px"></i> Formatado
          </button>
          <button type="button" class="details-toggle-btn" id="details-toggle-raw">
            <i data-lucide="terminal" style="width:13px;height:13px"></i> Terminal
          </button>
        </div>
      </div>

      <div class="details-content-viewport" id="details-viewport-formatted">
        ${renderCardsHtml(parsedData.cards)}
      </div>

      <div class="details-content-viewport" id="details-viewport-raw" style="display: none;">
        <div class="details-terminal-box" id="modal-raw-terminal-box">${escapeHtml(rawText)}</div>
      </div>

      <div class="details-modal-footer">
        <div class="details-footer-tip">
          <i data-lucide="keyboard" style="width:14px;height:14px;"></i>
          Pressione <kbd class="tt-kbd">Esc</kbd> para fechar ou clique no ícone ao lado de um campo para copiar
        </div>
        <div style="display: flex; gap: 10px;">
          <button class="modal-btn secondary" id="modal-copy-details" style="display: flex; align-items: center; gap: 8px; font-size: 12.5px; padding: 8px 16px;">
            <i data-lucide="copy" style="width:14px;height:14px"></i> Copiar Tudo
          </button>
          <button class="modal-btn primary" id="modal-close-details" style="font-size: 12.5px; padding: 8px 20px;">
            Fechar
          </button>
        </div>
      </div>
    </div>
  `
  document.body.appendChild(overlay)
  createLucideIcons()

  const close = () => {
    overlay.remove()
    document.removeEventListener('keydown', onKeyDown)
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape') close()
  }
  document.addEventListener('keydown', onKeyDown)

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close()
  })

  const xClose = overlay.querySelector('#modal-x-close')
  if (xClose) xClose.onclick = close
  const closeBtn = overlay.querySelector('#modal-close-details')
  if (closeBtn) closeBtn.onclick = close

  // Alternância Formatado / Terminal
  const btnCards = overlay.querySelector('#details-toggle-cards')
  const btnRaw = overlay.querySelector('#details-toggle-raw')
  const viewCards = overlay.querySelector('#details-viewport-formatted')
  const viewRaw = overlay.querySelector('#details-viewport-raw')

  if (btnCards && btnRaw && viewCards && viewRaw) {
    btnCards.onclick = () => {
      btnCards.classList.add('active')
      btnRaw.classList.remove('active')
      viewCards.style.display = ''
      viewRaw.style.display = 'none'
    }
    btnRaw.onclick = () => {
      btnRaw.classList.add('active')
      btnCards.classList.remove('active')
      viewRaw.style.display = ''
      viewCards.style.display = 'none'
    }
  }

  // Botões de cópia individual nos cards
  const bindInlineCopyButtons = () => {
    overlay.querySelectorAll('.details-inline-copy').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation()
        const val = btn.getAttribute('data-copy') || ''
        if (!val) return
        navigator.clipboard.writeText(val)
        const orig = btn.innerHTML
        btn.innerHTML = '<i data-lucide="check" style="width:13px;height:13px;color:#34d399"></i>'
        createLucideIcons()
        setTimeout(() => {
          btn.innerHTML = orig
          createLucideIcons()
        }, 1600)
      }
    })
  }
  bindInlineCopyButtons()

  // Filtro de busca em tempo real
  const searchInput = overlay.querySelector('#details-search-input')
  if (searchInput && viewCards) {
    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim().toLowerCase()
      const filtered = !q
        ? parsedData.cards
        : parsedData.cards.filter(c => (c.searchBlob || '').includes(q) || (c.name || '').toLowerCase().includes(q))
      viewCards.innerHTML = renderCardsHtml(filtered)
      createLucideIcons()
      bindInlineCopyButtons()
    })
  }

  const copyBtn = overlay.querySelector('#modal-copy-details')
  if (copyBtn) {
    copyBtn.onclick = () => {
      const summaryLines = parsedData.cards.flatMap(c => [
        `=== ${c.name} ===`,
        ...(c.meta || []).map(m => `${m.label}: ${m.value}`)
      ]).join('\n')
      navigator.clipboard.writeText(summaryLines || rawText)
      const originalContent = copyBtn.innerHTML
      copyBtn.innerHTML = '<i data-lucide="check" style="width:14px;height:14px;color:#34d399"></i> Copiado!'
      createLucideIcons()
      setTimeout(() => {
        copyBtn.innerHTML = originalContent
        createLucideIcons()
      }, 2000)
    }
  }
}

function showInstalledProgramsModal(programs) {
  const overlay = document.createElement('div')
  overlay.className = 'modal-overlay'
  
  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(840px, 95vw); max-width: 840px; max-height: 90vh;">
      <button class="modal-close-icon-btn" id="programs-x-close" title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 12px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box">
            <i data-lucide="package" style="width:20px;height:20px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Programas Instalados</span>
              <span class="details-count-pill" id="programs-count-pill">${programs.length} Aplicativos</span>
            </div>
            <div class="details-modal-desc">Gerenciamento, pesquisa e desinstalação de programas registrados no Windows</div>
          </div>
        </div>
      </div>
      
      <!-- Toolbar com pesquisa e filtros modernos -->
      <div class="tt-dlg-box" style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 14px; padding: 10px 14px; border-radius: 12px;">
        <div style="position: relative; flex: 1; min-width: 220px;">
          <i data-lucide="search" style="position: absolute; left: 12px; top: 50%; transform: translateY(-50%); width: 15px; height: 15px; color: #94a3b8; pointer-events: none;"></i>
          <input type="text" id="program-search" class="tt-dlg-input" placeholder="Pesquisar programa ou desenvolvedor..." style="width: 100%; padding: 8px 12px 8px 36px; border-radius: 8px; font-size: 13px; outline: none;" autocomplete="off">
        </div>
        <div style="display: flex; gap: 8px;" class="filter-buttons">
          <button class="modal-btn primary filter-btn active" id="filter-newest" style="padding: 7px 14px; font-size: 12px; height: auto;">Mais Recentes</button>
          <button class="modal-btn secondary filter-btn" id="filter-oldest" style="padding: 7px 14px; font-size: 12px; height: auto;">Mais Antigos</button>
        </div>
      </div>
      
      <!-- Lista de programas com scroll customizado -->
      <div id="modal-content-area" style="background: rgba(0, 0, 0, 0.25); padding: 12px; border-radius: 12px; font-size: 13px; flex: 1; overflow-y: auto; border: 1px solid rgba(99, 102, 241, 0.18); scrollbar-gutter: stable; display: flex; flex-direction: column; gap: 8px; max-height: 52vh; min-height: 220px;">
        <!-- Itens renderizados via renderList() -->
      </div>
      
      <div class="details-modal-footer" style="margin-top: 14px; padding-top: 12px; border-top: 1px solid rgba(255, 255, 255, 0.06); display: flex; align-items: center; justify-content: space-between;">
        <span id="programs-count" style="font-size: 12px; color: #94a3b8; font-weight: 500;">Total: ${programs.length} programas</span>
        <button class="modal-btn primary" id="modal-close-details" style="padding: 8px 22px; font-size: 12px;">Fechar</button>
      </div>
    </div>
  `
  document.body.appendChild(overlay)
  createLucideIcons()

  const close = () => {
    overlay.remove()
    document.removeEventListener('keydown', onKeyDown)
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape') close()
  }
  document.addEventListener('keydown', onKeyDown)

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close()
  })

  const xClose = document.getElementById('programs-x-close')
  if (xClose) xClose.onclick = close
  const closeBtn = document.getElementById('modal-close-details')
  if (closeBtn) closeBtn.onclick = close
  
  let currentSort = 'newest';
  let searchQuery = '';
  
  function parseRegDate(dateStr) {
    if (!dateStr) return new Date(0);
    if (/^\d{8}$/.test(dateStr)) {
      const y = parseInt(dateStr.substring(0, 4), 10);
      const m = parseInt(dateStr.substring(4, 6), 10) - 1;
      const d = parseInt(dateStr.substring(6, 8), 10);
      return new Date(y, m, d);
    }
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? new Date(0) : d;
  }
  
  function formatFriendlyDate(dateStr) {
    if (!dateStr) return 'Data não informada';
    if (/^\d{8}$/.test(dateStr)) {
      return `${dateStr.substring(6, 8)}/${dateStr.substring(4, 6)}/${dateStr.substring(0, 4)}`;
    }
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return 'Data não informada';
    return d.toLocaleDateString('pt-BR');
  }

  function renderList() {
    const listContainer = document.getElementById('modal-content-area');
    if (!listContainer) return;
    
    let filtered = programs.filter(p => {
      const name = (p.DisplayName || '').toLowerCase();
      const pub = (p.Publisher || '').toLowerCase();
      const query = searchQuery.toLowerCase();
      return name.includes(query) || pub.includes(query);
    });
    
    filtered.sort((a, b) => {
      const dateA = parseRegDate(a.InstallDate);
      const dateB = parseRegDate(b.InstallDate);
      if (currentSort === 'newest') {
        return dateB.getTime() - dateA.getTime();
      } else {
        return dateA.getTime() - dateB.getTime();
      }
    });
    
    const countEl = document.getElementById('programs-count');
    if (countEl) countEl.textContent = `Exibindo ${filtered.length} de ${programs.length} programas`;
    const countPill = document.getElementById('programs-count-pill');
    if (countPill) countPill.textContent = `${filtered.length} Aplicativos`;
    
    if (filtered.length === 0) {
      listContainer.innerHTML = `
        <div style="text-align: center; padding: 48px 20px; color: #94a3b8; display: flex; flex-direction: column; align-items: center; gap: 10px;">
          <i data-lucide="search-x" style="width: 32px; height: 32px; color: #64748b;"></i>
          <span>Nenhum programa encontrado para "${escapeHtml(searchQuery)}"</span>
        </div>
      `;
      createLucideIcons();
      return;
    }
    
    listContainer.innerHTML = filtered.map((p, index) => {
      const dateText = formatFriendlyDate(p.InstallDate);
      const versionText = p.DisplayVersion ? `v${p.DisplayVersion}` : '';
      const pubText = p.Publisher ? ` • ${p.Publisher}` : '';
      
      const hasLocation = p.InstallLocation && p.InstallLocation.trim().length > 0;
      const hasUninstall = p.UninstallString && p.UninstallString.trim().length > 0;
      const actionBtnStyle = 'padding: 6px 12px; font-size: 11.5px; display: inline-flex; align-items: center; gap: 5px; height: auto; white-space: nowrap; box-sizing: border-box; flex: 0 0 auto; border-radius: 7px;';
      const disabledBtnStyle = 'opacity: 0.35; cursor: not-allowed; pointer-events: none;';
      
      return `
        <div class="program-item tt-program-row" style="display: flex; align-items: center; justify-content: space-between; padding: 11px 14px; border-radius: 9px; border-width: 1px; border-style: solid; gap: 16px;">
          <div style="flex: 1; min-width: 0;">
            <div class="tt-program-title" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 13.5px;" title="${escapeHtml(p.DisplayName)}">
              ${escapeHtml(p.DisplayName)}
            </div>
            <div class="tt-dlg-muted" style="font-size: 11px; margin-top: 3px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
              <span style="color: var(--dlg-body); background: rgba(99, 102, 241, 0.12); padding: 1px 6px; border-radius: 4px; border: 1px solid rgba(99, 102, 241, 0.2);">${dateText}</span>
              ${versionText ? `<span>${escapeHtml(versionText)}</span>` : ''}
              ${pubText ? `<span>${escapeHtml(pubText)}</span>` : ''}
            </div>
          </div>
          
          <div style="display: flex; gap: 8px; flex-shrink: 0;">
            <button class="modal-btn secondary btn-open-location" data-index="${index}" ${hasLocation ? '' : 'disabled'} title="Abrir pasta de instalação" style="${actionBtnStyle}${hasLocation ? '' : ` ${disabledBtnStyle}`}">
              <i data-lucide="folder-open" style="width:13px;height:13px"></i> Local
            </button>
            <button class="modal-btn secondary btn-uninstall-prog" data-index="${index}" ${hasUninstall ? '' : 'disabled'} title="Iniciar desinstalador oficial" style="${actionBtnStyle} border-color: rgba(239, 68, 68, 0.35); color: #fca5a5;${hasUninstall ? '' : ` ${disabledBtnStyle}`}">
              <i data-lucide="trash-2" style="width:13px;height:13px"></i> Desinstalar
            </button>
          </div>
        </div>
      `;
    }).join('');
    
    createLucideIcons();
    
    listContainer.querySelectorAll('.btn-open-location').forEach(btn => {
      btn.onclick = async () => {
        const prog = filtered[parseInt(btn.dataset.index, 10)];
        if (prog && prog.InstallLocation) {
          toast('info', 'Abrindo Local', `Abrindo pasta: ${prog.InstallLocation}`);
          await window.api.runCommand(`explorer.exe "${prog.InstallLocation}"`);
        }
      };
    });
    
    listContainer.querySelectorAll('.btn-uninstall-prog').forEach(btn => {
      btn.onclick = async () => {
        const prog = filtered[parseInt(btn.dataset.index, 10)];
        if (prog && prog.UninstallString) {
          showChoiceModal('Desinstalar Programa', `Deseja realmente iniciar o assistente de desinstalação de "${prog.DisplayName}"?`, [
            { label: 'Iniciar Desinstalação', value: 'yes', primary: true },
            { label: 'Cancelar', value: 'no', primary: false }
          ], async (choice, choiceOverlay) => {
            choiceOverlay.remove();
            if (choice === 'yes') {
              let uninstCmd = String(prog.UninstallString || '').trim();
              if (uninstCmd && !uninstCmd.startsWith('"') && !/^msiexec(?:\.exe)?\b/i.test(uninstCmd)) {
                const mUninst = uninstCmd.match(/^([A-Za-z]:\\[^"]*?\.(?:exe|bat|cmd|msi))(?:\s+(.*))?$/i);
                if (mUninst) {
                  uninstCmd = `"${mUninst[1]}"${mUninst[2] ? ' ' + mUninst[2] : ''}`;
                }
              }
              const tUn = toast('loading', 'Desinstalação', `Iniciando desinstalador de ${prog.DisplayName}... (finalize o assistente na tela)`);
              const result = await window.api.runCommand(uninstCmd, { interactive: true });
              dismiss(tUn);
              if (result && result.success) {
                toast('success', 'Desinstalação', `Desinstalador concluído para ${prog.DisplayName}. Recarregando lista...`);
                addToHistory(`Desinstalar: ${prog.DisplayName}`, uninstCmd, true, 'package');
                setTimeout(async () => {
                  overlay.remove();
                  document.querySelector('.tool-btn[data-special="list-installed-programs"]')?.click();
                }, 2500);
              } else {
                toast('error', 'Desinstalação', `Erro ou cancelamento no desinstalador de ${prog.DisplayName}.`);
                addToHistory(`Desinstalar: ${prog.DisplayName}`, uninstCmd, false, 'package');
              }
            }
          });
        }
      };
    });
  }
  
  renderList();
  
  const searchInput = document.getElementById('program-search');
  if (searchInput) {
    searchInput.oninput = (e) => {
      searchQuery = e.target.value;
      renderList();
    };
  }
  
  const btnNewest = document.getElementById('filter-newest');
  const btnOldest = document.getElementById('filter-oldest');
  
  if (btnNewest) {
    btnNewest.onclick = () => {
      if (currentSort !== 'newest') {
        currentSort = 'newest';
        btnNewest.classList.add('primary');
        btnNewest.classList.remove('secondary');
        btnOldest.classList.add('secondary');
        btnOldest.classList.remove('primary');
        renderList();
      }
    };
  }
  
  if (btnOldest) {
    btnOldest.onclick = () => {
      if (currentSort !== 'oldest') {
        currentSort = 'oldest';
        btnOldest.classList.add('primary');
        btnOldest.classList.remove('secondary');
        btnNewest.classList.add('secondary');
        btnNewest.classList.remove('primary');
        renderList();
      }
    };
  }
}


// ── Toggle Tema ────────────────────────────────────────────────────────────────

function getTheme() {
  return localStorage.getItem(THEME_KEY) || 'dark'
}

function setTheme(theme) {
  localStorage.setItem(THEME_KEY, theme)
  document.body.setAttribute('data-theme', theme)
  window.api?.setTitleBarTheme?.(theme)

  const icon = document.querySelector('#theme-toggle i')
  if (icon) {
    icon.setAttribute('data-lucide', theme === 'dark' ? 'sun' : 'moon')
    createLucideIcons()
  }
}

document.getElementById('theme-toggle')?.addEventListener('click', () => {
  const current = getTheme()
  setTheme(current === 'dark' ? 'light' : 'dark')
})

// Aplicar tema ao carregar
setTheme(getTheme())

// Limpar histórico
document.getElementById('clear-history')?.addEventListener('click', () => {
  showChoiceModal(
    'Limpar Histórico',
    'Tem certeza que deseja apagar permanentemente todos os registros de comandos executados? Esta ação não pode ser desfeita.',
    [
      { label: 'Cancelar', value: false, primary: false },
      { label: 'Limpar tudo', value: true, primary: true }
    ],
    (confirmed, overlay) => {
      overlay.remove()
      if (confirmed) {
        localStorage.removeItem(HISTORY_KEY);
        localStorage.removeItem('thundertools_pending_ai_notes');
        if (window.api && typeof window.api.resetSystemMaintenance === 'function') {
          window.api.resetSystemMaintenance().catch(() => {});
        }
        renderHistory();
        toast('success', 'Histórico', '🟡 O histórico de comandos e sessões anteriores foi removido com sucesso.');
      }
    }
  )
})

// Cancelar comando
globalCancelBtn?.addEventListener('click', () => {
  window.api.cancelCommand()
  // Imediatamente desabilitar o botão de cancelar após o clique
  isCommandRunning = false;
  updateGlobalCancelButtonState();
  // Para comandos de longa duração, a janela de progresso lidará com a finalização
})

// Função para atualizar o estado do botão global de cancelar
function updateGlobalCancelButtonState() {
  if (globalCancelBtn) {
    globalCancelBtn.disabled = !isCommandRunning;
  }
}

const SVG = {
  success: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#86efac" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
  error:   `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fca5a5" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
  warning: `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fde68a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  info:    `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#7dd3fc" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`
}

function notificationInlineIcon(name) {
  return `<span class="notification-inline-icon"><i data-lucide="${name}"></i></span>`
}

function formatNotificationMessage(html) {
  const replacements = [
    ['🖨️', 'printer'],
    ['🖨️', 'printer'],
    ['👤', 'user'],
    ['🟢', 'check-circle-2'],
    ['🔴', 'x-circle'],
    ['🟡', 'alert-triangle'],
    ['⚪', 'circle'],
    ['⚠️', 'triangle-alert'],
    ['⚠️', 'triangle-alert'],
    ['❌', 'x-circle'],
    ['🗑️', 'trash-2'],
    ['🗑️', 'trash-2'],
    ['🔋', 'battery-charging'],
    ['📄', 'file-text'],
    ['💾', 'save'],
    ['💚', 'hard-drive'],
    ['💻', 'monitor'],
    ['📦', 'package'],
    ['⚙️', 'settings'],
    ['⚙️', 'settings'],
    ['🔧', 'wrench'],
    ['🧠', 'memory-stick'],
    ['🕒', 'clock'],
    ['🌐', 'globe'],
    ['🏭', 'factory'],
    ['🔑', 'key-round'],
    ['🔍', 'search'],
    ['🚪', 'door-open'],
    ['🔳', 'square'],
    ['📊', 'chart-bar'],
    ['⚡', 'zap'],
    ['📦', 'package']
  ]

  return replacements.reduce((formatted, [emoji, icon]) => {
    return formatted.split(emoji).join(notificationInlineIcon(icon))
  }, String(html ?? ''))
}

// ── Header Stats ───────────────────────────────────────────────────────────────

// Stats do sistema (CPU/RAM)
window.api.onSystemStats((data) => {
  if (!data || typeof data !== 'object') return
  updateDashboardMetrics(data);
  const cpuEl = document.getElementById('cpu-usage')
  const ramEl = document.getElementById('ram-usage')
  const diskEl = document.getElementById('cpu-temp') // Mantendo o ID original para compatibilidade com o HTML existente
  const cpuBar = document.getElementById('cpu-bar')
  const ramBar = document.getElementById('ram-bar')

  const cpuVal = Number(data.cpu)
  const ramVal = Number(data.ram)
  const tempVal = (data.temp !== null && data.temp !== undefined) ? Number(data.temp) : NaN
  const hasCpu = Number.isFinite(cpuVal)
  const hasRam = Number.isFinite(ramVal)
  const hasTemp = Number.isFinite(tempVal)

  if (cpuEl) cpuEl.textContent = hasCpu ? `${Math.round(cpuVal)}%` : '—'
  if (ramEl) ramEl.textContent = hasRam ? `${Math.round(ramVal)}%` : '—'
  if (diskEl) diskEl.textContent = hasTemp ? `${Math.round(tempVal)}°C` : '—'
  
  // Atualiza barras via transform scaleX (compositor-only, zero reflow)
  const cpuPct = hasCpu ? Math.max(0, Math.min(100, cpuVal)) : 0
  const ramPct = hasRam ? Math.max(0, Math.min(100, ramVal)) : 0
  if (cpuBar) cpuBar.style.transform = `scaleX(${(cpuPct / 100).toFixed(3)})`
  if (ramBar) ramBar.style.transform = `scaleX(${(ramPct / 100).toFixed(3)})`
  
  // CPU
  if (cpuBar && cpuEl) {
    cpuBar.className = 'stat-bar-fill'
    if (cpuPct < 50) cpuBar.classList.add('low')
    else if (cpuPct < 80) cpuBar.classList.add('medium')
    else cpuBar.classList.add('high')

    if (hasCpu && cpuVal >= 90) cpuEl.style.color = '#ef4444'
    else if (hasCpu && cpuVal >= 75) cpuEl.style.color = '#f59e0b'
    else cpuEl.style.color = ''
  }
  
  // RAM
  if (ramBar && ramEl) {
    ramBar.className = 'stat-bar-fill'
    if (ramPct < 60) ramBar.classList.add('low')
    else if (ramPct < 85) ramBar.classList.add('medium')
    else ramBar.classList.add('high')

    if (hasRam && ramVal >= 90) ramEl.style.color = '#ef4444'
    else if (hasRam && ramVal >= 75) ramEl.style.color = '#f59e0b'
    else ramEl.style.color = ''
  }

  if (diskEl) {
    if (hasTemp && tempVal >= 80) diskEl.style.color = '#ef4444'
    else if (hasTemp && tempVal >= 68) diskEl.style.color = '#f59e0b'
    else diskEl.style.color = ''
  }
})

// ── Helpers ───────────────────────────────────────────────────────────────────

const toGB = bytes => bytes ? (parseInt(bytes) / 1073741824).toFixed(1) + ' GB' : null

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

let internalWindowsUsersRegex = /^(Administrador|Administrator|Convidado|Guest|DefaultAccount|WDAGUtilityAccount|CodexSandboxOffline|CodexSandboxOnline)$/i;

async function initializeInternalWindowsUsersRegex() {
  try {
    if (window.api && window.api.getBlockedLocalUsers) {
      const blocked = await window.api.getBlockedLocalUsers();
      if (Array.isArray(blocked) && blocked.length > 0) {
        const pattern = `^(${blocked.map(u => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`;
        internalWindowsUsersRegex = new RegExp(pattern, 'i');
      }
    }
  } catch (err) {
    console.warn('Não foi possível carregar lista dinâmica de usuários bloqueados:', err);
  }
}

function isInternalWindowsUser(userName) {
  return internalWindowsUsersRegex.test(String(userName || '').trim());
}

const STATE_LABEL = {
  RUNNING: '🟢 Em execução',       // English
  STOPPED: '🔴 Parado',         // English
  START_PENDING: '🟡 Iniciando',  // English
  STOP_PENDING: '🟡 Parando',     // English
  PAUSED: '🟡 Pausado',
  '4': '🟢 Em execução', '1': '🔴 Parado', '2': '🟡 Iniciando', '3': '🟡 Parando', '7': '🟡 Pausado', // Numeric
  'EM EXECUÇÃO': '🟢 Em execução', // Portuguese
  'EM EXECUCAO': '🟢 Em execução',
  'PARADO': '🔴 Parado',           // Portuguese
  'INÍCIO PENDENTE': '🟡 Iniciando', // Portuguese
  'INICIO PENDENTE': '🟡 Iniciando',
  'PARADA PENDENTE': '🟡 Parando',   // Portuguese
  'PAUSADO': '🟡 Pausado'
}

function getServiceStateFromOutput(text) {
  if (!text) return '⚪ Desconhecido';
  const match = text.match(/(?:STATE|ESTADO)\s*:\s*(?:(\d+)\s+)?([^\r\n(]+)/i);
  const stateNum = (text.match(/(?:STATE|ESTADO)\s*:\s*(\d+)/i) || [])[1];
  const stateText = match ? match[2]?.trim().toUpperCase() : null;
  return (stateText && STATE_LABEL[stateText]) || 
         (stateNum && STATE_LABEL[stateNum]) || 
         (stateText ? `⚪ ${stateText}` : '⚪ Desconhecido');
}

// ── Parsers por comando ────────────────────────────────────────────────────────

const PARSERS = [

  // Limpar fila de impressão
  { match: cmd => cmd.includes('del /Q') && cmd.includes('PRINTERS'),
    result: () => '🟢 Spooler parado<br>🗑️ Fila de impressão limpa<br>🟢 Spooler reiniciado com sucesso' },

  // Reiniciar spooler
  { match: cmd => cmd.includes('stop spooler') && cmd.includes('start spooler') && !cmd.includes('del'),
    result: () => '🔴 Spooler parado<br>🟢 Spooler reiniciado com sucesso' },

  // Status do spooler
  { match: cmd => /sc query spooler/.test(cmd) && !/wuauserv|bits/.test(cmd),
    result: (_, out) => {
      const state = getServiceStateFromOutput(out)
      return `<b>Status:</b> ${state}`
    }
  },

  // Listar impressoras
  { match: cmd => cmd.includes('Get-Printer') || cmd.includes('printer list'),
    result: (_, out) => {
      const lines = out.trim().split(/\r?\n/).filter(l => l.trim() && !/^Name|^----|^\s*$/i.test(l))
      if (!lines.length) return '⚪ Nenhuma impressora encontrada'
      return lines.slice(0, 8).map(l => {
        const name = l.trim().split(/\s{2,}/)[0] || l.trim()
        return `🖨️ <b>${name}</b>`
      }).join('<br>')
    }
  },

  // Resetar Windows Update (completo)
  { match: cmd => cmd.includes('SoftwareDistribution'),
    result: () => '🔴 Serviços de atualização parados<br>🗑️ Cache do Windows Update limpo<br>🟢 Serviços reiniciados com sucesso' },

  // Reiniciar serviços update (simples)
  { match: cmd => cmd.includes('stop wuauserv') && cmd.includes('start wuauserv') && !cmd.includes('SoftwareDistribution'),
    result: () => '🔴 wuauserv e bits parados<br>🟢 wuauserv e bits reiniciados com sucesso' },

  // Status serviços update
  { match: cmd => /sc query wuauserv/.test(cmd),
    result: (_, out) => {
      return ['wuauserv', 'bits'].map(svc => {
        const block = out.split(/(?:SERVICE_NAME|NOME_DO_SERVI[CÇ]O)\s*:/i).find(b => new RegExp(svc, 'i').test(b)) || 
                      out.split(/\r?\n\r?\n/).find(b => new RegExp(svc, 'i').test(b)) || ''
        const state = getServiceStateFromOutput(block)
        return `<b>${svc}:</b> ${state}`
      }).join('<br>')
    }
  },

  // Forçar verificação de atualização
  { match: cmd => cmd.includes('wuauclt'),
    result: () => '🔍 Verificação de atualizações solicitada ao Windows Update<br>⚪ O processo ocorre em segundo plano' },

  // Limpar DNS
  { match: cmd => cmd.includes('flushdns'),
    result: () => '🟢 Cache DNS limpo com sucesso' },

  // Alto desempenho
  { match: cmd => cmd.includes('e9a42b02') || cmd.includes('ACTIVATE_ULTIMATE_PERFORMANCE') || (cmd.includes('powercfg') && cmd.toLowerCase().includes('ultimate')),
    result: () => '🔥 Plano oculto <b>Desempenho Máximo (Ultimate Performance)</b> ativado e confirmado no Windows' },
  { match: cmd => cmd.includes('8c5e7fda') || cmd.includes('powercfg /setactive'),
    result: () => '⚡ Plano de energia <b>Alto Desempenho</b> ativado no Windows' },

  // Limpeza de disco
  { match: cmd => cmd.includes('cleanmgr'),
    result: () => '🟢 Limpeza de disco iniciada<br>⚪ Conclua o processo na janela do Windows' },

  // Processos ativos
  { match: cmd => cmd.includes('tasklist'),
    result: (_, out) => {
      const lines = out.trim().split(/\r?\n/).filter(l => l.trim() && !/^Image|^====/.test(l))
      return `<b>Total de processos:</b> ${lines.length}`
    }
  },

  // MemÃ³ria RAM
  { match: cmd => cmd.includes('memorychip') || cmd.includes('Win32_PhysicalMemory'),
    result: (_, out) => {
      const lines = out.trim().split(/\r?\n/).filter(l => l.trim() && !/^Capacity|^----/i.test(l))
      if (!lines.length) return '⚪ Não foi possível obter informações de RAM'
      return lines.slice(0, 4).map(line => {
        const p = line.trim().split(/\s{2,}/)
        const cap = p[0] ? (parseInt(p[0]) / 1073741824).toFixed(0) + ' GB' : '—'
        const spd = p[1]?.trim() ? p[1].trim() + ' MHz' : '—'
        const mfr = p[2]?.trim() || '—'
        return `🧠 <b>${cap}</b> — ${mfr} — ${spd}`
      }).join('<br>')
    }
  },

  // Relatório de energia
  { match: cmd => cmd.includes('powercfg /energy'),
    result: () => '🔋 Relatório de energia gerado<br>📄 Arquivo salvo na <b>Área de Trabalho</b>' },

  // SFC
  { match: cmd => cmd.includes('sfc /scannow'),
    result: (_, out) => {
      if (/no integrity violations|nenhuma viola/i.test(out))
        return '<b>Status:</b> 🟢 Nenhum arquivo corrompido'
      if (/successfully repaired|reparados com Ãªxito/i.test(out))
        return '<b>Status:</b> 🟡 Arquivos reparados'
      if (/unable to fix|nÃ£o foi possÃ­vel reparar/i.test(out))
        return '<b>Status:</b> 🔴 Não foi possível reparar'
      return '<b>Status:</b> 🟢 Verificação concluída'
    }
  },

  // DISM
  { match: cmd => cmd.includes('DISM'),
    result: (_, out) => {
      if (/restore operation completed|restauraÃ§Ã£o.*concluÃ­da/i.test(out))
        return '<b>Status:</b> 🟢 Imagem restaurada'
      if (/no component store corruption|nenhuma corrupÃ§Ã£o/i.test(out))
        return '<b>Status:</b> 🟢 Nenhuma corrupção detectada'
      return '<b>Status:</b> 🟢 Operação concluída'
    }
  },

  // CHKDSK
  { match: cmd => cmd.includes('chkdsk'),
    result: (_, out) => {
      if (/cannot lock|nÃ£o Ã© possÃ­vel bloquear/i.test(out) || /scheduled|agendado/i.test(out))
        return { type: 'warning', msg: '🟡 Disco em uso — verificação <b>agendada para o próximo reinício</b>' }
      if (/found no problems|nenhum problema/i.test(out))
        return '🟢 Disco verificado — nenhum problema encontrado'
      return { type: 'warning', msg: '🟡 Verificação agendada para o próximo reinício' }
    }
  },

  // Desfragmentar
  { match: cmd => cmd.includes('defrag'),
    result: (_, out) => {
      if (/100%|concluÃ­do|completed/i.test(out))
        return '<b>Status:</b> 🟢 Desfragmentação concluída'
      if (/solid state|SSD|nÃ£o Ã© necessÃ¡rio/i.test(out))
        return '<b>Status:</b> ⚪ SSD detectado — não necessário'
      return '<b>Status:</b> 🟢 Concluído'
    }
  },

  // Info dos discos
  { match: cmd => cmd.includes('diskdrive') || cmd.includes('Win32_DiskDrive'),
    result: (_, out) => {
      const lines = out.trim().split(/\r?\n/).filter(l => l.trim() && !/^Model|^----/i.test(l))
      if (!lines.length) return '⚪ Nenhum disco encontrado'
      return lines.slice(0, 4).map(line => {
        const p = line.trim().split(/\s{2,}/)
        const model  = p[0]?.trim() || '—'
        const size   = p[1]?.trim() ? p[1].trim() + ' GB' : '—'
        const status = p[2]?.trim() || '—'
        return `${status === 'OK' ? '🟢' : '🔴'} <b>${model}</b> — ${size} — ${status}`
      }).join('<br>')
    }
  },

  // Espaço livre
  { match: cmd => cmd.includes('diskfree') || cmd.includes('Get-PSDrive'),
    result: (_, out) => {
      // Formato PowerShell: "Usado : 45.2" "Livre : 189.3" "Total : 234.5"
      const usado = (out.match(/Usado\s*:\s*([\d.]+)/i) || [])[1]
      const livre = (out.match(/Livre\s*:\s*([\d.]+)/i) || out.match(/Free\s*:\s*([\d.]+)/i) || [])[1]
      const total = (out.match(/Total\s*:\s*([\d.]+)/i) || [])[1]
      
      // Fallback para fsutil (bytes)
      if (!livre && !usado) {
        const freeBytes  = (out.match(/Free.*?:\s*([\d]+)/i) || out.match(/Livre.*?:\s*([\d]+)/i) || [])[1]
        const totalBytes = (out.match(/Total.*?:\s*([\d]+)/i) || [])[1]
        if (freeBytes) {
          const freeGB = (parseInt(freeBytes) / 1073741824).toFixed(1)
          const totalGB = totalBytes ? (parseInt(totalBytes) / 1073741824).toFixed(1) : null
          const pct = totalBytes ? Math.round((1 - parseInt(freeBytes) / parseInt(totalBytes)) * 100) : null
          return [
            `💚 Espaço livre: <b>${freeGB} GB</b>`,
            totalGB ? `💾 Total: <b>${totalGB} GB</b>` : null,
            pct !== null ? `📊 Uso: <b>${pct}%</b>` : null
          ].filter(Boolean).join('<br>')
        }
      }
      
      if (!livre) return '⚪ Não foi possível obter espaço em disco'
      
      const pct = total ? Math.round((parseFloat(usado) / parseFloat(total)) * 100) : null
      return [
        `💚 Espaço livre: <b>${livre} GB</b>`,
        usado ? `🟠 Espaço usado: <b>${usado} GB</b>` : null,
        total ? `💾 Total: <b>${total} GB</b>` : null,
        pct !== null ? `📊 Uso: <b>${pct}%</b>` : null
      ].filter(Boolean).join('<br>')
    }
  },

  // Resetar Winsock/TCP
  { match: cmd => cmd.includes('winsock reset'),
    result: () => ({ type: 'warning', msg: '🟢 Winsock e TCP/IP resetados<br>🟡 <b>Reinicie o computador</b> para aplicar as alterações' }) },

  // Listar credenciais de rede
  { match: cmd => cmd.includes('cmdkey /list'),
    result: (_, out) => {
      const rawLines = out.trim().split(/\r?\n/).filter(l => l.trim() && !/Atualmente armazenadas|Currently stored/i.test(l))
      if (!rawLines.length || (rawLines.length === 1 && /Nenhuma|None/i.test(rawLines[0]))) return '⚪ Nenhuma credencial de rede encontrada'
      
      const entries = []
      let current = null
      for (const line of rawLines) {
        const trimmed = line.trim()
        if (trimmed.startsWith('Target:') || trimmed.startsWith('Destino:')) {
          if (current) entries.push(current)
          current = { target: trimmed, info: [] }
        } else if (current) {
          current.info.push(trimmed)
        }
      }
      if (current) entries.push(current)

      // Filtra credenciais de sistema/genéricas (LegacyGeneric, WindowsLive, MicrosoftAccount, etc)
      const filtered = entries.filter(e => {
        const t = e.target.toLowerCase()
        const isSystem = t.includes('legacygeneric') || t.includes('windowslive') || t.includes('microsoftaccount') || t.includes('sso_pop_') || t.includes('virtualapp')
        const typeLine = e.info.find(i => i.toLowerCase().startsWith('type:') || i.toLowerCase().startsWith('tipo:'))
        const isGenericType = typeLine && (typeLine.toLowerCase().includes('generic') || typeLine.toLowerCase().includes('genérico'))
        return !isSystem && !isGenericType
      })

      if (!filtered.length) return '⚪ Nenhuma credencial de domínio encontrada'

      return filtered.map(e => {
        let target = e.target.split(':').slice(1).join(':').trim()
        if (target.toLowerCase().includes('target=')) target = target.split(/target=/i).pop().trim()
        const infoHtml = e.info.map(i => `<small style="color: #9ca3af; margin-left: 20px;">${i}</small>`).join('<br>')
        return `🔑 <b>${target}</b><br>${infoHtml}`
      }).join('<br>')
    }
  },
  { match: cmd => cmd.includes('cmdkey'),
    result: (_, out) => {
      const deletedCount = (out.match(/exclu[Ã­i]do|deleted/gi) || []).length
      const listedCount = (out.match(/Target:|Destino:/gi) || []).length
      
      if (deletedCount > 0)
        return `🟢 <b>${deletedCount}</b> credencial(is) de rede removida(s) com sucesso`
      if (listedCount === 0)
        return '⚪ Nenhuma credencial de rede armazenada encontrada'
      return '🟢 Credenciais de rede limpas com sucesso'
    }
  },

  // Info de rede
  { match: cmd => cmd.includes('ipconfig /all'),
    result: (_, out) => {
      const ip   = (out.match(/IPv4.*?:\s*([\d.]+)/i) || [])[1]
      const mask = (out.match(/Subnet Mask.*?:\s*([\d.]+)/i) || out.match(/MÃ¡scara.*?:\s*([\d.]+)/i) || [])[1]
      const gw   = (out.match(/Default Gateway.*?:\s*([\d.]+)/i) || out.match(/Gateway PadrÃ£o.*?:\s*([\d.]+)/i) || [])[1]
      const dns  = (out.match(/DNS Servers.*?:\s*([\d.]+)/i) || out.match(/Servidores DNS.*?:\s*([\d.]+)/i) || [])[1]
      if (!ip) return '⚪ Nenhuma conexão de rede ativa encontrada'
      return [
        ip   ? `🌐 IP: <b>${ip}</b>` : null,
        mask ? `🔳 Máscara: <b>${mask}</b>` : null,
        gw   ? `🚪 Gateway: <b>${gw}</b>` : null,
        dns  ? `🔍 DNS: <b>${dns}</b>` : null
      ].filter(Boolean).join('<br>')
    }
  },

  // Renovar IP
  { match: cmd => cmd.includes('ipconfig /release'),
    result: () => '🔴 IP anterior liberado<br>🟢 Novo endereço IP obtido com sucesso' },

  // Ping
  { match: cmd => cmd.includes('ping'),
    result: (_, out) => {
      const recv = (out.match(/Received\s*=\s*(\d+)/i) || out.match(/Recebidos\s*=\s*(\d+)/i) || [])[1]
      const lost = (out.match(/Lost\s*=\s*(\d+)/i) || out.match(/Perdidos\s*=\s*(\d+)/i) || [])[1]
      const avg  = (out.match(/Average\s*=\s*(\d+)ms/i) || out.match(/MÃ©dia\s*=\s*(\d+)ms/i) || [])[1]
      if (recv === undefined || (parseInt(recv) === 0)) return '<b>Status:</b> 🔴 Servidor não respondeu'

      const ok = parseInt(lost) === 0
      return [
        `<b>Status:</b> ${ok ? '🟢 Conexão estável' : '🟡 Conexão com oscilação'}`,
        `📦 <b>Pacotes:</b> ${recv}/4 recebidos`,
        avg ? `⚡ <b>Latência:</b> ${avg}ms (média)` : null
      ].filter(Boolean).join('<br>')
    }
  },

  // Sincronizar data/hora
  { match: cmd => cmd.includes('w32tm') && cmd.includes('resync'),
    result: (_, out) => {
      if (/sending resync|enviando ressincroniza/i.test(out) || /successfully|com Ãªxito/i.test(out) || out.trim() === '')
        return '<b>Status:</b> 🟢 Sincronizado'
      if (/error|erro|failed|falhou/i.test(out))
        return { type: 'warning', msg: '<b>Status:</b> 🟡 Falha na sincronização<br><b>Motivo:</b> Verifique a conexão' }
      return '<b>Status:</b> 🟢 Solicitado'
    }
  },

  // Informações do sistema
  { match: cmd => cmd.includes('systeminfo'),
    result: (_, out) => {
      const get = (patterns) => {
        for (const p of patterns) {
          const match = out.match(p)
          if (match) return match[1]?.trim()
        }
        return null
      }
      
      const os = get([/OS Name.*?:\s*(.+)/i, /Nome do SO.*?:\s*(.+)/i])
      const version = get([/OS Version.*?:\s*(.+)/i, /VersÃ£o do SO.*?:\s*(.+)/i])
      const arch = get([/System Type.*?:\s*(.+)/i, /Tipo de Sistema.*?:\s*(.+)/i])
      const proc = get([/\[01\]:\s*(.+)/i, /Processor.*?:\s*(.+)/i, /Processador.*?:\s*(.+)/i])
      const ram = get([/Total Physical Memory.*?:\s*(.+)/i, /MemÃ³ria FÃ­sica Total.*?:\s*(.+)/i])
      const boot = get([/System Boot Time.*?:\s*(.+)/i, /Hora de InicializaÃ§Ã£o.*?:\s*(.+)/i])
      const domain = get([/Domain.*?:\s*(.+)/i, /DomÃ­nio.*?:\s*(.+)/i])
      const hostname = get([/Host Name.*?:\s*(.+)/i, /Nome do Host.*?:\s*(.+)/i])
      
      const lines = []
      if (hostname) lines.push(`🖥️ Host: <b>${hostname}</b>`)
      if (os) lines.push(`💻 SO: <b>${os.replace('Microsoft ', '').replace('Windows ', 'Win ')}</b>`)
      if (version) lines.push(`📦 Versão: <b>${version}</b>`)
      if (arch) lines.push(`⚙️ Arquitetura: <b>${arch.includes('x64') ? '64-bit' : arch}</b>`)
      if (proc) lines.push(`🔧 CPU: <b>${proc.replace(/\s+@.*/, '')}</b>`)
      if (ram) lines.push(`🧠 RAM Total: <b>${ram}</b>`)
      if (boot) lines.push(`🕒 Último boot: <b>${boot}</b>`)
      if (domain) lines.push(`🌐 Domínio: <b>${domain}</b>`)
      
      return lines.length ? lines.join('<br>') : '🟢 Informações do sistema obtidas'
    }
  },

  // Info da BIOS
  { match: cmd => cmd.includes('bios') || cmd.includes('Win32_BIOS'),
    result: (_, out) => {
      // Formato PowerShell: "Manufacturer : Dell Inc."
      const mfr = (out.match(/Manufacturer\s*:\s*(.+)/i) || [])[1]?.trim()
      const serial = (out.match(/SerialNumber\s*:\s*(.+)/i) || [])[1]?.trim()
      const version = (out.match(/SMBIOSBIOSVersion\s*:\s*(.+)/i) || out.match(/Version\s*:\s*(.+)/i) || [])[1]?.trim()
      
      if (!mfr && !serial && !version) return '⚪ Não foi possível obter informações da BIOS'
      
      return [
        mfr ? `🏭 Fabricante: <b>${mfr}</b>` : null,
        serial ? `🔑 Nº de Série: <b>${serial}</b>` : null,
        version ? `📦 Versão: <b>${version}</b>` : null
      ].filter(Boolean).join('<br>')
    }
  },

  // Usuários
  { match: cmd => cmd.includes('net user') && !cmd.includes('net user '),
    result: (_, out) => {
      const lines = out.trim().split(/\r?\n/).filter(l => {
        const t = l.trim()
        return t && 
               !/^-+$/.test(t) && 
               !/conclu.*do|completed|.*xito|success/i.test(t)
      })
      const users = lines.flatMap(l => l.match(/\S+/g) || [])
                         .filter(u => !isInternalWindowsUser(u))
      if (!users.length) return `${notificationInlineIcon('alert-triangle')} Nenhum usuário encontrado`
      return users.map(u => `${notificationInlineIcon('user')} <b>${u}</b>`).join('<br>')
    }
  },

  // Reiniciar sistema
  { match: cmd => cmd.includes('shutdown /r'),
    result: () => ({ type: 'warning', msg: '🟡 Reinicialização agendada para <b>30 segundos</b><br>💾 Salve todos os arquivos abertos' }) },

  // Cancelar reinício
  { match: cmd => cmd.includes('shutdown /a'),
    result: () => '<b>Status:</b> 🟢 Reinicialização cancelada' },

  // Group Policy
  { match: cmd => cmd.includes('gpupdate'),
    result: (_, out) => {
      if (/success|Ãªxito|concluÃ­do/i.test(out))
        return '<b>Status:</b> 🟢 Políticas atualizadas'
      return '<b>Status:</b> 🟢 Atualização concluída'
    }
  },

  // Chave do Windows
  { match: cmd => cmd.includes('OA3xOriginalProductKey') || cmd.includes('SoftwareLicensingService'),
    result: (_, out) => {
      const match = out.match(/[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}/i);
      if (match)
        return `<b>Chave do Produto:</b> ${match[0]}`
      if (/Licenca Digital|Volume/i.test(out))
        return '<b>Status:</b> 🟢 Licença Digital ou Ativação corporativa detectada (sem chave OEM física gravada na placa-mãe).'
      return '<b>Status:</b> ⚪ Nenhuma chave OEM física na BIOS (Licença Digital vinculada à Conta Microsoft).'
    }
  },

  // Scan Defender
  { match: cmd => cmd.includes('Start-MpScan'),
    result: () => '<b>Status:</b> 🟢 Verificação iniciada em segundo plano'
  },

  // Atualizar Defender
  { match: cmd => cmd.includes('Update-MpSignature'),
    result: () => '<b>Status:</b> 🟢 Definições atualizadas'
  },

  // Status Firewall
  { match: cmd => cmd.includes('advfirewall show'),
    result: (_, out) => {
      const profiles = ['Domain', 'Private', 'Public']
      return profiles.map(p => {
        const block = out.split('\n\n').find(b => b.includes(p))
        const state = block?.match(/State\s+(ON|OFF)/i)?.[1]?.toUpperCase()
        const emoji = state === 'ON' ? '🟢' : '🔴'
        return `<b>${p}:</b> ${emoji} ${state === 'ON' ? 'Ativo' : 'Inativo'}`
      }).join('<br>')
    }
  },

  // Programas instalados
  { match: cmd => cmd.includes('Uninstall'),
    result: (_, out) => {
      const lines = out.trim().split(/\r?\n/).filter(l => l.trim() && !/^DisplayName|^----|^\s*$/i.test(l))
      return `<b>Total de programas:</b> ${lines.length}`
    }
  },

  // Portas abertas
  { match: cmd => cmd.includes('netstat') && cmd.includes('LISTENING'),
    result: (_, out) => {
      const lines = out.trim().split(/\r?\n/).filter(l => l.includes('LISTENING'))
      return `<b>Portas em escuta:</b> ${lines.length}`
    }
  },

  // Conexões ativas
  { match: cmd => cmd.includes('netstat -ano') && !cmd.includes('LISTENING'),
    result: (_, out) => {
      const lines = out
        .trim()
        .split(/\r?\n/)
        .filter(line => {
          const trimmed = line.trim()
          return /^TCP\s+/i.test(trimmed) || /^UDP\s+/i.test(trimmed)
        })

      return `<b>Conexões ativas:</b> ${lines.length}`
    }
  },

  // Limpar temporários
  { match: cmd => cmd.includes('%TEMP%') && cmd.includes('del'),
    result: () => '<b>Status:</b> 🟢 Arquivos temporários removidos'
  },

  // Programas de inicialização
  { match: cmd => cmd.includes('Win32_StartupCommand'),
    result: (_, out) => {
      const lines = out.trim().split(/\r?\n/).filter(l => l.trim() && !/^Name|^----|^\s*$/i.test(l))
      if (!lines.length) return '<b>Status:</b> ⚪ Nenhum programa de inicialização'
      return lines.slice(0, 8).map(l => {
        const name = l.trim().split(/\s{2,}/)[0] || l.trim()
        return `🔹 <b>${name}</b>`
      }).join('<br>')
    }
  },

  // DNS Google/Cloudflare
  { match: cmd => cmd.includes('Set-DnsClientServerAddress') || cmd.includes('set dns'),
    result: (cmd, out) => {
      if (out && out.includes('Nenhum adaptador'))
        return { type: 'warning', msg: `🟡 ${out.trim()}` }
      if (cmd.includes('8.8.8.8'))
        return '<b>Status:</b> 🟢 DNS configurado para Google (8.8.8.8 e 8.8.4.4)'
      if (cmd.includes('1.1.1.1'))
        return '<b>Status:</b> 🟢 DNS configurado para Cloudflare (1.1.1.1 e 1.0.0.1)'
      return '<b>Status:</b> 🟢 DNS de rede configurado com sucesso'
    }
  },

  // Limpar WinSxS
  { match: cmd => cmd.includes('StartComponentCleanup'),
    result: (_, out) => {
      if (/The operation completed successfully|A operaÃ§Ã£o foi concluÃ­da com Ãªxito/i.test(out))
        return { type: 'success', msg: '<b>Status:</b> 🟢 Limpeza de componentes concluída' }
      if (/Error|Erro/i.test(out))
        return { type: 'error', msg: '🔴 Erro na limpeza de componentes' }
      return { type: 'success', msg: '<b>Status:</b> 🟢 Operação de limpeza processada' }
    }
  },

  // TRIM SSD
  { match: cmd => cmd.includes('Optimize-Volume') && cmd.includes('ReTrim'),
    result: (_, out) => {
      if (/The operation completed successfully|A operaÃ§Ã£o foi concluÃ­da com Ãªxito|conclu[Ã­i]d[ao]|completed/i.test(out))
        return { type: 'success', msg: '<b>Status:</b> 🟢 Comando TRIM executado no SSD' }
      if (/Error|Erro/i.test(out))
        return { type: 'error', msg: '🔴 Erro ao executar TRIM no SSD' }
      return { type: 'success', msg: '<b>Status:</b> 🟢 Operação TRIM concluída' }
    }
  },

  // Ponto de restauração
  { match: cmd => cmd.includes('Checkpoint-Computer'),
    result: (_, out) => {
      if (/successfully|sucesso|Ãªxito/i.test(out))
        return '<b>Status:</b> 🟢 Ponto de restauração criado'
      return '<b>Status:</b> 🟡 Verifique se a proteção do sistema está ativada'
    }
  },

  // Winget - Instalação de programas
  { match: cmd => cmd.includes('winget install'),
    result: (_, out) => {
      if (out.includes('Successfully installed') || out.includes('instalado com Ãªxito'))
        return '<b>Status:</b> 🟢 Programa instalado com sucesso'
      if (out.includes('already installed') || out.includes('jÃ¡ estÃ¡ instalado'))
        return '<b>Status:</b> 🟡 Programa já está instalado'
      if (out.includes('No package found') || out.includes('Nenhum pacote encontrado'))
        return { type: 'error', msg: '🔴 Programa não encontrado no repositório' }
      return '<b>Status:</b> 🟢 Instalação concluída'
    }
  },
]

function parseOutput(cmd, output) {
  for (const p of PARSERS) {
    if (p.match(cmd)) {
      const result = p.result(cmd, output)
      // Se retornar objeto com type, retorna ele; senão, retorna string com type 'success'
      return typeof result === 'object' ? result : { type: 'success', msg: result }
    }
  }
  return { type: 'success', msg: '🟢 Operação concluída' }
}

// â”€â”€ Etapas de progresso â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const STEPS = [
  { match: cmd => cmd.includes('del /Q') && cmd.includes('PRINTERS'),
    steps: ['Parando o spooler...', 'Limpando a fila de impressão...', 'Reiniciando o spooler...'] },
  { match: cmd => cmd.includes('stop spooler') && !cmd.includes('del'),
    steps: ['Parando o spooler...', 'Reiniciando o serviço...'] },
  { match: cmd => cmd.includes('SoftwareDistribution'),
    steps: ['Parando serviços de atualização...', 'Limpando cache do Windows Update...', 'Reiniciando serviços...'] },
  { match: cmd => cmd.includes('stop wuauserv') && !cmd.includes('SoftwareDistribution'),
    steps: ['Parando serviços...', 'Reiniciando wuauserv e bits...'] },
  { match: cmd => cmd.includes('sfc /scannow'),
    steps: ['Verificando arquivos do sistema...', 'Isso pode levar alguns minutos...'] },
  { match: cmd => cmd.includes('DISM'),
    steps: ['Verificando imagem do Windows...', 'Restaurando componentes...', 'Isso pode demorar vários minutos...'] },
  { match: cmd => cmd.includes('chkdsk'),
    steps: ['Iniciando verificação de disco...', 'Analisando arquivos e índices...', 'Aguardando agendamento se necessário...'] },
  { match: cmd => cmd.includes('defrag'),
    steps: ['Analisando disco C:...', 'Desfragmentando...', 'Isso pode levar vários minutos...'] },
  { match: cmd => cmd.includes('ipconfig /release'),
    steps: ['Liberando endereço IP atual...', 'Obtendo novo endereço IP...'] },
  { match: cmd => cmd.includes('winsock reset'),
    steps: ['Resetando Winsock...', 'Resetando TCP/IP...'] },
  { match: cmd => cmd.includes('cmdkey'),
    steps: ['Listando credenciais armazenadas...', 'Removendo credenciais antigas...'] },
  { match: cmd => cmd.includes('powercfg /energy'),
    steps: ['Analisando consumo de energia...', 'Isso leva cerca de 60 segundos...'] },
  { match: cmd => cmd.includes('gpupdate'),
    steps: ['Aplicando políticas de computador...', 'Aplicando políticas de usuário...'] },
  { match: cmd => cmd.includes('w32tm') && cmd.includes('resync'),
    steps: ['Conectando ao servidor NTP...', 'Sincronizando data e hora...'] },
  { match: cmd => cmd.includes('Start-MpScan'),
    steps: ['Iniciando Windows Defender...', 'Verificando arquivos...'] },
  { match: cmd => cmd.includes('Update-MpSignature'),
    steps: ['Conectando aos servidores Microsoft...', 'Baixando definições...'] },
  { match: cmd => cmd.includes('%TEMP%') && cmd.includes('del'),
    steps: ['Limpando arquivos temporários...', 'Removendo cache do Windows...', 'Limpando prefetch...'] },
  { match: cmd => cmd.includes('StartComponentCleanup'),
    steps: ['Analisando componentes...', 'Removendo arquivos antigos...', 'Isso pode levar vários minutos...'] },
  { match: cmd => cmd.includes('Checkpoint-Computer'),
    steps: ['Criando ponto de restauração...', 'Salvando estado do sistema...'] },
  { match: cmd => cmd.includes('Optimize-Volume'),
    steps: ['Otimizando SSD...', 'Executando TRIM...'] },
  { match: cmd => cmd.includes('winget install'),
    steps: ['Iniciando Winget...', 'Baixando pacote...', 'Instalando aplicativo...', 'Aguarde a conclusão...'] },
]

function getSteps(cmd) {
  if (!cmd || typeof cmd !== 'string') return ['Executando...']
  for (const s of STEPS) {
    if (s.match(cmd)) return s.steps
  }
  return ['Executando...']
}

// â”€â”€ Toast â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function stopToastTimer(el) {
  const st = el && el._ttToastTimer;
  if (!st) return;
  if (st.timeoutId) {
    clearTimeout(st.timeoutId);
    st.timeoutId = null;
  }
}

function pauseToastTimer(el) {
  const st = el && el._ttToastTimer;
  if (!st || st.isPaused || st.durationMs <= 0) return;
  stopToastTimer(el);
  const elapsed = st.startedAt ? (Date.now() - st.startedAt) : 0;
  st.remainingMs = Math.max(600, st.remainingMs - elapsed);
  st.isPaused = true;
  el.classList.add('is-paused');
}

function resumeToastTimer(el) {
  const st = el && el._ttToastTimer;
  if (!st || st.durationMs <= 0 || st.isHovered || st.isFocused) return;
  if (!el.isConnected || el.classList.contains('hide')) return;
  st.isPaused = false;
  el.classList.remove('is-paused');
  st.startedAt = Date.now();
  stopToastTimer(el);
  st.timeoutId = setTimeout(() => dismiss(el), st.remainingMs);
}

function bindToastInteractionPause(el) {
  if (!el || el._ttPauseBound) return;
  el._ttPauseBound = true;
  el.addEventListener('mouseenter', () => {
    const st = el._ttToastTimer;
    if (!st) return;
    st.isHovered = true;
    pauseToastTimer(el);
  });
  el.addEventListener('mouseleave', () => {
    const st = el._ttToastTimer;
    if (!st) return;
    st.isHovered = false;
    resumeToastTimer(el);
  });
  el.addEventListener('focusin', () => {
    const st = el._ttToastTimer;
    if (!st) return;
    st.isFocused = true;
    pauseToastTimer(el);
  });
  el.addEventListener('focusout', (e) => {
    const st = el._ttToastTimer;
    if (!st) return;
    if (e.relatedTarget && el.contains(e.relatedTarget)) return;
    st.isFocused = false;
    resumeToastTimer(el);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      dismiss(el);
    }
  });
}

function scheduleToastAutoClose(el, durationMs) {
  stopToastTimer(el);
  const prev = el._ttToastTimer;
  el._ttToastTimer = {
    durationMs: durationMs > 0 ? durationMs : 0,
    remainingMs: durationMs > 0 ? durationMs : 0,
    startedAt: Date.now(),
    timeoutId: null,
    isPaused: false,
    isHovered: Boolean(prev && prev.isHovered),
    isFocused: Boolean(prev && prev.isFocused)
  };
  bindToastInteractionPause(el);
  const st = el._ttToastTimer;
  if (st.durationMs <= 0) {
    el.classList.remove('is-paused');
    return;
  }
  if (st.isHovered || st.isFocused) {
    st.isPaused = true;
    el.classList.add('is-paused');
    return;
  }
  el.classList.remove('is-paused');
  st.timeoutId = setTimeout(() => dismiss(el), st.remainingMs);
}

function enforceToastStackCap(maxVisible = 4) {
  if (!container) return;
  const active = Array.from(container.querySelectorAll('.toast:not(.hide)'));
  let excess = active.length - (maxVisible - 1);
  if (excess <= 0) return;
  for (const item of active) {
    if (excess <= 0) break;
    if (item.classList.contains('loading')) continue;
    dismiss(item);
    excess -= 1;
  }
}

function toast(type, title, msg, options = {}) {
  const validTypes = ['success', 'error', 'warning', 'info', 'loading'];
  const safeType = validTypes.includes(type) ? type : 'info';
  const opts = (options && typeof options === 'object') ? options : {};

  if (opts.id) {
    const existing = container.querySelector(`[data-toast-id="${CSS.escape(String(opts.id))}"]`);
    if (existing) {
      stopToastTimer(existing);
      existing.remove();
    }
  }

  enforceToastStackCap(4);

  const el = document.createElement('div')
  el.className = `toast ${safeType}`
  if (opts.id) el.setAttribute('data-toast-id', String(opts.id));

  const hasClickHandler = typeof opts.onClick === 'function';
  const hasActionBtn = Boolean(opts.actionLabel && typeof opts.onAction === 'function') || Boolean(opts.actionLabel && hasClickHandler);
  if (hasClickHandler) {
    el.classList.add('toast-clickable');
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
  } else {
    el.setAttribute('role', (safeType === 'error' || safeType === 'warning') ? 'alert' : 'status');
  }

  const durationMs = safeType === 'loading'
    ? 0
    : (typeof opts.duration === 'number' && opts.duration >= 0 ? opts.duration : AUTO_CLOSE);

  const iconContent = safeType === 'loading'
    ? '<span class="spinner"></span>'
    : (SVG[safeType] || SVG.info || SVG.success || '');

  const actionHtml = hasActionBtn
    ? `<div class="toast-action-row"><button type="button" class="toast-action-btn">${escapeHtml(opts.actionLabel)}</button></div>`
    : '';

  el.innerHTML = `
    <div class="toast-icon">${iconContent}</div>
    <div class="toast-body">
      <div class="toast-title">${escapeHtml(title || '')}</div>
      <div class="toast-msg">${formatNotificationMessage(msg)}</div>
      ${actionHtml}
    </div>
    ${safeType === 'loading'
      ? `<button type="button" class="toast-cancel-btn cancel-btn-premium" title="Cancelar comando">Cancelar</button>`
      : `<button type="button" class="toast-close" title="Fechar" aria-label="Fechar notificação"><i data-lucide="x" style="width:14px;height:14px"></i></button>`}
    ${durationMs > 0 ? `<div class="toast-bar" style="animation-duration:${durationMs}ms"></div>` : ''}
  `

  const closeBtn = el.querySelector('.toast-cancel-btn, .toast-close')
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (el.classList.contains('loading')) {
      window.api.cancelCommand();
      isCommandRunning = false;
      updateGlobalCancelButtonState();
    }
    dismiss(el);
  })

  if (hasActionBtn) {
    const actBtn = el.querySelector('.toast-action-btn');
    actBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const fn = typeof opts.onAction === 'function' ? opts.onAction : opts.onClick;
      if (typeof fn === 'function') fn(el);
    });
  }

  if (hasClickHandler) {
    el.addEventListener('click', (e) => {
      if (e.target.closest('.toast-close, .toast-cancel-btn, .toast-action-btn')) return;
      opts.onClick(el);
    });
    el.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('.toast-close, .toast-cancel-btn, .toast-action-btn')) {
        e.preventDefault();
        opts.onClick(el);
      }
    });
  }

  container.appendChild(el)
  createLucideIcons(el)
  scheduleToastAutoClose(el, durationMs)
  return el
}

window.toast = function (arg1, arg2, arg3, arg4) {
  const validTypes = ['success', 'error', 'warning', 'info', 'loading'];
  const defaultTitles = {
    success: 'Operação Concluída',
    error: 'Erro na Operação',
    warning: 'Atenção',
    info: 'Informação',
    loading: 'Processando'
  };

  let resolvedType = 'info';
  let resolvedTitle = 'ThunderTools';
  let resolvedMsg = '';

  // 3 argumentos passados
  if (arg3 !== undefined) {
    if (validTypes.includes(arg1)) {
      // toast('success', 'Título', 'Mensagem')
      resolvedType = arg1;
      resolvedTitle = arg2 || defaultTitles[resolvedType];
      resolvedMsg = arg3;
    } else if (validTypes.includes(arg3)) {
      // toast('Título', 'Mensagem', 'success')
      resolvedType = arg3;
      resolvedTitle = arg1;
      resolvedMsg = arg2;
    } else if (validTypes.includes(arg2)) {
      // toast('Título', 'success', 'Mensagem')
      resolvedType = arg2;
      resolvedTitle = arg1;
      resolvedMsg = arg3;
    } else {
      resolvedType = 'info';
      resolvedTitle = arg1;
      resolvedMsg = `${arg2} ${arg3}`;
    }
  }
  // 2 argumentos passados
  else if (arg2 !== undefined) {
    if (validTypes.includes(arg1)) {
      // toast('success', 'Mensagem')
      resolvedType = arg1;
      resolvedTitle = defaultTitles[resolvedType];
      resolvedMsg = arg2;
    } else if (validTypes.includes(arg2)) {
      // toast('Mensagem', 'success')
      resolvedType = arg2;
      resolvedTitle = defaultTitles[resolvedType];
      resolvedMsg = arg1;
    } else {
      // toast('Título', 'Mensagem')
      resolvedType = 'info';
      resolvedTitle = arg1;
      resolvedMsg = arg2;
    }
  }
  // 1 argumento passado
  else if (arg1 !== undefined) {
    if (validTypes.includes(arg1)) {
      resolvedType = arg1;
      resolvedTitle = defaultTitles[resolvedType];
      resolvedMsg = '';
    } else {
      resolvedType = 'info';
      resolvedTitle = defaultTitles.info;
      resolvedMsg = arg1;
    }
  }

  const passedOpts = (arg4 && typeof arg4 === 'object') ? arg4 : undefined;
  return toast(resolvedType, resolvedTitle, resolvedMsg, passedOpts);
};

function dismiss(el) {
  if (!el || el.classList.contains('hide')) return;
  stopToastTimer(el);
  el.classList.add('hide')
  setTimeout(() => el.remove(), 240)
}

function updateToast(el, type, title, html) {
  if (!el || !el.parentNode) return;

  const validTypes = ['success', 'error', 'warning', 'info', 'loading'];
  const safeType = validTypes.includes(type) ? type : 'info';
  const isClickable = el.classList.contains('toast-clickable');
  el.className = `toast ${safeType}${isClickable ? ' toast-clickable' : ''}`;
  if (!isClickable) {
    el.setAttribute('role', (safeType === 'error' || safeType === 'warning') ? 'alert' : 'status');
  }

  // Se parou de carregar, remove o botão "Cancelar" e coloca o "X" para fechar
  const cancelBtn = el.querySelector('.toast-cancel-btn')
  if (cancelBtn && safeType !== 'loading') {
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'toast-close'
    closeBtn.title = 'Fechar'
    closeBtn.setAttribute('aria-label', 'Fechar notificação')
    closeBtn.innerHTML = '<i data-lucide="x" style="width:14px;height:14px"></i>'
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismiss(el);
    })
    cancelBtn.replaceWith(closeBtn)
  } else {
    const closeBtn = el.querySelector('.toast-close');
    if (closeBtn) closeBtn.title = 'Fechar';
  }

  // Detecta se precisa expandir (mais de 4 linhas ou mais de 200 caracteres)
  const safeHtml = String(html || '');
  const lineCount = (safeHtml.match(/<br>/gi) || []).length + 1
  const charCount = safeHtml.replace(/<[^>]*>/g, '').length
  if (lineCount > 4 || charCount > 200) {
    el.classList.add('expanded')
  }

  el.querySelector('.toast-icon').innerHTML = safeType === 'loading'
    ? '<span class="spinner"></span>'
    : (SVG[safeType] || SVG.info || SVG.success || '');
  el.querySelector('.toast-title').textContent = title
  el.querySelector('.toast-msg').innerHTML = formatNotificationMessage(safeHtml)
  createLucideIcons(el)
  let bar = el.querySelector('.toast-bar')
  if (!bar && safeType !== 'loading') {
    bar = document.createElement('div');
    bar.className = 'toast-bar';
    el.appendChild(bar);
  }
  if (bar && safeType !== 'loading') {
    bar.style.animation = 'none'
    bar.offsetHeight
    bar.style.animation = `shrink ${AUTO_CLOSE}ms linear forwards`
  }
  scheduleToastAutoClose(el, safeType === 'loading' ? 0 : AUTO_CLOSE)
}

// â”€â”€ Tabs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// â”€â”€ Tabs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function isLongServiceCommand(cmd) {
  if (!cmd || typeof cmd !== 'string') return false
  return LONG_SERVICE_MATCHERS.some(match => match(cmd))
}

function createServiceProgressWindow(title, initialMessage, cmd = '') {
  // Remove janelas de progresso já finalizadas para nunca empilhar duas caixas na tela
  document.querySelectorAll('.service-progress-window:not(.running)').forEach((stale) => stale.remove())

  const el = document.createElement('div')
  el.className = 'service-progress-window expanded running'
  el.dataset.cmd = String(cmd || '').trim().toLowerCase()
  el.innerHTML = `
    <div class="service-progress-main">
      <div class="service-progress-icon"><span class="spinner"></span></div>
      <div class="service-progress-body">
        <div class="service-progress-head">
          <div>
            <div class="service-progress-title">${escapeHtml(title)}</div>
          </div>
          <div class="service-progress-percent">0%</div>
        </div>
        <div class="service-progress-track" aria-hidden="true">
          <div class="service-progress-fill"></div>
        </div>
        <div class="service-progress-log">${escapeHtml(initialMessage || 'Aguardando retorno do Windows...')}</div>
        <label class="service-progress-sound">
          <input type="checkbox">
          <span>Avisar com som ao terminar</span>
        </label>
        <div class="service-progress-footer">
          <button type="button" class="service-progress-close service-progress-cancel-btn cancel-btn-premium" title="Cancelar comando">Cancelar</button>
        </div>
      </div>
      <div class="service-progress-actions">
        <button type="button" class="service-progress-toggle" title="Ocultar" aria-label="Ocultar janela de progresso"><i data-lucide="minimize-2"></i></button>
      </div>
    </div>
  `
  document.body.appendChild(el)

  // Oculta temporariamente qualquer dock flutuante de reparo preventivo para evitar janelas duplicadas
  const existingRepairDock = document.getElementById('repair-floating-dock')
  if (existingRepairDock) {
    existingRepairDock.style.display = 'none'
    existingRepairDock.dataset.hiddenByServiceWindow = 'true'
  }

  const restoreExistingRepairDock = () => {
    const remainingWindows = Array.from(document.querySelectorAll('.service-progress-window')).filter((w) => w !== el)
    if (remainingWindows.length > 0) return
    const dock = document.getElementById('repair-floating-dock')
    if (dock && dock.dataset.hiddenByServiceWindow === 'true') {
      delete dock.dataset.hiddenByServiceWindow
      dock.style.display = ''
    }
  }

  const fill = el.querySelector('.service-progress-fill')
  const percent = el.querySelector('.service-progress-percent')
  const log = el.querySelector('.service-progress-log')
  const icon = el.querySelector('.service-progress-icon')
  const toggle = el.querySelector('.service-progress-toggle')
  const close = el.querySelector('.service-progress-close')
  const sound = el.querySelector('.service-progress-sound input')
  let currentPercent = 0
  let finished = false
  let cancelling = false
  let dismissTimer = null

  const setPercent = value => {
    if (!Number.isFinite(value)) return
    currentPercent = Math.max(currentPercent, Math.max(0, Math.min(100, Math.round(value))))
    fill.style.transform = `scaleX(${(currentPercent / 100).toFixed(3)})`
    percent.textContent = `${currentPercent}%`
  }

  const setMessage = message => {
    const clean = String(message || '').trim()
    if (!clean) return
    log.textContent = clean
  }

  const playDoneSound = (success) => {
    if (!sound.checked) return
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext
      const audio = new AudioContext()
      const oscillator = audio.createOscillator()
      const gain = audio.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.value = success ? 880 : 220
      gain.gain.setValueAtTime(0.001, audio.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.18, audio.currentTime + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.35)
      oscillator.connect(gain)
      gain.connect(audio.destination)
      oscillator.start()
      oscillator.stop(audio.currentTime + 0.38)
    } catch {
      // Audio feedback is optional.
    }
  }

  toggle.addEventListener('click', () => {
    const minimized = el.classList.toggle('minimized')
    el.classList.toggle('expanded', !minimized)
    toggle.title = minimized ? 'Expandir' : 'Ocultar'
    toggle.innerHTML = `<i data-lucide="${minimized ? 'maximize-2' : 'minimize-2'}"></i>`
    createLucideIcons()
  })

  close.addEventListener('click', () => {
    if (!finished) { // Se o comando ainda estiver rodando e o usuário clicar em fechar, cancelar.
      cancelling = true
      close.disabled = true;
      close.textContent = 'Cancelando...';
      fill.classList.add('is-cancelling');
      window.api.cancelCommand(); // Envia o sinal de cancelamento para o processo principal
      isCommandRunning = false;
      updateGlobalCancelButtonState();
      return
    }
    el.classList.add('hide')
    setTimeout(() => {
      restoreExistingRepairDock()
      el.remove()
    }, 220)
  })

  createLucideIcons(el)

  let isProgressHovered = false
  const scheduleProgressDismiss = () => {
    clearTimeout(dismissTimer)
    if (!finished || isProgressHovered) return
    dismissTimer = setTimeout(() => {
      el.classList.add('hide')
      setTimeout(() => {
        restoreExistingRepairDock()
        el.remove()
      }, 220)
    }, AUTO_CLOSE + 4000)
  }

  el.addEventListener('mouseenter', () => {
    isProgressHovered = true
    clearTimeout(dismissTimer)
  })
  el.addEventListener('mouseleave', () => {
    isProgressHovered = false
    if (finished) scheduleProgressDismiss()
  })

  return {
    element: el,
    update({ percent: progressPercent, message }) {
      if (cancelling) return
      setPercent(progressPercent)
      setMessage(message)
    },
    finish(success, message) {
      finished = true
      cancelling = false
      clearTimeout(dismissTimer)
      el.classList.remove('running')
      el.classList.toggle('success', success)
      el.classList.toggle('error', !success)
      icon.innerHTML = success ? SVG.success : SVG.error
      setPercent(success ? 100 : currentPercent)
      fill.classList.remove('is-cancelling');
      fill.style.background = '';
      close.disabled = false;
      close.classList.remove('cancel-btn-premium');
      close.classList.add(success ? 'is-done-ok' : 'is-done-err');
      close.textContent = 'Fechar';
      close.title = 'Fechar';
      setMessage(message || (success ? 'Operação concluída com sucesso.' : 'A operação não foi concluída.'))
      playDoneSound(success)
      createLucideIcons(el)
      scheduleProgressDismiss()
    }
  }
}

function activateAppTab(tabKey, options = {}) {
  const btn = document.querySelector(`.tab-btn[data-tab="${tabKey}"]`);
  if (!btn) return;

  if (document.body) {
    document.body.dataset.activeTab = tabKey;
  }

  document.querySelectorAll('.tab-btn').forEach(b => {
    const active = b === btn;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
    b.setAttribute('tabindex', active ? '0' : '-1');
  });
  const tabId = `tab-${tabKey}`;
  const targetTab = document.getElementById(tabId);
  const wasActive = Boolean(targetTab && targetTab.classList.contains('active'));
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));

  if (targetTab) {
    if (!wasActive) {
      void targetTab.offsetWidth;
    }
    targetTab.classList.add('active');
    hydrateTabIcons(targetTab);
  }

  if (tabKey === 'historico') renderHistory();
  if (tabKey === 'favoritos') renderFavorites();
  if (tabKey === 'programas') initProgramsBatchController({ toast, addToHistory });
  if (tabKey === 'ia-diagnostico') ensureAiDiagnosticsTabInitialized();
  if (tabKey === 'impressao' && options.openMaintenanceModal) {
    openPrinterMaintenanceWindow(Boolean(options.focusPrinter));
  }
}

const sidebarTabButtons = Array.from(document.querySelectorAll('.tab-btn'));
sidebarTabButtons.forEach((btn, idx) => {
  btn.addEventListener('click', () => {
    activateAppTab(btn.dataset.tab);
  });
  btn.addEventListener('keydown', (ev) => {
    let nextIdx = -1;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') nextIdx = (idx + 1) % sidebarTabButtons.length;
    else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') nextIdx = (idx - 1 + sidebarTabButtons.length) % sidebarTabButtons.length;
    else if (ev.key === 'Home') nextIdx = 0;
    else if (ev.key === 'End') nextIdx = sidebarTabButtons.length - 1;
    if (nextIdx >= 0) {
      ev.preventDefault();
      const targetBtn = sidebarTabButtons[nextIdx];
      targetBtn.focus();
      activateAppTab(targetBtn.dataset.tab);
    }
  });
});

if (window.api && window.api.printerMaintenance && typeof window.api.printerMaintenance.onNavigateTab === 'function') {
  window.api.printerMaintenance.onNavigateTab((tabName) => {
    if (tabName) {
      activateAppTab(tabName, {
        openMaintenanceModal: tabName === 'impressao',
        focusPrinter: tabName === 'impressao'
      });
    }
  });
}

// â”€â”€ BotÃµes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// â”€â”€ BotÃµes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// â”€â”€ BotÃµes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function transitionModalToExecution(overlay, title, initialStatus) {
  const modal = overlay.querySelector('.modal');
  modal.classList.add('details-modal');
  modal.style.width = 'min(580px, 94vw)';
  modal.style.maxWidth = '580px';
  modal.innerHTML = `
    <div class="details-modal-header" style="margin-bottom: 14px;">
      <div class="details-header-lead">
        <div class="details-header-icon-box" id="exec-icon-box">
          <i data-lucide="loader-2" class="spinner" style="width:20px;height:20px"></i>
        </div>
        <div class="details-header-text">
          <div class="details-modal-title">
            <span>${escapeHtml(title)}</span>
            <span class="details-count-pill" id="exec-status-pill">Executando...</span>
          </div>
          <div class="details-modal-desc" id="modal-status">${escapeHtml(initialStatus)}</div>
        </div>
      </div>
    </div>

    <div id="modal-log-area" class="tt-dlg-box" style="padding: 14px 16px; font-family: 'Consolas', 'Cascadia Code', monospace; font-size: 12px; max-height: 220px; overflow-y: auto; margin: 6px 0 16px; white-space: pre-wrap; display: none; line-height: 1.6;"></div>

    <div class="details-modal-footer" style="padding-top: 12px; border-top: 1px solid rgba(255, 255, 255, 0.06); display: flex; align-items: center; justify-content: flex-end;">
      <button class="modal-btn primary" id="modal-close-btn" disabled style="padding: 8px 22px; font-size: 12.5px;">Aguarde...</button>
    </div>
  `;
  createLucideIcons();

  const statusEl = modal.querySelector('#modal-status');
  const statusPill = modal.querySelector('#exec-status-pill');
  const iconBox = modal.querySelector('#exec-icon-box');
  const logEl = modal.querySelector('#modal-log-area');
  const closeBtn = modal.querySelector('#modal-close-btn');

  return {
    setStatus: (msg, success) => {
      statusEl.textContent = String(msg || '');
      statusEl.classList.remove('is-ok', 'is-err');
      statusEl.classList.add('tt-exec-status', success ? 'is-ok' : 'is-err');
      if (statusPill) {
        statusPill.textContent = success ? 'Concluído' : 'Falha';
        statusPill.style.color = success ? 'var(--dlg-ok-fg)' : 'var(--dlg-danger-fg)';
        statusPill.style.background = success ? 'rgba(16, 185, 129, 0.15)' : 'var(--dlg-danger-bg)';
        statusPill.style.borderColor = success ? 'rgba(16, 185, 129, 0.35)' : 'var(--dlg-danger-border)';
      }
      if (iconBox) {
        iconBox.innerHTML = `<i data-lucide="${success ? 'check-circle-2' : 'alert-triangle'}" style="width:22px;height:22px;color:${success ? '#34d399' : '#f87171'}"></i>`;
        iconBox.style.borderColor = success ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)';
      }
      closeBtn.disabled = false;
      closeBtn.textContent = 'Fechar';
      closeBtn.onclick = () => overlay.remove();
      createLucideIcons();
    },
    setLog: (log) => {
      if (log && log.trim()) {
        logEl.textContent = log;
        logEl.style.display = 'block';
      }
    }
  };
}

function showInputModal(title, description, placeholder, callback, inputType = 'text', oldOverlay = null) {
  if (oldOverlay) oldOverlay.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  // Ícone contextual refinado
  const tLower = (title || '').toLowerCase();
  let iconName = 'edit-3';
  if (tLower.includes('admin') || tLower.includes('usuário') || tLower.includes('usuario')) iconName = 'user-cog';
  else if (tLower.includes('pc') || tLower.includes('computador')) iconName = 'monitor';
  else if (tLower.includes('iniciar') || tLower.includes('programa')) iconName = 'rocket';
  else if (tLower.includes('rede') || tLower.includes('ip') || tLower.includes('endereço')) iconName = 'network';
  else if (tLower.includes('senha')) iconName = 'key-round';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(520px, 94vw); max-width: 520px;">
      <button class="modal-close-icon-btn" id="input-modal-x-close" title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box">
            <i data-lucide="${iconName}" style="width:20px;height:20px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>${escapeHtml(title)}</span>
              <span class="details-count-pill">Entrada</span>
            </div>
            <div class="details-modal-desc">${escapeHtml(description)}</div>
          </div>
        </div>
      </div>

      <div style="margin: 6px 0 16px;">
        <input type="${inputType}" class="modal-input modal-input-field" placeholder="${escapeHtml(placeholder)}" autocomplete="off" style="margin-bottom: 0;">
      </div>

      <div class="details-modal-footer" style="margin-top: 4px; padding-top: 14px; display: flex; align-items: center; justify-content: flex-end; gap: 10px;">
        <button class="modal-btn secondary btn-cancel" style="padding: 8px 18px; font-size: 12.5px;">Cancelar</button>
        <button class="modal-btn primary btn-confirm" style="padding: 8px 22px; font-size: 12.5px;">Confirmar</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  
  const input = overlay.querySelector('.modal-input-field');
  const confirmBtn = overlay.querySelector('.btn-confirm');
  const cancelBtn = overlay.querySelector('.btn-cancel');
  const xClose = overlay.querySelector('#input-modal-x-close');
  
  input.focus();
  input.addEventListener('input', () => input.classList.remove('is-invalid'));
  
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKeyDown);
  
  confirmBtn.addEventListener('click', () => {
    const value = input.value.trim();
    if (value) {
      document.removeEventListener('keydown', onKeyDown);
      callback(value, overlay);
    } else {
      input.classList.add('is-invalid');
      input.focus();
    }
  });
  
  cancelBtn.addEventListener('click', close);
  if (xClose) xClose.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  
  input.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') confirmBtn.click();
  });
}

function encodePowerShellCommand(script) {
  let utf16le = '';
  for (let i = 0; i < script.length; i++) {
    const code = script.charCodeAt(i);
    utf16le += String.fromCharCode(code & 0xff, code >> 8);
  }
  return btoa(utf16le);
}

function showStartupPicker({ title, description, items, itemType, onSelect, onManual, manualLabel }) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal startup-picker-modal">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="${itemType === 'mode' ? 'rocket' : itemType === 'service' ? 'settings-2' : itemType === 'disk' ? 'hard-drive' : 'app-window'}"></i></div>
        <div><div class="startup-picker-title">${escapeHtml(title)}</div><div class="startup-picker-desc">${escapeHtml(description)}</div></div>
        <button type="button" class="startup-picker-close" aria-label="Fechar"><i data-lucide="x"></i></button>
      </div>
      ${items.length > 5 ? `<label class="startup-picker-search"><i data-lucide="search"></i><input type="search" placeholder="Pesquisar na lista..." aria-label="Pesquisar na lista"></label>` : ''}
      <div class="startup-picker-list">
        ${items.map((item, index) => `
          <button type="button" class="startup-picker-item" data-index="${index}" data-search="${escapeHtml(`${item.label} ${item.description || ''}`.toLowerCase())}">
            <span class="startup-picker-item-icon"><i data-lucide="${item.icon || (itemType === 'service' ? 'settings-2' : itemType === 'mode' ? 'rocket' : 'app-window')}"></i></span>
            <span class="startup-picker-item-copy"><span class="startup-picker-item-label">${escapeHtml(item.label)}</span>${item.description ? `<span class="startup-picker-item-desc">${escapeHtml(item.description)}</span>` : ''}</span>
            ${item.badge ? `<span class="startup-picker-badge">${escapeHtml(item.badge)}</span>` : ''}
            <i data-lucide="chevron-right" class="startup-picker-chevron"></i>
          </button>`).join('')}
        ${items.length ? '' : '<div class="startup-picker-empty">Nenhum item encontrado. Tente outra busca.</div>'}
      </div>
      <div class="startup-picker-footer">
        ${onManual ? `<button type="button" class="modal-btn secondary startup-picker-manual">${escapeHtml(manualLabel || 'Informar manualmente')}</button>` : ''}
        <button type="button" class="modal-btn secondary startup-picker-cancel">Cancelar</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  createLucideIcons(overlay);

  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKeyDown);

  overlay.querySelector('.startup-picker-close').onclick = close;
  overlay.querySelector('.startup-picker-cancel').onclick = close;
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
  overlay.querySelectorAll('.startup-picker-item').forEach(button => {
    button.onclick = async () => {
      document.removeEventListener('keydown', onKeyDown);
      await onSelect(items[Number(button.dataset.index)], overlay);
    };
  });
  if (onManual) overlay.querySelector('.startup-picker-manual').onclick = () => {
    document.removeEventListener('keydown', onKeyDown);
    onManual(overlay);
  };
  const search = overlay.querySelector('.startup-picker-search input');
  if (search) search.addEventListener('input', () => {
    const query = search.value.trim().toLowerCase();
    overlay.querySelectorAll('.startup-picker-item').forEach(button => {
      button.hidden = !button.dataset.search.includes(query);
    });
  });

  return overlay;
}

function showStartupConfiguration(title, icon) {
  const manualProgram = (prevOverlay) => showInputModal(
    'Nome na inicialização',
    'Como esse programa deve ser identificado ao iniciar com o Windows?',
    'Ex: WhatsApp, AnyDesk, Sistema da Loja',
    (entryName, overlay1) => {
      showInputModal(
        'Onde está o programa?',
        'Cole o caminho do arquivo .exe ou atalho .lnk:',
        'Ex: C:\\Program Files\\App\\app.exe',
        async (targetPath, overlay2) => {
          const modal = transitionModalToExecution(overlay2, title, 'Configurando inicialização...');
          const safeName = entryName.replace(/'/g, "''");
          const safePath = targetPath.trim().replace(/^"+|"+$/g, '').replace(/'/g, "''");
          const script = `$name = '${safeName}'; $target = '${safePath}'; if (-not (Test-Path -LiteralPath $target)) { Write-Error "Arquivo não encontrado: $target"; exit 1 }; $runPath = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; Set-ItemProperty -Path $runPath -Name $name -Value ('"' + $target + '"') -Force; Write-Output "Programa configurado para iniciar com o Windows: $name -> $target"`;
          const res = await window.api.runCommand(`powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodePowerShellCommand(script)}`);
          modal.setStatus(res.success ? 'Inicialização configurada!' : 'Não foi possível configurar.', res.success);
          modal.setLog(res.output || (res.success ? 'Configuração concluída.' : 'Verifique o caminho informado.'));
          addToHistory(`${title}: ${entryName}`, 'ADD_STARTUP_ENTRY', res.success, icon);
        },
        'text',
        overlay1
      );
    },
    'text',
    prevOverlay
  );

  const loadPrograms = async (modeOverlay) => {
    const modal = transitionModalToExecution(modeOverlay, title, 'Procurando programas instalados...');
    modal.setLog('Lendo atalhos do Menu Iniciar para facilitar sua escolha...');
    const script = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $roots = @("$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs", "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs"); $shell = New-Object -ComObject WScript.Shell; $items = foreach ($root in $roots) { if (Test-Path $root) { Get-ChildItem -Path $root -Filter *.lnk -Recurse -ErrorAction SilentlyContinue | ForEach-Object { try { $sc = $shell.CreateShortcut($_.FullName); $target = $sc.TargetPath; if ($target -and (Test-Path -LiteralPath $target) -and $target -notmatch 'unins|uninstall|setup|installer|readme|help') { [PSCustomObject]@{ name = $_.BaseName; path = $target; args = $sc.Arguments } } } catch {} } } }; $items | Sort-Object name -Unique | Select-Object -First 80 | ConvertTo-Json -Compress`;
    const res = await window.api.runCommand(`powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodePowerShellCommand(script)}`);
    modeOverlay.remove();

    let programs = [];
    try {
      const parsed = JSON.parse((res.output || '[]').trim() || '[]');
      programs = (Array.isArray(parsed) ? parsed : [parsed]).filter(item => item && item.name && item.path);
    } catch {}

    showStartupPicker({
      title: 'Qual programa deve abrir com o Windows?',
      description: 'Clique em um programa da lista ou informe outro arquivo manualmente.',
      itemType: 'program',
      manualLabel: 'Outro programa...',
      items: programs.map(program => ({
        label: program.name,
        description: program.path,
        badge: 'Programa',
        raw: program
      })),
      onManual: overlay => manualProgram(overlay),
      onSelect: async (selected, pickerOverlay) => {
        const execModal = transitionModalToExecution(pickerOverlay, title, `Ativando ${selected.label}...`);
        const safeName = String(selected.raw.name).replace(/'/g, "''");
        const safePath = String(selected.raw.path).replace(/'/g, "''");
        const safeArgs = String(selected.raw.args || '').replace(/'/g, "''");
        const addScript = `$name = '${safeName}'; $target = '${safePath}'; $args = '${safeArgs}'; $value = '"' + $target + '"' + ($(if ($args) { ' ' + $args } else { '' })); Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name $name -Value $value -Force; Write-Output "Programa configurado para iniciar com o Windows: $name"`;
        const addRes = await window.api.runCommand(`powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodePowerShellCommand(addScript)}`);
        execModal.setStatus(addRes.success ? 'Programa adicionado à inicialização!' : 'Erro ao configurar programa.', addRes.success);
        execModal.setLog(addRes.output || `${selected.label}\n${selected.description}`);
        addToHistory(`${title}: ${selected.label}`, 'ADD_STARTUP_ENTRY', addRes.success, icon);
      }
    });
  };

  const loadServices = async (modeOverlay) => {
    const modal = transitionModalToExecution(modeOverlay, title, 'Carregando serviços do Windows...');
    modal.setLog('Listando serviços que podem iniciar automaticamente...');
    const script = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_Service | Where-Object { $_.StartMode -ne 'Disabled' } | Sort-Object DisplayName | Select-Object -First 120 Name, DisplayName, State, StartMode | ConvertTo-Json -Compress`;
    const res = await window.api.runCommand(`powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodePowerShellCommand(script)}`);
    modeOverlay.remove();

    let services = [];
    try {
      const parsed = JSON.parse((res.output || '[]').trim() || '[]');
      services = (Array.isArray(parsed) ? parsed : [parsed]).filter(item => item && item.Name);
    } catch {}

    showStartupPicker({
      title: 'Qual serviço deve iniciar com o Windows?',
      description: 'Escolha o serviço para deixá-lo em início automático e iniciá-lo agora.',
      itemType: 'service',
      items: services.map(service => ({
        label: service.DisplayName || service.Name,
        description: `${service.Name} • Estado atual: ${service.State || 'Desconhecido'}`,
        badge: service.StartMode === 'Auto' ? 'Já automático' : 'Manual',
        raw: service
      })),
      onSelect: async (selected, pickerOverlay) => {
        const confirmed = await showConfirmActionModal({
          title: `Ativar Inicialização Automática de Serviço?`,
          desc: `O serviço "${selected.label}" (${selected.raw.Name}) será alterado para inicialização Automática e iniciado agora.`,
          warning: 'Altere apenas serviços que você conhece. Alguns serviços sob demanda do Windows não precisam iniciar automaticamente.',
          confirmLabel: 'Confirmar e Ativar',
          danger: false
        });
        if (!confirmed) return;

        const execModal = transitionModalToExecution(pickerOverlay, title, `Configurando ${selected.label}...`);
        const safeService = String(selected.raw.Name).replace(/'/g, "''");
        const serviceScript = `$svc = Get-Service -Name '${safeService}' -ErrorAction Stop; Set-Service -Name $svc.Name -StartupType Automatic -ErrorAction Stop; Start-Service -Name $svc.Name -ErrorAction SilentlyContinue; $updated = Get-Service -Name $svc.Name; Write-Output ("Serviço configurado: " + $updated.DisplayName + " (" + $updated.Name + ") - Status: " + $updated.Status)`;
        const serviceRes = await window.api.runCommand(`powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodePowerShellCommand(serviceScript)}`);
        execModal.setStatus(serviceRes.success ? 'Serviço configurado para iniciar com o Windows!' : 'Erro ao configurar serviço.', serviceRes.success);
        execModal.setLog(serviceRes.output || 'Permissão de Administrador pode ser necessária para alterar este serviço.');
        addToHistory(`${title}: ${selected.raw.Name}`, 'ADD_STARTUP_ENTRY', serviceRes.success, icon);
      }
    });
  };

  showStartupPicker({
    title: 'Iniciar com o Windows',
    description: 'Escolha de forma simples o que você quer ligar junto com o computador.',
    itemType: 'mode',
    items: [
      {
        label: 'Um programa',
        description: 'Escolher um aplicativo instalado para abrir quando você entrar no Windows.',
        badge: 'Mais usado',
        icon: 'app-window',
        value: 'program'
      },
      {
        label: 'Um serviço do Windows',
        description: 'Deixar um serviço em início automático e funcionando em segundo plano.',
        badge: 'Avançado',
        icon: 'settings-2',
        value: 'service'
      }
    ],
    onSelect: async (selected, overlay) => {
      if (selected.value === 'service') await loadServices(overlay);
      else await loadPrograms(overlay);
    }
  });
}

function showChoiceModal(title, description, options, callback, oldOverlay = null) {
  if (oldOverlay) oldOverlay.remove();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  const tLower = (title || '').toLowerCase();
  let iconName = 'help-circle';
  if (tLower.includes('desinstalar')) iconName = 'trash-2';
  else if (tLower.includes('senha')) iconName = 'key';
  else if (tLower.includes('privilégio') || tLower.includes('privilegio') || tLower.includes('usuário')) iconName = 'shield-alert';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(540px, 94vw); max-width: 540px;">
      <button class="modal-close-icon-btn" id="choice-modal-x-close" title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box">
            <i data-lucide="${iconName}" style="width:20px;height:20px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>${escapeHtml(title)}</span>
              <span class="details-count-pill">Seleção</span>
            </div>
            <div class="details-modal-desc">${escapeHtml(description)}</div>
          </div>
        </div>
      </div>

      <div class="choice-options-grid" style="display: flex; flex-direction: column; gap: 8px; margin: 8px 0 16px; max-height: 50vh; overflow-y: auto;">
        ${options.map((opt, idx) => `
          <button type="button" class="choice-btn ${opt.primary ? 'modal-btn primary' : 'modal-btn secondary'}" data-index="${idx}" style="padding: 11px 16px; border-radius: 9px; font-size: 13px; display: flex; align-items: center; justify-content: flex-start; gap: 10px; width: 100%; text-align: left;">
            <span>${escapeHtml(opt.label)}</span>
          </button>
        `).join('')}
      </div>

      <div class="details-modal-footer" style="padding-top: 12px; display: flex; align-items: center; justify-content: space-between;">
        <span class="tt-dlg-muted" style="font-size: 11.5px;">Selecione uma opção para continuar</span>
        <button class="modal-btn secondary" id="choice-cancel-btn" style="padding: 6px 16px; font-size: 12px;">Cancelar</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  const firstChoiceFocus = overlay.querySelector('.choice-btn.primary, .choice-btn, #choice-cancel-btn');
  if (firstChoiceFocus) firstChoiceFocus.focus();

  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKeyDown);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  const xClose = overlay.querySelector('#choice-modal-x-close');
  if (xClose) xClose.onclick = close;
  const cancelBtn = overlay.querySelector('#choice-cancel-btn');
  if (cancelBtn) cancelBtn.onclick = close;

  overlay.querySelectorAll('.choice-btn').forEach(btn => {
    btn.onclick = () => {
      document.removeEventListener('keydown', onKeyDown);
      const idx = btn.dataset.index;
      callback(options[idx].value, overlay);
    };
  });
}

function showDeleteUserModal(users, currentUser, callback) {
  const overlay = document.createElement('div')
  overlay.className = 'modal-overlay'
  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(600px, 94vw); max-width: 600px;">
      <button class="modal-close-icon-btn" id="del-user-x-close" title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 12px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box is-danger">
            <i data-lucide="user-x" style="width:20px;height:20px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Excluir Usuário Local</span>
              <span class="details-count-pill is-danger">Ação Crítica</span>
            </div>
            <div class="details-modal-desc">Selecione uma conta local ativa para remover permanentemente do sistema:</div>
          </div>
        </div>
      </div>

      <div class="tt-dlg-danger-panel" style="margin-bottom: 14px; display: flex; gap: 10px; align-items: flex-start;">
        <i data-lucide="alert-octagon" style="width: 18px; height: 18px; flex-shrink: 0; margin-top: 2px;"></i>
        <div>
          <b>Atenção:</b> Esta ação remove o perfil e pode revogar o acesso a arquivos locais associados. Contas padrão do Windows e o usuário em uso (<b>${escapeHtml(currentUser || 'atual')}</b>) estão protegidos.
        </div>
      </div>

      <div id="delete-user-list" style="display: flex; flex-direction: column; gap: 8px; max-height: 240px; overflow-y: auto; margin-bottom: 14px; scrollbar-gutter: stable;">
        ${users.map((user, idx) => `
          <label class="delete-user-option tt-del-user-row" style="display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; border-width: 1px; border-style: solid; border-radius: 10px; cursor: pointer;">
            <input type="radio" name="delete-user" value="${escapeHtml(user.name)}" ${idx === 0 ? 'checked' : ''} style="margin-top: 3px; accent-color: #ef4444;">
            <span style="display: flex; flex-direction: column; gap: 3px;">
              <span class="tt-del-user-name" style="font-size: 13.5px;">${escapeHtml(user.name)}</span>
              ${user.fullName ? `<span class="tt-dlg-muted" style="font-size: 12px;">${escapeHtml(user.fullName)}</span>` : ''}
              ${user.description ? `<span class="tt-dlg-muted" style="font-size: 11px; line-height: 1.4;">${escapeHtml(user.description)}</span>` : ''}
            </span>
          </label>
        `).join('')}
      </div>

      <label class="tt-dlg-box" style="display: flex; gap: 10px; align-items: center; font-size: 12px; line-height: 1.5; margin-bottom: 16px; cursor: pointer; padding: 8px 12px;">
        <input type="checkbox" id="delete-user-aware" style="accent-color: #ef4444; width: 15px; height: 15px;">
        <span>Estou ciente de que esta ação é permanente e irreversível.</span>
      </label>

      <div class="details-modal-footer" style="padding-top: 12px; display: flex; align-items: center; justify-content: flex-end; gap: 10px;">
        <button class="modal-btn secondary" id="delete-user-cancel" style="padding: 8px 18px; font-size: 12.5px;">Cancelar</button>
        <button class="modal-btn primary tt-btn-solid-danger" id="delete-user-confirm" disabled style="opacity: 0.55; padding: 8px 22px; font-size: 12.5px; display: flex; align-items: center; gap: 6px;">
          <i data-lucide="trash-2" style="width: 14px; height: 14px;"></i> Excluir Usuário
        </button>
      </div>
    </div>
  `

  document.body.appendChild(overlay)
  createLucideIcons()

  const aware = document.getElementById('delete-user-aware')
  const confirmBtn = document.getElementById('delete-user-confirm')
  const cancelBtn = document.getElementById('delete-user-cancel')
  const xClose = document.getElementById('del-user-x-close')
  
  const close = () => {
    overlay.remove()
    document.removeEventListener('keydown', onKeyDown)
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape') close()
  }
  document.addEventListener('keydown', onKeyDown)

  const updateConfirmState = () => {
    const selected = overlay.querySelector('input[name="delete-user"]:checked')
    confirmBtn.disabled = !selected || !aware.checked
    confirmBtn.style.opacity = confirmBtn.disabled ? '0.55' : '1'
  }

  overlay.querySelectorAll('.delete-user-option').forEach(option => {
    option.addEventListener('click', () => {
      const input = option.querySelector('input[type="radio"]')
      if (input) input.checked = true
      updateConfirmState()
    })
  })

  aware.addEventListener('change', updateConfirmState)
  cancelBtn.addEventListener('click', close)
  if (xClose) xClose.addEventListener('click', close)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close()
  })

  confirmBtn.addEventListener('click', () => {
    const selected = overlay.querySelector('input[name="delete-user"]:checked')?.value
    if (!selected) return
    document.removeEventListener('keydown', onKeyDown)
    callback(selected, overlay)
  })

  updateConfirmState()
}

function getToolMoreInfoDetails(cmd, title) {
  const source = `${title || ''} ${cmd || ''}`.toLowerCase()

  // --- IMPRESSÃO ---
  if (source.includes('printer_head_maintenance') || source.includes('cabeçotes')) {
    return {
      title: 'Manutenção Preventiva de Cabeçotes Coloridos & Widget',
      whatItDoes: 'Evita o entupimento e ressecamento de cabeçotes CMYK (jato de tinta/tanque) disparando purgas 100% silenciosas em intervalos determinísticos, integrado a um Widget Multi-Aba na Área de Trabalho. O botão "Widget: Ativo/Inativo" no próprio card liga ou desliga os alertas do widget (Online/Offline, purga vencida e spooler) sem abrir esta janela.',
      howItWorks: 'Checa o hardware em tempo real via WMI (Win32_Printer) para nunca travar a fila caso a impressora esteja Offline, e renderiza a Matriz Oficial CMYK A4 ou arquivo personalizado em uma janela oculta.',
      recommendation: 'Ideal para impressoras tanque de tinta coloridas que passam dias sem imprimir todas as cores primárias.'
    }
  }
  if (source.includes('printers\\*') || source.includes('limpar fila') || source.includes('limpar_fila')) {
    return {
      title: 'Limpar Fila de Impressão',
      whatItDoes: 'Para o spooler de impressão, remove fisicamente todos os arquivos temporários da fila (trabalhos travados) e reinicia o serviço.',
      howItWorks: 'Executa uma sequência de comandos net stop spooler, apaga arquivos em System32\\spool\\PRINTERS\\*, e depois net start spooler.',
      recommendation: 'Use quando houver impressões presas que não podem ser canceladas manualmente e bloqueiam novos trabalhos.'
    }
  }
  if (source.includes('spooler') && source.includes('query')) {
    return {
      title: 'Status do Spooler',
      whatItDoes: 'Verifica o estado atual do serviço de Spooler de Impressão do Windows (se está em execução ou parado).',
      howItWorks: 'Executa a consulta de serviço utilizando o comando nativo sc query spooler.',
      recommendation: 'Útil para diagnosticar se problemas de impressão são causados pelo desligamento inesperado do serviço.'
    }
  }
  if (source.includes('spooler') && !source.includes('printers\\*')) {
    return {
      title: 'Reiniciar Spooler',
      whatItDoes: 'Para e reinicia o serviço de Spooler de Impressão do Windows para destravar o sistema de impressão.',
      howItWorks: 'Envia sinal de parada (net stop) e de início (net start) ao serviço Spooler.',
      recommendation: 'Use quando as impressoras não responderem, mas não houver trabalhos corrompidos travados na fila física.'
    }
  }
  if (source.includes('get-printer')) {
    return {
      title: 'Listar Impressoras',
      whatItDoes: 'Exibe uma lista de todas as impressoras instaladas no computador com o nome do driver e a porta correspondente.',
      howItWorks: 'Consulta o Windows via PowerShell usando o cmdlet Get-Printer e formata o resultado em tabela.',
      recommendation: 'Útil para identificar o nome exato da impressora e checar se o driver ou a porta estão configurados corretamente.'
    }
  }

  // --- WINDOWS UPDATE ---
  if (source.includes('softwaredistribution') || source.includes('catroot2')) {
    return {
      title: 'Resetar Windows Update',
      whatItDoes: 'Redefine os componentes do Windows Update do zero, limpando o cache de downloads antigos e reiniciando os serviços relacionados.',
      howItWorks: 'Para os serviços wuauserv, cryptSvc, bits, msiserver, renomeia as pastas de cache SoftwareDistribution e Catroot2 para .old, e depois reinicia todos os serviços.',
      recommendation: 'Use quando o Windows Update apresentar códigos de erro persistentes, travamentos na busca ou na instalação de atualizações.'
    }
  }
  if (source.includes('wuauserv') && source.includes('bits') && (source.includes('net start') || source.includes('net stop')) && !source.includes('softwaredistribution')) {
    return {
      title: 'Otimizar Serviços WU',
      whatItDoes: 'Garante que os serviços essenciais para o funcionamento do Windows Update estejam ativos e operando corretamente.',
      howItWorks: 'Reinicia os serviços de Atualizações Automáticas (wuauserv) e de Transferência Inteligente em Segundo Plano (bits).',
      recommendation: 'Use se a busca por atualizações estiver travada ou se os serviços de download em segundo plano pararem de funcionar.'
    }
  }
  if (source.includes('wuauserv') && source.includes('bits') && source.includes('query')) {
    return {
      title: 'Status do Windows Update',
      whatItDoes: 'Consulta se os serviços wuauserv (Windows Update) e BITS (Serviço de Transferência Inteligente) estão ativos no momento.',
      howItWorks: 'Consulta o status de execução dos serviços do sistema operacional via comandos sc query.',
      recommendation: 'Útil para verificar se algum software ou vírus desativou os serviços de atualização automática.'
    }
  }
  if (source.includes('wuauclt')) {
    return {
      title: 'Forçar Busca de Updates',
      whatItDoes: 'Comanda o Windows para iniciar imediatamente uma verificação de novas atualizações e baixar os pacotes pendentes.',
      howItWorks: 'Aciona os binários nativos do Windows Update usando os comandos de controle wuauclt /detectnow e /updatenow.',
      recommendation: 'Use quando desejar atualizar o sistema imediatamente sem esperar pela rotina automática agendada do Windows.'
    }
  }

  // --- DESEMPENHO ---
  if (source.includes('flushdns')) {
    return {
      title: 'Limpar Cache DNS',
      whatItDoes: 'Limpa a tabela de resolução de nomes (DNS) armazenada localmente no computador, forçando novas consultas à internet.',
      howItWorks: 'Chama a função de flush do Resolvedor do Windows usando ipconfig /flushdns.',
      recommendation: 'Útil se você não consegue acessar um site que acabou de mudar de servidor, ou se estiver com lentidão ao resolver endereços web.'
    }
  }
  if (source.includes('e9a42b02') || source.includes('ultimate') || source.includes('desempenho maximo') || source.includes('desempenho máximo')) {
    return {
      title: 'Desempenho Máximo (Ultimate Performance)',
      whatItDoes: 'Desbloqueia e ativa o plano oculto de latência zero criado pela Microsoft para estações de trabalho (Workstations), eliminando micro-pausas no hardware.',
      howItWorks: 'Duplica e ativa o esquema oculto do Windows (GUID e9a42b02-d5df-448d-aa00-03f14749eb61) desativando ASPM no PCIe e timers de suspensão.',
      recommendation: 'Recomendado para jogos competitivos, edição de vídeo pesada e renderização 3D. Em notebooks, aumenta o consumo de energia.'
    }
  }
  if (source.includes('8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c') || source.includes('alto desempenho')) {
    return {
      title: 'Plano Alto Desempenho (High Performance)',
      whatItDoes: 'Altera o plano de energia padrão do Windows para priorizar o clock do processador, desativando economias agressivas de energia.',
      howItWorks: 'Aplica o GUID padrão de alto desempenho via utilitário nativo powercfg.',
      recommendation: 'Ideal para uso diário em computadores de mesa ou notebooks na tomada que precisam de resposta rápida sem consumo extremo.'
    }
  }
  if (source.includes('cleanmgr')) {
    return {
      title: 'Limpeza Avançada de Disco',
      whatItDoes: 'Inicia a ferramenta nativa de limpeza de disco do Windows pré-configurada para remover arquivos obsoletos do sistema.',
      howItWorks: 'Executa o aplicativo cleanmgr do Windows usando parâmetros de automação configurados.',
      recommendation: 'Recomendado para recuperar espaço de forma segura, removendo cache de atualizações antigas, logs e lixeira.'
    }
  }
  if (source.includes('tasklist')) {
    return {
      title: 'Listar Processos Ativos',
      whatItDoes: 'Gera uma tabela contendo todos os processos e aplicativos que estão rodando na memória do computador neste momento.',
      howItWorks: 'Consulta o sistema e lista os executáveis em execução via utilitário de terminal tasklist.',
      recommendation: 'Útil para identificar se existem programas invisíveis consumindo recursos do computador ou travando o sistema.'
    }
  }
  if (source.includes('physicalmemory')) {
    return {
      title: 'Obter Informações RAM',
      whatItDoes: 'Busca detalhes físicos sobre as memórias RAM instaladas, incluindo capacidade de cada pente, velocidade em MHz e fabricante.',
      howItWorks: 'Consulta a classe Win32_PhysicalMemory via WMI ou PowerShell.',
      recommendation: 'Use para descobrir quantos pentes de memória estão instalados e suas frequências antes de realizar um upgrade.'
    }
  }
  if (source.includes('powercfg /energy')) {
    return {
      title: 'Relatório de Energia',
      whatItDoes: 'Analisa o sistema por 60 segundos para gerar um relatório HTML detalhado sobre a eficiência energética e problemas de bateria/energia.',
      howItWorks: 'Executa a análise de energia do Windows usando powercfg /energy e salva o relatório final na Área de Trabalho.',
      recommendation: 'Ideal para investigar por que a bateria do notebook está durando pouco ou por que o computador não entra em suspensão.'
    }
  }
  if (source.includes('ram-diagnostic') || source.includes('mdsched')) {
    return {
      title: 'Diagnóstico de Memória',
      whatItDoes: 'Agenda uma verificação profunda de hardware na memória RAM para o próximo reinício do computador.',
      howItWorks: 'Aciona o utilitário integrado mdsched.exe do Windows.',
      recommendation: 'Recomendado se o computador estiver apresentando telas azuis (BSOD) frequentes ou travamentos inexplicáveis.'
    }
  }

  // --- DISCO ---
  if (source.includes('sfc /scannow')) {
    return {
      title: 'Corrigir Arquivos (SFC)',
      whatItDoes: 'Verifica a integridade de todos os arquivos protegidos do sistema operacional e repara versões corrompidas ou ausentes.',
      howItWorks: 'Executa a ferramenta System File Checker (sfc) para comparar os arquivos locais com a cópia íntegra de cache do Windows.',
      recommendation: 'Execute se o Windows apresentar travamentos inexplicáveis, erros ao abrir programas nativos ou problemas pós-infecção por vírus.'
    }
  }
  if (source.includes('restorehealth') || source.includes('dism')) {
    return {
      title: 'Reparar Imagem (DISM)',
      whatItDoes: 'Compara a imagem local do Windows com os servidores oficiais da Microsoft para baixar e corrigir arquivos corrompidos da base do sistema.',
      howItWorks: 'Usa a ferramenta DISM (Deployment Image Servicing and Management) conectada à internet para realizar a verificação e reparo.',
      recommendation: 'Recomendado quando o SFC /scannow falhar em corrigir erros ou se houver problemas graves de arquivos do sistema ausentes.'
    }
  }
  if (source.includes('chkdsk')) {
    return {
      title: 'Corrigir Erros no Disco (CHKDSK)',
      whatItDoes: 'Escaneia o sistema de arquivos do HD ou SSD procurando por erros lógicos ou blocos corrompidos (bad sectors) e tenta repará-los.',
      howItWorks: 'Executa o chkdsk C: com opções de correção automática (/f /r /x). Se o disco estiver em uso, agenda a verificação para o próximo boot.',
      recommendation: 'Use se houver lentidão excessiva para abrir arquivos, avisos do Windows sobre erros no disco ou suspeita de falhas físicas no HD.'
    }
  }
  if (source.includes('defrag') && !source.includes('defrag c: /u /v')) {
    return {
      title: 'Desfragmentar Disco',
      whatItDoes: 'Otimiza a gravação e organiza os blocos de dados nos HDDs para acelerar a leitura de arquivos, ou aplica o TRIM no caso de SSDs.',
      howItWorks: 'Aciona o desfragmentador nativo do Windows de forma otimizada para o disco selecionado.',
      recommendation: 'Importante para manter a velocidade de discos mecânicos (HDs). Em SSDs, o sistema aplica o TRIM automaticamente.'
    }
  }
  if (source.includes('win32_diskdrive')) {
    return {
      title: 'Listar Discos Físicos',
      whatItDoes: 'Exibe a lista de unidades físicas de armazenamento conectadas (HD, SSD, NVMe, Pendrives) com capacidade total e status.',
      howItWorks: 'Consulta a API WMI por meio de PowerShell buscando a classe Win32_DiskDrive.',
      recommendation: 'Útil para checar a saúde básica do hardware e descobrir o modelo exato e o tamanho dos seus discos.'
    }
  }
  if (source.includes('get-psdrive c')) {
    return {
      title: 'Espaço em Disco C:',
      whatItDoes: 'Mostra detalhadamente o espaço utilizado, o espaço livre e o tamanho total da partição C:.',
      howItWorks: 'Usa PowerShell para ler a unidade de disco e formata as informações de armazenamento em gigabytes.',
      recommendation: 'Use para obter um diagnóstico rápido de quanto espaço você tem disponível na partição principal do sistema.'
    }
  }
  if (source.includes('scan-disk-health') || source.includes('saúde do disco') || source.includes('disk-health')) {
    return {
      title: 'Saúde do Disco (SMART)',
      whatItDoes: 'Faz um diagnóstico rápido da telemetria de saúde física integrada do disco (SMART), retornando o status de funcionamento.',
      howItWorks: 'Interroga os atributos SMART do disco físico principal via comando do sistema.',
      recommendation: 'Use para descobrir preventivamente se um disco rígido ou SSD está prestes a quebrar e precisa de backup imediato.'
    }
  }

  // --- REDE ---
  if (source.includes('winsock reset')) {
    return {
      title: 'Redefinir Rede (Reset IP)',
      whatItDoes: 'Restaura a pilha de protocolos TCP/IP e o catálogo do Winsock para o padrão de fábrica, limpando configurações defeituosas.',
      howItWorks: 'Executa os comandos netsh winsock reset e netsh int ip reset.',
      recommendation: 'Recomendado se você não consegue se conectar à internet mesmo com o cabo ou Wi-Fi ativos, ou após a remoção de vírus de rede.'
    }
  }
  if (source.includes('cmdkey') && source.includes('delete')) {
    return {
      title: 'Limpar Credenciais',
      whatItDoes: 'Apaga todas as credenciais de rede, usuários e senhas de domínios ou pastas compartilhadas armazenados no Windows.',
      howItWorks: 'Lista as credenciais de rede ativas e as remove individualmente usando o comando cmdkey /delete.',
      recommendation: 'Ideal para corrigir conflitos de acesso a pastas de rede compartilhadas quando a senha do usuário remoto foi alterada.',
      isDestructive: true,
      consequences: 'Remover credenciais pode impedir o acesso a recursos de rede até que as credenciais sejam recriadas.'
    }
  }
  if (source.includes('add_net_cred')) {
    return {
      title: 'Adicionar Credencial',
      whatItDoes: 'Permite registrar um usuário e senha associados a um computador ou servidor na rede local.',
      howItWorks: 'Solicita dados via modal interativo e salva a credencial no Gerenciador de Credenciais do Windows utilizando cmdkey /add.',
      recommendation: 'Use antes de acessar pastas compartilhadas na rede para evitar que o Windows bloqueie o acesso por falta de login.'
    }
  }
  if (source.includes('cmdkey /list') && !source.includes('for')) {
    return {
      title: 'Listar Credenciais Salvas',
      whatItDoes: 'Listas os endereços de servidores, computadores e usuários registrados no Gerenciador de Credenciais do Windows.',
      howItWorks: 'Executa o comando nativo cmdkey /list e filtra os resultados para mostrar apenas credenciais relevantes de rede.',
      recommendation: 'Útil para verificar se o computador tem senhas salvas para servidores específicos de rede.'
    }
  }
  if (source.includes('edit_net_cred')) {
    return {
      title: 'Editar Credencial',
      whatItDoes: 'Modifica o usuário ou senha de uma credencial de rede já cadastrada no sistema.',
      howItWorks: 'Exibe as credenciais existentes e substitui o cadastro via linha de comando.',
      recommendation: 'Use quando a senha de acesso a um computador ou servidor de arquivos da rede local for atualizada.'
    }
  }
  if ((source.includes('ipconfig /all') || source.includes('network-info')) && !source.includes('flushdns')) {
    return {
      title: 'Informações de Rede',
      whatItDoes: 'Abre uma janela visual com todas as configurações de rede coletadas (adaptadores, IPv4, IPv6, Gateway, DNS, MAC) e permite exportar em TXT.',
      howItWorks: 'Coleta a configuração de adaptadores do Windows, organiza os parâmetros em cards modernos e gera arquivo de texto para exportação.',
      recommendation: 'Use para diagnosticar IP, conferir o gateway do roteador, validar servidores DNS, copiar MACs ou salvar relatórios técnicos.'
    }
  }
  if (source.includes('network_speed_test') || source.includes('network-speed-test')) {
    return {
      title: 'Testar Conexão (Speed Test)',
      whatItDoes: 'Executa um teste de velocidade e qualidade de internet em tempo real com velocímetro interativo, medindo Download, Upload, Latência da Internet, Jitter e tempo de resposta do roteador.',
      howItWorks: 'Realiza download e upload em streaming com servidores CDN de alta precisão, verifica perda de pacotes e analisa frequências de Wi-Fi ou cabos para sugerir otimizações.',
      recommendation: 'Use para verificar se você está recebendo a velocidade contratada e diagnosticar lentidões, interferências no Wi-Fi ou cabos limitados a 100 Mbps.'
    }
  }
  if (source.includes('ipconfig /release') || source.includes('ipconfig /renew')) {
    return {
      title: 'Renovar IP',
      whatItDoes: 'Desconecta temporariamente a placa de rede da rede local e solicita um novo endereço IP ao roteador (servidor DHCP).',
      howItWorks: 'Limpa a atribuição atual via ipconfig /release e solicita nova configuração via ipconfig /renew.',
      recommendation: 'Excelente para resolver problemas de "Conexão nula ou limitada" ou conflitos de endereços IP na mesma rede local.'
    }
  }
  if (source.includes('8.8.8.8')) {
    return {
      title: 'Ping Google (Latência)',
      whatItDoes: 'Envia 4 pacotes de teste para o servidor DNS público do Google para testar a estabilidade e a velocidade da sua internet.',
      howItWorks: 'Mede o tempo de resposta (ida e volta) utilizando o comando ping 8.8.8.8.',
      recommendation: 'Use para identificar se sua internet está funcionando e medir o atraso (ping) da sua conexão.'
    }
  }
  if (source.includes('ping_specific') || source.includes('ping-specific')) {
    return {
      title: 'Ping Customizado',
      whatItDoes: 'Faz um teste de latência e conectividade para qualquer endereço de IP ou nome de site que você digitar.',
      howItWorks: 'Abre a central avançada de Ping com streaming em tempo real, jitter, perda de pacotes e atalhos rápidos.',
      recommendation: 'Ideal para checar se um computador específico da rede local ou um servidor de sistemas está ligado e respondendo.'
    }
  }

  // --- SISTEMA ---
  if (source.includes('msinfo32')) {
    return {
      title: 'Informações do Sistema',
      whatItDoes: 'Abre a ferramenta oficial do Windows que exibe uma visão detalhada sobre o hardware, drivers e sistema operacional.',
      howItWorks: 'Inicia o utilitário gráfico msinfo32.exe em uma janela separada.',
      recommendation: 'Use para obter informações completas sobre o modelo da placa-mãe, processador, versão exata do Windows e BIOS.'
    }
  }
  if (source.includes('w32tm')) {
    return {
      title: 'Sincronizar Relógio',
      whatItDoes: 'Força o Windows a ajustar o horário do relógio do sistema consultando os servidores de hora oficiais da Microsoft/Internet.',
      howItWorks: 'Usa a ferramenta do serviço Windows Time para executar o comando w32tm /resync /force.',
      recommendation: 'Recomendado se o relógio do seu computador estiver atrasado ou adiantado, o que causa falhas de segurança ao acessar sites.'
    }
  }
  if (source.includes('win32_bios')) {
    return {
      title: 'Informações da BIOS',
      whatItDoes: 'Consulta os dados da BIOS instalada na placa-mãe, incluindo fabricante, número de série do computador e versão.',
      howItWorks: 'Lê as informações da BIOS armazenadas na tabela do sistema através do WMI (Win32_BIOS) via PowerShell.',
      recommendation: 'Ideal para saber se você precisa atualizar a BIOS e descobrir o número de série para acionar a garantia do computador.'
    }
  }
  if (source.includes('softwarelicensingservice')) {
    return {
      title: 'Recuperar Chave Windows',
      whatItDoes: 'Extrai da memória ou da placa-mãe a chave original de ativação do Windows vinculada a este computador (OEM/Product Key).',
      howItWorks: 'Realiza uma consulta avançada no serviço de licenciamento de software do Windows via WMI.',
      recommendation: 'Use se você precisar formatar o computador e quiser guardar a chave de ativação para a reinstalação do Windows.'
    }
  }
  if (source.includes('net user') && !source.includes('cmdkey')) {
    return {
      title: 'Listar Usuários',
      whatItDoes: 'Exibe a lista de todas as contas de usuários criadas e registradas localmente no Windows.',
      howItWorks: 'Chama o comando nativo net user no terminal para listar os logins.',
      recommendation: 'Útil para checar se existem contas antigas criadas ou para fins de auditoria de usuários ativos no computador.'
    }
  }
  if (source.includes('gpupdate')) {
    return {
      title: 'Forçar Políticas (GPUpdate)',
      whatItDoes: 'Força a aplicação imediata de todas as diretivas de grupo (Group Policies) locais ou de rede sem precisar reiniciar.',
      howItWorks: 'Executa o comando gpupdate /force para forçar a atualização imediata.',
      recommendation: 'Ideal para fazer com que alterações de rede e configurações corporativas feitas pelo administrador passem a valer na hora.'
    }
  }
  if (source.includes('shutdown /a')) {
    return {
      title: 'Cancelar Desligamento',
      whatItDoes: 'Cancela qualquer ordem ativa de desligamento ou reinício do Windows que esteja agendada ou em contagem regressiva.',
      howItWorks: 'Usa o comando de controle nativo shutdown /a.',
      recommendation: 'Excelente para abortar o desligamento automático do Windows ativado por atualizações ou por engano.'
    }
  }

  // --- SEGURANÇA ---
  if (source.includes('start-mpscan')) {
    return {
      title: 'Verificação Rápida Defender',
      whatItDoes: 'Inicia uma varredura antivírus rápida nas pastas críticas do sistema onde a maioria das ameaças costuma se esconder.',
      howItWorks: 'Dispara a busca em segundo plano do antivírus nativo Windows Defender usando comandos do PowerShell.',
      recommendation: 'Recomendado para fazer um exame rápido de segurança rotineiro sem comprometer o desempenho do computador.'
    }
  }
  if (source.includes('update-mpsignature')) {
    return {
      title: 'Atualizar Definições Defender',
      whatItDoes: 'Força o Windows Defender a baixar e atualizar a lista de vacinas de vírus mais recente dos servidores da Microsoft.',
      howItWorks: 'Chama a rotina de atualização do Defender por meio de comandos no PowerShell.',
      recommendation: 'Muito útil se o antivírus estiver desatualizado ou antes de realizar uma verificação completa contra malwares.'
    }
  }
  if (source.includes('advfirewall') || source.includes('firewall')) {
    return {
      title: 'Status do Firewall',
      whatItDoes: 'Exibe o status de ativação das regras de Firewall do Windows para as redes de domínio, privada e pública.',
      howItWorks: 'Executa a consulta de status do Firewall utilizando o comando netsh advfirewall show allprofiles.',
      recommendation: 'Use para checar se o Firewall do Windows está ativo e protegendo a máquina contra acessos externos não autorizados.'
    }
  }

  // --- PROGRAMAS WINGET ---
  if (source.includes('google.chrome')) {
    return {
      title: 'Instalar Google Chrome',
      whatItDoes: 'Instala ou atualiza automaticamente o navegador Google Chrome no computador.',
      howItWorks: 'Executa a instalação silenciosa através do gerenciador de pacotes nativo do Windows (Winget).',
      recommendation: 'Use para agilizar a formatação ou atualizar o navegador para a versão mais estável e segura.'
    }
  }
  if (source.includes('rarlab.winrar')) {
    return {
      title: 'Instalar WinRAR',
      whatItDoes: 'Instala o clássico descompactador de arquivos WinRAR no computador de forma automática.',
      howItWorks: 'Chama o gerenciador de pacotes Winget com parâmetros de instalação silenciosa.',
      recommendation: 'Útil para habilitar a descompactação de arquivos no formato RAR no sistema operacional.'
    }
  }
  if (source.includes('7zip.7zip')) {
    return {
      title: 'Instalar 7-Zip',
      whatItDoes: 'Instala o gerenciador de arquivos compactados e compactador open-source 7-Zip no Windows.',
      howItWorks: 'Instala a versão estável mais recente utilizando o Winget silenciosamente.',
      recommendation: 'Recomendado como alternativa leve e gratuita ao WinRAR para gerenciar arquivos zip, 7z e tar.'
    }
  }
  if (source.includes('videolan.vlc')) {
    return {
      title: 'Instalar VLC Media Player',
      whatItDoes: 'Instala o player multimídia universal VLC no computador de maneira automática.',
      howItWorks: 'Faz o download e instala o reprodutor através do gerenciador de pacotes do Windows.',
      recommendation: 'Excelente para garantir que o computador consiga reproduzir qualquer formato de vídeo e áudio sem precisar de codecs adicionais.'
    }
  }
  if (source.includes('visualstudiocode')) {
    return {
      title: 'Instalar VS Code',
      whatItDoes: 'Instala o ambiente de desenvolvimento de software e editor de código Visual Studio Code.',
      howItWorks: 'Baixa e configura o VS Code no sistema de modo silencioso via Winget.',
      recommendation: 'Essencial para programadores, desenvolvedores e administradores que precisam editar scripts ou código.'
    }
  }
  if (source.includes('spotify.spotify')) {
    return {
      title: 'Instalar Spotify',
      whatItDoes: 'Instala o aplicativo oficial de streaming de música e podcasts Spotify.',
      howItWorks: 'Baixa e executa a instalação silenciosa utilizando o Winget.',
      recommendation: 'Perfeito para configurar de maneira rápida a reprodução de músicas e áudios favoritos no computador.'
    }
  }
  if (source.includes('teamviewer')) {
    return {
      title: 'Instalar TeamViewer',
      whatItDoes: 'Instala o software de suporte e controle remoto TeamViewer de forma automática.',
      howItWorks: 'Roda o utilitário de instalação silenciosa oficial pelo Winget.',
      recommendation: 'Instale quando precisar receber suporte técnico remoto ou controlar computadores à distância de forma segura.'
    }
  }
  if (source.includes('anydesk')) {
    return {
      title: 'Instalar AnyDesk',
      whatItDoes: 'Instala a ferramenta ultra-rápida e leve de conexão e controle remoto AnyDesk.',
      howItWorks: 'Realiza a instalação direta e sem prompts do AnyDesk via gerenciador Winget.',
      recommendation: 'Excelente opção para suporte técnico ágil e compartilhamento remoto de tela com latência mínima.'
    }
  }
  if (source.includes('rustdesk')) {
    return {
      title: 'Instalar RustDesk',
      whatItDoes: 'Instala o utilitário open-source de acesso remoto RustDesk, alternativa moderna aos proprietários.',
      howItWorks: 'Executa a implantação silenciosa da versão oficial utilizando o gerenciador de pacotes.',
      recommendation: 'Recomendado para suporte remoto focado em privacidade, permitindo inclusive o uso de servidores próprios.'
    }
  }
  if (source.includes('fastcopy')) {
    return {
      title: 'Instalar FastCopy',
      whatItDoes: 'Instala o utilitário ultra veloz de cópia e transferência de arquivos grandes no Windows.',
      howItWorks: 'Instala o aplicativo de forma automática e silenciosa usando o comando Winget.',
      recommendation: 'Ideal para copiar gigabytes ou terabytes de arquivos entre HDs ou servidores de forma muito mais rápida que o Windows Explorer.'
    }
  }
  if (source.includes('list-installed-programs')) {
    return {
      title: 'Listar Programas Instalados',
      whatItDoes: 'Varre o registro do Windows listando todos os programas instalados, versões, datas de instalação e locais.',
      howItWorks: 'Consulta chaves de desinstalação no registro do Windows de 32 e 64 bits utilizando PowerShell.',
      recommendation: 'Útil para auditorias de segurança, liberar espaço em disco identificando softwares pesados ou desinstalar programas.'
    }
  }

  // --- OUTROS E ESPECIAIS ---
  if (source.includes('add_startup_entry') || source.includes('iniciar com o windows')) {
    return {
      title: 'Iniciar com o Windows',
      whatItDoes: 'Abre um assistente visual para escolher um programa instalado ou serviço do Windows que deve iniciar automaticamente junto com o computador.',
      howItWorks: 'Lista os programas do Menu Iniciar e serviços do Windows, permitindo pesquisar e ativar na chave de inicialização do usuário (HKCU\\...\\Run) ou definir o serviço como Automático.',
      recommendation: 'Ideal para manter ferramentas essenciais (como AnyDesk, WhatsApp, sistemas de gestão ou serviços críticos) sempre abertas ao ligar o PC.'
    }
  }
  if (source.includes('convert-to-local')) {
    return {
      title: 'Converter para Conta Local',
      whatItDoes: 'Converte uma conta vinculada à Microsoft de volta para o formato de conta local tradicional do Windows.',
      howItWorks: 'Executa comandos administrativos para dissociar a conta da rede e manter os arquivos locais.',
      recommendation: 'Use se quiser desvincular seu e-mail do login do computador para maior privacidade ou em máquinas de suporte.'
    }
  }
  if (source.includes('rename-admin')) {
    return {
      title: 'Renomear Administrador',
      whatItDoes: 'Altera o nome da conta interna padrão "Administrador" para um nome personalizado, dificultando ataques de força bruta.',
      howItWorks: 'Modifica o nome do objeto da conta de usuário no banco de dados de segurança local do Windows.',
      recommendation: 'Altamente recomendável para segurança do sistema. Contas chamadas "Administrador" são os alvos primários de invasores.'
    }
  }
  if (source.includes('rename-pc')) {
    return {
      title: 'Renomear Computador',
      whatItDoes: 'Altera o nome de rede do computador (Hostname) de maneira fácil.',
      howItWorks: 'Atualiza o registro do computador na rede do Windows, exigindo reiniciar para entrar em vigor.',
      recommendation: 'Use para padronizar e organizar o nome das máquinas em uma rede doméstica ou corporativa.'
    }
  }
  if (source.includes('custom-message')) {
    return {
      title: 'Mensagem Personalizada',
      whatItDoes: 'Envia e exibe uma caixa de diálogo contendo um texto personalizado na tela atual do computador.',
      howItWorks: 'Usa a API de mensageria nativa do Windows utilizando o utilitário msg *.',
      recommendation: 'Útil para técnicos enviarem alertas ou lembretes visuais para usuários em máquinas compartilhadas ou de suporte.'
    }
  }

  // Fallback para ferramentas genéricas com base no título
  if (title) {
    return {
      title: title,
      whatItDoes: `Executa a função de ${title} no sistema operacional.`,
      howItWorks: `Executa o comando de sistema associado: ${cmd || 'Comando interno'}.`,
      recommendation: 'Use de acordo com as instruções ou quando necessário para manutenção do computador.'
    }
  }

  return null
}

function showToolInfoModal(title, bodyOrDetails) {
  const overlay = document.createElement('div')
  overlay.className = 'modal-overlay'
  
  let contentHtml = '';
  if (bodyOrDetails && typeof bodyOrDetails === 'object') {
    const isDestructive = !!bodyOrDetails.isDestructive;
    const warningIcon = isDestructive ? 'alert-octagon' : 'alert-triangle';
    const warningTitle = isDestructive ? 'Ação Destrutiva / Riscos' : 'Recomendação / Orientações';
    const warnVariantClass = isDestructive ? 'is-danger' : 'is-warn';

    contentHtml = `
      <div class="info-modal-layout tt-info-stack">
        <div class="info-section tt-info-section is-what">
          <div class="info-section-title tt-info-title">
            <i data-lucide="help-circle" style="width: 15px; height: 15px;"></i> O que faz
          </div>
          <div class="info-section-content tt-info-content">
            ${bodyOrDetails.whatItDoes || 'Não especificado.'}
          </div>
        </div>
        
        <div class="info-section tt-info-section is-how">
          <div class="info-section-title tt-info-title">
            <i data-lucide="settings" style="width: 15px; height: 15px;"></i> Como funciona
          </div>
          <div class="info-section-content tt-info-content">
            ${bodyOrDetails.howItWorks || 'Não especificado.'}
          </div>
        </div>
        
        <div class="info-section tt-info-section ${warnVariantClass}">
          <div class="info-section-title tt-info-title">
            <i data-lucide="${warningIcon}" style="width: 15px; height: 15px;"></i> ${warningTitle}
          </div>
          <div class="info-section-content tt-info-content">
            <div>${bodyOrDetails.recommendation || 'Não especificado.'}</div>
            ${bodyOrDetails.consequences ? `
              <div class="tt-info-consequences">
                <span class="tt-info-conseq-label">Consequências</span>
                <div class="tt-info-conseq-body">${bodyOrDetails.consequences}</div>
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;
  } else {
    contentHtml = `
      <div class="tt-info-plain">
        ${bodyOrDetails || 'Nenhuma informação adicional disponível.'}
      </div>
    `;
  }

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(680px, 94vw); max-width: 680px; max-height: 90vh;">
      <button class="modal-close-icon-btn" id="tool-info-x-close" title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box">
            <i data-lucide="info" style="width:20px;height:20px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>${escapeHtml(title)}</span>
              <span class="details-count-pill">Guia Técnico</span>
            </div>
            <div class="details-modal-desc">Informações operacionais, parâmetros e boas práticas para esta ferramenta</div>
          </div>
        </div>
      </div>

      ${contentHtml}

      <div class="details-modal-footer" style="margin-top: 14px; padding-top: 12px; display: flex; align-items: center; justify-content: space-between;">
        <div class="details-footer-tip" style="display: flex; align-items: center; gap: 6px; font-size: 11.5px;">
          <i data-lucide="shield-check" style="width:14px;height:14px;"></i>
          Diretrizes oficiais ThunderTools
        </div>
        <button class="modal-btn primary" id="tool-info-close" style="padding: 8px 24px; font-size: 12.5px;">Fechar</button>
      </div>
    </div>
  `
  document.body.appendChild(overlay)
  createLucideIcons()

  const close = () => {
    overlay.remove()
    document.removeEventListener('keydown', onKeyDown)
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape') close()
  }
  document.addEventListener('keydown', onKeyDown)

  const xClose = document.getElementById('tool-info-x-close')
  if (xClose) xClose.onclick = close
  const closeBtn = document.getElementById('tool-info-close')
  if (closeBtn) closeBtn.onclick = close
  
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close()
  })
}

// ── Botão do Widget de alertas da impressora no card de Manutenção Preventiva ──
// O widget já existe (widget.html / widgetRenderer.js) e já avisa: ponto Online/
// Offline, "Requer Manutenção" quando a purga vence, alerta no subtexto e status
// do spooler na aba SISTEMA. O que faltava era a escolha rápida no próprio card,
// sem precisar abrir o modal. O estado vive em settings.widgetEnabled
// (thunderStore.js) e o serviço (printerMaintenanceService.applySettingsUpdate)
// abre/fecha a janela do widget ao mudar.
let _printerWidgetToggleSubscribed = false

function syncPrinterWidgetToggle(enabled) {
  const on = Boolean(enabled)
  document.querySelectorAll('.btn-widget-toggle').forEach((toggleBtn) => {
    // A troca de rótulo é só pela classe `active`: os dois rótulos já estão
    // empilhados no HTML e o CSS mostra um e esconde o outro — a largura da
    // pílula nunca muda, então a descrição do card não requebra.
    toggleBtn.classList.toggle('active', on)
    toggleBtn.setAttribute('aria-pressed', on ? 'true' : 'false')
    toggleBtn.title = on
      ? 'Widget de alertas da impressora ativado — clique para desativar. Ele avisa Online/Offline, purga vencida e spooler.'
      : 'Widget de alertas da impressora desativado — clique para ativar. Ele avisa Online/Offline, purga vencida e spooler.'
  })
}

async function refreshPrinterWidgetToggle() {
  const pmApi = window.api && window.api.printerMaintenance
  if (!pmApi || typeof pmApi.getState !== 'function') return
  try {
    const state = await pmApi.getState()
    if (state && state.settings) syncPrinterWidgetToggle(state.settings.widgetEnabled)
  } catch (_) {}
  // Mantém o botão do card sincronizado quando o valor muda no modal ou na tray.
  if (!_printerWidgetToggleSubscribed && typeof pmApi.onStateUpdate === 'function') {
    _printerWidgetToggleSubscribed = true
    try {
      pmApi.onStateUpdate((payload) => {
        if (payload && payload.settings) syncPrinterWidgetToggle(payload.settings.widgetEnabled)
      })
    } catch (_) {}
  }
}

/**
 * Linha de estado vivo do card "Configurações de Impressão & Agente".
 * A linha já existe no HTML com texto padrão de uma linha — aqui só o
 * texto e o tom do ponto mudam, sem alterar o tamanho do card.
 * @param {{ status?: string; severity?: string; reason?: { short?: string }; diagnostic?: { printerName?: string; jobs?: unknown[] } }} state
 */
function syncPrinterAgentCardStatus(state) {
  const lineEl = document.querySelector('[data-special="printer-agent-settings"] .btn-live')
  const textEl = document.querySelector('[data-special="printer-agent-settings"] .btn-live-text')
  if (!lineEl || !textEl) return
  const diag = (state && state.diagnostic) || {}
  const jobs = Array.isArray(diag.jobs) ? diag.jobs : []
  const reasonShort = state && state.reason && state.reason.short
    ? String(state.reason.short).replace(/\.\s*$/, '')
    : ''
  let text = 'Spooler ativo · Fila vazia'
  let tone = 'ok'
  if (state && state.simple === 'Agente desativado.') {
    text = 'Agente desativado'
    tone = ''
  } else if (diag.spoolerRunning === false) {
    text = 'Spooler parado · Clique para corrigir'
    tone = 'err'
  } else if (diag.winprintHealthy === false) {
    text = 'Erro Spooler (winprint) · Reparar'
    tone = 'err'
  } else if (!diag.printerName) {
    text = 'Spooler ativo · Nenhuma impressora vinculada'
    tone = ''
  } else if (state && state.status === 'alert') {
    tone = state.severity === 'warning' ? 'warn' : 'err'
    const reason = reasonShort || 'Falha na fila'
    text = jobs.length > 0
      ? jobs.length + (jobs.length === 1 ? ' trabalho na fila · ' : ' trabalhos na fila · ') + reason
      : reason
  } else if (jobs.length > 0) {
    text = jobs.length + (jobs.length === 1 ? ' trabalho aguardando · ' : ' trabalhos aguardando · ') + (reasonShort || 'Aguardando a vez')
  }
  textEl.textContent = text
  lineEl.classList.remove('ok', 'warn', 'err')
  if (tone) lineEl.classList.add(tone)
}

let _printerAgentCardSubscribed = false

function refreshPrinterAgentCardStatus() {
  const api = window.api
  if (!api || typeof api.getSpoolerAgentState !== 'function') return
  api.getSpoolerAgentState().then((state) => {
    if (state) syncPrinterAgentCardStatus(state)
  }).catch(() => {})
  // Mantém a linha do card sincronizada com o agente (15 s + a cada mudança).
  if (!_printerAgentCardSubscribed && typeof api.onSpoolerAgentUpdate === 'function') {
    _printerAgentCardSubscribed = true
    try {
      api.onSpoolerAgentUpdate((state) => {
        if (state) syncPrinterAgentCardStatus(state)
      })
    } catch (_) {}
  }
}

function attachPrinterWidgetToggle(btn) {
  // A pílula já existe no HTML estático do card (span com role="button" —
  // um <button> aninhado seria fechado pelo parser e quebraria o card).
  // Aqui só ligamos o clique/teclado, uma vez.
  const toggleBtn = btn.querySelector('.btn-widget-toggle')
  if (!toggleBtn || toggleBtn.dataset.wired === 'true') return
  toggleBtn.dataset.wired = 'true'
  let toggleBusy = false
  const runToggle = async () => {
    const pmApi = window.api && window.api.printerMaintenance
    if (!pmApi || typeof pmApi.updateSettings !== 'function' || toggleBusy) return
    const nextEnabled = !toggleBtn.classList.contains('active')
    toggleBusy = true
    toggleBtn.classList.add('busy')
    toggleBtn.setAttribute('aria-disabled', 'true')
    try {
      const res = await pmApi.updateSettings({ widgetEnabled: nextEnabled })
      const enabled = res && res.state && res.state.settings
        ? Boolean(res.state.settings.widgetEnabled)
        : nextEnabled
      syncPrinterWidgetToggle(enabled)
      if (res && res.success === false) {
        toast('error', 'Falha ao Alterar o Widget', (res && res.error) || 'Não foi possível atualizar a preferência do Widget. Tente novamente.')
        return
      }
      toast(
        'info',
        enabled ? 'Widget de Alertas Ativo' : 'Widget de Alertas Desativado',
        enabled
          ? 'O Widget vai avisar na Área de Trabalho quando a impressora ficar Offline, a purga vencer ou o spooler parar.'
          : 'O Widget de Desktop foi fechado. Você pode reativar aqui mesmo quando quiser.'
      )
    } catch (err) {
      toast('error', 'Falha ao Alterar o Widget', 'Não foi possível atualizar a preferência do Widget. Tente novamente.')
    } finally {
      toggleBusy = false
      toggleBtn.classList.remove('busy')
      toggleBtn.removeAttribute('aria-disabled')
    }
  }
  toggleBtn.addEventListener('click', (ev) => {
    ev.stopPropagation()
    ev.preventDefault()
    runToggle()
  })
  // O span com role="button" não ativa por teclado sozinho como um <button>.
  toggleBtn.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.stopPropagation()
      ev.preventDefault()
      if (ev.key === 'Enter') runToggle()
    }
  })
  toggleBtn.addEventListener('keyup', (ev) => {
    if (ev.key === ' ') {
      ev.stopPropagation()
      ev.preventDefault()
      runToggle()
    }
  })
  refreshPrinterWidgetToggle()
}

function getCardTriggerButton(card) {
  if (!card) return null
  return card.matches('button') ? card : card.querySelector('.tool-card-trigger')
}

function isToolCardDisabled(card) {
  if (!card) return false
  if (card.getAttribute('aria-disabled') === 'true' || card.classList.contains('is-disabled')) return true
  const trigger = getCardTriggerButton(card)
  return Boolean(trigger ? trigger.disabled : card.disabled)
}

function setToolCardDisabled(card, disabled) {
  if (!card) return
  const flag = Boolean(disabled)
  const trigger = getCardTriggerButton(card)
  if (trigger && trigger !== card) trigger.disabled = flag
  else if (card.tagName === 'BUTTON') card.disabled = flag
  card.setAttribute('aria-disabled', flag ? 'true' : 'false')
  card.classList.toggle('is-disabled', flag)
  card.style.pointerEvents = flag ? 'none' : ''
}

function attachToolButtonListeners() {
  document.querySelectorAll('.tool-btn').forEach(btn => {
    const cmd = btn.dataset.cmd
    if (!cmd) return
    
    // Verifica se os listeners já foram anexados para evitar duplicatas no mesmo elemento.
    if (btn.dataset.hasListeners === 'true') {
      return;
    }
    btn.dataset.hasListeners = 'true';

    // Adicionar botão de favorito se não existir
    if (!btn.closest('#favorites-list') && !btn.querySelector('.btn-favorite')) {
      // Captura robusta: detecta <i> original, <svg> processado ou <img>
      const iconEl = btn.querySelector('.btn-icon i, .btn-icon svg, .btn-icon img')
      let icon = 'star'

      if (iconEl) {
        if (iconEl.tagName.toUpperCase() === 'IMG') {
          icon = iconEl.getAttribute('src')
        } else {
          // Tenta capturar do atributo data-lucide
          icon = iconEl.getAttribute('data-lucide')
          
          // Se for um SVG do Lucide, o atributo pode sumir; extraímos da classe 'lucide-nome'
          if (!icon && iconEl.tagName.toUpperCase() === 'SVG') {
            const lucideClass = Array.from(iconEl.classList).find(c => c.startsWith('lucide-') && c !== 'lucide')
            if (lucideClass) icon = lucideClass.replace('lucide-', '')
          }
          if (!icon) icon = 'star'
        }
      }
      
      const cardTitle = btn.querySelector('.btn-title')?.textContent || ''
      const favBtn = document.createElement('button')
      favBtn.type = 'button'
      favBtn.className = 'btn-favorite'
      favBtn.title = 'Adicionar aos favoritos'
      favBtn.setAttribute('aria-label', `Favoritar ${cardTitle}`)
      favBtn.setAttribute('aria-pressed', 'false')
      favBtn.dataset.cmd = cmd
      favBtn.dataset.title = cardTitle
      favBtn.dataset.desc = btn.querySelector('.btn-desc')?.textContent || ''
      favBtn.dataset.icon = icon
      if (btn.dataset.special) favBtn.dataset.special = btn.dataset.special
      favBtn.innerHTML = '<i data-lucide="star" style="width:14px;height:14px"></i>'
      
      const utilsSlot = btn.querySelector('.tool-card-utils')
      if (utilsSlot) utilsSlot.appendChild(favBtn)
      else btn.appendChild(favBtn)
      const parentTab = btn.closest('.tab-content')
      if (parentTab && parentTab.dataset.iconsHydrated === 'true') {
        createLucideIcons(favBtn)
      }
    }

    // Botão de escolha do Widget de alertas só no card original de Impressão
    // (não na cópia da aba Favoritos): liga/desliga sem abrir o modal.
    if (!btn.closest('#favorites-list') && btn.dataset.special === 'printer-head-maintenance') {
      attachPrinterWidgetToggle(btn)
    }
    
    // Listener para o botão de remoção rápida na aba de favoritos
    const removeBtn = btn.querySelector('.remove-favorite')
    if (removeBtn) {
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        const cmd = btn.dataset.cmd
        const title = btn.querySelector('.btn-title').textContent
        toggleFavorite(cmd, title) // O toggle cuidará da remoção
      })
    }

    // Re-atribui o listener ao botÃ£o de favorito (cloneNode nÃ£o copia listeners)
    const favBtn = btn.querySelector('.btn-favorite')
    if (favBtn) {
      favBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        favBtn.classList.remove('tt-fav-pop')
        void favBtn.offsetWidth
        favBtn.classList.add('tt-fav-pop')
        toggleFavorite(favBtn.dataset.cmd, favBtn.dataset.title, favBtn.dataset.desc, favBtn.dataset.icon, favBtn.dataset.special || btn.dataset.special || '')
      })
    }

    // Adicionar novo listener
    btn.addEventListener('click', async (e) => {
      // Garante que o clique não foi em controles irmãos nem no card desabilitado
      if (e.target.closest('.btn-favorite') || e.target.closest('.remove-favorite') || e.target.closest('.btn-widget-toggle') || e.target.closest('.btn-more-info') || e.target.closest('.tt-prog-batch-check') || isToolCardDisabled(btn)) {
        return
      }
      
      const title = btn.querySelector('.btn-title').textContent
      const cmd = btn.dataset.cmd
      // Extrair o ícone do botão clicado
      let icon = 'file-text'; // Ícone padrão se nenhum for encontrado
      const iconEl = btn.querySelector('.btn-icon i, .btn-icon svg, .btn-icon img');
      if (iconEl) {
        if (iconEl.tagName.toUpperCase() === 'IMG') {
          icon = iconEl.getAttribute('src');
        } else {
          // Tenta capturar do atributo data-lucide
          icon = iconEl.getAttribute('data-lucide');
          
          // Se for um SVG do Lucide, o atributo pode sumir; extraÃ­mos da classe 'lucide-nome'
          if (!icon && iconEl.tagName.toUpperCase() === 'SVG') {
            const lucideClass = Array.from(iconEl.classList).find(c => c.startsWith('lucide-') && c !== 'lucide');
            if (lucideClass) icon = lucideClass.replace('lucide-', '');
          }
          if (!icon) icon = 'file-text'; // Fallback se nÃ£o encontrar um Ã­cone especÃ­fico
        }
      }
      const special = btn.dataset.special

      if (!btn.closest('#favorites-list') && !btn.querySelector('.btn-more-info')) {
        const infoDetails = getToolMoreInfoDetails(cmd, title)
        if (infoDetails) {
          const infoBtn = document.createElement('button')
          infoBtn.className = 'btn-more-info'
          infoBtn.type = 'button'
          infoBtn.title = 'Mais informações'
          infoBtn.setAttribute('aria-label', `Mais informações sobre ${title || 'ferramenta'}`)
          infoBtn.innerHTML = '<i data-lucide="info" style="width:14px;height:14px"></i>'
          infoBtn.addEventListener('click', (ev) => {
            ev.stopPropagation()
            showToolInfoModal(infoDetails.title || title || 'Mais informações', infoDetails)
          })
          const utilsSlot = btn.querySelector('.tool-card-utils')
          if (utilsSlot) utilsSlot.appendChild(infoBtn)
          else btn.appendChild(infoBtn)
          createLucideIcons()
        }
      }
      
      // Comandos especiais que precisam de input
      if (special === 'disk-space') {
        const tLoad = toast('loading', title, 'Analisando armazenamento e partições em disco...');
        try {
          const disks = await runPsJson(`
            Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Free -ne $null -and $_.Used -ne $null -and ($_.Used + $_.Free) -gt 0 } | ForEach-Object {
              [PSCustomObject]@{
                Drive = $_.Name + ':'
                TotalGB = [math]::Round(($_.Used + $_.Free)/1GB, 1)
                UsedGB = [math]::Round($_.Used/1GB, 1)
                FreeGB = [math]::Round($_.Free/1GB, 1)
                UsagePct = [math]::Round(($_.Used/($_.Used + $_.Free)*100), 0)
              }
            } | ConvertTo-Json -Compress
          `, []);
          dismiss(tLoad);

          if (!disks.length) {
            const fallback = await runPs(`Get-PSDrive -PSProvider FileSystem | Select-Object Root, @{N='Usado(GB)';E={[math]::Round($_.Used/1GB,1)}}, @{N='Livre(GB)';E={[math]::Round($_.Free/1GB,1)}} | Format-Table -AutoSize`);
            showDetailsModal(title, fallback.output || 'Não foi possível ler as partições.');
            addToHistory(title, 'Análise de Espaço em Disco', fallback.success, icon);
            return;
          }

          const overlay = document.createElement('div');
          overlay.className = 'modal-overlay';
          
          const cardsHtml = disks.map(d => {
            const usage = Math.min(100, Math.max(0, Number(d.UsagePct) || 0));
            const isCritical = usage >= 90;
            const isWarning = usage >= 75 && !isCritical;
            const barColor = isCritical ? '#ef4444' : isWarning ? '#f59e0b' : '#10b981';
            const statusBadge = isCritical 
              ? '<span class="details-count-pill" style="background: rgba(239,68,68,0.18); color:#fca5a5; border-color: rgba(239,68,68,0.35);">Crítico (&gt;90%)</span>'
              : isWarning
              ? '<span class="details-count-pill" style="background: rgba(245,158,11,0.18); color:#fde68a; border-color: rgba(245,158,11,0.35);">Atenção (&gt;75%)</span>'
              : '<span class="details-count-pill" style="background: rgba(16,185,129,0.18); color:#6ee7b7; border-color: rgba(16,185,129,0.35);">Saudável</span>';

            return `
              <div style="background: rgba(255, 255, 255, 0.02); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 12px; padding: 14px 16px; margin-bottom: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="width: 32px; height: 32px; border-radius: 8px; background: rgba(99, 102, 241, 0.15); border: 1px solid rgba(99, 102, 241, 0.3); display: flex; align-items: center; justify-content: center; color: #818cf8;">
                      <i data-lucide="hard-drive" style="width: 17px; height: 17px;"></i>
                    </div>
                    <div>
                      <strong style="color: #f8fafc; font-size: 15px;">Unidade ${escapeHtml(d.Drive)}</strong>
                    </div>
                  </div>
                  ${statusBadge}
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 12.5px; color: #94a3b8; margin-bottom: 8px;">
                  <span>Livre: <b style="color: #f1f5f9;">${d.FreeGB} GB</b></span>
                  <span>Usado: <b style="color: #f1f5f9;">${d.UsedGB} GB</b> de ${d.TotalGB} GB (${usage}%)</span>
                </div>
                <div style="background: rgba(0, 0, 0, 0.4); height: 8px; border-radius: 9999px; overflow: hidden; border: 1px solid rgba(255, 255, 255, 0.05);">
                  <div style="background: ${barColor}; height: 100%; width: ${usage}%; transition: width 0.4s ease; border-radius: 9999px;"></div>
                </div>
              </div>
            `;
          }).join('');

          overlay.innerHTML = `
            <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(620px, 94vw); max-width: 620px; max-height: 90vh;">
              <button class="modal-close-icon-btn" id="disk-x-close" title="Fechar (Esc)">
                <i data-lucide="x" style="width:16px;height:16px"></i>
              </button>

              <div class="details-modal-header" style="margin-bottom: 14px;">
                <div class="details-header-lead">
                  <div class="details-header-icon-box">
                    <i data-lucide="pie-chart" style="width:20px;height:20px"></i>
                  </div>
                  <div class="details-header-text">
                    <div class="details-modal-title">
                      <span>Espaço Livre em Disco</span>
                      <span class="details-count-pill">${disks.length} Unidade(s)</span>
                    </div>
                    <div class="details-modal-desc">Visão consolidada do uso de armazenamento de todas as unidades ativas:</div>
                  </div>
                </div>
              </div>

              <div style="overflow-y: auto; max-height: 48vh; padding-right: 4px; scrollbar-gutter: stable;">
                ${cardsHtml}
              </div>

              <div class="details-modal-footer" style="margin-top: 14px; padding-top: 12px; border-top: 1px solid rgba(255, 255, 255, 0.06); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                  <button id="btn-disk-cleanmgr" class="modal-btn secondary" style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; padding: 7px 12px;">
                    <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i> Limpeza de Disco
                  </button>
                  <button id="btn-disk-sense" class="modal-btn secondary" style="display: flex; align-items: center; gap: 6px; font-size: 11.5px; padding: 7px 12px;">
                    <i data-lucide="settings" style="width: 13px; height: 13px;"></i> Sensor Armazenamento
                  </button>
                </div>
                <button id="btn-disk-close" class="modal-btn primary" style="font-size: 12px; padding: 8px 20px;">
                  Fechar
                </button>
              </div>
            </div>
          `;

          document.body.appendChild(overlay);
          createLucideIcons();

          const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKeyDown);
          };

          const onKeyDown = (e) => {
            if (e.key === 'Escape') close();
          };
          document.addEventListener('keydown', onKeyDown);

          const xClose = overlay.querySelector('#disk-x-close');
          if (xClose) xClose.onclick = close;
          const closeBtn = overlay.querySelector('#btn-disk-close');
          if (closeBtn) closeBtn.onclick = close;

          overlay.querySelector('#btn-disk-cleanmgr').onclick = () => {
            if (window.api.openCleanmgr) window.api.openCleanmgr();
            else window.api.runCommand('start cleanmgr.exe /d C:');
            toast('info', 'Limpeza de Disco', 'Janela nativa de limpeza de disco iniciada.');
          };
          overlay.querySelector('#btn-disk-sense').onclick = () => {
            if (window.api.openStorageSense) window.api.openStorageSense();
            else window.api.runCommand('start ms-settings:storagesense');
            toast('info', 'Configurações', 'Configurações de armazenamento abertas.');
          };

          overlay.onclick = (e) => {
            if (e.target === overlay) close();
          };

          addToHistory(title, 'Análise de Espaço em Disco', true, icon);
        } catch (err) {
          dismiss(tLoad);
          toast('error', title, 'Erro ao verificar espaço em disco: ' + err.message);
          addToHistory(title, 'Análise de Espaço em Disco', false, icon);
        }
        return;
      }

      if (special === 'add-startup-entry' || cmd === 'ADD_STARTUP_ENTRY') {
        showStartupConfiguration(title, icon);
        return;
      }

      if (special === 'rename-admin') {
        showInputModal(
          'Renomear Administrador',
          'Digite o novo nome para a conta interna Administrador (RID -500). Máximo 20 caracteres, sem símbolos inválidos.',
          'Novo nome (ex: AdminLocal)',
          async (rawName, overlay) => {
            const newName = String(rawName || '').trim();
            if (!newName || newName.length > 20 || /[\\/"\[\]:|<>+=;,?*@]/.test(newName) || newName.endsWith('.')) {
              toast('error', title, 'Nome inválido. Use até 20 caracteres sem símbolos proibidos (\\ / " [ ] : | < > + = ; , ? * @) e sem ponto final.');
              return;
            }
            const confirmed = await showConfirmActionModal({
              title: `Renomear Conta Administrador para "${newName}"?`,
              desc: `A conta interna Administrador (SID *-500) será renomeada para "${newName}".`,
              warning: 'Anote o novo nome! Scripts, tarefas agendadas ou acessos remotos que referenciem o nome antigo precisarão ser atualizados.',
              confirmLabel: 'Confirmar Renomeação',
              danger: true
            });
            if (!confirmed) return;

            const modal = transitionModalToExecution(overlay, title, 'Renomeando conta interna Administrador...');
            const safeNew = newName.replace(/'/g, "''");
            const result = await runPs(`
              $ErrorActionPreference = 'Stop'
              $admin = Get-LocalUser | Where-Object { $_.SID.Value -like '*-500' } | Select-Object -First 1
              if (-not $admin) { throw 'Conta interna Administrador (RID -500) não encontrada.' }
              if ($admin.Name -ieq '${safeNew}') { throw 'A conta já possui este nome.' }
              if (Get-LocalUser -Name '${safeNew}' -ErrorAction SilentlyContinue) { throw 'Já existe um usuário local com este nome.' }
              $oldName = $admin.Name
              Rename-LocalUser -Name $oldName -NewName '${safeNew}' -ErrorAction Stop
              Write-Output ("Conta renomeada com sucesso: " + $oldName + " -> ${safeNew}")
            `);

            if (result && result.success) {
              modal.setStatus(`Conta renomeada para ${newName}!`, true);
              addToHistory(title, `Rename-LocalUser -> ${newName}`, true, icon);
            } else {
              modal.setStatus('Erro ao renomear conta.', false);
              addToHistory(title, `Rename-LocalUser -> ${newName}`, false, icon);
            }
            modal.setLog(result?.output || 'Verifique se você possui permissões de Administrador.');
          }
        )
        return
      }
      
      if (special === 'rename-pc') {
        showInputModal(
          'Renomear Computador',
          'Digite o novo nome NetBIOS/DNS do computador (1 a 15 caracteres: letras, números e hífen). Requer reinicialização.',
          'Novo nome (ex: PC-ESCRITORIO)',
          async (rawName, overlay) => {
            const newName = String(rawName || '').trim();
            if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,13}[A-Za-z0-9])?$/.test(newName) || /^\d+$/.test(newName)) {
              toast('error', title, 'Nome de PC inválido. Use de 1 a 15 caracteres (letras, números e hífen), sem iniciar/terminar com hífen e não apenas números.');
              return;
            }
            const confirmed = await showConfirmActionModal({
              title: `Renomear Computador para "${newName}"?`,
              desc: `O nome do computador na rede será alterado para "${newName}" usando Rename-Computer.`,
              warning: 'A alteração terá efeito completo após reiniciar o Windows. Se o computador estiver em um domínio AD, use as configurações de domínio.',
              confirmLabel: 'Renomear Computador',
              danger: false
            });
            if (!confirmed) return;

            const modal = transitionModalToExecution(overlay, title, 'Renomeando computador...');
            const safeNew = newName.replace(/'/g, "''");
            const result = await runPs(`
              $ErrorActionPreference = 'Stop'
              if ($env:COMPUTERNAME -ieq '${safeNew}') { throw 'O computador já possui este nome.' }
              Rename-Computer -NewName '${safeNew}' -Force -ErrorAction Stop
              Write-Output ("Computador renomeado com sucesso para '${safeNew}'. Reinicie o Windows para aplicar a alteração.")
            `);

            if (result && result.success) {
              modal.setStatus(`PC renomeado para ${newName}! Reinicie o sistema.`, true);
              addToHistory(title, `Rename-Computer -NewName ${newName}`, true, icon);
            } else {
              modal.setStatus('Erro ao renomear computador.', false);
              addToHistory(title, `Rename-Computer -NewName ${newName}`, false, icon);
            }
            modal.setLog(result?.output || 'Falha ao renomear o computador.');
          }
        )
        return
      }
      
      if (special === 'add-user') {
        showInputModal('Novo Usuário', 'Digite o nome do novo usuário local (máx. 20 caracteres, sem símbolos inválidos).', 'Nome de usuário', (rawUserName, overlay) => {
          const userName = String(rawUserName || '').trim();
          if (!userName || userName.length > 20 || /[\\/"\[\]:|<>+=;,?*@]/.test(userName) || userName.endsWith('.')) {
            toast('error', title, 'Nome de usuário inválido. Use até 20 caracteres sem símbolos proibidos e sem ponto final.');
            return;
          }
          showChoiceModal('Senha', 'Este usuário terá uma senha?', [
            { label: 'Sim', value: true, primary: true },
            { label: 'Não', value: false, primary: false }
          ], (hasPassword, overlay) => {
            const getPrivilege = (password = '', overlay) => {
              showChoiceModal('Privilégios', 'Qual o nível de acesso deste usuário?', [
                { label: 'Administrador', value: 'admin', primary: true },
                { label: 'Usuário Comum', value: 'user', primary: false }
              ], async (privilege, overlay) => {
                const modal = transitionModalToExecution(overlay, title, 'Criando usuário local...');
                const safeUser = userName.replace(/'/g, "''");
                const safePass = String(password || '').replace(/'/g, "''");
                const isAdminPriv = privilege === 'admin';

                const result = await runPs(`
                  $ErrorActionPreference = 'Stop'
                  if (Get-LocalUser -Name '${safeUser}' -ErrorAction SilentlyContinue) {
                    throw "Já existe um usuário local chamado '${safeUser}'."
                  }
                  if ('${safePass}'.Length -gt 0) {
                    $sec = ConvertTo-SecureString -String '${safePass}' -AsPlainText -Force
                    New-LocalUser -Name '${safeUser}' -Password $sec -ErrorAction Stop | Out-Null
                  } else {
                    New-LocalUser -Name '${safeUser}' -NoPassword -ErrorAction Stop | Out-Null
                  }
                  if (${isAdminPriv ? '$true' : '$false'}) {
                    Add-LocalGroupMember -SID 'S-1-5-32-544' -Member '${safeUser}' -ErrorAction Stop
                    Write-Output ("Usuário '${safeUser}' criado e adicionado ao grupo Administradores (S-1-5-32-544) com sucesso.")
                  } else {
                    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member '${safeUser}' -ErrorAction SilentlyContinue
                    Write-Output ("Usuário comum '${safeUser}' criado com sucesso.")
                  }
                `);

                if (result && result.success) {
                  modal.setStatus(`Usuário ${userName} criado com sucesso!`, true);
                  addToHistory(title, `New-LocalUser "${userName}" (${isAdminPriv ? 'Admin' : 'Comum'})`, true, icon);
                } else {
                  modal.setStatus('Erro ao criar usuário.', false);
                  addToHistory(title, `New-LocalUser "${userName}"`, false, icon);
                }
                modal.setLog(result?.output || 'Verifique se o aplicativo está sendo executado como Administrador e se a senha atende à política do Windows.');
              }, overlay);
            };

            if (hasPassword) {
              showInputModal('Definir Senha', 'Digite a senha para o novo usuário.', 'Senha', (password, overlay) => {
                getPrivilege(password, overlay);
              }, 'password', overlay);
            } else {
              getPrivilege('', overlay);
            }
          }, overlay);
        });
        return;
      }

      if (special === 'delete-user') {
        setToolCardDisabled(btn, true)

        const tLoad = toast('loading', title, 'Buscando usuários ativos...')
        const listResult = await window.api.listDeletableUsers()
        dismiss(tLoad)

        setToolCardDisabled(btn, false)

        if (!listResult.success) {
          toast('error', title, `Não foi possível listar usuários.<br><small>${escapeHtml(listResult.output || 'Execute o ThunderTools como Administrador.')}</small>`)
          addToHistory(title, 'Listar usuários para exclusão', false, icon)
          return
        }

        const deletableUsers = (listResult.users || []).filter(u => u && u.isDeletable !== false)
        if (!deletableUsers.length) {
          toast('warning', title, 'Nenhum usuário local ativo pode ser excluído. Administrador, usuário atual, último Administrador e contas padrão do Windows estão protegidos.')
          addToHistory(title, 'Listar usuários para exclusão', true, icon)
          return
        }

        showDeleteUserModal(deletableUsers, listResult.currentUser, async (selectedUser, overlay) => {
          const modal = transitionModalToExecution(overlay, title, `Excluindo ${selectedUser}...`);
          const result = await window.api.deleteLocalUser(selectedUser)

          const historyCmd = `Excluir usuário: ${selectedUser}`
          if (result.success) {
            modal.setStatus(`Usuário ${selectedUser} excluído!`, true);
            addToHistory(title, historyCmd, true, icon)
          } else {
            modal.setStatus('Erro ao excluir usuário.', false);
            addToHistory(title, historyCmd, false, icon)
          }
          modal.setLog(result.output);
        })
        return
      }

      if (special === 'list-installed-programs') {
        const tLoad = toast('loading', title, 'Buscando programas instalados (pode levar alguns segundos)...')
        const programs = await runPsJson(`
          $paths = @(
            'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
            'HKLM:\\Software\\Wow6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
            'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
          )
          $apps = @(Get-ItemProperty $paths -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -and $_.SystemComponent -ne 1 -and $_.ParentKeyName -eq $null } |
            ForEach-Object {
              $date = $_.InstallDate
              if (-not $date -and $_.InstallLocation -and (Test-Path -LiteralPath $_.InstallLocation)) {
                try { $date = (Get-Item -LiteralPath $_.InstallLocation).CreationTime.ToString('yyyyMMdd') } catch {}
              }
              [PSCustomObject]@{
                DisplayName = $_.DisplayName
                DisplayVersion = $_.DisplayVersion
                Publisher = $_.Publisher
                InstallDate = $date
                InstallLocation = $_.InstallLocation
                UninstallString = $_.UninstallString
              }
            })
          ConvertTo-Json -InputObject $apps -Compress
        `, [])
        dismiss(tLoad)

        if (Array.isArray(programs) && programs.length > 0) {
          showInstalledProgramsModal(programs)
          addToHistory(title, 'Listar programas instalados', true, icon)
        } else {
          toast('warning', title, 'Nenhum programa instalado pôde ser listado.')
          addToHistory(title, 'Listar programas instalados', false, icon)
        }
        return
      }


      if (special === 'startup-apps') {
        const tLoad = toast('loading', title, 'Abrindo a janela nativa de inicializa??o do Windows...')
        const result = await window.api.runCommand('start ms-settings:startupapps')
        dismiss(tLoad)

        if (result.success) {
          toast('success', title, 'Janela de inicializa??o aberta no Windows.')
          addToHistory(title, 'Abrir Programas de Inicializa??o', true, icon)
        } else {
          toast('error', title, 'N?o foi poss?vel abrir a janela nativa de inicializa??o.')
          addToHistory(title, 'Abrir Programas de Inicializa??o', false, icon)
        }
        return
      }

      if (special === 'convert-to-local') {
        const tLoad = toast('loading', title, 'Buscando usuários disponíveis...');
        const userResult = await window.api.runCommand('net user');
        dismiss(tLoad);

        if (userResult.success) {
          const users = userResult.output.trim().split(/\r?\n/).filter(l => {
            const t = l.trim();
            return t && !/accounts for|Contas de|Cuentas de|para\s+\\\\|usu.rio/i.test(t) && !/^-+$/.test(t) && !/conclu.*do|completed|.*xito|success/i.test(t);
          }).flatMap(l => l.match(/\S+/g) || [])
            .filter(u => !isInternalWindowsUser(u));
            
          const options = users.map(u => ({ label: u, value: u, primary: true }));

          // Adiciona opção de cancelar para não travar o usuário
          options.push({ label: 'Cancelar', value: null, primary: false });

          showChoiceModal('Selecionar Usuário', 'Escolha a conta que deseja transformar em local:', options, async (selectedUser, overlay) => {
            if (!selectedUser) { overlay.remove(); return; } // Se cancelar ou fechar, não faz nada
            const modal = transitionModalToExecution(overlay, title, 'Abrindo configurações...');
            
            // Abre a página de configurações de conta do Windows
            await window.api.runCommand('start ms-settings:yourinfo');

            modal.setStatus('Configurações abertas', true);
            modal.setLog('Siga as instruções do Windows para converter sua conta para local.');
            addToHistory(title, `Conversão Local: ${selectedUser}`, true, icon);
          });
        } else {
          toast('error', title, 'Não foi possível listar os usuários.');
        }
        return;
      }

      if (special === 'add-net-cred') {
        showInputModal('Endereço da Rede', 'Digite o IP ou nome do computador (ex: 192.168.1.10)', 'IP ou Nome do PC', (rawTarget, overlay) => {
          const target = String(rawTarget || '').trim();
          if (!target) { toast('error', title, 'Informe um endereço de rede válido.'); return; }
          showInputModal('Usuário', 'Digite o usuário (ex: Administrador ou Nome-PC\\Usuario)', 'Usuário', (rawUser, overlay) => {
            const username = String(rawUser || '').trim();
            if (!username) { toast('error', title, 'Informe um nome de usuário válido.'); return; }
            showInputModal('Senha', `Digite a senha para ${username}`, 'Senha', async (password, overlay) => {
              const modal = transitionModalToExecution(overlay, title, 'Adicionando credencial...');
              const safeTarget = target.replace(/'/g, "''");
              const safeUser = username.replace(/'/g, "''");
              const safePass = String(password || '').replace(/'/g, "''");
              const result = await runPs(`
                $out = (& cmdkey.exe "/add:${safeTarget}" "/user:${safeUser}" "/pass:${safePass}" 2>&1 | Out-String).Trim()
                Write-Output $out
                exit $LASTEXITCODE
              `);

              if (result && result.success) {
                modal.setStatus(`Credencial para ${target} adicionada!`, true);
                addToHistory(title, `cmdkey /add:"${target}" /user:"${username}" /pass:*******`, true, icon);
              } else {
                modal.setStatus('Erro ao adicionar credencial', false);
                addToHistory(title, `cmdkey /add:"${target}" ...`, false, icon);
              }
              modal.setLog(result?.output || 'Falha ao adicionar credencial.');
            }, 'password', overlay);
          }, 'text', overlay);
        });
        return;
      }

      if (special === 'edit-net-cred') {
        const tList = toast('loading', title, 'Buscando credenciais...');
        const listResult = await window.api.runCommand('cmdkey /list');
        dismiss(tList);

        if (!listResult.success) {
          toast('error', title, 'Erro ao listar credenciais.');
          return;
        }

        const lines = listResult.output.split(/\r?\n/);
        const targets = lines
          .map(line => {
            const trimmed = line.trim();
            if (trimmed.startsWith('Target:') || trimmed.startsWith('Destino:')) {
              const raw = trimmed.split(':').slice(1).join(':').trim();
              let clean = raw;
              if (clean.toLowerCase().includes('target=')) {
                clean = clean.split(/target=/i).pop().trim();
              }
              return { raw, clean };
            }
            return null;
          })
          .filter(item => {
            if (!item || !item.clean) return false;
            const systemPatterns = [
              /MicrosoftAccount:/i,
              /Virtualapp\/DidLogical/i,
              /WindowsLive:/i,
              /SSO_POP_/i,
              /^LegacyGeneric:target=/i,
              /WorkplaceJoin/i,
              /OneDrive|MicrosoftOffice|msteams|WindowsLive|LiveDeviceID/i,
              /^[0-9a-f]{8}-[0-9a-f]{4}/i
            ];
            return !systemPatterns.some(pattern => pattern.test(item.raw));
          });

        if (targets.length === 0) {
          toast('warning', title, 'Nenhuma credencial de rede editável encontrada.');
          return;
        }

        const options = targets.map(t => ({ label: t.clean, value: t.clean, primary: true }));
        options.push({ label: 'Cancelar', value: null, primary: false });

        showChoiceModal('Selecionar Credencial', 'Escolha qual destino deseja editar:', options, (target, overlay) => {
          if (!target) { overlay.remove(); return; }
          showInputModal('Novo Usuário', `Digite o novo usuário para ${target}`, 'Usuário', (rawUser, overlay) => {
            const username = String(rawUser || '').trim();
            if (!username) { toast('error', title, 'Informe um usuário válido.'); return; }
            showInputModal('Nova Senha', `Digite a nova senha para ${username}`, 'Senha', async (password, overlay) => {
              const modal = transitionModalToExecution(overlay, title, 'Atualizando credencial...');
              const safeTarget = String(target).replace(/'/g, "''");
              const safeUser = username.replace(/'/g, "''");
              const safePass = String(password || '').replace(/'/g, "''");
              const result = await runPs(`
                $out = (& cmdkey.exe "/add:${safeTarget}" "/user:${safeUser}" "/pass:${safePass}" 2>&1 | Out-String).Trim()
                Write-Output $out
                exit $LASTEXITCODE
              `);

              if (result && result.success) {
                modal.setStatus(`Credencial para ${target} atualizada!`, true);
                addToHistory(title, `cmdkey /add:"${target}" /user:"${username}" /pass:*******`, true, icon);
              } else {
                modal.setStatus('Erro ao atualizar credencial', false);
                addToHistory(title, `cmdkey /add:"${target}" ...`, false, icon);
              }
              modal.setLog(result?.output || 'Falha ao atualizar credencial.');
            }, 'password', overlay);
          }, 'text', overlay);
        });
        return;
      }

      if (special === 'delete-net-cred') {
        const tList = toast('loading', title, 'Buscando credenciais...');
        const listResult = await window.api.runCommand('cmdkey /list');
        dismiss(tList);

        if (!listResult.success) {
          toast('error', title, 'Erro ao listar credenciais.');
          return;
        }

        const lines = listResult.output.split(/\r?\n/);
        const targets = lines
          .map(line => {
            const trimmed = line.trim();
            if (trimmed.startsWith('Target:') || trimmed.startsWith('Destino:')) {
              const raw = trimmed.split(':').slice(1).join(':').trim();
              let clean = raw;
              if (clean.toLowerCase().includes('target=')) {
                clean = clean.split(/target=/i).pop().trim();
              }
              return { raw, clean };
            }
            return null;
          })
          .filter(item => {
            if (!item || !item.clean) return false;
            const systemPatterns = [
              /MicrosoftAccount:/i,
              /Virtualapp\/DidLogical/i,
              /WindowsLive:/i,
              /SSO_POP_/i,
              /^LegacyGeneric:target=/i,
              /WorkplaceJoin/i,
              /OneDrive|MicrosoftOffice|msteams|WindowsLive|LiveDeviceID/i,
              /^[0-9a-f]{8}-[0-9a-f]{4}/i
            ];
            return !systemPatterns.some(pattern => pattern.test(item.raw));
          });

        if (targets.length === 0) {
          toast('warning', title, 'Nenhuma credencial de rede encontrada para excluir.');
          return;
        }

        const options = targets.map(t => ({ label: t.clean, value: t.clean, primary: true }));
        options.push({ label: 'Cancelar', value: null, primary: false });

        showChoiceModal('Excluir Credencial', 'Selecione qual credencial deseja remover permanentemente:', options, async (target, overlay) => {
          if (!target) { overlay.remove(); return; }
          const confirmed = await showConfirmActionModal({
            title: `Excluir Credencial "${target}"?`,
            desc: `A credencial armazenada no Cofre do Windows para "${target}" será removida permanentemente.`,
            warning: 'Você precisará informar novamente usuário e senha ao reconectar a este destino.',
            confirmLabel: 'Excluir Credencial',
            danger: true
          });
          if (!confirmed) { overlay.remove(); return; }

          const modal = transitionModalToExecution(overlay, title, `Removendo ${target}...`);
          const safeTarget = String(target).replace(/'/g, "''");
          const result = await runPs(`
            $out = (& cmdkey.exe "/delete:${safeTarget}" 2>&1 | Out-String).Trim()
            Write-Output $out
            exit $LASTEXITCODE
          `);

          if (result && result.success) {
            modal.setStatus(`Credencial ${target} removida!`, true);
            addToHistory(title, `cmdkey /delete:"${target}"`, true, icon);
          } else {
            modal.setStatus('Erro ao remover credencial', false);
            addToHistory(title, `cmdkey /delete:"${target}"`, false, icon);
          }
          modal.setLog(result?.output || 'Falha ao remover credencial.');
        });
        return;
      }

      if (special === 'ping-specific') {
        const { showPingModal } = await import('./pingModal.js');
        showPingModal({ toast, addToHistory });
        return;
      }

      if (special === 'network-info' || (cmd && cmd.trim() === 'ipconfig /all')) {
        const { showNetworkInfoModal } = await import('./networkInfoModal.js');
        showNetworkInfoModal({ toast, addToHistory });
        return;
      }

      if (special === 'ram-info' || (cmd && cmd.includes('Win32_PhysicalMemory') && !cmd.includes('SMART_RAM_CLEANER')) || (title && title.includes('Info de Memória RAM'))) {
        showRamInfoModal({ toast, addToHistory });
        return;
      }

      if (special === 'network-speed-test' || (cmd && cmd.trim() === 'NETWORK_SPEED_TEST')) {
        const { showSpeedTestModal } = await import('./speedTestModal.js');
        showSpeedTestModal({ toast, addToHistory });
        return;
      }

      if (special === 'printer-agent-settings' || cmd === 'PRINTER_AGENT_SETTINGS') {
        try {
          await openSpoolerAgentSettingsModal();
        } catch (err) {
          toast('error', 'Configurações do Agente', err instanceof Error ? err.message : String(err));
        }
        return;
      }

      if (special === 'printer-head-maintenance' || cmd === 'PRINTER_HEAD_MAINTENANCE') {
        await openPrinterMaintenanceWindow(false);
        return;
      }

      if (special === 'printer-manager-pro' || cmd === 'PRINTER_MANAGER_PRO') {
        showPrinterManagerModal({ toast, addToHistory });
        return;
      }

      if (special === 'wu-pause-manager' || cmd === 'WU_PAUSE_MANAGER') {
        showWindowsUpdatePauseModal({ toast, addToHistory });
        return;
      }

      if (special === 'wu-history-kbs' || cmd === 'WU_HISTORY_KBS') {
        showInstalledUpdatesModal({ toast, addToHistory });
        return;
      }

      if (special === 'smart-ram-cleaner' || cmd === 'SMART_RAM_CLEANER') {
        const tRam = toast('loading', 'Limpador Inteligente de RAM', 'Otimizando Working Set dos processos em segundo plano...');
        const ramInfo = await runPsJson(`
          $osBefore = Get-CimInstance Win32_OperatingSystem
          $freeBefore = [math]::Round($osBefore.FreePhysicalMemory / 1024, 0)
          $code = @'
using System;
using System.Runtime.InteropServices;
public class MemClean {
  [DllImport("psapi.dll")]
  public static extern int EmptyWorkingSet(IntPtr hwProc);
}
'@
          Add-Type -TypeDefinition $code -ErrorAction SilentlyContinue
          $trimmed = 0
          Get-Process | ForEach-Object {
            try { if ($_.Handle -ne [IntPtr]::Zero -and [MemClean]::EmptyWorkingSet($_.Handle) -ne 0) { $trimmed++ } } catch {}
          }
          [System.GC]::Collect()
          Start-Sleep -Milliseconds 400
          $osAfter = Get-CimInstance Win32_OperatingSystem
          $freeAfter = [math]::Round($osAfter.FreePhysicalMemory / 1024, 0)
          $freed = [math]::Max(0, ($freeAfter - $freeBefore))
          [PSCustomObject]@{
            BeforeMB = $freeBefore
            AfterMB = $freeAfter
            FreedMB = $freed
            Trimmed = $trimmed
          } | ConvertTo-Json -Compress
        `, null);
        if (ramInfo && typeof ramInfo.AfterMB === 'number') {
          const msg = ramInfo.FreedMB > 0
            ? `🟢 Memória otimizada! <strong>+${ramInfo.FreedMB} MB</strong> liberados (${ramInfo.Trimmed || 0} processos • Livre agora: ${ramInfo.AfterMB} MB).`
            : `🟢 Working Sets verificados em ${ramInfo.Trimmed || 0} processos (${ramInfo.AfterMB} MB livres agora).`;
          updateToast(tRam, 'success', 'Limpador Inteligente de RAM', msg);
          addToHistory(`Limpador Inteligente de RAM (${ramInfo.FreedMB > 0 ? '+' + ramInfo.FreedMB + ' MB' : 'Otimizado'})`, 'SMART_RAM_CLEANER', true, 'cpu');
        } else {
          updateToast(tRam, 'warning', 'Limpador Inteligente de RAM', '⚠ Otimização executada, mas não foi possível medir o ganho de memória.');
          addToHistory('Limpador Inteligente de RAM', 'SMART_RAM_CLEANER', true, 'cpu');
        }
        return;
      }

      if (special === 'top-processes-modal' || cmd === 'TOP_PROCESSES_MODAL') {
        showTopProcessesModal({ toast, addToHistory });
        return;
      }

      if (special === 'visual-effects-modal' || cmd === 'VISUAL_EFFECTS_MODAL') {
        showVisualEffectsModal({ toast, addToHistory });
        return;
      }

      if (special === 'smart-health-modal' || cmd === 'SMART_HEALTH_MODAL') {
        showSmartHealthModal({ toast, addToHistory });
        return;
      }

      if (special === 'storage-scanner-modal' || cmd === 'STORAGE_SCANNER_MODAL') {
        showStorageScannerModal({ toast, addToHistory });
        return;
      }

      if (special === 'toggle-hibernation' || cmd === 'TOGGLE_HIBERNATION') {
        showChoiceModal(
          'Gerenciar Hibernação (hiberfil.sys)',
          'Desativar a hibernação remove o arquivo oculto hiberfil.sys da raiz do disco C:, liberando espaço no SSD (também desativa a Inicialização Rápida).',
          [
            { label: 'Desativar Hibernação (Liberar espaço no SSD)', value: 'off', primary: true },
            { label: 'Reativar Hibernação e Inicialização Rápida', value: 'on', primary: false }
          ],
          async (choice, overlay) => {
            overlay.remove();
            if (!choice) return;
            const hibCmd = choice === 'off' ? 'powercfg /h off' : 'powercfg /h on';
            const tHib = toast('loading', 'Hibernação', choice === 'off' ? 'Desativando hibernação...' : 'Reativando hibernação...');
            const res = await window.api.runCommand(hibCmd);
            dismiss(tHib);
            if (res && res.success) {
              toast('success', 'Hibernação', choice === 'off' ? '🟢 Hibernação desativada e hiberfil.sys removido!' : '🟢 Hibernação reativada com sucesso.');
              addToHistory(choice === 'off' ? 'Desativar Hibernação (Liberar GBs)' : 'Reativar Hibernação', hibCmd, true, 'moon');
            } else {
              toast('error', 'Hibernação', `❌ Não foi possível alterar a hibernação: ${escapeHtml(res?.output || 'Verifique permissões de Administrador ou suporte do hardware.')}`);
              addToHistory(choice === 'off' ? 'Desativar Hibernação' : 'Reativar Hibernação', hibCmd, false, 'moon');
            }
          }
        );
        return;
      }

      if (special === 'wifi-passwords-modal' || cmd === 'WIFI_PASSWORDS_MODAL') {
        showWifiPasswordsModal({ toast, addToHistory });
        return;
      }

      if (special === 'dns-benchmark-modal' || cmd === 'DNS_BENCHMARK_MODAL') {
        showDnsBenchmarkModal({ toast, addToHistory });
        return;
      }

      if (special === 'lan-scanner-modal' || cmd === 'LAN_SCANNER_MODAL') {
        showLanScannerModal({ toast, addToHistory });
        return;
      }

      if (special === 'battery-health-modal' || cmd === 'BATTERY_HEALTH_MODAL') {
        showBatteryHealthModal({ toast, addToHistory });
        return;
      }

      if (special === 'ultimate-performance' || cmd === 'ACTIVATE_ULTIMATE_PERFORMANCE') {
        showUltimatePerformanceModal({ toast, addToHistory });
        return;
      }

      if (special === 'advanced-reboot-modal' || cmd === 'ADVANCED_REBOOT_MODAL') {
        showAdvancedRebootModal({ toast, addToHistory });
        return;
      }

      if (special === 'bsod-analyzer-modal' || cmd === 'BSOD_ANALYZER_MODAL') {
        showBsodAnalyzerModal({ toast, addToHistory });
        return;
      }

      if (special === 'driver-backup-modal' || cmd === 'DRIVER_BACKUP_MODAL' || (cmd && cmd.includes('Export-WindowsDriver')) || (title && title.includes('Backup') && title.includes('Drivers'))) {
        const { showDriverBackupModal } = await import('./driverBackupModal.js');
        showDriverBackupModal({ toast, addToHistory });
        return;
      }

      if (special === 'privacy-debloat-panel' || cmd === 'PRIVACY_DEBLOAT_PANEL') {
        showPrivacyDebloatModal({ toast, addToHistory });
        return;
      }

      if (special === 'audit-ports-processes' || cmd === 'AUDIT_PORTS_PROCESSES') {
        showPortsProcessAuditModal({ toast, addToHistory });
        return;
      }

      if (special === 'hosts-manager' || cmd === 'HOSTS_MANAGER') {
        showHostsManagerModal({ toast, addToHistory });
        return;
      }

      if (special === 'manage-startup-full' || cmd === 'MANAGE_STARTUP_FULL') {
        showFullStartupManagerModal({
          toast,
          addToHistory,
          onAddStartup: () => showStartupConfiguration('Iniciar com o Windows', 'rocket')
        });
        return;
      }

      if (special === 'manage-restore-points' || cmd === 'MANAGE_RESTORE_POINTS') {
        showRestorePointsModal({ toast, addToHistory });
        return;
      }

      if (special === 'remove-uwp-bloatware' || cmd === 'REMOVE_UWP_BLOATWARE') {
        showUwpBloatwareModal({ toast, addToHistory });
        return;
      }

      if (special === 'clear-print-queue') {
        const tSp = toast('loading', title, 'Parando spooler, limpando fila de impressão e reiniciando serviço...');
        const spRes = await runPsJson(`
          $removed = 0; $err = $null
          try {
            Stop-Service -Name Spooler -Force -ErrorAction SilentlyContinue
            Start-Sleep -Milliseconds 400
            $dir = "$env:SystemRoot\\System32\\spool\\PRINTERS"
            if (Test-Path -LiteralPath $dir) {
              Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue | Where-Object { -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } | ForEach-Object {
                try { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction Stop; $removed++ } catch {}
              }
            }
          } catch { $err = $_.Exception.Message }
          finally {
            try { Start-Service -Name Spooler -ErrorAction Stop } catch { if (-not $err) { $err = $_.Exception.Message } }
          }
          $st = (Get-Service -Name Spooler -ErrorAction SilentlyContinue).Status.ToString()
          [PSCustomObject]@{ ok = ($st -eq 'Running' -and -not $err); removed = $removed; status = $st; err = $err } | ConvertTo-Json -Compress
        `, { ok: false, removed: 0, status: 'Unknown', err: 'Falha ao comunicar com o Spooler.' });
        dismiss(tSp);
        if (spRes && spRes.ok) {
          toast('success', title, `🟢 Fila limpa (${spRes.removed} arquivo(s) removido(s)) e serviço Spooler confirmado em execução.`);
          addToHistory(title, 'Limpar fila de impressão (try/finally)', true, icon);
        } else {
          toast('error', title, `❌ Falha ao restaurar Spooler (status: ${escapeHtml(spRes?.status || 'desconhecido')}). ${escapeHtml(spRes?.err || '')}`);
          addToHistory(title, 'Limpar fila de impressão', false, icon);
        }
        return;
      }

      if (special === 'fix-printer-0x11b') {
        showChoiceModal(
          'Erro de Impressora em Rede (0x0000011b / 0x00000709)',
          'A correção define RpcAuthnLevelPrivacyEnabled = 0 (reduz a criptografia RPC do Spooler para compatibilidade com impressoras compartilhadas). Você também pode reverter para o padrão seguro (1).',
          [
            { label: 'Aplicar Correção de Compatibilidade (Valor = 0) e Reiniciar Spooler', value: 'apply', primary: true },
            { label: 'Reverter para Padrão Seguro da Microsoft (Valor = 1)', value: 'revert', primary: false }
          ],
          async (choice, overlay) => {
            overlay.remove();
            if (!choice) return;
            const val = choice === 'apply' ? 0 : 1;
            const tFix = toast('loading', title, choice === 'apply' ? 'Aplicando correção RPC e reiniciando Spooler...' : 'Revertendo para padrão seguro e reiniciando Spooler...');
            const res = await runPs(`
              $ErrorActionPreference = 'Stop'
              $printKey = 'HKLM:\\System\\CurrentControlSet\\Control\\Print'
              if (-not (Test-Path $printKey)) { New-Item -Path $printKey -Force | Out-Null }
              Set-ItemProperty -Path $printKey -Name 'RpcAuthnLevelPrivacyEnabled' -Value ${val} -Type DWord -Force
              Restart-Service -Name Spooler -Force -ErrorAction Stop
              Write-Output "OK"
            `);
            dismiss(tFix);
            if (res && res.success) {
              toast('success', title, choice === 'apply'
                ? '🟢 Correção 0x0000011b aplicada (RpcAuthnLevelPrivacyEnabled = 0) e Spooler reiniciado!'
                : '🟢 Padrão seguro restaurado (RpcAuthnLevelPrivacyEnabled = 1) e Spooler reiniciado!');
              addToHistory(title, `RpcAuthnLevelPrivacyEnabled = ${val}`, true, icon);
            } else {
              toast('error', title, `❌ Falha ao configurar registro/Spooler: ${escapeHtml(res?.output || 'Verifique privilégios de Administrador.')}`);
              addToHistory(title, `RpcAuthnLevelPrivacyEnabled = ${val}`, false, icon);
            }
          }
        );
        return;
      }

      if (special === 'reset-windows-update') {
        const confirmed = await showConfirmActionModal({
          title: 'Resetar Cache do Windows Update?',
          desc: 'Esta ação pausa temporariamente os serviços wuauserv, cryptSvc, bits e msiserver, renomeia SoftwareDistribution e catroot2 para .old e reinicia os serviços verificando o estado do serviço de criptografia.',
          warning: 'Certifique-se de que não há uma atualização crítica do Windows sendo instalada neste exato momento.',
          confirmLabel: 'Resetar Windows Update',
          danger: false
        });
        if (!confirmed) return;

        const tWu = toast('loading', title, 'Parando serviços, renomeando caches do Windows Update e restaurando serviços...');
        const wuRes = await runPsJson(`
          $err = $null
          $notes = @()
          try {
            foreach ($s in @('wuauserv','cryptSvc','bits','msiserver')) {
              Stop-Service -Name $s -Force -ErrorAction SilentlyContinue
            }
            Start-Sleep -Milliseconds 600
            $sd = "$env:SystemRoot\\SoftwareDistribution"
            $sdOld = "$env:SystemRoot\\SoftwareDistribution.old"
            if (Test-Path -LiteralPath $sd) {
              if (Test-Path -LiteralPath $sdOld) { Remove-Item -LiteralPath $sdOld -Recurse -Force -ErrorAction SilentlyContinue }
              try { Rename-Item -LiteralPath $sd -NewName 'SoftwareDistribution.old' -Force -ErrorAction Stop; $notes += 'SoftwareDistribution renomeada' }
              catch { $notes += 'SoftwareDistribution parcialmente em uso' }
            }
            $cr = "$env:SystemRoot\\System32\\catroot2"
            $crOld = "$env:SystemRoot\\System32\\catroot2.old"
            if (Test-Path -LiteralPath $cr) {
              if (Test-Path -LiteralPath $crOld) { Remove-Item -LiteralPath $crOld -Recurse -Force -ErrorAction SilentlyContinue }
              try { Rename-Item -LiteralPath $cr -NewName 'catroot2.old' -Force -ErrorAction Stop; $notes += 'catroot2 renomeada' }
              catch { $notes += 'catroot2 em uso (mantida)' }
            }
          } catch {
            $err = $_.Exception.Message
          } finally {
            foreach ($s in @('cryptSvc','bits','wuauserv')) {
              Start-Service -Name $s -ErrorAction SilentlyContinue
            }
          }
          $cryptStatus = (Get-Service -Name cryptSvc -ErrorAction SilentlyContinue).Status.ToString()
          $wuStatus = (Get-Service -Name wuauserv -ErrorAction SilentlyContinue).Status.ToString()
          [PSCustomObject]@{
            ok = ($cryptStatus -eq 'Running' -and -not $err)
            cryptStatus = $cryptStatus
            wuStatus = $wuStatus
            notes = ($notes -join '; ')
            err = $err
          } | ConvertTo-Json -Compress
        `, { ok: false, cryptStatus: 'Unknown', wuStatus: 'Unknown', notes: '', err: 'Falha ao executar script.' }, { timeoutMs: 180000 });
        dismiss(tWu);

        if (wuRes && wuRes.ok) {
          toast('success', title, `🟢 Windows Update redefinido (${escapeHtml(wuRes.notes || 'caches renovados')}). CryptSvc: ${wuRes.cryptStatus} • Update: ${wuRes.wuStatus}.`);
          addToHistory(title, 'Reset Windows Update (try/finally)', true, icon);
        } else {
          toast('error', title, `❌ Atenção: CryptSvc=${escapeHtml(wuRes?.cryptStatus || '?')}, Update=${escapeHtml(wuRes?.wuStatus || '?')}. ${escapeHtml(wuRes?.err || '')}`);
          addToHistory(title, 'Reset Windows Update', false, icon);
        }
        return;
      }

      if (special === 'high-performance-plan') {
        const tPow = toast('loading', title, 'Verificando e ativando plano Alto Desempenho...');
        const powRes = await runPsJson(`
          $hpGuid = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'
          $list = (powercfg /list 2>&1 | Out-String)
          $targetGuid = $null
          if ($list -match $hpGuid) {
            $targetGuid = $hpGuid
          } else {
            $dup = (powercfg /duplicatescheme $hpGuid 2>&1 | Out-String)
            if ($dup -match '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})') {
              $targetGuid = $Matches[1]
            }
          }
          if (-not $targetGuid) {
            $activeNow = (powercfg /getactivescheme 2>&1 | Out-String).Trim()
            [PSCustomObject]@{ ok = $false; active = $activeNow; reason = 'Plano clássico Alto Desempenho indisponível neste dispositivo (comum em notebooks com Modern Standby S0).' } | ConvertTo-Json -Compress
            exit 0
          }
          $actOut = (powercfg /setactive $targetGuid 2>&1 | Out-String)
          $code = $LASTEXITCODE
          $activeNow = (powercfg /getactivescheme 2>&1 | Out-String).Trim()
          $ok = ($code -eq 0 -and $activeNow -match [regex]::Escape($targetGuid))
          [PSCustomObject]@{ ok = [bool]$ok; guid = $targetGuid; active = $activeNow; reason = $actOut.Trim() } | ConvertTo-Json -Compress
        `, { ok: false, active: '', reason: 'Falha ao consultar planos de energia.' });
        dismiss(tPow);

        if (powRes && powRes.ok) {
          toast('success', title, `🟢 Plano Alto Desempenho ativado e confirmado! (${escapeHtml(powRes.guid)})`);
          addToHistory(title, `powercfg /setactive ${powRes.guid}`, true, icon, {
            category: 'Desempenho',
            summary: `Plano Alto Desempenho ativado e confirmado (${powRes.guid})`
          });
        } else {
          toast('warning', title, `⚠ Não foi possível ativar o plano clássico: ${escapeHtml(powRes?.reason || 'Restrição de hardware/Modern Standby.')}`);
          addToHistory(title, 'Modo Alto Desempenho (Indisponível)', false, icon, {
            category: 'Desempenho',
            status: 'warn',
            summary: powRes?.reason || 'Restrição de hardware/Modern Standby'
          });
        }
        return;
      }

      if (special === 'chkdsk-wizard') {
        showChoiceModal(
          'CHKDSK — Verificar Integridade do Disco C:',
          'Escolha o modo de verificação mais adequado. A verificação online (/scan) não exige reinicialização e é recomendada primeiro.',
          [
            { label: 'Verificação Online Rápida (chkdsk C: /scan) — Recomendado', value: 'scan', primary: true },
            { label: 'Reparar Sistema de Arquivos no Próximo Boot (chkdsk C: /f)', value: 'fix', primary: false },
            { label: 'Varredura Profunda de Setores no Boot (chkdsk C: /f /r — demorado)', value: 'deep', primary: false }
          ],
          async (mode, overlay) => {
            overlay.remove();
            if (!mode) return;
            if (mode === 'deep') {
              const okDeep = await showConfirmActionModal({
                title: 'Agendar CHKDSK Profundo (/f /r)?',
                desc: 'O comando chkdsk C: /f /r testa fisicamente cada setor do disco na próxima reinicialização.',
                warning: 'Em discos grandes ou HDDs mecânicos, esta etapa pode levar várias horas antes de o Windows iniciar novamente — não desligue o computador durante o processo.',
                confirmLabel: 'Agendar Verificação Profunda',
                danger: true
              });
              if (!okDeep) return;
            }
            const chkCmd = mode === 'scan' ? 'chkdsk C: /scan' : (mode === 'fix' ? 'chkdsk C: /f' : 'chkdsk C: /f /r');
            const tChk = toast('loading', title, mode === 'scan' ? 'Executando chkdsk C: /scan (online)...' : `Agendando ${chkCmd} para a próxima reinicialização...`);
            const res = await window.api.runCommand(chkCmd, { timeoutMs: 900000 });
            dismiss(tChk);
            const out = (res && res.output) ? res.output : '';
            const scheduled = /pr[oó]xima vez|next time the system restarts|agendad|scheduled/i.test(out);
            if (res && res.success) {
              showDetailsModal(title, out || 'Verificação concluída sem erros.', 'Verificação CHKDSK concluída', chkCmd, icon);
              addToHistory(title, chkCmd, true, icon, {
                category: 'Disco',
                summary: /nenhum problema|found no problems|sem erros/i.test(out)
                  ? 'Nenhum problema encontrado no sistema de arquivos NTFS (online).'
                  : 'Verificação CHKDSK concluída com sucesso.'
              });
            } else if (scheduled) {
              toast('warning', title, `🟡 ${chkCmd} agendado com sucesso para a próxima reinicialização do Windows.`);
              addToHistory(title, `${chkCmd} (Agendado no boot)`, true, icon, {
                category: 'Disco',
                status: 'warn',
                summary: `Agendado (${chkCmd}) para execução automática na próxima reinicialização do Windows.`
              });
            } else {
              toast('error', title, `❌ Falha ao executar ${chkCmd}: ${escapeHtml(out.slice(0, 220) || 'Verifique privilégios de Administrador.')}`);
              addToHistory(title, chkCmd, false, icon, {
                category: 'Disco',
                status: 'fail',
                summary: out.slice(0, 180) || 'Falha ao executar CHKDSK (verifique privilégios).'
              });
            }
          }
        );
        return;
      }

      if (special === 'clear-net-creds') {
        const confirmed = await showConfirmActionModal({
          title: 'Limpar Credenciais de Rede Armazenadas?',
          desc: 'Remove senhas salvas de compartilhamentos SMB, servidores e conexões RDP do Cofre de Credenciais do Windows.',
          warning: 'Contas Microsoft, OneDrive, Office, WorkplaceJoin e tokens internos do sistema serão preservados automaticamente. Ainda assim, você precisará redigitar senhas de servidores/pastas de rede.',
          confirmLabel: 'Limpar Credenciais de Rede',
          danger: true
        });
        if (!confirmed) return;

        const tCred = toast('loading', title, 'Auditando e removendo credenciais de rede...');
        const cRes = await runPsJson(`
          $lines = & cmdkey.exe /list 2>&1
          $removed = 0; $failed = 0; $preserved = 0
          foreach ($line in $lines) {
            if ($line -match '^\s*(Target|Destino):\s*(.+)$') {
              $raw = $Matches[2].Trim()
              if ($raw -match '(?i)MicrosoftAccount:|Virtualapp/DidLogical|WindowsLive:|SSO_POP_|^LegacyGeneric:target=|WorkplaceJoin|OneDrive|MicrosoftOffice|msteams|LiveDeviceID|^[0-9a-f]{8}-[0-9a-f]{4}') {
                $preserved++
                continue
              }
              $clean = if ($raw -match '(?i)target=(.+)$') { $Matches[1].Trim() } else { $raw }
              if (-not $clean) { continue }
              & cmdkey.exe "/delete:$clean" *> $null
              if ($LASTEXITCODE -eq 0) { $removed++ } else { $failed++ }
            }
          }
          [PSCustomObject]@{ removed = $removed; failed = $failed; preserved = $preserved } | ConvertTo-Json -Compress
        `, { removed: 0, failed: 0, preserved: 0 });
        dismiss(tCred);

        if (cRes.removed > 0) {
          toast('success', title, `🟢 ${cRes.removed} credencial(is) de rede removida(s) (${cRes.preserved} de sistema preservada(s)${cRes.failed > 0 ? `, ${cRes.failed} falharam` : ''}).`);
          addToHistory(title, `${cRes.removed} credencial(is) removida(s)`, true, icon);
        } else if (cRes.failed > 0) {
          toast('error', title, `❌ Não foi possível remover ${cRes.failed} credencial(is) de rede.`);
          addToHistory(title, 'Falha ao limpar credenciais', false, icon);
        } else {
          toast('info', title, `ℹ Nenhuma credencial de rede personalizada encontrada (${cRes.preserved} credencial(is) do sistema preservadas).`);
          addToHistory(title, 'Nenhuma credencial removida', true, icon);
        }
        return;
      }

      if (special === 'reboot-30s') {
        const confirmed = await showConfirmActionModal({
          title: 'Agendar Reinicialização em 30 Segundos?',
          desc: 'O computador será reiniciado em 30 segundos.',
          warning: 'Salve todos os arquivos abertos antes de confirmar. Você poderá cancelar clicando em "Cancelar Reinício" (shutdown /a).',
          confirmLabel: 'Reiniciar em 30s',
          danger: true
        });
        if (!confirmed) return;

        const rCmd = 'shutdown /r /t 30 /c "Reiniciando via ThunderTools"';
        const res = await window.api.runCommand(rCmd);
        if (res && res.success) {
          toast('warning', title, '🟡 Reinicialização agendada para 30 segundos! Clique em "Cancelar Reinício" se desejar abortar.');
          addToHistory(title, rCmd, true, icon);
        } else {
          toast('error', title, `❌ Não foi possível agendar reinicialização: ${escapeHtml(res?.output || 'Verifique se já existe um desligamento agendado.')}`);
          addToHistory(title, rCmd, false, icon);
        }
        return;
      }

      if (special === 'clean-temp-safe') {
        const tTmp = toast('loading', title, 'Limpando arquivos temporários (%TEMP% e Windows\\Temp) com proteção contra symlinks...');
        const tmpRes = await runPsJson(`
          $removed = 0; $skipped = 0; $bytes = 0L
          function Clean-SafeTemp([string]$dirPath) {
            if ([string]::IsNullOrWhiteSpace($dirPath)) { return }
            $norm = [System.IO.Path]::GetFullPath($dirPath).TrimEnd('\\')
            if ($norm.Length -le 3 -or $norm -match '^[A-Za-z]:\\\\(Windows|Windows\\\\System32|Users|Program Files)$') { return }
            if (-not (Test-Path -LiteralPath $norm)) { return }
            $ri = Get-Item -LiteralPath $norm -Force -ErrorAction SilentlyContinue
            if (-not $ri -or ($ri.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return }
            Get-ChildItem -LiteralPath $norm -Force -ErrorAction SilentlyContinue | ForEach-Object {
              if ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) { $script:skipped++; return }
              if ($_.PSIsContainer) {
                Clean-SafeTemp $_.FullName
                try {
                  if (-not (Get-ChildItem -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue)) {
                    Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop
                  }
                } catch {}
              } else {
                $sz = $_.Length
                try { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop; $script:removed++; $script:bytes += $sz } catch { $script:skipped++ }
              }
            }
          }
          $dirs = @($env:TEMP, "$env:SystemRoot\\Temp")
          foreach ($d in ($dirs | Where-Object { $_ } | Select-Object -Unique)) { Clean-SafeTemp $d }
          [PSCustomObject]@{ removed = $removed; skipped = $skipped; mb = [math]::Round($bytes / 1MB, 1) } | ConvertTo-Json -Compress
        `, { removed: 0, skipped: 0, mb: 0 });
        dismiss(tTmp);
        toast('success', title, `🟢 Limpeza segura concluída! ${tmpRes.mb} MB liberados (${tmpRes.removed} arquivo(s) removido(s)${tmpRes.skipped > 0 ? ` • ${tmpRes.skipped} em uso ignorados` : ''}). Pasta Prefetch preservada.`);
        addToHistory(title, `${tmpRes.mb} MB liberados (${tmpRes.removed} arq.)`, true, icon, {
          category: 'Disco',
          summary: `${tmpRes.mb} MB liberados (${tmpRes.removed} arquivos temporários removidos; Prefetch preservado).`
        });
        return;
      }

      if (special === 'repair-icon-cache') {
        const tIcon = toast('loading', title, 'Reconstruindo cache de ícones e reiniciando o Windows Explorer...');
        const iconRes = await runPsJson(`
          $removed = 0; $err = $null
          try {
            Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue
            Start-Sleep -Milliseconds 600
            $targets = @(
              "$env:LOCALAPPDATA\\IconCache.db",
              "$env:LOCALAPPDATA\\Microsoft\\Windows\\Explorer\\iconcache*",
              "$env:LOCALAPPDATA\\Microsoft\\Windows\\Explorer\\thumbcache*"
            )
            foreach ($pat in $targets) {
              Get-Item -Path $pat -Force -ErrorAction SilentlyContinue | Where-Object { -not $_.PSIsContainer } | ForEach-Object {
                try { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop; $removed++ } catch {}
              }
            }
          } catch { $err = $_.Exception.Message }
          finally {
            Start-Sleep -Milliseconds 300
            if (-not (Get-Process -Name explorer -ErrorAction SilentlyContinue)) {
              Start-Process explorer.exe
              Start-Sleep -Milliseconds 500
            }
          }
          $running = [bool](Get-Process -Name explorer -ErrorAction SilentlyContinue)
          [PSCustomObject]@{ ok = $running; removed = $removed; err = $err } | ConvertTo-Json -Compress
        `, { ok: false, removed: 0, err: 'Falha ao executar script.' });
        dismiss(tIcon);

        if (iconRes && iconRes.ok) {
          toast('success', title, `🟢 Cache de ícones/miniaturas limpo (${iconRes.removed} arquivo(s)) e Windows Explorer reiniciado!`);
          addToHistory(title, 'Cache de ícones reconstruído', true, icon);
        } else {
          toast('error', title, `❌ Falha ao verificar reinício do explorer.exe. ${escapeHtml(iconRes?.err || '')}`);
          addToHistory(title, 'Reparar cache de ícones', false, icon);
        }
        return;
      }

      const steps = getSteps(cmd)
      const longService = isLongServiceCommand(cmd)
      const normalizedCmd = String(cmd || '').trim().toLowerCase()

      if (longService) {
        const runningServiceWin = document.querySelector('.service-progress-window.running')
        if (runningServiceWin) {
          const runningCmd = (runningServiceWin.dataset.cmd || '').trim().toLowerCase()
          if (runningCmd && runningCmd === normalizedCmd) {
            runningServiceWin.classList.remove('minimized')
            runningServiceWin.classList.add('expanded')
            const toggleBtn = runningServiceWin.querySelector('.service-progress-toggle')
            if (toggleBtn) {
              toggleBtn.title = 'Ocultar'
              toggleBtn.innerHTML = '<i data-lucide="minimize-2"></i>'
              createLucideIcons()
            }
            toast('info', title, 'Este serviço já está em execução na janela de progresso.')
          } else {
            toast('warning', title, 'Já existe outro serviço em andamento. Aguarde a conclusão ou cancele-o antes de iniciar um novo.')
          }
          return
        }
      }

      setToolCardDisabled(btn, true)

      isCommandRunning = true;
      updateGlobalCancelButtonState();

      const trackingId = longService ? `cmd-${Date.now()}-${Math.random().toString(16).slice(2)}` : null
      const serviceWindow = longService ? createServiceProgressWindow(title, steps[0], cmd) : null
      const t = longService ? null : toast('loading', title, steps[0])
      let simulatedPercent = 0
      let hasRealProgress = false
      let stepIndex = 1
      
      const interval = setInterval(() => {
        if (!hasRealProgress && simulatedPercent < 95) {
          if (simulatedPercent < 50) {
            simulatedPercent += 2
          } else if (simulatedPercent < 80) {
            simulatedPercent += 1
          } else if (Math.random() > 0.5) {
            simulatedPercent += 1
          }
          if (serviceWindow) serviceWindow.update({ percent: simulatedPercent })
        }
      }, 800)

      const msgInterval = steps.length > 1 ? setInterval(() => {
        if (stepIndex < steps.length) {
          const nextStep = steps[stepIndex++]
          if (serviceWindow) serviceWindow.update({ message: nextStep })
          else if (t) t.querySelector('.toast-msg').textContent = nextStep
        }
      }, 2500) : null

      const removeProgressListener = trackingId && window.api.onCommandProgress
        ? window.api.onCommandProgress((data) => {
          if (data.id !== trackingId || !serviceWindow) return
          if (data.percent !== null && data.percent !== undefined) {
            hasRealProgress = true
            serviceWindow.update({ percent: data.percent, message: data.message })
          } else {
            serviceWindow.update({ message: data.message })
          }
        })
        : null

      const cmdStartedAt = Date.now()
      const result = longService ? await window.api.runTrackedCommand(cmd, trackingId) : await window.api.runCommand(cmd)
      const cmdDurationMs = Date.now() - cmdStartedAt
      clearInterval(interval)
      if (msgInterval) clearInterval(msgInterval)
      if (removeProgressListener) removeProgressListener()

      setToolCardDisabled(btn, false)

      isCommandRunning = false;
      updateGlobalCancelButtonState();

      const isLargeOutput = cmd.includes('Get-Printer') || cmd.includes('systeminfo') || 
                            cmd.includes('Uninstall') || cmd.includes('tasklist') || 
                            cmd.includes('netstat') || cmd.includes('Win32_StartupCommand') ||
                            cmd.includes('diskdrive') || cmd.includes('Win32_BIOS') ||
                            cmd.includes('Win32_PhysicalMemory') || cmd.includes('memorychip') ||
                            cmd.includes('net user') || cmd.includes('OA3xOriginalProductKey') ||
                            cmd.includes('SoftwareLicensingService') ||
                            cmd.includes('Get-PSDrive') ||
                            cmd.includes('cmdkey /list');

      if (result.success) {
        const parsed = parseOutput(cmd, result.output)
        const isActuallySuccess = parsed.type !== 'error'
        if (serviceWindow) {
          serviceWindow.finish(isActuallySuccess, parsed.msg.replace(/<[^>]*>/g, ' '))
        } else if (isLargeOutput) {
          dismiss(t)
          showDetailsModal(title, result.output, parsed.msg, cmd, icon)
        } else {
          if (t && t.parentNode) {
            updateToast(t, parsed.type, title, parsed.msg);
          } else {
            // Se o toast original foi fechado/cancelado, mostra o resultado em um novo
            toast(parsed.type, title, parsed.msg);
          }
        }
        const parsedSummaryText = reportRecorder.cleanEvidenceText(parsed.msg, 220);
        addToHistory(title, cmd, isActuallySuccess, icon, {
          summary: parsedSummaryText,
          status: parsed.type === 'warning' ? 'warn' : (isActuallySuccess ? 'ok' : 'fail'),
          durationMs: cmdDurationMs
        });
        try {
          window.dispatchEvent(new CustomEvent('tt:command-completed', {
            detail: { cmd, title, success: isActuallySuccess, cancelled: false }
          }));
        } catch (_) {}
      } else {
        if (result.cancelled) {
          const cancelMsg = '🟡 Comando cancelado pelo usuário.'
          if (serviceWindow) {
            serviceWindow.finish(false, cancelMsg)
          } else {
            toast('warning', title, cancelMsg)
          }
          addToHistory(title, cmd, 'cancelled', icon, {
            status: 'warn',
            summary: 'Execução cancelada pelo técnico antes da conclusão.',
            durationMs: cmdDurationMs
          })
          try {
            window.dispatchEvent(new CustomEvent('tt:command-completed', {
              detail: { cmd, title, success: false, cancelled: true }
            }));
          } catch (_) {}
          return
        }

        if (result.blocked) {
          const blockedMsg = result.output || 'Comando bloqueado pela política de segurança do ThunderTools.';
          if (serviceWindow) {
            serviceWindow.finish(false, blockedMsg);
          } else if (t && t.parentNode) {
            updateToast(t, 'error', title, `⛔ ${escapeHtml(blockedMsg)}`);
          } else {
            toast('error', title, `⛔ ${escapeHtml(blockedMsg)}`);
          }
          addToHistory(title, cmd, false, icon);
          try {
            window.dispatchEvent(new CustomEvent('tt:command-completed', {
              detail: { cmd, title, success: false, cancelled: false, blocked: true }
            }));
          } catch (_) {}
          return;
        }

        const parsed = parseOutput(cmd, result.output)
        // Nunca converter falha real (exit code != 0) em sucesso verde genérico.
        // Exceção estrita: CHKDSK agendado para o próximo boot (retorna exit != 0 com mensagem informativa).
        const isChkdskScheduled = /\bchkdsk\b/i.test(cmd) && /pr[oó]xima vez|next time the system restarts|agendad|scheduled/i.test(result.output || '');
        const isGeneric = parsed.msg === '🟢 Operação concluída'
        const statusType = isChkdskScheduled ? 'warning' : 'error'
        const statusMsg = isChkdskScheduled
          ? '🟡 Verificação de disco agendada para a próxima reinicialização do Windows.'
          : (isGeneric || parsed.type === 'success'
            ? `Erro na execução: ${(result.output || 'O comando retornou código de erro sem detalhes.').trim()}`
            : parsed.msg.replace(/<[^>]*>/g, ' '))
        const toastHtml = isChkdskScheduled
          ? statusMsg
          : (isGeneric || parsed.type === 'success'
            ? `❌ Erro na execução:<br><small>${escapeHtml((result.output || 'O comando retornou código de erro sem detalhes.').trim())}</small>`
            : parsed.msg)

        if (serviceWindow) {
          serviceWindow.finish(isChkdskScheduled, statusMsg)
        } else {
          if (t && t.parentNode) {
            updateToast(t, statusType, title, toastHtml);
          } else {
            toast(statusType, title, toastHtml);
          }
        }
        addToHistory(title, cmd, isChkdskScheduled, icon, {
          status: isChkdskScheduled ? 'warn' : 'fail',
          summary: reportRecorder.cleanEvidenceText(statusMsg, 220),
          durationMs: cmdDurationMs
        });
        try {
          window.dispatchEvent(new CustomEvent('tt:command-completed', {
            detail: { cmd, title, success: isChkdskScheduled, cancelled: false }
          }));
        } catch (_) {}
      }
    })
  })
  
  updateFavoriteButtons()
}

// Hidrata imediatamente apenas os ícones visíveis na abertura (< 5ms) e anexa listeners sem varrer o DOM 185x
hydrateVisibleIcons()
attachToolButtonListeners()
refreshPrinterWidgetToggle()
refreshPrinterAgentCardStatus()
scheduleIdleTabIconHydration()

// Inicializa o indicador/botão de privilégios de Administrador no cabeçalho
async function initAdminStatusButton() {
  const btn = document.getElementById('admin-status-btn');
  if (!btn || !window.api || typeof window.api.getAdminStatus !== 'function') return;

  try {
    const status = await window.api.getAdminStatus();
    if (!status) return;

    if (status.isAdmin) {
      btn.classList.remove('needs-admin');
      btn.classList.add('is-admin');
      btn.setAttribute('aria-disabled', 'true');
      btn.title = 'Executando com privilégios de Administrador';
      btn.innerHTML = '<i data-lucide="shield-check" style="width:13px;height:13px;"></i><span>Admin</span>';
      btn.style.display = 'inline-flex';
      createLucideIcons(btn);
      return;
    }

    const renderNeedsAdmin = () => {
      btn.disabled = false;
      btn.classList.remove('is-admin');
      btn.classList.add('needs-admin');
      btn.removeAttribute('aria-disabled');
      btn.title = 'Clique para reiniciar o ThunderTools com privilégios de Administrador';
      btn.innerHTML = '<i data-lucide="shield-alert" style="width:13px;height:13px;"></i><span>Executar como Admin</span>';
      btn.style.display = 'inline-flex';
      createLucideIcons(btn);
    };

    renderNeedsAdmin();

    btn.addEventListener('click', async () => {
      if (btn.disabled || typeof window.api.relaunchAsAdmin !== 'function') return;
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="loader-2" style="width:13px;height:13px;animation:spin 1s linear infinite;"></i><span>Elevando...</span>';
      createLucideIcons(btn);

      try {
        const res = await window.api.relaunchAsAdmin();
        if (res && res.success) {
          return;
        }
        renderNeedsAdmin();
        if (res && res.cancelled) {
          toast('warning', 'Privilégios de Administrador', 'A solicitação de permissão (UAC) foi cancelada.');
        } else if (!res || !res.busy) {
          toast('error', 'Falha ao Elevar Privilégios', escapeHtml(res?.error || 'Não foi possível reiniciar o ThunderTools como Administrador.'));
        }
      } catch (err) {
        renderNeedsAdmin();
        toast('error', 'Falha ao Elevar Privilégios', escapeHtml(err?.message || 'Não foi possível reiniciar o ThunderTools como Administrador.'));
      }
    });
  } catch (_) {}
}

function showAppUpdateModal(initialInfo) {
  if (window.api && typeof window.api.openAppUpdateWindow === 'function') {
    window.api.openAppUpdateWindow(initialInfo || null).catch(() => {});
  }
}

function initAppUpdateController() {
  const btn = document.getElementById('app-update-btn');
  const labelEl = document.getElementById('app-update-btn-label');
  if (!btn || !window.api || typeof window.api.checkAppUpdate !== 'function') return;

  let cachedInfo = null;

  const updateButtonVisual = (info) => {
    if (!info || !info.success) return;
    cachedInfo = info;
    const footerVerEl = document.querySelector('.tt-footer-version');
    if (footerVerEl && info.currentVersion) {
      footerVerEl.textContent = `ThunderTools v${info.currentVersion} (Windows 64-bit)`;
    }
    if (info.hasUpdate) {
      btn.classList.add('has-update');
      if (labelEl) labelEl.textContent = `v${info.currentVersion} → v${info.latestVersion}`;
      btn.title = `Nova atualização v${info.latestVersion} disponível! Clique para abrir a janela de atualização.`;
    } else {
      btn.classList.remove('has-update');
      if (labelEl) labelEl.textContent = `v${info.currentVersion}`;
      btn.title = `ThunderTools v${info.currentVersion} (atualizado) — Clique para verificar atualizações`;
    }
  };

  if (typeof window.api.onAppUpdateStatusSync === 'function') {
    window.api.onAppUpdateStatusSync((info) => {
      updateButtonVisual(info);
    });
  }

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const fresh = await window.api.checkAppUpdate(true);
      updateButtonVisual(fresh);
      showAppUpdateModal(fresh);
    } catch (err) {
      showAppUpdateModal({ success: false, currentVersion: cachedInfo?.currentVersion || '2.2.8', error: err.message });
    } finally {
      btn.disabled = false;
    }
  });

  if (typeof window.api.onTriggerUpdateAction === 'function') {
    window.api.onTriggerUpdateAction((info) => {
      showAppUpdateModal(info || cachedInfo);
    });
  }

  // Sincroniza rótulo do botão ao abrir sem duplicar o popup automático controlado pelo processo principal
  setTimeout(() => {
    window.api.checkAppUpdate(false).then(updateButtonVisual).catch(() => {});
  }, 1800);
}

// ═══════════════════════════════════════════════════════════════════════════════
// GRAVADOR DE SESSÃO DE TESTES PARA LAUDO ("Começar a registrar")
// ═══════════════════════════════════════════════════════════════════════════════

function showReportRecorderModal() {
  const existing = document.getElementById('tt-report-recorder-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-report-recorder-overlay';
  overlay.className = 'modal-overlay';

  let tickTimer = null;
  let unsubscribe = null;

  const close = () => {
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    if (typeof unsubscribe === 'function') { unsubscribe(); unsubscribe = null; }
    document.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') close();
  };

  const renderModal = () => {
    const s = reportRecorder.getSession();
    const isRec = s.active;
    const count = s.tests.length;
    const durLabel = s.startedAt ? reportRecorder.formatDurationCompact(reportRecorder.getSessionDurationMs()) : '00:00';
    const okCount = s.tests.filter(t => t.status === 'ok').length;
    const warnCount = s.tests.filter(t => t.status === 'warn').length;
    const failCount = s.tests.filter(t => t.status === 'fail').length;

    const statusBadge = (st) => {
      if (st === 'fail') return '<span style="font-size:10.5px;font-weight:700;color:#f87171;">✖ Falha</span>';
      if (st === 'warn') return '<span style="font-size:10.5px;font-weight:700;color:#fbbf24;">⚠ Alerta</span>';
      return '<span style="font-size:10.5px;font-weight:700;color:#34d399;">✔ Aprovado</span>';
    };

    const listHtml = count > 0
      ? s.tests.map((t, idx) => {
          const hhmmss = t.timestamp ? new Date(t.timestamp).toLocaleTimeString('pt-BR') : '';
          return `
            <div class="rec-test-row">
              <div style="flex:1; min-width:0;">
                <div class="rec-test-meta">
                  <span style="font-family:'Consolas',monospace;font-size:10.5px;color:#64748b;font-weight:700;">#${String(idx + 1).padStart(2, '0')}</span>
                  <span class="rec-cat-tag">${escapeHtml(t.category || 'Diagnóstico')}</span>
                  ${statusBadge(t.status)}
                  <span class="rec-test-time">${escapeHtml(hhmmss)}</span>
                </div>
                <div class="rec-test-title">${escapeHtml(t.title)}</div>
                ${t.summary ? `<div class="rec-test-summary">${escapeHtml(t.summary)}</div>` : ''}
              </div>
              <button type="button" class="rec-remove-btn" data-remove-id="${escapeHtml(t.id)}" title="Remover teste do laudo">
                <i data-lucide="x" style="width:13px;height:13px;"></i>
              </button>
            </div>
          `;
        }).join('')
      : `<div style="text-align:center; padding:22px 14px; color:#64748b; font-size:12px; line-height:1.55;">
          ${isRec
            ? '<strong>Gravando!</strong> Execute qualquer diagnóstico, limpeza, teste de rede, SMART, RAM, BSOD ou consulta na Thunder IA — tudo será capturado automaticamente aqui para o laudo.'
            : 'Nenhum teste registrado nesta sessão ainda. Clique em <strong>Começar a registrar</strong> e execute os diagnósticos desejados.'}
        </div>`;

    overlay.innerHTML = `
      <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(690px, 95vw); max-width: 690px;">
        <button type="button" class="modal-close-icon-btn" id="rec-close-x" title="Fechar (Esc)">
          <i data-lucide="x" style="width:16px;height:16px"></i>
        </button>

        <div class="details-modal-header" style="margin-bottom: 12px;">
          <div class="details-header-lead">
            <div class="details-header-icon-box${isRec ? ' is-danger' : ''}">
              <i data-lucide="${isRec ? 'radio' : 'clipboard-list'}" style="width:20px;height:20px"></i>
            </div>
            <div class="details-header-text">
              <div class="details-modal-title">
                <span>Registro de Testes para o Laudo</span>
                <span class="details-count-pill">${count} teste(s)</span>
              </div>
              <div class="details-modal-desc">
                Todos os testes e diagnósticos executados enquanto o registro estiver ativo são anexados com evidências reais nos laudos PDF e HTML.
              </div>
            </div>
          </div>
        </div>

        <div class="rec-session-banner ${isRec ? 'is-active' : ''}">
          <div style="display:flex; align-items:center; gap:10px;">
            <span class="rec-dot" style="${isRec ? '' : 'animation:none;'} background:${isRec ? '#ef4444' : (count > 0 ? '#10b981' : '#71717a')};"></span>
            <div>
              <div class="${isRec ? 'tt-rec-active-title' : 'tt-dlg-title'}" style="font-size:12.5px; font-weight:700;">
                ${isRec ? 'Registrando testes em andamento' : (count > 0 ? 'Registro pausado — testes prontos para o laudo' : 'Registro inativo')}
              </div>
              <div class="tt-dlg-muted" style="font-size:11px; font-variant-numeric:tabular-nums;">
                ${s.sessionId ? `Sessão ${escapeHtml(s.sessionId)} • ` : ''}Tempo: <strong id="rec-elapsed-clock">${escapeHtml(durLabel)}</strong> • ${okCount} aprovado(s)${warnCount ? ` • ${warnCount} alerta(s)` : ''}${failCount ? ` • ${failCount} falha(s)` : ''}
              </div>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${isRec
              ? `<button type="button" class="modal-btn secondary tt-btn-danger" id="rec-btn-stop" style="padding:7px 13px; font-size:11.5px;">
                  <i data-lucide="square" style="width:12px;height:12px;"></i> Parar registro
                </button>`
              : `<button type="button" class="modal-btn primary tt-btn-solid-danger" id="rec-btn-start" style="padding:7px 14px; font-size:11.5px;">
                  <i data-lucide="circle-dot" style="width:13px;height:13px;"></i> ${count > 0 ? 'Continuar registrando' : 'Começar a registrar'}
                </button>`}
          </div>
        </div>

        <div class="rec-session-list" id="rec-session-list">
          ${listHtml}
        </div>

        <div class="rec-manual-box">
          <div style="font-size:11px; font-weight:600; color:var(--dlg-accent); margin-bottom:7px; display:flex; align-items:center; gap:6px;">
            <i data-lucide="plus-circle" style="width:13px;height:13px;"></i>
            <span>Adicionar verificação física / observação manual à sessão</span>
          </div>
          <div style="display:grid; grid-template-columns: 1.2fr 1.3fr auto auto; gap:8px; align-items:center;">
            <input type="text" id="rec-manual-title" class="modal-input" style="margin:0; padding:7px 10px; font-size:12px;" placeholder="Ex: Troca de pasta térmica / Limpeza física" />
            <input type="text" id="rec-manual-summary" class="modal-input" style="margin:0; padding:7px 10px; font-size:12px;" placeholder="Resultado (Ex: CPU caiu de 86°C para 54°C)" />
            <select id="rec-manual-status" class="modal-input" style="margin:0; padding:7px 8px; font-size:11.5px; width:auto;">
              <option value="ok">Aprovado</option>
              <option value="warn">Alerta</option>
              <option value="fail">Falha</option>
            </select>
            <button type="button" class="modal-btn secondary" id="rec-btn-add-manual" style="padding:7px 12px; font-size:11.5px; white-space:nowrap;">Adicionar</button>
          </div>
        </div>

        <div class="details-modal-footer" style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; padding-top:12px;">
          <button type="button" class="modal-btn secondary tt-btn-danger" id="rec-btn-clear" style="padding:8px 13px; font-size:11.5px;" ${count === 0 && !isRec ? 'disabled' : ''}>
            <i data-lucide="trash-2" style="width:13px;height:13px;"></i> Limpar sessão
          </button>
          <div style="display:flex; gap:8px; align-items:center;">
            <button type="button" class="modal-btn secondary" id="rec-btn-close" style="padding:8px 15px; font-size:12px;">Fechar</button>
            <button type="button" class="modal-btn primary" id="rec-btn-open-report" style="padding:8px 16px; font-size:12px;">
              <i data-lucide="clipboard-check" style="width:14px;height:14px;"></i> Gerar Laudo / O.S.${count > 0 ? ` (${count})` : ''}
            </button>
          </div>
        </div>
      </div>
    `;

    createLucideIcons(overlay);

    overlay.querySelector('#rec-close-x')?.addEventListener('click', close);
    overlay.querySelector('#rec-btn-close')?.addEventListener('click', close);

    overlay.querySelector('#rec-btn-start')?.addEventListener('click', () => {
      reportRecorder.startRecording({ reset: false });
      toast('info', 'Registro para Laudo Ativo', 'Todos os testes executados a partir de agora serão registrados automaticamente no laudo.');
    });

    overlay.querySelector('#rec-btn-stop')?.addEventListener('click', () => {
      const updated = reportRecorder.stopRecording();
      toast('success', 'Registro Pausado', `${updated.tests.length} teste(s) salvos e prontos para inclusão no laudo.`);
    });

    overlay.querySelector('#rec-btn-clear')?.addEventListener('click', () => {
      reportRecorder.clearSession();
      toast('info', 'Sessão Limpa', 'Os testes registrados foram zerados para um novo atendimento.');
    });

    overlay.querySelector('#rec-btn-add-manual')?.addEventListener('click', () => {
      const titleEl = overlay.querySelector('#rec-manual-title');
      const sumEl = overlay.querySelector('#rec-manual-summary');
      const stEl = overlay.querySelector('#rec-manual-status');
      const tVal = titleEl ? titleEl.value.trim() : '';
      if (!tVal) {
        if (titleEl) titleEl.focus();
        return;
      }
      reportRecorder.addManualTest({
        title: tVal,
        summary: sumEl ? sumEl.value.trim() : '',
        status: stEl ? stEl.value : 'ok',
        category: 'Bancada'
      });
      toast('success', 'Observação Registrada', `"${escapeHtml(tVal)}" adicionada à sessão do laudo.`);
    });

    overlay.querySelectorAll('[data-remove-id]').forEach((rmBtn) => {
      rmBtn.addEventListener('click', () => {
        reportRecorder.removeTest(rmBtn.getAttribute('data-remove-id'));
      });
    });

    overlay.querySelector('#rec-btn-open-report')?.addEventListener('click', () => {
      close();
      showServiceOrderModal({ toast, addToHistory });
    });
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener('keydown', onKeyDown);

  document.body.appendChild(overlay);
  renderModal();
  unsubscribe = reportRecorder.subscribe(() => {
    if (document.body.contains(overlay)) renderModal();
  });
  tickTimer = setInterval(() => {
    const clockEl = overlay.querySelector('#rec-elapsed-clock');
    if (clockEl && reportRecorder.isRecording()) {
      clockEl.textContent = reportRecorder.formatDurationCompact(reportRecorder.getSessionDurationMs());
    }
  }, 1000);
}
window.showReportRecorderModal = showReportRecorderModal;

function initReportRecorderUI() {
  const headerBtn = document.getElementById('report-recorder-btn');
  const headerLabel = document.getElementById('report-recorder-label');
  const headerCount = document.getElementById('report-recorder-count');

  const dashBtn = document.getElementById('dashboard-record-btn');
  const dashLabel = document.getElementById('dashboard-record-label');
  const dashCount = document.getElementById('dashboard-record-count');

  const syncButtons = (session) => {
    const s = session || reportRecorder.getSession();
    const isRec = Boolean(s.active);
    const count = Array.isArray(s.tests) ? s.tests.length : 0;

    const applyTo = (btn, labelEl, countEl) => {
      if (!btn) return;
      btn.classList.toggle('is-recording', isRec);
      btn.classList.toggle('has-tests', !isRec && count > 0);
      if (labelEl) {
        if (isRec) labelEl.textContent = 'Registrando';
        else if (count > 0) labelEl.textContent = 'Testes p/ laudo';
        else labelEl.textContent = 'Registrar laudo';
      }
      if (countEl) {
        if (isRec || count > 0) {
          countEl.textContent = String(count);
          countEl.style.display = 'inline-block';
        } else {
          countEl.style.display = 'none';
        }
      }
      btn.title = isRec
        ? `Registrando testes para o laudo (${count} capturado(s)) — clique para gerenciar ou encerrar`
        : (count > 0
          ? `${count} teste(s) gravados prontos para o laudo — clique para revisar ou continuar`
          : 'Clique para começar a registrar todos os testes executados no laudo');
    };

    applyTo(headerBtn, headerLabel, headerCount);
    applyTo(dashBtn, dashLabel, dashCount);
  };

  const handleRecordClick = () => {
    const s = reportRecorder.getSession();
    if (!s.active && s.tests.length === 0) {
      reportRecorder.startRecording({ reset: true });
      toast(
        'info',
        'Registro para Laudo Iniciado',
        'A partir de agora, todos os testes, diagnósticos e reparos executados serão registrados automaticamente no laudo. Clique em "Registrando" no topo para revisar ou parar.'
      );
      return;
    }
    showReportRecorderModal();
  };

  headerBtn?.addEventListener('click', handleRecordClick);
  dashBtn?.addEventListener('click', handleRecordClick);
  reportRecorder.subscribe(syncButtons);
  syncButtons(reportRecorder.getSession());
}

function initLocalTabFilterBars() {
  const skippedTabs = new Set(['tab-inicio', 'tab-ia-diagnostico', 'tab-programas', 'tab-historico', 'tab-favoritos'])
  document.querySelectorAll('.tab-content').forEach((tabEl) => {
    if (!tabEl.id || skippedTabs.has(tabEl.id) || tabEl.querySelector('.tt-local-filter-bar')) return
    const cards = Array.from(tabEl.querySelectorAll(':scope > article.tool-btn'))
    if (cards.length < 5) return

    const hasDanger = cards.some((c) => c.classList.contains('danger'))
    let activeChip = 'all'
    let queryText = ''

    const bar = document.createElement('div')
    bar.className = 'tt-local-filter-bar'
    bar.innerHTML = `
      <div class="tt-local-search-wrap">
        <i data-lucide="search" aria-hidden="true" style="width:14px;height:14px"></i>
        <input type="search" class="tt-local-search-input" placeholder="Filtrar ferramentas nesta aba..." aria-label="Filtrar ferramentas nesta aba" />
      </div>
      <div class="tt-tab-filter-pills" role="group" aria-label="Filtro rápido da aba">
        <button type="button" class="tt-filter-pill is-active" data-local-filter="all">Todas (${cards.length})</button>
        <button type="button" class="tt-filter-pill" data-local-filter="favorites">Favoritas</button>
        ${hasDanger ? '<button type="button" class="tt-filter-pill" data-local-filter="danger">Críticas</button>' : ''}
      </div>
    `

    const emptyNotice = document.createElement('div')
    emptyNotice.className = 'tt-empty-list-state tt-local-empty-state'
    emptyNotice.style.display = 'none'
    emptyNotice.textContent = 'Nenhuma ferramenta encontrada com este filtro.'

    const applyFilter = () => {
      const q = queryText.trim().toLowerCase()
      const favSet = activeChip === 'favorites' ? new Set(getFavorites().map((f) => f.cmd)) : null
      let visibleCount = 0

      cards.forEach((card) => {
        const title = (card.querySelector('.btn-title')?.textContent || '').toLowerCase()
        const desc = (card.querySelector('.btn-desc')?.textContent || '').toLowerCase()
        const matchesText = !q || title.includes(q) || desc.includes(q)
        let matchesChip = true
        if (activeChip === 'favorites') matchesChip = Boolean(favSet && favSet.has(card.dataset.cmd))
        else if (activeChip === 'danger') matchesChip = card.classList.contains('danger')

        const show = matchesText && matchesChip
        card.style.display = show ? '' : 'none'
        if (show) visibleCount++
      })

      emptyNotice.style.display = visibleCount === 0 ? '' : 'none'
    }

    const inputEl = bar.querySelector('.tt-local-search-input')
    inputEl?.addEventListener('input', () => {
      queryText = inputEl.value || ''
      applyFilter()
    })

    bar.querySelectorAll('[data-local-filter]').forEach((chipBtn) => {
      chipBtn.addEventListener('click', () => {
        activeChip = chipBtn.dataset.localFilter || 'all'
        bar.querySelectorAll('[data-local-filter]').forEach((b) => b.classList.toggle('is-active', b === chipBtn))
        applyFilter()
      })
    })

    document.addEventListener('tt:favorites-changed', () => {
      if (activeChip === 'favorites') applyFilter()
    })

    tabEl.prepend(bar)
    tabEl.appendChild(emptyNotice)
    if (tabEl.classList.contains('active') || tabEl.dataset.iconsHydrated === 'true') {
      createLucideIcons(bar)
    }
  })
}

// Inicializa a regex de usuários internos e, em seguida, o estado do botão de cancelar
async function initializeApp() {
  if (document.body && !document.body.dataset.activeTab) {
    document.body.dataset.activeTab = 'inicio';
  }
  initAccessibleModals();
  initLocalTabFilterBars();
  initHistoryFilterControls();
  await initializeInternalWindowsUsersRegex();
  updateGlobalCancelButtonState();
  initAdminStatusButton();
  initAppUpdateController();
  initReportRecorderUI();
}
initializeApp();

// Inicializa Dashboard Controller e Recursos Pro uma única vez (escalonando tarefas pesadas)
function bootProFeatures() {
  initDashboardController({ toast, addToHistory });
  initGlobalSearch();

  // Escala o resumo de hardware para não competir com a primeira pintura da janela
  setTimeout(() => {
    initHardwareSummaryStrip();
  }, 350);

  const smartCareBtn = document.getElementById('btn-smart-care');
  if (smartCareBtn) {
    smartCareBtn.addEventListener('click', () => showSmartCareModal({ toast, addToHistory }));
  }

  const openOsBtn = document.getElementById('btn-open-service-order');
  if (openOsBtn) {
    openOsBtn.addEventListener('click', () => showServiceOrderModal({ toast, addToHistory }));
  }

  const histOsBtn = document.getElementById('btn-history-service-order');
  if (histOsBtn) {
    histOsBtn.addEventListener('click', () => showServiceOrderModal({ toast, addToHistory }));
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootProFeatures);
} else {
  bootProFeatures();
}
