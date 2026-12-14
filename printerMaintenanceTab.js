// @ts-check
/**
 * ThunderTools — Janela Expandida (Quase Tela Cheia) do Módulo de
 * Manutenção Preventiva de Cabeçotes de Impressão Colorida & Widget Multi-Aba.
 */

import { runPsJson } from './proFeatures.js';
import reportRecorder from './reportRecorder.js';

const INTERVAL_OPTIONS = [5, 7, 10, 15];
const PROFILE_OPTIONS = [
  { id: 'standard', label: 'Padrão CMYK', desc: 'Matriz universal balanceada' },
  { id: 'epson-ecotank', label: 'Epson EcoTank', desc: 'Micro Piezo degrau' },
  { id: 'canon-megatank', label: 'Canon MegaTank', desc: 'FINE Pigmento + Dye' },
  { id: 'hp-inktank', label: 'HP Ink Tank', desc: 'Malha térmica' },
  { id: 'deep-clean', label: 'Limpeza Profunda', desc: 'Purga intensa 100%' }
];
const HIDE_WARNINGS_LS_KEY = 'thundertools_pm_hide_warnings';

const HYBRID_PRINTER_DISCOVERY_PS = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$sp = Get-Service -Name 'Spooler'
$spoolerOk = ($null -ne $sp -and $sp.Status -eq 'Running')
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
      $wOff = [bool]$p.WorkOffline
      $pStat = [int]$p.PrinterStatus
      $pState = [int]$p.PrinterState
      $isOnline = (-not $wOff) -and ($pStat -ne 7) -and (($pState -band 0x80) -eq 0) -and (($pState -band 0x02) -eq 0)
      $map[$n.ToLowerInvariant()] = [PSCustomObject]@{
        name = $n
        driverName = [string]$p.DriverName
        portName = [string]$p.PortName
        isDefault = [bool]($p.Default -or ($n -ieq $defaultPrinterName))
        workOffline = $wOff
        printerStatus = $pStat
        printerState = $pState
        detectedErrorState = [int]$p.DetectedErrorState
        online = [bool]$isOnline
        statusLabel = if ($isOnline) { 'Online • Pronta' } else { 'Offline' }
        source = 'wmi'
      }
    }
  }
}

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
        $isHealthy = $envOk -and $spoolerOk -and (-not $isOfflineAttr)
        $map[$keyLower] = [PSCustomObject]@{
          name = $pName
          driverName = [string]$sk.GetValue('Printer Driver', '')
          portName = [string]$sk.GetValue('Port', '')
          isDefault = [bool]($pName -ieq $defaultPrinterName)
          workOffline = (-not $isHealthy)
          printerStatus = if ($isHealthy) { 3 } else { 7 }
          printerState = if ($isHealthy) { 0 } else { 128 }
          detectedErrorState = if ($isHealthy) { 0 } else { 9 }
          online = [bool]$isHealthy
          statusLabel = if (-not $envOk) { 'Erro Spooler (winprint)' } elseif ($isHealthy) { 'Online' } else { 'Offline' }
          source = 'registry'
        }
      }
      $sk.Close()
    }
  }
  $regPrinters.Close()
}

$connKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Printers\\Connections')
if ($connKey) {
  foreach ($cSub in $connKey.GetSubKeyNames()) {
    $uncName = $cSub -replace ',', '\\'
    $keyLower = $uncName.ToLowerInvariant()
    if ($uncName -and (-not $map.ContainsKey($keyLower))) {
      $csk = $connKey.OpenSubKey($cSub)
      $srv = if ($csk) { [string]$csk.GetValue('Server', '') } else { '' }
      if ($csk) { $csk.Close() }
      $isHealthy = $envOk -and $spoolerOk
      $map[$keyLower] = [PSCustomObject]@{
        name = $uncName
        driverName = 'Impressora de Rede (SMB/RPC)'
        portName = $srv
        isDefault = [bool]($uncName -ieq $defaultPrinterName)
        workOffline = (-not $isHealthy)
        printerStatus = if ($isHealthy) { 3 } else { 7 }
        printerState = if ($isHealthy) { 0 } else { 128 }
        detectedErrorState = if ($isHealthy) { 0 } else { 9 }
        online = [bool]$isHealthy
        statusLabel = if (-not $envOk) { 'Erro Spooler (winprint)' } elseif ($isHealthy) { 'Online' } else { 'Offline' }
        source = 'registry-network'
      }
    }
  }
  $connKey.Close()
}

$sorted = @($map.Values | Sort-Object @{Expression={ -not $_.isDefault }}, name)
[PSCustomObject]@{
  spoolerRunning = [bool]$spoolerOk
  spoolerEnvHealthy = [bool]$envOk
  printers = $sorted
} | ConvertTo-Json -Compress -Depth 4
`;

const SPOOLER_ENV_REPAIR_PS = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  [PSCustomObject]@{ ok = $false; needsAdmin = $true; msg = 'Permissão negada pelo Windows: o ThunderTools precisa estar rodando como Administrador para reconstruir HKLM\\SYSTEM\\CurrentControlSet\\Control\\Print\\Environments.' } | ConvertTo-Json -Compress
  exit 0
}
try {
  # Coleta os drivers exigidos pelas impressoras já cadastradas no Registro antes de parar o serviço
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

  # Remonta drivers existentes no DriverStore para que as filas voltem ao WMI (corrige Eventos 319 e 367)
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

  $wmiCount = @(Get-CimInstance -ClassName Win32_Printer -ErrorAction SilentlyContinue).Count
  [PSCustomObject]@{
    ok = $true
    wmiCount = [int]$wmiCount
    restoredDrivers = [int]$restoredDrivers
    msg = "Ambiente x64 (winprint.dll) reconstruído com sucesso! Drivers remontados: $restoredDrivers • Impressoras ativas no WMI: $wmiCount."
  } | ConvertTo-Json -Compress
} catch {
  try { Start-Service -Name 'Spooler' -ErrorAction SilentlyContinue } catch {}
  [PSCustomObject]@{ ok = $false; msg = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;

/**
 * @param {unknown} str
 * @returns {string}
 */
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function friendlyPmError(err, fallback) {
  if (typeof globalThis.ttFormatFriendlyError === 'function') {
    return globalThis.ttFormatFriendlyError(err, fallback);
  }
  const raw = String(err && err.message ? err.message : err || '').trim();
  return raw.replace(/^Error invoking remote method '[^']+':\s*/i, '').replace(/^Error:\s*/i, '') || fallback || 'Falha na manutenção preventiva.';
}

/**
 * @param {HTMLElement | Document} [root]
 */
function hydrateIcons(root) {
  // @ts-ignore
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    // @ts-ignore
    window.lucide.createIcons({ root: root || document });
  }
}

/**
 * @param {number} ts
 * @returns {string}
 */
function formatDateTimePt(ts) {
  if (!ts || ts <= 0) return 'Nenhuma purga registrada';
  const d = new Date(ts);
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }) + ' às ' + d.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

/**
 * Redimensiona uma foto selecionada pelo técnico para JPEG compacto (<= 720px) para persistência segura no laudo.
 * @param {File} file
 * @returns {Promise<string>}
 */
function resizeImageFileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagem inválido.'));
      img.onload = () => {
        const maxSide = 720;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || 1) * scale));
        const h = Math.max(1, Math.round((img.height || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

/**
 * @param {string} filePath
 * @returns {string}
 */
function extractFileName(filePath) {
  if (!filePath) return '';
  const parts = String(filePath).split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

/**
 * @param {import('./src/types/printerMaintenance').PurgeTriggerSource} trigger
 * @returns {string}
 */
function formatTriggerBadge(trigger) {
  switch (trigger) {
    case 'auto': return 'AUTO (Técnico)';
    case 'widget': return 'Widget Desktop';
    case 'tray': return 'System Tray';
    default: return 'Manual (App)';
  }
}

/**
 * Abre a janela expandida (ocupando quase todo o monitor: ~96vw x 92vh)
 * com todas as informações, controles e histórico do módulo de Manutenção Preventiva CMYK.
 *
 * @param {{
 *   toast?: (type: string, title: string, msg: string) => void;
 *   addToHistory?: (title: string, cmd: string, success: boolean, icon?: string, meta?: any) => void;
 *   focusPrinter?: boolean;
 * }} [ctx]
 */
export async function showPrinterMaintenanceModal(ctx = {}) {
  // @ts-ignore
  const pmApi = window.api && window.api.printerMaintenance;
  if (!pmApi) return;

  // Se a janela já estiver aberta, apenas atualiza e foca o seletor caso solicitado
  const existing = document.getElementById('tt-printer-maintenance-overlay');
  if (existing) {
    if (ctx.focusPrinter) {
      const sel = /** @type {HTMLSelectElement | null} */ (existing.querySelector('#pm-printer-select'));
      if (sel) sel.focus();
    }
    return;
  }

  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const overlay = document.createElement('div');
  overlay.id = 'tt-printer-maintenance-overlay';
  overlay.className = 'modal-overlay pm-fullscreen-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal pm-fullscreen-modal" role="dialog" aria-modal="true" aria-labelledby="pm-window-title">
      <!-- CABEÇALHO SUPERIOR -->
      <div class="pm-modal-topbar">
        <div class="pm-hero-left">
          <div class="pm-hero-icon">
            <i data-lucide="droplets" style="width:24px;height:24px"></i>
          </div>
          <div class="pm-hero-copy">
            <div class="pm-title-row">
              <h2 id="pm-window-title" class="pm-title">Manutenção Preventiva de Cabeçotes de Impressão Colorida</h2>
              <span id="pm-cycle-badge" class="pm-status-pill neutral">Sincronizando...</span>
            </div>
            <p class="pm-subtitle">
              Disparo 100% silencioso em segundo plano, inspeção prévia de hardware via WMI/CIM contra fila presa e controle do Widget Único Multi-Aba.
            </p>
          </div>
        </div>

        <div class="pm-hero-actions">
          <button type="button" id="pm-btn-toggle-verification" class="pm-btn secondary is-stop" title="Parar verificação periódica, alertas e widget da impressora colorida">
            <span id="pm-btn-verify-icon"><i data-lucide="square" style="width:14px;height:14px"></i></span>
            <span id="pm-btn-verify-text">Parar Verificação</span>
          </button>
          <button type="button" id="pm-btn-toggle-warnings" class="pm-btn secondary" title="Ocultar ou reexibir banners de aviso desta tela e do Widget">
            <i data-lucide="bell-off" style="width:15px;height:15px"></i>
            <span id="pm-btn-warnings-text">Ocultar Avisos</span>
          </button>
          <button type="button" id="pm-btn-preview" class="pm-btn secondary" title="Abrir pré-visualização da Matriz A4 Oficial ThunderTools">
            <i data-lucide="eye" style="width:15px;height:15px"></i>
            <span>Visualizar Matriz A4</span>
          </button>
          <button type="button" id="pm-btn-purge-now" class="pm-btn primary pm-btn-assistant" disabled title="Selecione a impressora e o documento para iniciar o Assistente de Impressão">
            <span id="pm-btn-purge-icon"><i data-lucide="sparkles" style="width:15px;height:15px"></i></span>
            <span id="pm-btn-purge-text">Iniciar Assistente de Impressão</span>
          </button>
          <button type="button" id="pm-btn-close-top" class="pm-close-x" title="Fechar janela (Esc)" aria-label="Fechar">
            <i data-lucide="x" style="width:18px;height:18px"></i>
          </button>
        </div>
      </div>

      <!-- BANNER DE DIAGNÓSTICO DO SPOOLER (ERRO 0x8007070D / WINPRINT AUSENTE) -->
      <div id="pm-spooler-env-banner" class="pm-alert-banner warning pm-repair-banner" style="display: none;">
        <div class="pm-repair-banner-copy">
          <strong>Ambiente do Spooler Corrompido no Windows (Erro 0x8007070D / winprint ausente):</strong>
          <span>Suas impressoras instaladas foram localizadas diretamente no Registro do Windows, mas a chave <code>Control\\Print\\Environments\\Windows x64</code> está ausente, impedindo o Spooler de montá-las no WMI.</span>
        </div>
        <div class="pm-banner-actions">
          <button type="button" id="pm-btn-repair-spooler-env" class="pm-btn primary pm-btn-repair">
            <i data-lucide="wrench" style="width:14px;height:14px"></i>
            <span>Reparar Ambiente do Spooler</span>
          </button>
          <button type="button" id="pm-btn-dismiss-spooler-banner" class="pm-banner-dismiss" title="Ocultar este aviso">
            <i data-lucide="x" style="width:14px;height:14px"></i>
            <span>Ocultar</span>
          </button>
        </div>
      </div>

      <!-- RETORNO VISUAL DIRETO DO REPARO DO SPOOLER (SEMPRE VISÍVEL QUANDO ACIONADO) -->
      <div id="pm-repair-status-box" class="pm-repair-status-box" style="display: none;"></div>

      <!-- BANNER DE ALERTA DE HARDWARE (SE HOUVER) -->
      <div id="pm-alert-banner" class="pm-alert-banner pm-repair-banner" style="display: none;">
        <span id="pm-alert-banner-msg" class="pm-alert-msg-text"></span>
        <button type="button" id="pm-btn-dismiss-alert-banner" class="pm-banner-dismiss" title="Ocultar este aviso">
          <i data-lucide="x" style="width:14px;height:14px"></i>
          <span>Ocultar</span>
        </button>
      </div>

      <!-- FAIXA DE KPIs EXECUTIVOS EM TEMPO REAL -->
      <div class="pm-kpi-strip">
        <div class="pm-kpi-card">
          <span class="pm-kpi-label"><i data-lucide="printer" style="width:13px;height:13px"></i> Dispositivo &amp; Status WMI</span>
          <strong id="pm-kpi-printer" class="pm-kpi-value">Não vinculada</strong>
          <div class="pm-kpi-foot">
            <span id="pm-hw-indicator" class="pm-hw-chip neutral">
              <span class="pm-dot"></span>
              <span id="pm-hw-label">Aguardando seleção</span>
            </span>
          </div>
        </div>

        <div class="pm-kpi-card">
          <span class="pm-kpi-label"><i data-lucide="timer" style="width:13px;height:13px"></i> Progresso do Ciclo</span>
          <strong id="pm-kpi-countdown" class="pm-kpi-value">—</strong>
          <div class="pm-kpi-progress-wrap">
            <div class="pm-kpi-progress-track">
              <div id="pm-kpi-progress-fill" class="pm-kpi-progress-fill" style="width: 0%;"></div>
            </div>
            <span id="pm-next-schedule-label" class="pm-kpi-sub">Ciclo determinístico inativo</span>
          </div>
        </div>

        <div class="pm-kpi-card">
          <span class="pm-kpi-label"><i data-lucide="check-circle-2" style="width:13px;height:13px"></i> Última Purga Confirmada</span>
          <strong id="pm-last-purge-date" class="pm-kpi-value">Nenhuma purga registrada</strong>
          <span id="pm-kpi-doc-summary" class="pm-kpi-sub">Documento Padrão ThunderTools (A4)</span>
        </div>

        <div class="pm-kpi-card">
          <span class="pm-kpi-label"><i data-lucide="calendar-clock" style="width:13px;height:13px"></i> Próximo Vencimento</span>
          <strong id="pm-next-purge-date" class="pm-kpi-value">Vincule uma impressora</strong>
          <span id="pm-kpi-mode-summary" class="pm-kpi-sub">Disparo assistido pelo Widget</span>
        </div>
      </div>

      <!-- ÁREA CENTRAL EM 3 COLUNAS ESPAÇOSAS (OCUPA O RESTANTE DA TELA) -->
      <div class="pm-workspace-grid">
        <!-- COLUNA 1: SELEÇÃO DE IMPRESSORA, CICLO & AUTOMAÇÃO -->
        <div class="pm-col">
          <div class="pm-block">
            <div class="pm-block-header">
              <label for="pm-printer-select" class="pm-label">
                <i data-lucide="printer" style="width:14px;height:14px"></i>
                1. Seleção de Impressora do Windows
              </label>
              <button type="button" id="pm-btn-refresh-printers" class="pm-icon-btn" title="Recarregar dispositivos do Windows e validar status físico via CIM">
                <i data-lucide="refresh-cw" style="width:13px;height:13px"></i>
                <span>Atualizar WMI</span>
              </button>
            </div>

            <select id="pm-printer-select" class="pm-select">
              <option value="">Consultando impressoras instaladas...</option>
            </select>

            <div class="pm-quick-test-bar">
              <div class="pm-quick-test-copy">
                <strong>Teste Rápido de Disparo Silencioso</strong>
                <span>Valida a comunicação com a impressora enviando uma folha de teste em segundo plano.</span>
              </div>
              <button type="button" id="pm-btn-test-card" class="pm-btn secondary pm-btn-compact">
                <i data-lucide="printer" style="width:14px;height:14px"></i>
                <span id="pm-btn-test-card-text">Testar Folha</span>
              </button>
            </div>

            <p class="pm-field-note">
              Antes de qualquer envio, o ThunderTools consulta <code>Win32_Printer</code> em tempo real. Se a impressora estiver Offline, pausada ou sem papel, a purga é abortada sem empilhar trabalhos na fila do Windows.
            </p>
          </div>

          <div class="pm-block">
            <div class="pm-block-header">
              <span class="pm-label">
                <i data-lucide="calendar-clock" style="width:14px;height:14px"></i>
                2. Intervalo Determinístico do Ciclo
              </span>
              <span id="pm-interval-readout" class="pm-badge-mono">A cada 7 dias</span>
            </div>

            <div class="pm-interval-group" role="radiogroup" aria-label="Intervalo do ciclo em dias">
              ${INTERVAL_OPTIONS.map((days) => `
                <button type="button" class="pm-interval-btn ${days === 7 ? 'active' : ''}" data-days="${days}">
                  <span class="pm-interval-num">${days}</span>
                  <span class="pm-interval-unit">dias${days === 7 ? ' • Padrão' : ''}</span>
                </button>
              `).join('')}
            </div>

            <input
              type="range"
              id="pm-interval-slider"
              class="pm-slider"
              min="0"
              max="3"
              step="1"
              value="1"
              aria-label="Controle deslizante do intervalo de purga"
            />

            <p class="pm-field-note">
              O contador baseia-se no tempo decorrido desde a última purga completa, com verificação opcional de impressões reais via Event ID 307.
            </p>
          </div>

          <div class="pm-block pm-smart-ink-block" id="pm-smart-ink-card">
            <div class="pm-block-header">
              <span class="pm-label">
                <i data-lucide="leaf" style="width:14px;height:14px"></i>
                Economia Inteligente (Event ID 307)
              </span>
              <span id="pm-ev307-badge" class="pm-badge-mono">Aguardando checagem</span>
            </div>
            <div id="pm-ev307-status" class="pm-smart-ink-desc">
              Antes de purgar automaticamente, consulta o log <code>PrintService/Operational</code> para zerar o ciclo caso haja impressão real recente.
            </div>
            <div class="pm-smart-ink-actions">
              <button type="button" id="pm-btn-enable-ev307" class="pm-btn-mini" style="display:none;">
                <i data-lucide="shield-plus" style="width:12px;height:12px"></i>
                <span>Ativar Log 307</span>
              </button>
              <button type="button" id="pm-btn-check-ev307" class="pm-btn-mini">
                <i data-lucide="activity" style="width:12px;height:12px"></i>
                <span>Verificar Uso Real</span>
              </button>
            </div>
          </div>
        </div>

        <!-- COLUNA 2: DOCUMENTO, PERFIL & TOGGLES DE SERVIÇO/WIDGET -->
        <div class="pm-col">
          <div class="pm-block">
            <div class="pm-block-header">
              <span class="pm-label">
                <i data-lucide="file-spreadsheet" style="width:14px;height:14px"></i>
                3. Documento &amp; Perfil de Calibração
              </span>
              <span id="pm-profile-badge" class="pm-badge-mono">Padrão CMYK</span>
            </div>

            <div class="pm-profile-grid" id="pm-profile-group" role="radiogroup" aria-label="Perfil de calibração e limpeza CMYK">
              ${PROFILE_OPTIONS.map((p) => `
                <button type="button" class="pm-profile-pill ${p.id === 'standard' ? 'active' : ''}" data-profile="${p.id}" title="${escapeHtml(p.desc)}">
                  <span>${escapeHtml(p.label)}</span>
                </button>
              `).join('')}
            </div>

            <div class="pm-doc-options">
              <label class="pm-doc-card active" id="pm-doc-card-default">
                <input type="radio" name="pm-doc-mode" value="default" checked />
                <div class="pm-doc-card-body">
                  <div class="pm-doc-card-title">
                    <span>Documento Padrão ThunderTools</span>
                    <span class="pm-rec-tag">Recomendado</span>
                  </div>
                  <div class="pm-doc-card-desc">
                    Purge &amp; Calibration Matrix A4: faixas CMYK 100% puras, rampa 20%–100%, mistura RGB e grade Vernier de alinhamento de bicos.
                  </div>
                </div>
              </label>

              <label class="pm-doc-card" id="pm-doc-card-custom">
                <input type="radio" name="pm-doc-mode" value="custom" />
                <div class="pm-doc-card-body">
                  <div class="pm-doc-card-title">
                    <span>Arquivo Personalizado (PDF / PNG / JPG)</span>
                  </div>
                  <div class="pm-doc-card-desc">
                    Carrega um arquivo local em segundo plano sem abrir janelas ou caixas de diálogo do sistema.
                  </div>
                  <div class="pm-custom-file-bar">
                    <span id="pm-custom-file-label" class="pm-custom-file-path">Nenhum arquivo selecionado</span>
                    <button type="button" id="pm-btn-browse-file" class="pm-btn-mini">
                      <i data-lucide="folder-open" style="width:13px;height:13px"></i>
                      <span>Procurar...</span>
                    </button>
                  </div>
                </div>
              </label>
            </div>
          </div>

          <!-- CABEÇALHO PERSONALIZADO DO TESTE DE IMPRESSÃO -->
          <div class="pm-block">
            <div class="pm-block-header">
              <span class="pm-label">
                <i data-lucide="image" style="width:14px;height:14px"></i>
                Cabeçalho do teste de impressão — logomarca e nome
              </span>
              <span id="pm-header-state-tag" class="pm-rec-tag">Padrão ThunderTools</span>
            </div>

            <div class="pm-header-preview">
              <span class="pm-header-logo-box">
                <img id="pm-header-logo-preview" alt="Logomarca do cabeçalho" style="display: none;" />
                <span id="pm-header-logo-empty">Sem logomarca</span>
              </span>
              <div class="pm-header-preview-copy">
                <strong id="pm-header-title-preview">ThunderTools</strong>
                <span class="pm-header-preview-sub">É assim que o topo da folha A4 vai sair.</span>
              </div>
            </div>

            <label class="pm-label" for="pm-header-title-input" style="font-size: 12px;">Nome / marca no cabeçalho</label>
            <input type="text" id="pm-header-title-input" class="pm-header-input" maxlength="64" placeholder="Ex.: Assistência Técnica Silva" autocomplete="off" />

            <div class="pm-header-actions">
              <button type="button" id="pm-btn-header-logo" class="pm-btn-mini">
                <i data-lucide="image-plus" style="width:13px;height:13px"></i>
                <span>Escolher logomarca...</span>
              </button>
              <button type="button" id="pm-btn-header-logo-remove" class="pm-btn-mini">
                <i data-lucide="trash-2" style="width:13px;height:13px"></i>
                <span>Remover logo</span>
              </button>
              <button type="button" id="pm-btn-header-save" class="pm-btn-mini">
                <i data-lucide="check" style="width:13px;height:13px"></i>
                <span>Salvar cabeçalho</span>
              </button>
              <button type="button" id="pm-btn-header-reset" class="pm-btn-mini">
                <i data-lucide="rotate-ccw" style="width:13px;height:13px"></i>
                <span>Restaurar padrão</span>
              </button>
            </div>

            <p class="pm-field-note">
              Vazio = cabeçalho padrão ThunderTools. A logomarca fica salva no app (PNG/JPG/WebP/SVG, até 512 KB) e aparece no topo da folha A4, na pré-visualização (“Visualizar Matriz A4”) e na impressão silenciosa. Só vale depois de clicar em “Salvar cabeçalho”.
            </p>
          </div>

          <div class="pm-block">
            <div class="pm-block-header">
              <span class="pm-label">
                <i data-lucide="cpu" style="width:14px;height:14px"></i>
                4. Inicialização, Widget Desktop &amp; Modo Técnico
              </span>
            </div>

            <div class="pm-toggles-list">
              <label class="pm-toggle-item" for="pm-toggle-verification">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Verificação preventiva de impressora colorida ativa</span>
                  <span class="pm-toggle-desc">Monitora o ciclo CMYK, o status WMI e os alertas do Widget em segundo plano. Desative para parar a verificação.</span>
                </div>
                <span class="pm-switch">
                  <input type="checkbox" id="pm-toggle-verification" />
                  <span class="pm-switch-track"></span>
                </span>
              </label>

              <label class="pm-toggle-item" for="pm-toggle-startup">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Iniciar verificação e Widget com o Windows</span>
                  <span class="pm-toggle-desc">Inicia em background no login (<code>--autostart</code>) apenas com System Tray e Widget, mantendo a janela principal oculta.</span>
                </div>
                <span class="pm-switch">
                  <input type="checkbox" id="pm-toggle-startup" />
                  <span class="pm-switch-track"></span>
                </span>
              </label>

              <label class="pm-toggle-item" for="pm-toggle-widget">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Exibir Widget no Desktop</span>
                  <span class="pm-toggle-desc">Widget Cybertech 320×165px com abas <strong>[IMPRESSÃO]</strong> e <strong>[SISTEMA]</strong> em janela única arrastável.</span>
                </div>
                <span class="pm-switch">
                  <input type="checkbox" id="pm-toggle-widget" />
                  <span class="pm-switch-track"></span>
                </span>
              </label>

              <label class="pm-toggle-item highlight-tech" for="pm-toggle-autoprint">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">
                    Impressão 100% autônoma para técnicos
                    <span class="pm-auto-tag">MODO AUTO</span>
                  </span>
                  <span class="pm-toggle-desc">Envia a purga automaticamente sem confirmação assim que o prazo vencer e a impressora estiver Online.</span>
                </div>
                <span class="pm-switch">
                  <input type="checkbox" id="pm-toggle-autoprint" />
                  <span class="pm-switch-track"></span>
                </span>
              </label>

              <label class="pm-toggle-item" for="pm-toggle-smart-ink">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Economia inteligente de tinta (Event ID 307)</span>
                  <span class="pm-toggle-desc">Se o usuário já imprimiu recentemente dentro do ciclo, renova o prazo sem gastar tinta nem papel na purga automática.</span>
                </div>
                <span class="pm-switch">
                  <input type="checkbox" id="pm-toggle-smart-ink" checked />
                  <span class="pm-switch-track"></span>
                </span>
              </label>

              <label class="pm-toggle-item" for="pm-toggle-error-alerts">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Habilitar alertas de erro no Widget (Spooler &amp; IA)</span>
                  <span class="pm-toggle-desc">Destaca erros de fila, falha no Spooler ou troca de IP DHCP no Widget em primeiro plano. Desative para modo silencioso.</span>
                </div>
                <span class="pm-switch">
                  <input type="checkbox" id="pm-toggle-error-alerts" checked />
                  <span class="pm-switch-track"></span>
                </span>
              </label>

              <label class="pm-toggle-item" for="pm-toggle-hide-warnings">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Ocultar avisos e banners de diagnóstico</span>
                  <span class="pm-toggle-desc">Suprime permanentemente as faixas amarelas/vermelhas de aviso nesta janela e no Widget de Desktop.</span>
                </div>
                <span class="pm-switch">
                  <input type="checkbox" id="pm-toggle-hide-warnings" />
                  <span class="pm-switch-track"></span>
                </span>
              </label>
            </div>
          </div>
        </div>

        <!-- COLUNA 3: QUALIDADE CMYK, RELATÓRIO & HISTÓRICO DE PURGAS -->
        <div class="pm-col pm-col-history">
          <div class="pm-block pm-cal-block" id="pm-calibration-card">
            <div class="pm-block-header">
              <span class="pm-label">
                <i data-lucide="sliders-horizontal" style="width:14px;height:14px"></i>
                5. Comparativo de Qualidade CMYK &amp; Laudo
              </span>
              <span id="pm-cal-overall-pill" class="pm-rec-tag">Canais OK</span>
            </div>

            <div class="pm-cal-channels">
              ${['c', 'm', 'y', 'k'].map((ch) => {
                const labels = { c: 'Ciano', m: 'Magenta', y: 'Amarelo', k: 'Preto' };
                return `
                  <div class="pm-cal-ch-row" data-cal-channel="${ch}">
                    <span class="pm-cal-swatch pm-swatch-${ch}"></span>
                    <span class="pm-cal-ch-name">${labels[ch]}</span>
                    <select class="pm-cal-select" data-channel="${ch}" aria-label="Estado do canal ${labels[ch]}">
                      <option value="ok">OK</option>
                      <option value="warn">Falhando</option>
                      <option value="fail">Entupido</option>
                    </select>
                  </div>
                `;
              }).join('')}
            </div>

            <div class="pm-cal-note-row">
              <input type="text" id="pm-cal-note" class="pm-header-input" maxlength="220" placeholder="Obs. técnica (ex.: Ciano com falha leve, realizada limpeza)" autocomplete="off" />
              <input type="file" id="pm-cal-photo-input" accept="image/*" hidden />
              <button type="button" id="pm-btn-cal-photo" class="pm-btn-mini" title="Anexar foto do teste impresso">
                <i data-lucide="camera" style="width:13px;height:13px"></i>
                <span>Foto</span>
              </button>
            </div>

            <div id="pm-cal-photo-bar" class="pm-cal-photo-bar" style="display:none;">
              <img id="pm-cal-photo-thumb" alt="Foto comparativa" />
              <span id="pm-cal-photo-name">Foto anexada</span>
              <button type="button" id="pm-btn-cal-photo-clear" class="pm-btn-mini">Remover</button>
            </div>

            <div class="pm-cal-actions">
              <button type="button" id="pm-btn-deep-clean-now" class="pm-btn-mini" style="display:none;" title="Selecionar modo Limpeza Profunda e imprimir folha de desobstrução">
                <i data-lucide="droplets" style="width:12px;height:12px"></i>
                <span>Limpeza Profunda</span>
              </button>
              <button type="button" id="pm-btn-save-cal" class="pm-btn primary pm-btn-compact">
                <i data-lucide="clipboard-check" style="width:13px;height:13px"></i>
                <span>Registrar no Laudo / O.S.</span>
              </button>
            </div>
          </div>

          <div class="pm-block pm-history-block">
            <div class="pm-block-header">
              <span class="pm-label">
                <i data-lucide="history" style="width:14px;height:14px"></i>
                6. Histórico &amp; Relatório por Cliente
              </span>
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <span id="pm-history-count" class="pm-badge-mono">0 registros</span>
                <button type="button" id="pm-btn-export-pdf" class="pm-icon-btn" title="Exportar Relatório Preventivo da Impressora em PDF A4">
                  <i data-lucide="file-down" style="width:12px;height:12px"></i>
                  <span>PDF</span>
                </button>
                <button type="button" id="pm-btn-export-html" class="pm-icon-btn" title="Exportar Relatório Preventivo da Impressora em HTML">
                  <i data-lucide="file-code-2" style="width:12px;height:12px"></i>
                  <span>HTML</span>
                </button>
                <button type="button" id="pm-btn-clear-log" class="pm-icon-btn" title="Limpar registros do histórico visual">
                  <i data-lucide="trash-2" style="width:12px;height:12px"></i>
                  <span>Limpar</span>
                </button>
              </div>
            </div>

            <div class="pm-report-client-row">
              <input type="text" id="pm-report-client" class="pm-header-input" maxlength="80" placeholder="Cliente / Contrato de Locação (opcional p/ relatório)" autocomplete="off" />
            </div>

            <div id="pm-history-list" class="pm-history-list">
              <div class="pm-history-empty">Nenhum evento de purga registrado até o momento.</div>
            </div>
          </div>
        </div>
      </div>

      <!-- RODAPÉ DA JANELA -->
      <div class="pm-modal-footer">
        <div class="pm-footer-info">
          <i data-lucide="shield-check" style="width:15px;height:15px;color:#22d3ee"></i>
          <span>TT-CORE Silent Print Worker • Impressão silenciosa sem diálogos nativos • Proteção WMI de fila ativa</span>
        </div>
        <button type="button" id="pm-btn-close-footer" class="pm-btn secondary">
          <span>Fechar Janela</span>
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  hydrateIcons(overlay);

  // Referências DOM
  const printerSelect = /** @type {HTMLSelectElement} */ (overlay.querySelector('#pm-printer-select'));
  const btnRefreshPrinters = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-refresh-printers'));
  const btnToggleVerification = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-toggle-verification'));
  const btnVerifyIcon = /** @type {HTMLElement} */ (overlay.querySelector('#pm-btn-verify-icon'));
  const btnVerifyText = /** @type {HTMLElement} */ (overlay.querySelector('#pm-btn-verify-text'));
  const btnToggleWarnings = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-toggle-warnings'));
  const btnWarningsText = /** @type {HTMLElement} */ (overlay.querySelector('#pm-btn-warnings-text'));
  const btnPreview = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-preview'));
  const btnPurgeNow = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-purge-now'));
  const btnPurgeIcon = /** @type {HTMLElement} */ (overlay.querySelector('#pm-btn-purge-icon'));
  const btnPurgeText = /** @type {HTMLElement} */ (overlay.querySelector('#pm-btn-purge-text'));
  const btnTestCard = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-test-card'));
  const btnTestCardText = /** @type {HTMLElement} */ (overlay.querySelector('#pm-btn-test-card-text'));
  const btnCloseTop = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-close-top'));
  const btnCloseFooter = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-close-footer'));
  const alertBanner = /** @type {HTMLElement} */ (overlay.querySelector('#pm-alert-banner'));
  const alertBannerMsg = /** @type {HTMLElement} */ (overlay.querySelector('#pm-alert-banner-msg'));
  const btnDismissAlertBanner = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-dismiss-alert-banner'));
  const spoolerEnvBanner = /** @type {HTMLElement} */ (overlay.querySelector('#pm-spooler-env-banner'));
  const btnRepairSpoolerEnv = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-repair-spooler-env'));
  const btnDismissSpoolerBanner = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-dismiss-spooler-banner'));
  const repairStatusBox = /** @type {HTMLElement} */ (overlay.querySelector('#pm-repair-status-box'));

  const cycleBadge = /** @type {HTMLElement} */ (overlay.querySelector('#pm-cycle-badge'));
  const kpiPrinter = /** @type {HTMLElement} */ (overlay.querySelector('#pm-kpi-printer'));
  const kpiCountdown = /** @type {HTMLElement} */ (overlay.querySelector('#pm-kpi-countdown'));
  const kpiProgressFill = /** @type {HTMLElement} */ (overlay.querySelector('#pm-kpi-progress-fill'));
  const kpiDocSummary = /** @type {HTMLElement} */ (overlay.querySelector('#pm-kpi-doc-summary'));
  const kpiModeSummary = /** @type {HTMLElement} */ (overlay.querySelector('#pm-kpi-mode-summary'));

  const hwIndicator = /** @type {HTMLElement} */ (overlay.querySelector('#pm-hw-indicator'));
  const hwLabel = /** @type {HTMLElement} */ (overlay.querySelector('#pm-hw-label'));
  const nextScheduleLabel = /** @type {HTMLElement} */ (overlay.querySelector('#pm-next-schedule-label'));

  const intervalReadout = /** @type {HTMLElement} */ (overlay.querySelector('#pm-interval-readout'));
  const intervalBtns = /** @type {HTMLButtonElement[]} */ (Array.from(overlay.querySelectorAll('.pm-interval-btn')));
  const intervalSlider = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-interval-slider'));

  const docRadios = /** @type {HTMLInputElement[]} */ (Array.from(overlay.querySelectorAll('input[name="pm-doc-mode"]')));
  const docCardDefault = /** @type {HTMLElement} */ (overlay.querySelector('#pm-doc-card-default'));
  const docCardCustom = /** @type {HTMLElement} */ (overlay.querySelector('#pm-doc-card-custom'));
  const customFileLabel = /** @type {HTMLElement} */ (overlay.querySelector('#pm-custom-file-label'));
  const btnBrowseFile = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-browse-file'));

  const toggleVerification = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-toggle-verification'));
  const toggleStartup = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-toggle-startup'));
  const toggleWidget = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-toggle-widget'));
  const toggleAutoPrint = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-toggle-autoprint'));
  const toggleSmartInk = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-toggle-smart-ink'));
  const toggleErrorAlerts = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-toggle-error-alerts'));
  const toggleHideWarnings = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-toggle-hide-warnings'));

  const ev307Badge = /** @type {HTMLElement} */ (overlay.querySelector('#pm-ev307-badge'));
  const ev307StatusEl = /** @type {HTMLElement} */ (overlay.querySelector('#pm-ev307-status'));
  const btnEnableEv307 = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-enable-ev307'));
  const btnCheckEv307 = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-check-ev307'));

  const profileBadgeEl = /** @type {HTMLElement} */ (overlay.querySelector('#pm-profile-badge'));
  const profileBtns = /** @type {HTMLButtonElement[]} */ (Array.from(overlay.querySelectorAll('.pm-profile-pill')));

  const calOverallPill = /** @type {HTMLElement} */ (overlay.querySelector('#pm-cal-overall-pill'));
  const calSelects = /** @type {HTMLSelectElement[]} */ (Array.from(overlay.querySelectorAll('.pm-cal-select')));
  const calNoteInput = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-cal-note'));
  const calPhotoInput = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-cal-photo-input'));
  const btnCalPhoto = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-cal-photo'));
  const calPhotoBar = /** @type {HTMLElement} */ (overlay.querySelector('#pm-cal-photo-bar'));
  const calPhotoThumb = /** @type {HTMLImageElement} */ (overlay.querySelector('#pm-cal-photo-thumb'));
  const calPhotoName = /** @type {HTMLElement} */ (overlay.querySelector('#pm-cal-photo-name'));
  const btnCalPhotoClear = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-cal-photo-clear'));
  const btnDeepCleanNow = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-deep-clean-now'));
  const btnSaveCal = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-save-cal'));

  const btnExportPdf = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-export-pdf'));
  const btnExportHtml = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-export-html'));
  const reportClientInput = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-report-client'));
  /** @type {string | null} */
  let calPhotoDataUrlDraft = null;

  // Editor do cabeçalho personalizado do teste de impressão
  const headerTitleInput = /** @type {HTMLInputElement} */ (overlay.querySelector('#pm-header-title-input'));
  const headerLogoPreview = /** @type {HTMLImageElement} */ (overlay.querySelector('#pm-header-logo-preview'));
  const headerLogoEmpty = /** @type {HTMLElement} */ (overlay.querySelector('#pm-header-logo-empty'));
  const headerTitlePreview = /** @type {HTMLElement} */ (overlay.querySelector('#pm-header-title-preview'));
  const headerStateTag = /** @type {HTMLElement} */ (overlay.querySelector('#pm-header-state-tag'));
  const btnHeaderLogo = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-header-logo'));
  const btnHeaderLogoRemove = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-header-logo-remove'));
  const btnHeaderSave = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-header-save'));
  const btnHeaderReset = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-header-reset'));

  // Rascunho da logomarca: só é persistido ao clicar em "Salvar cabeçalho".
  // null = sem logomarca; undefined = ainda não carregado das settings.
  /** @type {string | null | undefined} */
  let headerLogoDraft = undefined;
  let headerLogoDirty = false;

  /**
   * Reflete o rascunho atual (nome digitado + logo escolhida) na prévia do editor.
   */
  function renderHeaderPreview() {
    const title = headerTitleInput.value.trim() || 'ThunderTools';
    headerTitlePreview.textContent = title;
    const logo = headerLogoDraft === undefined
      ? (latestPayload && latestPayload.settings.customHeaderLogoDataUrl) || null
      : headerLogoDraft;
    if (logo) {
      headerLogoPreview.src = logo;
      headerLogoPreview.style.display = 'block';
      headerLogoEmpty.style.display = 'none';
    } else {
      headerLogoPreview.removeAttribute('src');
      headerLogoPreview.style.display = 'none';
      headerLogoEmpty.style.display = 'inline';
    }
    const isDefault = !headerTitleInput.value.trim() && !logo;
    headerStateTag.textContent = isDefault ? 'Padrão ThunderTools' : 'Personalizado';
  }

  const lastPurgeDateEl = /** @type {HTMLElement} */ (overlay.querySelector('#pm-last-purge-date'));
  const nextPurgeDateEl = /** @type {HTMLElement} */ (overlay.querySelector('#pm-next-purge-date'));
  const historyCountEl = /** @type {HTMLElement} */ (overlay.querySelector('#pm-history-count'));
  const historyListEl = /** @type {HTMLElement} */ (overlay.querySelector('#pm-history-list'));
  const btnClearLog = /** @type {HTMLButtonElement} */ (overlay.querySelector('#pm-btn-clear-log'));

  /** @type {import('./src/types/printerMaintenance').WindowsPrinterDevice[]} */
  let cachedPrinters = [];
  let isSpoolerEnvHealthy = true;
  let spoolerBannerDismissedSession = false;
  let dismissedAlertTimestamp = 0;
  let localHideWarnings = localStorage.getItem(HIDE_WARNINGS_LS_KEY) === 'true';
  /** @type {import('./src/types/printerMaintenance').PrinterMaintenanceBroadcastPayload | null} */
  let latestPayload = null;
  let localPurgeBusy = false;
  let isClosed = false;

  // Assinatura IPC limpa ao fechar a janela
  let unsubscribeState = () => {};

  function closeModal() {
    if (isClosed) return;
    isClosed = true;
    try { unsubscribeState(); } catch (_) {}
    document.removeEventListener('keydown', onEscKey);
    overlay.remove();
  }

  /**
   * @param {KeyboardEvent} ev
   */
  function onEscKey(ev) {
    if (ev.key === 'Escape') {
      const wiz = document.getElementById('pm-assistant-wizard-backdrop');
      if (wiz) {
        wiz.remove();
        return;
      }
      closeModal();
    }
  }

  document.addEventListener('keydown', onEscKey);
  btnCloseTop.addEventListener('click', closeModal);
  btnCloseFooter.addEventListener('click', closeModal);
  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) closeModal();
  });

  /**
   * @param {string | null} selectedName
   */
  function renderPrinterDropdown(selectedName) {
    const placeholderText = cachedPrinters.length === 0
      ? '— Nenhuma impressora detectada no Windows no momento —'
      : '— Selecione uma impressora instalada no Windows —';
    const options = [`<option value="">${placeholderText}</option>`];

    let foundSaved = false;
    for (const p of cachedPrinters) {
      const isSel = selectedName === p.name;
      if (isSel) foundSaved = true;
      const statusSuffix = p.online ? 'Online' : (p.statusLabel || 'Offline');
      const defSuffix = p.isDefault ? ' ★ Padrão' : '';
      options.push(
        `<option value="${escapeHtml(p.name)}" ${isSel ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(statusSuffix)}${defSuffix})</option>`
      );
    }

    if (selectedName && !foundSaved) {
      options.push(
        `<option value="${escapeHtml(selectedName)}" selected>${escapeHtml(selectedName)} (Não detectada no momento)</option>`
      );
    }

    printerSelect.innerHTML = options.join('');
  }

  /**
   * @param {import('./src/types/printerMaintenance').PurgeHistoryEntry[] | undefined} history
   */
  function renderPurgeHistory(history) {
    const list = Array.isArray(history) ? history : [];
    historyCountEl.textContent = `${list.length} ${list.length === 1 ? 'registro' : 'registros'}`;

    if (list.length === 0) {
      historyListEl.innerHTML = '<div class="pm-history-empty">Nenhum evento de purga registrado até o momento.</div>';
      return;
    }

    historyListEl.innerHTML = list.map((entry) => {
      let badgeCls = 'ok';
      let badgeLabel = 'Sucesso';
      if (entry.outcome === 'aborted_offline') {
        badgeCls = 'warn';
        badgeLabel = 'Abortada (Offline)';
      } else if (entry.outcome === 'smart_skip') {
        badgeCls = 'info';
        badgeLabel = 'Economia 307';
      } else if (entry.outcome === 'error') {
        badgeCls = 'err';
        badgeLabel = 'Falha';
      }

      const docText = entry.documentMode === 'custom'
        ? `Personalizado${entry.customFileName ? ` (${entry.customFileName})` : ''}`
        : 'Matriz Oficial CMYK';

      return `
        <div class="pm-history-row">
          <div class="pm-history-row-top">
            <span class="pm-history-date">${escapeHtml(formatDateTimePt(entry.timestamp))}</span>
            <div class="pm-history-badges">
              <span class="pm-h-trigger">${escapeHtml(formatTriggerBadge(entry.trigger))}</span>
              <span class="pm-h-outcome ${badgeCls}">${escapeHtml(badgeLabel)}</span>
            </div>
          </div>
          <div class="pm-history-meta">
            <strong>${escapeHtml(entry.printerName)}</strong> • ${escapeHtml(docText)}
          </div>
          ${entry.message ? `<div class="pm-history-msg">${escapeHtml(entry.message)}</div>` : ''}
        </div>
      `;
    }).join('');
  }

  /**
   * @param {import('./src/types/printerMaintenance').PrinterMaintenanceBroadcastPayload} payload
   */
  function renderPayload(payload) {
    if (isClosed || !payload || !payload.settings || !payload.cycle) return;
    latestPayload = payload;

    const { settings, cycle, printerHealth, isPurging, lastAlert } = payload;
    const busy = Boolean(isPurging || localPurgeBusy);
    const verificationActive = settings.verificationEnabled !== false;

    renderPrinterDropdown(settings.selectedPrinter);

    // Botão e switch de Parar / Retomar Verificação
    if (toggleVerification) {
      toggleVerification.checked = verificationActive;
    }
    if (btnToggleVerification && btnVerifyIcon && btnVerifyText) {
      btnToggleVerification.classList.toggle('is-stop', verificationActive);
      btnToggleVerification.classList.toggle('is-resume', !verificationActive);
      if (verificationActive) {
        btnVerifyIcon.innerHTML = '<i data-lucide="square" style="width:14px;height:14px"></i>';
        btnVerifyText.textContent = 'Parar Verificação';
        btnToggleVerification.title = 'Parar verificação periódica, alertas e widget da impressora colorida';
      } else {
        btnVerifyIcon.innerHTML = '<i data-lucide="play" style="width:14px;height:14px"></i>';
        btnVerifyText.textContent = 'Retomar Verificação';
        btnToggleVerification.title = 'Retomar verificação periódica de impressora colorida';
      }
      hydrateIcons(btnVerifyIcon);
    }

    // Status pill & KPIs
    kpiPrinter.textContent = settings.selectedPrinter || 'Nenhuma impressora vinculada';
    kpiPrinter.title = settings.selectedPrinter || '';

    if (!verificationActive) {
      cycleBadge.className = 'pm-status-pill neutral';
      cycleBadge.textContent = 'Verificação Parada';
      kpiCountdown.textContent = 'Verificação pausada';
      kpiCountdown.className = 'pm-kpi-value';
      kpiProgressFill.style.width = `${cycle.neverPurged ? 0 : Math.max(8, cycle.progressPercent)}%`;
      kpiProgressFill.classList.remove('overdue');
    } else if (!settings.selectedPrinter) {
      cycleBadge.className = 'pm-status-pill neutral';
      cycleBadge.textContent = 'Impressora Não Vinculada';
      kpiCountdown.textContent = 'Aguardando vínculo';
      kpiCountdown.className = 'pm-kpi-value';
      kpiProgressFill.style.width = '0%';
      kpiProgressFill.classList.remove('overdue');
    } else if (busy) {
      cycleBadge.className = 'pm-status-pill cyan';
      cycleBadge.textContent = 'Enviando Purga Silenciosa...';
      kpiCountdown.textContent = 'Disparando canais CMYK...';
      kpiCountdown.className = 'pm-kpi-value cyan';
    } else if (cycle.isOverdue) {
      cycleBadge.className = 'pm-status-pill amber';
      cycleBadge.textContent = cycle.neverPurged ? '1ª Purga Pendente' : 'Ciclo Vencido • Requer Manutenção';
      kpiCountdown.textContent = cycle.neverPurged ? '1ª Purga Inicial Pendente' : 'Requer Manutenção Agora';
      kpiCountdown.className = 'pm-kpi-value amber';
      kpiProgressFill.style.width = '100%';
      kpiProgressFill.classList.add('overdue');
    } else {
      cycleBadge.className = 'pm-status-pill emerald';
      cycleBadge.textContent = `Em Dia • ${cycle.daysRemaining} dia(s) restante(s)`;
      kpiCountdown.textContent = cycle.daysRemaining === 1
        ? `${cycle.hoursRemaining} hora(s) restantes`
        : `${cycle.daysRemaining} dias restantes`;
      kpiCountdown.className = 'pm-kpi-value emerald';
      kpiProgressFill.style.width = `${Math.max(8, cycle.progressPercent)}%`;
      kpiProgressFill.classList.remove('overdue');
    }

    // Validação de prontidão ("assim que tudo estiver pronto") para liberar o Assistente de Impressão
    const hasValidPrinter = Boolean(settings.selectedPrinter);
    const hasValidDocument = settings.documentMode === 'default' || Boolean(settings.customFilePath);
    const isEverythingReady = hasValidPrinter && hasValidDocument && Boolean(settings.cycleIntervalDays);

    btnPurgeNow.disabled = busy || !isEverythingReady;
    btnPurgeNow.classList.toggle('is-ready', !busy && isEverythingReady);
    btnTestCard.disabled = busy || !hasValidPrinter;

    if (!hasValidPrinter) {
      btnPurgeNow.title = 'Selecione uma impressora para liberar o Assistente de Impressão';
    } else if (!hasValidDocument) {
      btnPurgeNow.title = 'Selecione o arquivo personalizado ou use o Documento Padrão para continuar';
    } else {
      btnPurgeNow.title = 'Tudo pronto! Clique para abrir o Assistente de Impressão Preventiva';
    }

    if (busy) {
      btnPurgeIcon.innerHTML = '<span class="pm-inline-spinner"></span>';
      btnPurgeText.textContent = 'Executando Impressão...';
      btnTestCardText.textContent = 'Enviando...';
    } else {
      btnPurgeIcon.innerHTML = '<i data-lucide="sparkles" style="width:15px;height:15px"></i>';
      btnPurgeText.textContent = 'Iniciar Assistente de Impressão';
      btnTestCardText.textContent = 'Testar Folha';
      hydrateIcons(btnPurgeIcon);
    }

    // Indicador físico WMI / Registro
    const selectedFromList = settings.selectedPrinter
      ? cachedPrinters.find(p => p.name === settings.selectedPrinter)
      : null;

    if (!verificationActive) {
      hwIndicator.className = 'pm-hw-chip neutral';
      hwLabel.textContent = 'Verificação parada';
      nextScheduleLabel.textContent = 'Monitoramento contínuo desativado';
    } else if (!settings.selectedPrinter) {
      hwIndicator.className = 'pm-hw-chip neutral';
      hwLabel.textContent = 'Selecione um dispositivo abaixo';
      nextScheduleLabel.textContent = 'Timer determinístico aguardando vínculo';
    } else if (!isSpoolerEnvHealthy) {
      hwIndicator.className = 'pm-hw-chip offline';
      hwLabel.textContent = 'Erro Spooler (winprint) • Requer reparo';
      nextScheduleLabel.textContent = 'Repare o ambiente do Spooler acima para habilitar impressão';
    } else if (printerHealth && printerHealth.found) {
      hwIndicator.className = `pm-hw-chip ${printerHealth.online ? 'online' : 'offline'}`;
      hwLabel.textContent = `${printerHealth.statusLabel}${printerHealth.online ? '' : ' • Fila protegida'}`;
      nextScheduleLabel.textContent = cycle.isOverdue
        ? (settings.autoPrintEnabled ? 'Modo AUTO aguardando impressora Online' : 'Pronta para disparo silencioso')
        : `${cycle.progressPercent}% do ciclo de ${settings.cycleIntervalDays} dias concluído`;
    } else if (selectedFromList) {
      hwIndicator.className = `pm-hw-chip ${selectedFromList.online ? 'online' : 'offline'}`;
      hwLabel.textContent = `${selectedFromList.statusLabel}${selectedFromList.online ? '' : ' • Fila protegida'}`;
      nextScheduleLabel.textContent = `${cycle.progressPercent}% do ciclo de ${settings.cycleIntervalDays} dias concluído`;
    } else {
      hwIndicator.className = 'pm-hw-chip neutral';
      hwLabel.textContent = 'Consultando hardware via WMI...';
    }

    const warningsMuted = Boolean(settings.hideWarnings || localHideWarnings);
    toggleHideWarnings.checked = warningsMuted;
    btnToggleWarnings.classList.toggle('is-muted', warningsMuted);
    btnWarningsText.textContent = warningsMuted ? 'Avisos Ocultos' : 'Ocultar Avisos';

    // Banner de diagnóstico do Spooler (respeita ocultação global ou individual)
    const showSpoolerBanner = !warningsMuted && !spoolerBannerDismissedSession && !isSpoolerEnvHealthy;
    spoolerEnvBanner.style.display = showSpoolerBanner ? 'flex' : 'none';

    // Banner de alerta recente (respeita ocultação global ou individual por timestamp)
    const hasActiveAlert = Boolean(
      !warningsMuted &&
      lastAlert &&
      lastAlert.timestamp !== dismissedAlertTimestamp &&
      (Date.now() - lastAlert.timestamp) < 35000 &&
      (lastAlert.type === 'warning' || lastAlert.type === 'error')
    );
    if (hasActiveAlert && lastAlert) {
      alertBanner.style.display = 'flex';
      alertBanner.className = `pm-alert-banner pm-repair-banner ${lastAlert.type}`;
      alertBannerMsg.textContent = lastAlert.message;
    } else {
      alertBanner.style.display = 'none';
    }

    // Intervalo (5, 7, 10, 15)
    const idx = Math.max(0, INTERVAL_OPTIONS.indexOf(settings.cycleIntervalDays));
    intervalSlider.value = String(idx);
    intervalReadout.textContent = `A cada ${settings.cycleIntervalDays} dias`;
    intervalBtns.forEach((btn) => {
      const btnDays = Number(btn.dataset.days);
      btn.classList.toggle('active', btnDays === settings.cycleIntervalDays);
    });

    // Documento
    const isCustom = settings.documentMode === 'custom';
    docRadios.forEach((r) => {
      r.checked = r.value === settings.documentMode;
    });
    docCardDefault.classList.toggle('active', !isCustom);
    docCardCustom.classList.toggle('active', isCustom);

    if (settings.customFilePath) {
      const fname = extractFileName(settings.customFilePath);
      customFileLabel.textContent = fname;
      customFileLabel.title = settings.customFilePath;
      customFileLabel.classList.add('has-file');
      kpiDocSummary.textContent = isCustom
        ? `Personalizado: ${fname}`
        : 'Documento Padrão ThunderTools (A4)';
    } else {
      customFileLabel.textContent = 'Nenhum arquivo selecionado';
      customFileLabel.title = '';
      customFileLabel.classList.remove('has-file');
      kpiDocSummary.textContent = settings.customHeaderTitle
        ? `Documento Padrão (A4) • Cabeçalho: ${settings.customHeaderTitle}`
        : 'Documento Padrão ThunderTools (A4)';
    }

    // Cabeçalho personalizado: não sobrescreve o que o usuário está digitando
    // nem o rascunho de logo ainda não salvo.
    if (document.activeElement !== headerTitleInput) {
      headerTitleInput.value = settings.customHeaderTitle || '';
    }
    if (!headerLogoDirty) {
      headerLogoDraft = settings.customHeaderLogoDataUrl || null;
    }
    renderHeaderPreview();

    // Toggles
    toggleStartup.checked = Boolean(settings.startWithWindows);
    toggleWidget.checked = Boolean(settings.widgetEnabled);
    toggleAutoPrint.checked = Boolean(settings.autoPrintEnabled);
    if (toggleSmartInk) toggleSmartInk.checked = settings.smartInkSaverEnabled !== false;
    if (toggleErrorAlerts) toggleErrorAlerts.checked = settings.errorAlertsEnabled !== false;

    const activeProfile = settings.purgeProfile || 'standard';
    const profileMeta = PROFILE_OPTIONS.find(p => p.id === activeProfile) || PROFILE_OPTIONS[0];
    if (profileBadgeEl) profileBadgeEl.textContent = profileMeta.label;
    for (const pBtn of profileBtns) {
      pBtn.classList.toggle('active', pBtn.dataset.profile === activeProfile);
    }

    const act = payload.recentPrintActivity || null;
    if (ev307Badge && ev307StatusEl && btnEnableEv307) {
      if (settings.smartInkSaverEnabled === false) {
        ev307Badge.textContent = 'Desativado';
        ev307StatusEl.textContent = 'Economia Inteligente desligada — o ciclo segue estritamente os dias configurados.';
        btnEnableEv307.style.display = 'none';
      } else if (!act) {
        ev307Badge.textContent = 'Pronto p/ checagem';
        ev307StatusEl.innerHTML = 'Antes de purgar automaticamente, consulta o log <code>PrintService/Operational</code> para zerar o ciclo se houver impressão real.';
        btnEnableEv307.style.display = 'none';
      } else if (!act.logEnabled) {
        ev307Badge.textContent = 'Log 307 desligado';
        ev307StatusEl.textContent = 'O log Microsoft-Windows-PrintService/Operational está desativado neste Windows. Clique em "Ativar Log 307" para habilitar.';
        btnEnableEv307.style.display = 'inline-flex';
      } else if (act.hasRecentActivity && act.lastActivityTimestamp) {
        ev307Badge.textContent = `${act.recentRealPrintCount} real(is)`;
        ev307StatusEl.textContent = `Atividade real detectada: "${act.lastDocumentName || 'Documento'}" em ${formatDateTimePt(act.lastActivityTimestamp)}.`;
        btnEnableEv307.style.display = 'none';
      } else {
        ev307Badge.textContent = 'Log 307 ativo';
        ev307StatusEl.textContent = 'Log ativo — nenhuma impressão externa registrada após a última purga.';
        btnEnableEv307.style.display = 'none';
      }
    }

    kpiModeSummary.textContent = !verificationActive
      ? 'Verificação parada pelo usuário'
      : (settings.autoPrintEnabled
        ? 'MODO AUTO ativo (disparo 100% autônomo)'
        : (settings.widgetEnabled ? 'Alerta visual no Widget de Desktop' : 'Disparo manual pelo aplicativo'));

    // Datas
    lastPurgeDateEl.textContent = formatDateTimePt(cycle.lastPurgeTimestamp);
    if (!verificationActive) {
      nextPurgeDateEl.textContent = 'Pausado (verificação parada)';
    } else if (!settings.selectedPrinter) {
      nextPurgeDateEl.textContent = 'Vincule uma impressora';
    } else if (cycle.neverPurged) {
      nextPurgeDateEl.textContent = 'Imediato (1ª purga pendente)';
    } else if (cycle.nextPurgeTimestamp) {
      nextPurgeDateEl.textContent = cycle.isOverdue
        ? `Vencido em ${formatDateTimePt(cycle.nextPurgeTimestamp)}`
        : formatDateTimePt(cycle.nextPurgeTimestamp);
    }

    renderPurgeHistory(settings.purgeHistory);
  }

  async function refreshPrintersAndState() {
    if (isClosed) return;
    btnRefreshPrinters.disabled = true;
    try {
      const [printersRes, state] = await Promise.all([
        pmApi.listPrinters(),
        pmApi.getState()
      ]);
      if (isClosed) return;

      let resolvedList = (printersRes && printersRes.success && Array.isArray(printersRes.printers))
        ? printersRes.printers
        : [];
      let envHealthy = (printersRes && typeof printersRes.spoolerEnvHealthy === 'boolean')
        ? printersRes.spoolerEnvHealthy
        : true;

      // Fallback direto via PowerShell caso o Main Process antigo ainda não tenha sido reiniciado ou WMI retorne vazio
      if (resolvedList.length === 0) {
        const fallbackData = await runPsJson(HYBRID_PRINTER_DISCOVERY_PS, {
          spoolerRunning: true,
          spoolerEnvHealthy: true,
          printers: []
        });
        if (isClosed) return;
        if (fallbackData && typeof fallbackData === 'object' && !Array.isArray(fallbackData)) {
          if (typeof fallbackData.spoolerEnvHealthy === 'boolean') {
            envHealthy = fallbackData.spoolerEnvHealthy;
          }
          if (Array.isArray(fallbackData.printers)) {
            resolvedList = fallbackData.printers;
          } else if (fallbackData.printers) {
            resolvedList = [fallbackData.printers];
          }
        }
      }

      cachedPrinters = resolvedList;
      isSpoolerEnvHealthy = envHealthy;

      if (state) {
        renderPayload(state);
      }
    } catch (_) {
    } finally {
      if (!isClosed) btnRefreshPrinters.disabled = false;
    }
  }

  // ── LISTENERS DOS CONTROLES ──────────────────────────────────────────────────

  printerSelect.addEventListener('change', async () => {
    const chosen = printerSelect.value ? printerSelect.value.trim() : null;
    const res = await pmApi.updateSettings(chosen ? { selectedPrinter: chosen, verificationEnabled: true } : { selectedPrinter: null });
    if (res && res.state) renderPayload(res.state);
    if (chosen) {
      toast('success', 'Impressora Vinculada', `"${chosen}" configurada para manutenção preventiva CMYK.`);
      pmApi.checkPrinterOnline(chosen).catch(() => {});
    }
  });

  btnRefreshPrinters.addEventListener('click', async () => {
    await refreshPrintersAndState();
    if (latestPayload && latestPayload.settings.selectedPrinter) {
      await pmApi.checkPrinterOnline(latestPayload.settings.selectedPrinter);
    }
    toast('info', 'Dispositivos Atualizados', `${cachedPrinters.length} impressora(s) localizada(s) no Windows.`);
  });

  /**
   * Exibe feedback visual imediato dentro da janela para o reparo do Spooler.
   * @param {'running' | 'success' | 'admin' | 'error'} state
   * @param {string} message
   */
  function showRepairFeedback(state, message) {
    if (!repairStatusBox) return;
    repairStatusBox.style.display = 'flex';
    repairStatusBox.className = `pm-repair-status-box ${state}`;

    if (state === 'running') {
      repairStatusBox.innerHTML = `
        <div class="pm-repair-status-lead">
          <span class="pm-inline-spinner"></span>
          <span><strong>Reparando Spooler do Windows...</strong> ${escapeHtml(message)}</span>
        </div>
      `;
      return;
    }

    const iconName = state === 'success' ? 'check-circle-2' : 'wrench';
    const elevateBtnHtml = state === 'admin'
      ? `<button type="button" id="pm-btn-elevate-repair" class="pm-btn primary pm-btn-repair">
           <i data-lucide="shield-check" style="width:14px;height:14px"></i>
           <span>Reiniciar como Administrador</span>
         </button>`
      : '';

    repairStatusBox.innerHTML = `
      <div class="pm-repair-status-lead">
        <i data-lucide="${iconName}" style="width:16px;height:16px;flex-shrink:0"></i>
        <span>${escapeHtml(message)}</span>
      </div>
      <div class="pm-banner-actions">
        ${elevateBtnHtml}
        <button type="button" id="pm-btn-close-repair-status" class="pm-banner-dismiss">
          <i data-lucide="x" style="width:13px;height:13px"></i>
          <span>Fechar</span>
        </button>
      </div>
    `;
    hydrateIcons(repairStatusBox);

    const closeBtn = repairStatusBox.querySelector('#pm-btn-close-repair-status');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        repairStatusBox.style.display = 'none';
      });
    }

    const elevateBtn = repairStatusBox.querySelector('#pm-btn-elevate-repair');
    if (elevateBtn) {
      elevateBtn.addEventListener('click', async () => {
        // @ts-ignore
        if (window.api && typeof window.api.relaunchAsAdmin === 'function') {
          // @ts-ignore
          await window.api.relaunchAsAdmin();
        }
      });
    }
  }

  btnRepairSpoolerEnv.addEventListener('click', async () => {
    btnRepairSpoolerEnv.disabled = true;
    const prevHtml = btnRepairSpoolerEnv.innerHTML;
    btnRepairSpoolerEnv.innerHTML = '<span class="pm-inline-spinner"></span><span>Reparando...</span>';
    showRepairFeedback('running', 'Reconstruindo chaves Windows x64 / winprint.dll, remontando drivers do DriverStore e reiniciando o serviço Spooler...');

    try {
      let repairOk = false;
      let repairMsg = '';
      let needsAdmin = false;

      let usedIpcHandler = false;
      if (typeof pmApi.repairSpoolerEnvironment === 'function') {
        try {
          const res = await pmApi.repairSpoolerEnvironment();
          usedIpcHandler = true;
          repairOk = Boolean(res && res.success);
          needsAdmin = Boolean(res && res.needsAdmin);
          repairMsg = (res && (res.message || res.error)) || '';
        } catch (ipcErr) {
          // Fallback automático via runPsJson caso o Main Process ainda não tenha sido reiniciado (No handler registered)
          usedIpcHandler = false;
        }
      }

      if (!usedIpcHandler) {
        const fb = await runPsJson(
          SPOOLER_ENV_REPAIR_PS,
          { ok: false, msg: 'Não foi possível obter resposta do PowerShell ao reparar o Spooler.' },
          { timeoutMs: 45000 }
        );
        repairOk = Boolean(fb && fb.ok);
        needsAdmin = Boolean(fb && fb.needsAdmin);
        repairMsg = (fb && fb.msg) || '';
      }

      if (repairOk) {
        const okText = repairMsg || 'Chave Control\\Print\\Environments reconstruída e Spooler reiniciado com sucesso!';
        showRepairFeedback('success', okText);
        toast('success', 'Ambiente do Spooler Reparado', okText);
        addToHistory(
          'Reparo do Subsistema de Impressão (winprint / 0x8007070D)',
          'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Print\\Environments reconstruída',
          true,
          'wrench',
          { category: 'Impressão', summary: okText }
        );
        await refreshPrintersAndState();
      } else if (needsAdmin) {
        const adminText = repairMsg || 'O ThunderTools precisa ser executado como Administrador para reparar o Registro do Spooler.';
        showRepairFeedback('admin', adminText);
        toast('warning', 'Permissão de Administrador Necessária', adminText);
      } else {
        const errText = repairMsg || 'Falha ao reconstruir o ambiente do Spooler. Verifique se o aplicativo está rodando como Administrador.';
        showRepairFeedback('error', errText);
        toast('error', 'Falha no Reparo do Spooler', errText);
      }
    } catch (err) {
      const errText = friendlyPmError(err, 'Não foi possível concluir o reparo do Spooler.');
      showRepairFeedback('error', errText);
      toast('error', 'Erro no Reparo do Spooler', errText);
    } finally {
      if (!isClosed) {
        btnRepairSpoolerEnv.disabled = false;
        btnRepairSpoolerEnv.innerHTML = prevHtml;
        hydrateIcons(btnRepairSpoolerEnv);
      }
    }
  });

  intervalBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const days = Number(btn.dataset.days);
      if (!INTERVAL_OPTIONS.includes(days)) return;
      const res = await pmApi.updateSettings({
        cycleIntervalDays: /** @type {import('./src/types/printerMaintenance').PurgeCycleIntervalDays} */ (days)
      });
      if (res && res.state) renderPayload(res.state);
    });
  });

  intervalSlider.addEventListener('change', async () => {
    const idx = Math.max(0, Math.min(INTERVAL_OPTIONS.length - 1, Number(intervalSlider.value)));
    const days = INTERVAL_OPTIONS[idx];
    const res = await pmApi.updateSettings({
      cycleIntervalDays: /** @type {import('./src/types/printerMaintenance').PurgeCycleIntervalDays} */ (days)
    });
    if (res && res.state) renderPayload(res.state);
  });

  docRadios.forEach((radio) => {
    radio.addEventListener('change', async () => {
      if (!radio.checked) return;
      const mode = radio.value === 'custom' ? 'custom' : 'default';
      if (mode === 'custom' && latestPayload && !latestPayload.settings.customFilePath) {
        const picked = await pmApi.selectCustomFile();
        if (picked.canceled) {
          const currentState = await pmApi.getState();
          renderPayload(currentState);
          return;
        }
        return;
      }
      const res = await pmApi.updateSettings({ documentMode: mode });
      if (res && res.state) renderPayload(res.state);
    });
  });

  btnBrowseFile.addEventListener('click', async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const picked = await pmApi.selectCustomFile();
    if (!picked.canceled && picked.filePath) {
      toast('success', 'Documento Personalizado', `Arquivo vinculado: ${extractFileName(picked.filePath)}`);
    } else if (picked.error) {
      toast('error', 'Erro ao Selecionar Arquivo', picked.error);
    }
  });

  // ── Cabeçalho personalizado do teste de impressão ──────────────────────────
  headerTitleInput.addEventListener('input', () => {
    renderHeaderPreview();
  });

  btnHeaderLogo.addEventListener('click', async () => {
    if (typeof pmApi.selectHeaderLogo !== 'function') {
      toast('error', 'Preload desatualizado', 'Atualize o preload.js para escolher a logomarca do cabeçalho.');
      return;
    }
    const picked = await pmApi.selectHeaderLogo();
    if (picked && picked.error) {
      toast('error', 'Logomarca não aceita', picked.error);
      return;
    }
    if (picked && !picked.canceled && picked.dataUrl) {
      headerLogoDraft = picked.dataUrl;
      headerLogoDirty = true;
      renderHeaderPreview();
      toast('info', 'Logomarca escolhida', `“${picked.fileName || 'imagem'}” vai para o cabeçalho ao salvar.`);
    }
  });

  btnHeaderLogoRemove.addEventListener('click', () => {
    headerLogoDraft = null;
    headerLogoDirty = true;
    renderHeaderPreview();
  });

  btnHeaderSave.addEventListener('click', async () => {
    const title = headerTitleInput.value.trim() || null;
    const logo = headerLogoDraft === undefined
      ? (latestPayload && latestPayload.settings.customHeaderLogoDataUrl) || null
      : headerLogoDraft;
    const res = await pmApi.updateSettings({
      customHeaderTitle: title,
      customHeaderLogoDataUrl: logo
    });
    if (res && res.success === false) {
      toast('error', 'Falha ao Salvar o Cabeçalho', (res && res.error) || 'Não foi possível salvar o cabeçalho. Tente novamente.');
      return;
    }
    if (res && res.state) renderPayload(res.state);
    headerLogoDirty = false;
    toast(
      'success',
      'Cabeçalho Salvo',
      title || logo
        ? 'O teste de impressão e a pré-visualização vão sair com a sua marca.'
        : 'Cabeçalho padrão ThunderTools restaurado.'
    );
  });

  btnHeaderReset.addEventListener('click', async () => {
    const res = await pmApi.updateSettings({
      customHeaderTitle: null,
      customHeaderLogoDataUrl: null
    });
    if (res && res.state) renderPayload(res.state);
    headerLogoDraft = null;
    headerLogoDirty = false;
    renderHeaderPreview();
    toast('info', 'Cabeçalho Padrão Restaurado', 'O teste de impressão volta a sair como ThunderTools.');
  });

  /**
   * Para ou retoma a verificação contínua de impressora colorida, alertas em segundo plano e Widget.
   * @param {boolean} enabled
   */
  async function setVerificationEnabled(enabled) {
    const next = Boolean(enabled);
    const payload = next
      ? { verificationEnabled: true }
      : { verificationEnabled: false, widgetEnabled: false };
    const res = await pmApi.updateSettings(payload);
    if (res && res.state) renderPayload(res.state);
    toast(
      next ? 'success' : 'info',
      next ? 'Verificação Colorida Ativada' : 'Verificação Colorida Parada',
      next
        ? 'A verificação periódica de cabeçotes e o acompanhamento da impressora foram retomados.'
        : 'A verificação periódica de impressora colorida, alertas em segundo plano e Widget foram parados.'
    );
  }

  btnToggleVerification?.addEventListener('click', () => {
    const currentlyActive = latestPayload ? latestPayload.settings.verificationEnabled !== false : true;
    setVerificationEnabled(!currentlyActive).catch(() => {});
  });

  toggleVerification?.addEventListener('change', () => {
    setVerificationEnabled(toggleVerification.checked).catch(() => {});
  });

  toggleStartup.addEventListener('change', async () => {
    const enabled = toggleStartup.checked;
    const res = await pmApi.updateSettings({ startWithWindows: enabled });
    if (res && res.state) renderPayload(res.state);
    toast(
      'info',
      enabled ? 'Inicialização Automática Ativada' : 'Inicialização Automática Desativada',
      enabled
        ? 'O serviço preventivo e o Widget subirão silenciosamente com o Windows (--autostart).'
        : 'O ThunderTools não iniciará automaticamente com o Windows.'
    );
  });

  toggleWidget.addEventListener('change', async () => {
    const enabled = toggleWidget.checked;
    const res = await pmApi.updateSettings({ widgetEnabled: enabled });
    if (res && res.state) renderPayload(res.state);
    toast(
      'info',
      enabled ? 'Widget Desktop Ativo' : 'Widget Desktop Oculto',
      enabled
        ? 'O Widget Multi-Aba está visível na sua Área de Trabalho.'
        : 'O Widget de Desktop foi fechado.'
    );
  });

  toggleAutoPrint.addEventListener('change', async () => {
    const enabled = toggleAutoPrint.checked;
    const res = await pmApi.updateSettings({ autoPrintEnabled: enabled });
    if (res && res.state) renderPayload(res.state);
    toast(
      enabled ? 'success' : 'info',
      enabled ? 'Modo Técnico 100% Autônomo Ativo' : 'Modo Autônomo Desativado',
      enabled
        ? 'Quando o ciclo vencer e a impressora estiver Online, a purga será enviada automaticamente sem diálogos.'
        : 'O sistema notificará o vencimento no Widget para disparo manual.'
    );
  });

  btnPreview.addEventListener('click', async () => {
    try {
      const res = await pmApi.openPurgePreview();
      if (res && !res.success && res.error) {
        toast('error', 'Falha ao Abrir Pré-visualização', friendlyPmError(res.error));
      }
    } catch (err) {
      toast('error', 'Falha ao Abrir Pré-visualização', friendlyPmError(err));
    }
  });

  // ── PERFIL DE CALIBRAÇÃO, ECONOMIA 307, QUALIDADE CMYK & RELATÓRIO ──
  for (const pBtn of profileBtns) {
    pBtn.addEventListener('click', async () => {
      const profileId = pBtn.dataset.profile || 'standard';
      const res = await pmApi.updateSettings({ purgeProfile: profileId });
      if (res && res.state) renderPayload(res.state);
      const found = PROFILE_OPTIONS.find(p => p.id === profileId);
      toast('info', 'Perfil de Purga Atualizado', `Folha configurada para: ${found ? found.label : profileId}.`);
    });
  }

  toggleSmartInk?.addEventListener('change', async () => {
    const enabled = toggleSmartInk.checked;
    const res = await pmApi.updateSettings({ smartInkSaverEnabled: enabled });
    if (res && res.state) renderPayload(res.state);
    toast(
      enabled ? 'success' : 'info',
      enabled ? 'Economia Inteligente Ativada' : 'Economia Inteligente Desativada',
      enabled
        ? 'Event ID 307 será consultado antes da purga automática para evitar gasto desnecessário de tinta.'
        : 'Ciclo determinístico seguirá exclusivamente a contagem de dias.'
    );
  });

  toggleErrorAlerts?.addEventListener('change', async () => {
    const enabled = toggleErrorAlerts.checked;
    const res = await pmApi.updateSettings({ errorAlertsEnabled: enabled });
    if (res && res.state) renderPayload(res.state);
    toast(
      enabled ? 'success' : 'info',
      enabled ? 'Alertas de Erro Habilitados' : 'Alertas de Erro Silenciados',
      enabled
        ? 'O Widget exibirá alertas automáticos em primeiro plano ao detectar falhas de impressão ou Spooler.'
        : 'Pop-ups automáticos de alerta de erro foram desativados (verificações manuais e ThunderIA seguem ativas).'
    );
  });

  btnCheckEv307?.addEventListener('click', async () => {
    if (typeof pmApi.checkRecentPrintActivity !== 'function') return;
    btnCheckEv307.disabled = true;
    try {
      const res = await pmApi.checkRecentPrintActivity({ resetIfActive: true, source: 'manual' });
      if (!res?.logEnabled) {
        toast('warning', 'Log 307 Desativado no Windows', 'Habilite o log Microsoft-Windows-PrintService/Operational para detectar impressões reais.');
      } else if (res.resetPerformed) {
        toast('success', 'Ciclo Renovado por Economia de Tinta', `Impressão recente "${res.lastDocumentName || 'Documento'}" detectada! Tinta e folha economizadas.`);
      } else if (res.hasRecentActivity) {
        toast('info', 'Impressão Recente Localizada', `${res.recentRealPrintCount} impressão(ões) encontrada(s) neste ciclo.`);
      } else {
        toast('info', 'Sem Impressões Recentes', 'Nenhuma impressão externa concluída após a última manutenção.');
      }
      const nextState = await pmApi.getState();
      if (nextState) renderPayload(nextState);
    } catch (err) {
      toast('warning', 'Consulta de Uso Real (Event ID 307)', friendlyPmError(err, 'Não foi possível consultar o log de impressões do Windows.'));
    } finally {
      btnCheckEv307.disabled = false;
    }
  });

  btnEnableEv307?.addEventListener('click', async () => {
    if (typeof pmApi.enablePrintServiceLog !== 'function') return;
    btnEnableEv307.disabled = true;
    try {
      const res = await pmApi.enablePrintServiceLog();
      if (res && res.success) {
        toast('success', 'Log Event ID 307 Ativado', 'Monitoramento real de impressões concluídas habilitado no Windows.');
        const nextState = await pmApi.getState();
        if (nextState) renderPayload(nextState);
      } else {
        toast('warning', 'Requer Permissão de Administrador', friendlyPmError(res?.error, 'Execute o ThunderTools como Administrador para ativar o log PrintService/Operational.'));
      }
    } catch (err) {
      toast('warning', 'Requer Reinicialização ou Admin', friendlyPmError(err));
    } finally {
      btnEnableEv307.disabled = false;
    }
  });

  function updateCalChannelSummaryUi() {
    const vals = calSelects.map(s => s.value);
    const hasFail = vals.includes('fail');
    const hasWarn = vals.includes('warn');
    if (calOverallPill) {
      calOverallPill.textContent = hasFail ? 'Canal Entupido' : (hasWarn ? 'Falha Leve' : 'Canais OK');
    }
    if (btnDeepCleanNow) {
      btnDeepCleanNow.style.display = (hasFail || hasWarn) ? 'inline-flex' : 'none';
    }
  }
  calSelects.forEach(s => s.addEventListener('change', updateCalChannelSummaryUi));
  updateCalChannelSummaryUi();

  btnCalPhoto?.addEventListener('click', () => calPhotoInput?.click());
  calPhotoInput?.addEventListener('change', async () => {
    const f = calPhotoInput.files && calPhotoInput.files[0];
    if (!f) return;
    try {
      calPhotoDataUrlDraft = await resizeImageFileToDataUrl(f);
      if (calPhotoThumb) calPhotoThumb.src = calPhotoDataUrlDraft;
      if (calPhotoName) calPhotoName.textContent = f.name;
      if (calPhotoBar) calPhotoBar.style.display = 'flex';
    } catch (err) {
      toast('error', 'Erro na Imagem', friendlyPmError(err, 'Formato ou leitura da imagem falhou.'));
    } finally {
      calPhotoInput.value = '';
    }
  });
  btnCalPhotoClear?.addEventListener('click', () => {
    calPhotoDataUrlDraft = null;
    if (calPhotoBar) calPhotoBar.style.display = 'none';
    if (calPhotoThumb) calPhotoThumb.removeAttribute('src');
  });

  btnDeepCleanNow?.addEventListener('click', async () => {
    const res = await pmApi.updateSettings({ purgeProfile: 'deep-clean' });
    if (res && res.state) renderPayload(res.state);
    btnTestCard?.click();
  });

  btnSaveCal?.addEventListener('click', async () => {
    if (typeof pmApi.recordCalibrationVerdict !== 'function') return;
    const channels = { c: 'ok', m: 'ok', y: 'ok', k: 'ok' };
    calSelects.forEach((s) => {
      const key = /** @type {'c'|'m'|'y'|'k'} */ (s.dataset.channel);
      if (key) channels[key] = s.value;
    });
    const note = calNoteInput ? calNoteInput.value.trim() : '';
    const printer = (latestPayload && latestPayload.settings.selectedPrinter) || 'Impressora Colorida';
    const profile = (latestPayload && latestPayload.settings.purgeProfile) || 'standard';

    btnSaveCal.disabled = true;
    try {
      const res = await pmApi.recordCalibrationVerdict({
        printerName: printer,
        profile,
        channels,
        note,
        photoDataUrl: calPhotoDataUrlDraft
      });
      if (res && res.success) {
        const hasFail = Object.values(channels).includes('fail');
        const hasWarn = Object.values(channels).includes('warn');
        const statusLabel = `C:${channels.c.toUpperCase()} M:${channels.m.toUpperCase()} Y:${channels.y.toUpperCase()} K:${channels.k.toUpperCase()}`;
        reportRecorder.recordTest({
          force: true,
          manual: true,
          category: 'Impressora Colorida',
          title: `Calibração de Cabeçotes — ${printer}`,
          cmd: `Perfil ${profile} (${statusLabel})`,
          status: hasFail ? 'fail' : (hasWarn ? 'warn' : 'ok'),
          success: !hasFail,
          summary: `${statusLabel}${note ? ` • ${note}` : ''}${calPhotoDataUrlDraft ? ' • [Foto anexa]' : ''}`
        });
        toast('success', 'Calibração Registrada no Laudo / O.S.', `${printer}: ${statusLabel} salvo no histórico e anexado à Ordem de Serviço.`);
        if (calNoteInput) calNoteInput.value = '';
        calPhotoDataUrlDraft = null;
        if (calPhotoBar) calPhotoBar.style.display = 'none';
      } else {
        toast('error', 'Falha ao Registrar Calibração', friendlyPmError(res?.error, 'Não foi possível salvar no histórico.'));
      }
    } catch (err) {
      toast('error', 'Falha ao Registrar Calibração', friendlyPmError(err));
    } finally {
      btnSaveCal.disabled = false;
    }
  });

  async function runExportPrinterReport(format) {
    if (typeof pmApi.exportReport !== 'function') return;
    const targetBtn = format === 'html' ? btnExportHtml : btnExportPdf;
    if (targetBtn) targetBtn.disabled = true;
    try {
      const clientName = reportClientInput ? reportClientInput.value.trim() : '';
      let techName = '';
      try { techName = localStorage.getItem('thundertools_tech_name') || ''; } catch (_) {}
      const res = await pmApi.exportReport({ format, clientName, techName });
      if (res && res.success) {
        toast('success', `Relatório da Impressora (${format.toUpperCase()}) Salvo`, res.filePath || 'Documento exportado na pasta Laudos Técnicos.');
        addToHistory(`Relatório Preventivo de Impressora (${format.toUpperCase()})`, res.filePath || 'Laudos Técnicos', true, 'clipboard-check');
        // @ts-ignore
        if (window.api && typeof window.api.openFilePath === 'function' && res.filePath) {
          // @ts-ignore
          window.api.openFilePath(res.filePath);
        }
      } else if (!res?.cancelled) {
        toast('error', 'Falha ao Exportar Relatório', friendlyPmError(res?.error, 'Não foi possível gerar o arquivo.'));
      }
    } catch (err) {
      toast('error', 'Falha ao Exportar Relatório', friendlyPmError(err));
    } finally {
      if (targetBtn) targetBtn.disabled = false;
    }
  }
  btnExportPdf?.addEventListener('click', () => runExportPrinterReport('pdf'));
  btnExportHtml?.addEventListener('click', () => runExportPrinterReport('html'));

  /**
   * Atualiza preferência global de ocultar avisos (Store + localStorage).
   * @param {boolean} hide
   */
  async function setHideWarningsPreference(hide) {
    localHideWarnings = Boolean(hide);
    try {
      localStorage.setItem(HIDE_WARNINGS_LS_KEY, localHideWarnings ? 'true' : 'false');
    } catch (_) {}
    const res = await pmApi.updateSettings({ hideWarnings: localHideWarnings });
    if (res && res.state) {
      renderPayload(res.state);
    } else if (latestPayload) {
      renderPayload(latestPayload);
    }
    toast(
      'info',
      localHideWarnings ? 'Avisos Ocultados' : 'Avisos Reativados',
      localHideWarnings
        ? 'Os banners de aviso foram ocultados desta janela e do Widget.'
        : 'Os avisos de diagnóstico voltaram a ser exibidos.'
    );
  }

  btnToggleWarnings.addEventListener('click', () => {
    const currentlyHidden = Boolean((latestPayload && latestPayload.settings.hideWarnings) || localHideWarnings);
    setHideWarningsPreference(!currentlyHidden).catch(() => {});
  });

  toggleHideWarnings.addEventListener('change', () => {
    setHideWarningsPreference(toggleHideWarnings.checked).catch(() => {});
  });

  btnDismissSpoolerBanner.addEventListener('click', () => {
    spoolerBannerDismissedSession = true;
    spoolerEnvBanner.style.display = 'none';
  });

  btnDismissAlertBanner.addEventListener('click', () => {
    if (latestPayload && latestPayload.lastAlert) {
      dismissedAlertTimestamp = latestPayload.lastAlert.timestamp;
    }
    alertBanner.style.display = 'none';
  });

  async function triggerImmediateTestPrint() {
    if (localPurgeBusy) return;
    localPurgeBusy = true;
    if (latestPayload) renderPayload(latestPayload);

    try {
      const targetPrinter = (latestPayload && latestPayload.settings.selectedPrinter) || 'Impressora';
      const result = await pmApi.executeSilentPurge('manual');

      if (result && result.success) {
        toast('success', 'Impressão de Teste Enviada', `Folha enviada silenciosamente com sucesso para "${targetPrinter}"!`);
        addToHistory(
          `Teste de Purga CMYK: ${targetPrinter}`,
          'Impressão silenciosa imediata (Teste)',
          true,
          'printer',
          { category: 'Impressão', summary: `Impressão silenciosa de teste enviada com sucesso para ${targetPrinter}` }
        );
      } else {
        const msg = (result && result.error) || 'Não foi possível enviar a impressão de teste.';
        if (!localHideWarnings && !(latestPayload && latestPayload.settings.hideWarnings)) {
          toast(result && result.abortedOffline ? 'warning' : 'error', 'Impressão Abortada', msg);
        }
        addToHistory(
          `Impressão Abortada: ${targetPrinter}`,
          msg,
          false,
          'printer',
          { category: 'Impressão', summary: msg }
        );
      }
    } finally {
      localPurgeBusy = false;
      if (!isClosed) {
        const fresh = await pmApi.getState();
        if (fresh) renderPayload(fresh);
      }
    }
  }

  /**
   * Abre o Assistente Guiado de Impressão Preventiva quando todas as configurações estão prontas.
   */
  async function openPrintAssistantWizard() {
    if (localPurgeBusy || !latestPayload || !latestPayload.settings.selectedPrinter) return;

    const existingWiz = document.getElementById('pm-assistant-wizard-backdrop');
    if (existingWiz) existingWiz.remove();

    const { settings } = latestPayload;
    const printerName = settings.selectedPrinter || '';
    const docSummary = settings.documentMode === 'custom' && settings.customFilePath
      ? `Arquivo Personalizado (${extractFileName(settings.customFilePath)})`
      : 'Documento Padrão ThunderTools — Purge & Calibration Matrix (A4)';
    const modeSummary = settings.autoPrintEnabled
      ? '100% Autônomo (disparo automático ao vencer)'
      : 'Assistido via Widget de Desktop';

    const backdrop = document.createElement('div');
    backdrop.id = 'pm-assistant-wizard-backdrop';
    backdrop.className = 'pm-wizard-backdrop';

    backdrop.innerHTML = `
      <div class="pm-wizard-dialog" role="dialog" aria-modal="true" aria-label="Assistente de Impressão Preventiva">
        <div class="pm-wizard-header">
          <div class="pm-wizard-title-group">
            <div class="pm-wizard-badge-icon">
              <i data-lucide="sparkles" style="width:20px;height:20px"></i>
            </div>
            <div>
              <h3 class="pm-wizard-title">Assistente de Impressão Preventiva</h3>
              <p class="pm-wizard-sub">Verificação final de prontidão e ativação do ciclo determinístico CMYK</p>
            </div>
          </div>
          <button type="button" class="pm-close-x" id="pm-wiz-close" aria-label="Fechar Assistente">
            <i data-lucide="x" style="width:16px;height:16px"></i>
          </button>
        </div>

        <div class="pm-wizard-checklist">
          <div class="pm-wiz-item ok">
            <i data-lucide="check-circle-2" style="width:16px;height:16px"></i>
            <div class="pm-wiz-item-copy">
              <span>Dispositivo Vinculado</span>
              <strong>${escapeHtml(printerName)}</strong>
            </div>
          </div>

          <div class="pm-wiz-item checking" id="pm-wiz-hw-item">
            <span class="pm-inline-spinner"></span>
            <div class="pm-wiz-item-copy">
              <span>Inspeção de Hardware &amp; Spooler (WMI)</span>
              <strong id="pm-wiz-hw-status">Consultando disponibilidade física da impressora...</strong>
            </div>
          </div>

          <div class="pm-wiz-item ok">
            <i data-lucide="check-circle-2" style="width:16px;height:16px"></i>
            <div class="pm-wiz-item-copy">
              <span>Documento de Disparo</span>
              <strong>${escapeHtml(docSummary)}</strong>
            </div>
          </div>

          <div class="pm-wiz-item ok">
            <i data-lucide="check-circle-2" style="width:16px;height:16px"></i>
            <div class="pm-wiz-item-copy">
              <span>Ciclo &amp; Modo de Operação</span>
              <strong>A cada ${settings.cycleIntervalDays} dias • ${escapeHtml(modeSummary)}</strong>
            </div>
          </div>
        </div>

        <div id="pm-wiz-live-feedback" class="pm-wiz-feedback" style="display: none;"></div>

        <div class="pm-wizard-footer">
          <button type="button" id="pm-wiz-btn-cancel" class="pm-btn secondary">
            <span>Voltar</span>
          </button>
          <div class="pm-wizard-cta-group">
            <button type="button" id="pm-wiz-btn-activate-only" class="pm-btn secondary" title="Inicia a contagem do ciclo de ${settings.cycleIntervalDays} dias a partir de hoje sem imprimir uma folha agora">
              <i data-lucide="rocket" style="width:15px;height:15px"></i>
              <span>Ativar Ciclo Sem Imprimir Agora</span>
            </button>
            <button type="button" id="pm-wiz-btn-print-start" class="pm-btn primary is-ready">
              <span id="pm-wiz-print-icon"><i data-lucide="zap" style="width:15px;height:15px"></i></span>
              <span id="pm-wiz-print-text">Executar 1ª Purga &amp; Ativar Ciclo</span>
            </button>
          </div>
        </div>
      </div>
    `;

    overlay.appendChild(backdrop);
    hydrateIcons(backdrop);

    const hwItemEl = /** @type {HTMLElement} */ (backdrop.querySelector('#pm-wiz-hw-item'));
    const hwStatusEl = /** @type {HTMLElement} */ (backdrop.querySelector('#pm-wiz-hw-status'));
    const feedbackEl = /** @type {HTMLElement} */ (backdrop.querySelector('#pm-wiz-live-feedback'));
    const btnCloseWiz = /** @type {HTMLButtonElement} */ (backdrop.querySelector('#pm-wiz-close'));
    const btnCancelWiz = /** @type {HTMLButtonElement} */ (backdrop.querySelector('#pm-wiz-btn-cancel'));
    const btnActivateOnly = /** @type {HTMLButtonElement} */ (backdrop.querySelector('#pm-wiz-btn-activate-only'));
    const btnPrintStart = /** @type {HTMLButtonElement} */ (backdrop.querySelector('#pm-wiz-btn-print-start'));
    const wizPrintIcon = /** @type {HTMLElement} */ (backdrop.querySelector('#pm-wiz-print-icon'));
    const wizPrintText = /** @type {HTMLElement} */ (backdrop.querySelector('#pm-wiz-print-text'));

    const closeWizard = () => {
      if (localPurgeBusy) return;
      backdrop.remove();
    };

    btnCloseWiz.addEventListener('click', closeWizard);
    btnCancelWiz.addEventListener('click', closeWizard);
    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) closeWizard();
    });

    // Checagem WMI em tempo real ao abrir o assistente
    (async () => {
      try {
        if (!isSpoolerEnvHealthy) {
          hwItemEl.className = 'pm-wiz-item warn';
          hwItemEl.innerHTML = `
            <i data-lucide="alert-triangle" style="width:16px;height:16px"></i>
            <div class="pm-wiz-item-copy">
              <span>Inspeção de Hardware &amp; Spooler (WMI)</span>
              <strong>Ambiente do Spooler requer reparo (winprint) — você já pode ativar o ciclo ou reparar antes de imprimir</strong>
            </div>
          `;
          hydrateIcons(hwItemEl);
          return;
        }

        const check = await pmApi.checkPrinterOnline(printerName);
        if (!backdrop.isConnected) return;

        if (check && check.online) {
          hwItemEl.className = 'pm-wiz-item ok';
          hwItemEl.innerHTML = `
            <i data-lucide="check-circle-2" style="width:16px;height:16px"></i>
            <div class="pm-wiz-item-copy">
              <span>Inspeção de Hardware &amp; Spooler (WMI)</span>
              <strong>Online • Pronta para receber purga silenciosa sem retenção de fila</strong>
            </div>
          `;
        } else {
          const reason = (check && check.details && (check.details.reason || check.details.statusLabel)) || 'Dispositivo Offline no momento';
          hwItemEl.className = 'pm-wiz-item warn';
          hwItemEl.innerHTML = `
            <i data-lucide="alert-triangle" style="width:16px;height:16px"></i>
            <div class="pm-wiz-item-copy">
              <span>Inspeção de Hardware &amp; Spooler (WMI)</span>
              <strong>${escapeHtml(reason)}</strong>
            </div>
          `;
        }
        hydrateIcons(hwItemEl);
      } catch (_) {
        if (!backdrop.isConnected) return;
        hwStatusEl.textContent = 'Verificação concluída';
      }
    })();

    // Opção 1: Ativar apenas o ciclo e monitoramento a partir de hoje (sem imprimir folha agora)
    btnActivateOnly.addEventListener('click', async () => {
      btnActivateOnly.disabled = true;
      btnPrintStart.disabled = true;
      try {
        const nowTs = Date.now();
        const res = await pmApi.updateSettings({
          lastPurgeTimestamp: nowTs,
          verificationEnabled: true
        });
        if (res && res.state) renderPayload(res.state);

        const widgetActiveNow = Boolean(res && res.state && res.state.settings && res.state.settings.widgetEnabled);
        toast(
          'success',
          'Assistente de Impressão Ativado',
          `Ciclo de ${settings.cycleIntervalDays} dias iniciado para "${printerName}"${widgetActiveNow ? ' e Widget ativo na Área de Trabalho!' : '.'}`
        );
        addToHistory(
          `Assistente Preventivo Ativado: ${printerName}`,
          `Ciclo determinístico de ${settings.cycleIntervalDays} dias iniciado`,
          true,
          'sparkles',
          { category: 'Impressão', summary: `Monitoramento preventivo de ${settings.cycleIntervalDays} dias ativado para ${printerName}` }
        );
        backdrop.remove();
      } finally {
        btnActivateOnly.disabled = false;
        btnPrintStart.disabled = false;
      }
    });

    // Opção 2: Executar a 1ª Purga Silenciosa agora e iniciar o ciclo
    btnPrintStart.addEventListener('click', async () => {
      if (localPurgeBusy) return;
      localPurgeBusy = true;
      btnPrintStart.disabled = true;
      btnActivateOnly.disabled = true;
      btnCancelWiz.disabled = true;
      wizPrintIcon.innerHTML = '<span class="pm-inline-spinner"></span>';
      wizPrintText.textContent = 'Enviando Purga Silenciosa...';

      feedbackEl.style.display = 'flex';
      feedbackEl.className = 'pm-wiz-feedback running';
      feedbackEl.textContent = 'Validando WMI, renderizando documento em segundo plano e enviando silenciosamente ao driver...';

      if (latestPayload) renderPayload(latestPayload);

      try {
        const result = await pmApi.executeSilentPurge('manual');
        if (result && result.success) {
          const updRes = await pmApi.updateSettings({ verificationEnabled: true });
          const widgetActiveNow = Boolean(updRes && updRes.state && updRes.state.settings && updRes.state.settings.widgetEnabled);
          feedbackEl.className = 'pm-wiz-feedback ok';
          feedbackEl.textContent = `Purga concluída com sucesso! Ciclo de ${settings.cycleIntervalDays} dias iniciado${widgetActiveNow ? ' e Widget ativo' : ''}.`;
          toast('success', 'Assistente Concluído com Sucesso', `1ª purga enviada para "${printerName}" e ciclo preventivo ativado!`);
          addToHistory(
            `Purga Preventiva CMYK: ${printerName}`,
            'Assistente de Impressão — 1ª Purga & Ciclo Ativado',
            true,
            'printer',
            { category: 'Impressão', summary: `Purga silenciosa enviada e ciclo de ${settings.cycleIntervalDays} dias iniciado para ${printerName}` }
          );
          setTimeout(() => {
            if (backdrop.isConnected) backdrop.remove();
          }, 1400);
        } else {
          const errMsg = (result && result.error) || 'Impressora Offline ou indisponível no momento.';
          feedbackEl.className = 'pm-wiz-feedback warn';
          feedbackEl.textContent = `${errMsg} Você pode ligar a impressora e tentar novamente, ou clicar em "Ativar Ciclo Sem Imprimir Agora".`;
          addToHistory(
            `Purga Abortada pelo Assistente: ${printerName}`,
            errMsg,
            false,
            'printer',
            { category: 'Impressão', summary: errMsg }
          );
        }
      } finally {
        localPurgeBusy = false;
        btnPrintStart.disabled = false;
        btnActivateOnly.disabled = false;
        btnCancelWiz.disabled = false;
        wizPrintIcon.innerHTML = '<i data-lucide="zap" style="width:15px;height:15px"></i>';
        wizPrintText.textContent = 'Executar 1ª Purga & Ativar Ciclo';
        hydrateIcons(wizPrintIcon);

        if (!isClosed) {
          const fresh = await pmApi.getState();
          if (fresh) renderPayload(fresh);
        }
      }
    });
  }

  btnPurgeNow.addEventListener('click', openPrintAssistantWizard);
  btnTestCard.addEventListener('click', triggerImmediateTestPrint);

  btnClearLog.addEventListener('click', async () => {
    const res = await pmApi.clearHistory();
    if (res && res.state) renderPayload(res.state);
    toast('info', 'Log Limpo', 'Os registros visuais de histórico de purga foram limpos.');
  });

  unsubscribeState = pmApi.onStateUpdate((payload) => {
    renderPayload(payload);
  });

  await refreshPrintersAndState();

  if (ctx.focusPrinter && !isClosed) {
    try { printerSelect.focus(); } catch (_) {}
  }
}
