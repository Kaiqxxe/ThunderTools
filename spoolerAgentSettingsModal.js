import { runPsJson } from './proFeatures.js';

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function friendlyError(err, fallback) {
  if (typeof globalThis.ttFormatFriendlyError === 'function') {
    return globalThis.ttFormatFriendlyError(err, fallback);
  }
  const raw = String(err && err.message ? err.message : err || '').trim();
  return raw.replace(/^Error invoking remote method '[^']+':\s*/i, '').replace(/^Error:\s*/i, '') || fallback || 'Falha ao comunicar com o Windows.';
}

function isRestartError(err) {
  if (typeof globalThis.ttIsMainProcessRestartError === 'function') {
    return globalThis.ttIsMainProcessRestartError(err);
  }
  const raw = String(err && err.message ? err.message : err || '');
  return /no handler registered for|channel is not registered/i.test(raw);
}

function psSingleQuote(value) {
  return `'${String(value || '').replace(/\0/g, '').replace(/'/g, "''")}'`;
}

async function runConnectionTestPsFallback(targetPrinter) {
  if (!targetPrinter) {
    return {
      success: false,
      printerName: '',
      portType: 'none',
      severity: 'neutral',
      reachable: false,
      summary: 'Selecione uma impressora antes de testar a porta ou IP.',
      testedAt: Date.now()
    };
  }
  const qPrinter = psSingleQuote(targetPrinter);
  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$wqlPrinter = (${qPrinter}).Replace('\\','\\\\').Replace("'","\\'")
$pr = Get-CimInstance Win32_Printer -Filter ("Name='" + $wqlPrinter + "'") | Select-Object -First 1
if (-not $pr) {
  [PSCustomObject]@{ found=$false; printerName=${qPrinter} } | ConvertTo-Json -Compress
  exit 0
}
$portName = [string]$pr.PortName
$driverName = [string]$pr.DriverName
$hostAddress = ''
$portNumber = 9100
if ($portName) {
  $wqlPort = $portName.Replace('\\','\\\\').Replace("'","\\'")
  $tcpPort = Get-CimInstance Win32_TCPIPPrinterPort -Filter ("Name='" + $wqlPort + "'") | Select-Object -First 1
  if ($tcpPort) {
    $hostAddress = [string]$tcpPort.HostAddress
    if ($tcpPort.PortNumber) { $portNumber = [int]$tcpPort.PortNumber }
  } else {
    $regTcp = Get-ItemProperty -LiteralPath ("HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Print\\Monitors\\Standard TCP/IP Port\\Ports\\" + $portName) -ErrorAction SilentlyContinue
    if ($regTcp) {
      if ($regTcp.HostName) { $hostAddress = [string]$regTcp.HostName }
      elseif ($regTcp.IPAddress) { $hostAddress = [string]$regTcp.IPAddress }
      if ($regTcp.PortNumber) { $portNumber = [int]$regTcp.PortNumber }
    }
  }
}
if (-not $hostAddress -and $portName -match '(?<!\\d)(\\d{1,3}(?:\\.\\d{1,3}){3})(?!\\d)') {
  $hostAddress = $Matches[1]
}
$resolvedIp = ''
if ($hostAddress) {
  if ($hostAddress -match '^\\d{1,3}(?:\\.\\d{1,3}){3}$') { $resolvedIp = $hostAddress }
  else {
    try {
      $ips = [System.Net.Dns]::GetHostAddresses($hostAddress) | Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork }
      if ($ips -and $ips.Count -gt 0) { $resolvedIp = [string]$ips[0].IPAddressToString }
    } catch {}
  }
}
$pingOk = $false; $pingMs = $null; $tcpReachable = $false; $tcpPortHit = $null; $tcpLatencyMs = $null
$probeHost = if ($resolvedIp) { $resolvedIp } else { $hostAddress }
if ($probeHost) {
  try {
    $pinger = New-Object System.Net.NetworkInformation.Ping
    $reply = $pinger.Send($probeHost, 1100)
    if ($reply -and $reply.Status -eq [System.Net.NetworkInformation.IPStatus]::Success) {
      $pingOk = $true; $pingMs = [int]$reply.RoundtripTime
    }
    $pinger.Dispose()
  } catch {}
  foreach ($candPort in @($portNumber, 9100, 515, 631) | Select-Object -Unique) {
    try {
      $cli = New-Object System.Net.Sockets.TcpClient
      $sw = [System.Diagnostics.Stopwatch]::StartNew()
      $iar = $cli.BeginConnect($probeHost, [int]$candPort, $null, $null)
      if ($iar.AsyncWaitHandle.WaitOne(1100, $false) -and $cli.Connected) {
        $cli.EndConnect($iar); $sw.Stop()
        $tcpReachable = $true; $tcpPortHit = [int]$candPort; $tcpLatencyMs = [int][Math]::Max(1, $sw.ElapsedMilliseconds)
        $cli.Close(); break
      }
      $cli.Close()
    } catch {}
  }
}
[PSCustomObject]@{
  found=$true
  printerName=[string]$pr.Name
  portName=$portName
  driverName=$driverName
  hostAddress=$hostAddress
  resolvedIp=$resolvedIp
  portNumber=$portNumber
  workOffline=[bool]$pr.WorkOffline
  pingOk=[bool]$pingOk
  pingMs=$pingMs
  tcpReachable=[bool]$tcpReachable
  tcpPortHit=$tcpPortHit
  tcpLatencyMs=$tcpLatencyMs
} | ConvertTo-Json -Compress
`;
  const raw = await runPsJson(psScript, null);
  if (!raw || raw.found === false) {
    return {
      success: false,
      printerName: targetPrinter,
      portType: 'unknown',
      severity: 'error',
      reachable: false,
      summary: 'A impressora selecionada não foi encontrada no Windows. Atualize a lista via WMI.',
      testedAt: Date.now()
    };
  }
  const port = String(raw.portName || '');
  const host = String(raw.resolvedIp || raw.hostAddress || '');
  const portType = /^USB\d+/i.test(port) ? 'usb'
    : (/^(PORTPROMPT:|FILE:|NUL:|XPSPORT:|SHRFAX:)/i.test(port) ? 'virtual'
      : (/^WSD-/i.test(port) ? 'wsd' : (host ? 'tcpip' : 'other')));
  const reachable = portType === 'tcpip' ? Boolean(raw.tcpReachable || raw.pingOk) : !raw.workOffline;
  const possibleDhcpChange = Boolean(portType === 'tcpip' && host && !raw.tcpReachable && !raw.pingOk);
  let summary = '';
  let severity = reachable ? 'ok' : 'warning';
  if (portType === 'virtual') {
    severity = 'ok';
    summary = `Porta virtual (${port}) pronta para impressão local.`;
  } else if (portType === 'usb') {
    summary = raw.workOffline ? `Porta USB (${port}) marcada como Offline no Windows.` : `Conexão USB (${port}) ativa e pronta.`;
  } else if (possibleDhcpChange) {
    summary = `IP ${host}:${raw.portNumber || 9100} não respondeu ao Ping nem TCP (9100/515/631). Verifique se a impressora está ligada ou se o roteador trocou o IP via DHCP.`;
  } else if (reachable && host) {
    const rtt = raw.pingMs !== null ? `Ping ${raw.pingMs}ms` : `TCP ${raw.tcpLatencyMs || 1}ms`;
    summary = `Rede ${host} acessível (${rtt}${raw.tcpPortHit ? ` • Porta ${raw.tcpPortHit}` : ''}).`;
  } else {
    summary = `Porta ${port || 'desconhecida'} (${raw.workOffline ? 'Offline' : 'Ativa'}).`;
  }
  return {
    success: true,
    printerName: targetPrinter,
    portType,
    portName: port,
    currentIp: host,
    tcpPortHit: raw.tcpPortHit || null,
    pingMs: raw.pingMs ?? null,
    tcpLatencyMs: raw.tcpLatencyMs ?? null,
    reachable,
    possibleDhcpChange,
    severity,
    summary,
    testedAt: Date.now()
  };
}

async function cancelJobPsFallback(jobId) {
  const cleanId = String(jobId ?? '').trim();
  if (!/^\d{1,10}$/.test(cleanId)) {
    return { success: false, error: 'ID de documento inválido para cancelamento.' };
  }
  const script = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$idInt = [int]${cleanId}
$job = Get-CimInstance Win32_PrintJob -ErrorAction SilentlyContinue | Where-Object { [int]$_.JobId -eq $idInt } | Select-Object -First 1
if ($job) { Remove-CimInstance -InputObject $job -ErrorAction Stop }
Start-Sleep -Milliseconds 300
$still = Get-CimInstance Win32_PrintJob -ErrorAction SilentlyContinue | Where-Object { [int]$_.JobId -eq $idInt } | Select-Object -First 1
[PSCustomObject]@{ ok = ($null -eq $still) } | ConvertTo-Json -Compress
`;
  const res = await runPsJson(script, { ok: false });
  if (res && res.ok) {
    return { success: true, message: `Trabalho #${cleanId} cancelado sem interromper outros documentos.` };
  }
  return { success: false, error: `Não foi possível cancelar o trabalho #${cleanId} pelo método direto; reinicie o Spooler ou o aplicativo como Administrador.` };
}

function formatBytes(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '0 KB';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${Math.max(1, Math.round(num / 1024))} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

const LOG_BADGE_MAP = {
  ok: { cls: 'ok', label: 'Sucesso' },
  warn: { cls: 'warn', label: 'Atenção' },
  error: { cls: 'err', label: 'Falha' },
  info: { cls: 'info', label: 'Evento' }
};

export async function showSpoolerAgentSettingsModal() {
  if (document.getElementById('tt-spooler-agent-overlay')) return;

  const overlay = document.createElement('div');
  overlay.id = 'tt-spooler-agent-overlay';
  overlay.className = 'modal-overlay pm-fullscreen-overlay';
  overlay.innerHTML = `
    <div class="modal details-modal pm-fullscreen-modal" role="dialog" aria-modal="true" aria-labelledby="spooler-agent-title">
      <!-- CABEÇALHO SUPERIOR -->
      <div class="pm-modal-topbar">
        <div class="pm-hero-left">
          <div class="pm-hero-icon">
            <i data-lucide="printer" style="width:24px;height:24px" aria-hidden="true"></i>
          </div>
          <div class="pm-hero-copy">
            <div class="pm-title-row">
              <h2 id="spooler-agent-title" class="pm-title">Agente de Spooler e Impressoras</h2>
              <span id="agent-live-pill" class="pm-status-pill neutral">Aguardando configuração</span>
            </div>
            <p class="pm-subtitle">
              Configure qual fila será monitorada e como o ThunderTools deve responder a falhas de impressão.
            </p>
          </div>
        </div>

        <div class="pm-hero-actions">
          <button type="button" class="pm-btn secondary" id="agent-test-spooler">
            <i data-lucide="activity" style="width:15px;height:15px" aria-hidden="true"></i>
            <span>Testar Spooler</span>
          </button>
          <button type="button" class="pm-btn secondary" id="agent-restart-spooler">
            <i data-lucide="rotate-cw" style="width:15px;height:15px" aria-hidden="true"></i>
            <span>Reiniciar Serviço</span>
          </button>
          <button type="button" class="pm-btn primary" id="agent-save-settings">
            <i data-lucide="save" style="width:15px;height:15px" aria-hidden="true"></i>
            <span>Salvar Configurações</span>
          </button>
          <button type="button" class="pm-close-x" data-close aria-label="Fechar painel" title="Fechar janela (Esc)">
            <i data-lucide="x" style="width:18px;height:18px" aria-hidden="true"></i>
          </button>
        </div>
      </div>

      <!-- FAIXA DE KPIs EXECUTIVOS EM TEMPO REAL -->
      <div class="pm-kpi-strip" aria-label="Resumo do agente">
        <div class="pm-kpi-card">
          <span class="pm-kpi-label"><i data-lucide="printer" style="width:13px;height:13px" aria-hidden="true"></i> Dispositivo &amp; Status WMI</span>
          <strong id="agent-kpi-printer" class="pm-kpi-value">Carregando impressora…</strong>
          <div class="pm-kpi-foot">
            <span id="agent-kpi-printer-state" class="pm-hw-chip neutral">
              <span class="pm-dot"></span>
              <span id="agent-kpi-printer-state-text">Aguardando estado</span>
            </span>
          </div>
        </div>

        <div class="pm-kpi-card">
          <span class="pm-kpi-label"><i data-lucide="timer" style="width:13px;height:13px" aria-hidden="true"></i> Serviço Spooler</span>
          <strong id="agent-kpi-service" class="pm-kpi-value cyan">Aguardando diagnóstico</strong>
          <div class="pm-kpi-progress-wrap">
            <div class="pm-kpi-progress-track">
              <div id="agent-kpi-service-meter" class="pm-kpi-progress-fill" style="width: 100%;"></div>
            </div>
            <span id="agent-kpi-service-detail" class="pm-kpi-sub">Estado do serviço Windows</span>
          </div>
        </div>

        <div class="pm-kpi-card">
          <span class="pm-kpi-label"><i data-lucide="files" style="width:13px;height:13px" aria-hidden="true"></i> Arquivos Travados</span>
          <strong id="agent-kpi-jobs" class="pm-kpi-value pm-kpi-mono">SPL / SHD · 30s</strong>
          <span id="agent-kpi-jobs-detail" class="pm-kpi-sub">Remove somente com erro confirmado</span>
        </div>

        <div class="pm-kpi-card">
          <span class="pm-kpi-label"><i data-lucide="shield-check" style="width:13px;height:13px" aria-hidden="true"></i> Estado do Agente</span>
          <strong id="agent-kpi-config" class="pm-kpi-value">Carregando configurações</strong>
          <span id="agent-kpi-config-detail" class="pm-kpi-sub">Preserva fila em falhas físicas</span>
        </div>
      </div>

      <!-- ÁREA CENTRAL EM 3 COLUNAS ESPAÇOSAS -->
      <div class="pm-workspace-grid">
        <!-- COLUNA 1: IMPRESSORA MONITORADA & DIAGNÓSTICO DA FILA -->
        <div class="pm-col">
          <div class="pm-block pm-block-stretch">
            <div class="pm-block-header">
              <label for="agent-printer-select" class="pm-label">
                <i data-lucide="printer" style="width:14px;height:14px" aria-hidden="true"></i>
                1. Impressora Monitorada
              </label>
              <button type="button" class="pm-icon-btn" id="agent-refresh-printers" title="Recarregar dispositivos do Windows e validar status físico via WMI">
                <i data-lucide="refresh-cw" style="width:13px;height:13px" aria-hidden="true"></i>
                <span>Atualizar WMI</span>
              </button>
            </div>

            <select id="agent-printer-select" class="pm-select" disabled>
              <option value="">Carregando impressoras…</option>
            </select>

            <div class="pm-quick-test-bar" id="agent-quick-diag-bar" style="flex-direction: column; align-items: stretch; gap: 10px;">
              <div class="pm-quick-test-copy" style="width: 100%;">
                <strong>Diagnóstico da Fila</strong>
                <span id="agent-diagnostic-text" style="white-space: normal; word-break: break-word;">Inspeciona arquivos SPL/SHD e o estado do serviço Spooler agora.</span>
              </div>
              <div style="display:flex; gap:8px; align-items:center; justify-content: flex-end; flex-wrap:wrap; width: 100%;">
                <button type="button" class="pm-btn primary pm-btn-compact" id="agent-repair-action" style="display:none;">
                  <i data-lucide="wrench" style="width:14px;height:14px" aria-hidden="true"></i>
                  <span id="agent-repair-action-text">Corrigir Agora</span>
                </button>
                <button type="button" class="pm-btn secondary pm-btn-compact" id="agent-check-queue">
                  <i data-lucide="search-check" style="width:14px;height:14px" aria-hidden="true"></i>
                  <span>Verificar Fila</span>
                </button>
              </div>
            </div>

            <div class="pm-conn-card" id="agent-conn-card">
              <div class="pm-conn-head">
                <div class="pm-conn-title-wrap">
                  <i data-lucide="network" style="width:14px;height:14px" aria-hidden="true"></i>
                  <strong>Conectividade &amp; Porta (IP / USB)</strong>
                </div>
                <div class="pm-conn-badges">
                  <span id="agent-conn-port-badge" class="pm-badge-mono">Aguardando porta</span>
                  <span id="agent-conn-latency" class="pm-badge-mono" style="display:none;"></span>
                </div>
              </div>
              <div id="agent-conn-summary" class="pm-conn-summary">
                Teste a comunicação TCP/IP (9100/515/631), Ping ou conexão USB e detecte trocas de IP DHCP no roteador.
              </div>
              <div class="pm-conn-actions">
                <button type="button" class="pm-btn secondary pm-btn-compact" id="agent-ack-ip" style="display:none;">
                  <i data-lucide="check-circle" style="width:13px;height:13px" aria-hidden="true"></i>
                  <span>Confirmar Novo IP</span>
                </button>
                <button type="button" class="pm-btn secondary pm-btn-compact" id="agent-test-conn">
                  <i data-lucide="radar" style="width:13px;height:13px" aria-hidden="true"></i>
                  <span>Testar Porta / Ping</span>
                </button>
              </div>
            </div>

            <p class="pm-field-note">
              Antes de agir, o ThunderTools consulta <code>Win32_Printer</code>, porta TCP/IP/USB e o serviço <code>Spooler</code> em tempo real para evitar perda de documentos válidos.
            </p>
          </div>
        </div>

        <!-- COLUNA 2: RESPOSTA A FALHAS & TRABALHOS NA FILA -->
        <div class="pm-col">
          <div class="pm-block pm-block-stretch">
            <div class="pm-block-header">
              <span class="pm-label">
                <i data-lucide="shield" style="width:14px;height:14px" aria-hidden="true"></i>
                2. Resposta a Falhas &amp; Trabalhos na Fila
              </span>
            </div>

            <div class="pm-toggles-list">
              <label class="pm-toggle-item highlight-tech" data-rule-card for="agent-enabled">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Ativar Agente de Spooler</span>
                  <span class="pm-toggle-desc">Monitora eventos da fila e o serviço Spooler para a impressora selecionada.</span>
                </div>
                <span class="pm-switch">
                  <input id="agent-enabled" type="checkbox" />
                  <span class="pm-switch-track"></span>
                </span>
              </label>

              <label class="pm-toggle-item" data-rule-card for="agent-auto-restart">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Reiniciar o Spooler quando parar</span>
                  <span class="pm-toggle-desc">Inicia o serviço automaticamente quando o agente detectar que ele foi interrompido.</span>
                </div>
                <span class="pm-switch">
                  <input id="agent-auto-restart" type="checkbox" />
                  <span class="pm-switch-track"></span>
                </span>
              </label>

              <label class="pm-toggle-item" data-rule-card for="agent-auto-clear">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Remover trabalhos travados da fila</span>
                  <span class="pm-toggle-desc">Remove somente arquivos SPL/SHD do trabalho com erro e tamanho inalterado por 30 segundos.</span>
                </div>
                <span class="pm-switch">
                  <input id="agent-auto-clear" type="checkbox" />
                  <span class="pm-switch-track"></span>
                </span>
              </label>

              <label class="pm-toggle-item" data-rule-card for="agent-net-monitor">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Ping Contínuo &amp; Alerta de IP DHCP</span>
                  <span class="pm-toggle-desc">Valida porta TCP/IP (9100/515) a cada 45s e alerta caso o roteador mude o IP dinâmico da impressora.</span>
                </div>
                <span class="pm-switch">
                  <input id="agent-net-monitor" type="checkbox" />
                  <span class="pm-switch-track"></span>
                </span>
              </label>

              <label class="pm-toggle-item" data-rule-card for="agent-error-alerts">
                <div class="pm-toggle-copy">
                  <span class="pm-toggle-title">Habilitar alerta de erro no Widget e pop-up</span>
                  <span class="pm-toggle-desc">Eleva o Widget e destaca falhas de fila, Spooler ou troca de IP DHCP automaticamente para diagnóstico e correção via ThunderIA.</span>
                </div>
                <span class="pm-switch">
                  <input id="agent-error-alerts" type="checkbox" checked />
                  <span class="pm-switch-track"></span>
                </span>
              </label>
            </div>

            <div class="pm-jobs-panel" id="agent-jobs-panel">
              <div class="pm-jobs-head">
                <span class="pm-label" style="font-size:12px;">
                  <i data-lucide="list-ordered" style="width:13px;height:13px" aria-hidden="true"></i>
                  Documentos Ativos na Fila (Cancelamento Seletivo)
                </span>
                <span id="agent-jobs-count" class="pm-badge-mono">0 na fila</span>
              </div>
              <div id="agent-jobs-list" class="pm-jobs-list">
                <div class="pm-history-empty" style="padding:12px 10px;">Nenhum documento pendente na fila.</div>
              </div>
            </div>

            <div class="pm-agent-note">
              <i data-lucide="info" style="width:15px;height:15px" aria-hidden="true"></i>
              <span>Papel preso, impressora offline ou tampa aberta sempre pedem intervenção manual. Use o cancelamento seletivo para derrubar apenas um trabalho preso sem afetar os demais.</span>
            </div>
          </div>
        </div>

        <!-- COLUNA 3: HISTÓRICO & EVENTOS DO SPOOLER -->
        <div class="pm-col pm-col-history">
          <div class="pm-block pm-history-block">
            <div class="pm-block-header">
              <span class="pm-label">
                <i data-lucide="history" style="width:14px;height:14px" aria-hidden="true"></i>
                3. Histórico &amp; Eventos do Spooler
              </span>
              <div style="display:flex; align-items:center; gap:8px;">
                <span id="agent-log-count" class="pm-badge-mono">0 registros</span>
                <button type="button" class="pm-icon-btn" id="agent-clear-log" title="Limpar registros do histórico visual">
                  <i data-lucide="trash-2" style="width:12px;height:12px" aria-hidden="true"></i>
                  <span>Limpar</span>
                </button>
              </div>
            </div>

            <div id="agent-log-list" class="pm-history-list">
              <div class="pm-history-empty">Nenhum evento de spooler registrado até o momento.</div>
            </div>
          </div>
        </div>
      </div>

      <!-- RODAPÉ DA JANELA -->
      <div class="pm-modal-footer">
        <div class="pm-footer-info">
          <i data-lucide="shield-check" style="width:15px;height:15px;color:var(--dlg-accent)" aria-hidden="true"></i>
          <span id="agent-footer-message">TT-CORE Spooler Agent · Carregando configurações</span>
        </div>
        <button type="button" class="pm-btn secondary" data-close>
          <span>Fechar Janela</span>
        </button>
      </div>
    </div>`;
  document.body.append(overlay);
  if (window.lucide?.createIcons) window.lucide.createIcons({ root: overlay });

  const $ = selector => overlay.querySelector(selector);
  const select = $('#agent-printer-select');
  const enabled = $('#agent-enabled');
  const autoRestart = $('#agent-auto-restart');
  const autoClear = $('#agent-auto-clear');
  const netMonitor = $('#agent-net-monitor');
  const errorAlerts = $('#agent-error-alerts');
  const footerMessage = $('#agent-footer-message');
  const logs = [];
  let settings = null;
  let lastLoggedState = '';
  let disposed = false;
  let unsubscribe = null;

  const close = () => {
    if (disposed) return;
    disposed = true;
    document.removeEventListener('keydown', onKeyDown);
    if (unsubscribe) unsubscribe();
    overlay.remove();
  };
  const onKeyDown = event => { if (event.key === 'Escape') close(); };
  document.addEventListener('keydown', onKeyDown);
  overlay.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', close));
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });

  function setStatusMessage(text) {
    footerMessage.textContent = text;
  }

  function addLog(text, tone = 'info') {
    logs.unshift({ text, tone, time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) });
    logs.splice(30);
    renderLogs();
  }

  function renderLogs() {
    const count = $('#agent-log-count');
    const list = $('#agent-log-list');
    count.textContent = `${logs.length} ${logs.length === 1 ? 'registro' : 'registros'}`;
    if (!logs.length) {
      list.innerHTML = '<div class="pm-history-empty">Nenhum evento de spooler registrado até o momento.</div>';
      return;
    }
    list.innerHTML = logs.map(item => {
      const badge = LOG_BADGE_MAP[item.tone] || LOG_BADGE_MAP.info;
      return `
        <div class="pm-history-row">
          <div class="pm-history-row-top">
            <span class="pm-history-date">${escapeHtml(item.time)}</span>
            <div class="pm-history-badges">
              <span class="pm-h-outcome ${badge.cls}">${badge.label}</span>
            </div>
          </div>
          <div class="pm-history-meta">${escapeHtml(item.text)}</div>
        </div>
      `;
    }).join('');
  }

  function renderConnectionHealth(conn, fallbackPort = '', fallbackPortType = '') {
    const card = $('#agent-conn-card');
    const portBadge = $('#agent-conn-port-badge');
    const latBadge = $('#agent-conn-latency');
    const summaryEl = $('#agent-conn-summary');
    const ackBtn = $('#agent-ack-ip');
    if (!card || !portBadge || !latBadge || !summaryEl) return;

    if (!conn) {
      card.dataset.severity = 'neutral';
      portBadge.textContent = fallbackPort
        ? `${(fallbackPortType || 'PORTA').toUpperCase()} · ${fallbackPort}`
        : 'Aguardando verificação';
      latBadge.style.display = 'none';
      summaryEl.textContent = fallbackPort
        ? 'Clique em "Testar Porta / Ping" para validar alcance TCP/IP (9100/515/631), USB e detectar troca de IP DHCP.'
        : 'Selecione uma impressora para inspecionar porta TCP/IP, WSD ou USB.';
      if (ackBtn) ackBtn.style.display = 'none';
      return;
    }

    const pType = String(conn.portType || fallbackPortType || 'porta').toUpperCase();
    const portDisplay = conn.currentIp || conn.portName || fallbackPort || 'N/D';
    portBadge.textContent = conn.tcpPortHit ? `${pType} · ${portDisplay}:${conn.tcpPortHit}` : `${pType} · ${portDisplay}`;

    const latParts = [];
    if (conn.pingMs !== null && conn.pingMs !== undefined) latParts.push(`Ping ${conn.pingMs}ms`);
    if (conn.tcpLatencyMs !== null && conn.tcpLatencyMs !== undefined) latParts.push(`TCP ${conn.tcpLatencyMs}ms`);
    if (latParts.length) {
      latBadge.textContent = latParts.join(' • ');
      latBadge.style.display = 'inline-flex';
    } else {
      latBadge.style.display = 'none';
    }

    card.dataset.severity = conn.ipChanged || conn.possibleDhcpChange ? 'warning' : (conn.severity || 'neutral');
    summaryEl.textContent = conn.summary || 'Teste de conectividade concluído.';
    if (ackBtn) ackBtn.style.display = conn.ipChanged ? 'inline-flex' : 'none';
  }

  function renderJobsList(jobsList, stuckSet, stalledSet, errSet) {
    const countEl = $('#agent-jobs-count');
    const listEl = $('#agent-jobs-list');
    if (!countEl || !listEl) return;

    countEl.textContent = `${jobsList.length} ${jobsList.length === 1 ? 'na fila' : 'na fila'}`;
    if (!jobsList.length) {
      listEl.innerHTML = '<div class="pm-history-empty" style="padding:12px 10px;">Nenhum documento pendente na fila.</div>';
      return;
    }

    listEl.innerHTML = jobsList.map(job => {
      const id = String(job.jobId || '');
      const isBad = stuckSet.has(id) || errSet.has(id) || Boolean(job.isError) || Boolean(job.isStuck);
      const isStalled = !isBad && (stalledSet.has(id) || Boolean(job.isStalled));
      const badgeCls = isBad ? 'err' : (isStalled ? 'warn' : 'info');
      const statusText = job.jobStatusText || (isBad ? 'Erro / Preso' : (isStalled ? 'Parado >2m' : 'Aguardando'));
      const waitNum = Number(job.waitingMin);
      const waitTxt = Number.isFinite(waitNum) && waitNum > 0 ? `${waitNum} min` : '<1 min';
      const sizeTxt = formatBytes(job.splSize || job.size || 0);
      const docName = job.document || 'Documento sem título';
      const ownerName = job.owner || 'Sistema';
      const printerLabel = job.printerName ? ` · ${job.printerName}` : '';

      return `
        <div class="pm-job-row" data-job-id="${escapeHtml(id)}">
          <div class="pm-job-main">
            <div class="pm-job-top">
              <span class="pm-job-id">#${escapeHtml(id)}</span>
              <span class="pm-job-doc" title="${escapeHtml(docName)}">${escapeHtml(docName)}</span>
              <span class="pm-h-outcome ${badgeCls}">${escapeHtml(statusText)}</span>
            </div>
            <div class="pm-job-meta">
              <span>${escapeHtml(ownerName)}${escapeHtml(printerLabel)}</span>
              <span>• ${escapeHtml(sizeTxt)} (.SPL)</span>
              <span>• Espera: ${escapeHtml(waitTxt)}</span>
            </div>
          </div>
          <button type="button" class="pm-job-cancel-btn" data-cancel-job="${escapeHtml(id)}" title="Cancelar apenas este trabalho sem afetar outros documentos da fila">
            <i data-lucide="x-circle" style="width:12px;height:12px" aria-hidden="true"></i>
            <span>Cancelar</span>
          </button>
        </div>
      `;
    }).join('');
    if (window.lucide?.createIcons) window.lucide.createIcons({ root: listEl });
  }

  function renderState(state) {
    if (!state) return;
    const diagnostic = state.diagnostic || {};
    const hasPrinter = Boolean(settings?.printerName || diagnostic.printerName);
    const pill = $('#agent-live-pill');
    const statusText = state.status === 'alert' ? (state.severity === 'warning' ? 'Intervenção necessária' : 'Falha detectada')
      : settings?.enabled && hasPrinter ? 'Agente ativo · Monitoramento em dia' : 'Agente inativo';
    pill.className = `pm-status-pill ${state.status === 'alert' ? (state.severity === 'warning' ? 'amber' : 'red') : (settings?.enabled && hasPrinter ? 'emerald' : 'neutral')}`;
    pill.textContent = statusText;

    const printerName = settings?.printerName || diagnostic.printerName || 'Nenhuma impressora selecionada';
    const kpiPrinter = $('#agent-kpi-printer');
    kpiPrinter.textContent = printerName;
    kpiPrinter.title = printerName;

    const printerStateChip = $('#agent-kpi-printer-state');
    const printerStateText = $('#agent-kpi-printer-state-text');
    printerStateText.textContent = diagnostic.printerFound === false ? 'Indisponível no momento' : (diagnostic.printerFound ? 'Disponível via WMI' : 'Aguardando consulta WMI');
    printerStateChip.className = `pm-hw-chip ${diagnostic.printerFound === false ? 'warn' : diagnostic.printerFound ? 'online' : 'neutral'}`;

    const kpiService = $('#agent-kpi-service');
    kpiService.textContent = diagnostic.spoolerRunning === true ? 'Ativo · Reinício Auto' : diagnostic.spoolerRunning === false ? 'Parado · Verificar serviço' : 'Aguardando diagnóstico';
    kpiService.className = `pm-kpi-value ${diagnostic.spoolerRunning === false ? 'red' : diagnostic.spoolerRunning ? 'emerald' : 'cyan'}`;

    const serviceMeter = $('#agent-kpi-service-meter');
    serviceMeter.className = `pm-kpi-progress-fill ${diagnostic.spoolerRunning === false ? 'error' : diagnostic.spoolerRunning ? 'emerald' : ''}`.trim();

    $('#agent-kpi-service-detail').textContent = diagnostic.spoolerRestarted ? 'O serviço foi iniciado automaticamente' : settings?.autoRestartStopped ? 'Recuperação automática ligada' : 'Recuperação automática desligada';

    const jobsList = Array.isArray(diagnostic.jobs) ? diagnostic.jobs : [];
    const stuckList = Array.isArray(diagnostic.stuckJobs) ? diagnostic.stuckJobs : [];
    const stalledList = Array.isArray(diagnostic.stalledJobs) ? diagnostic.stalledJobs : [];
    const errList = Array.isArray(diagnostic.erroredJobs) ? diagnostic.erroredJobs : [];
    const stuckSet = new Set(stuckList.map(j => String(j.jobId)));
    const stalledSet = new Set(stalledList.map(j => String(j.jobId)));
    const errSet = new Set(errList.map(j => String(j.jobId)));
    const problemCount = new Set([...stuckSet, ...stalledSet, ...errSet]).size;

    renderJobsList(jobsList, stuckSet, stalledSet, errSet);
    renderConnectionHealth(diagnostic.connectionHealth || null, diagnostic.portName || '', diagnostic.portType || '');

    const kpiJobsEl = $('#agent-kpi-jobs');
    const kpiJobsDetailEl = $('#agent-kpi-jobs-detail');
    if (problemCount > 0) {
      kpiJobsEl.textContent = `${problemCount} com falha · ${jobsList.length} na fila`;
      kpiJobsEl.className = 'pm-kpi-value amber';
      kpiJobsDetailEl.textContent = 'Pronto para destravar arquivos SPL/SHD';
    } else if (jobsList.length > 0) {
      kpiJobsEl.textContent = `${jobsList.length} ${jobsList.length === 1 ? 'trabalho' : 'trabalhos'} · Ativa`;
      kpiJobsEl.className = 'pm-kpi-value';
      kpiJobsDetailEl.textContent = state.reason?.short || 'Aguardando conclusão pela impressora';
    } else {
      kpiJobsEl.textContent = '0 na fila · SPL / SHD';
      kpiJobsEl.className = 'pm-kpi-value pm-kpi-mono';
      kpiJobsDetailEl.textContent = 'Remove somente com falha confirmada';
    }

    $('#agent-kpi-config').textContent = settings?.enabled ? 'Agente habilitado' : 'Agente desativado';
    $('#agent-kpi-config-detail').textContent = 'Preserva fila em falhas físicas';
    $('#agent-diagnostic-text').textContent = state.simple || 'Execute uma verificação para consultar o serviço e a fila.';

    const repairBtn = $('#agent-repair-action');
    const repairTextEl = $('#agent-repair-action-text');
    if (repairBtn && repairTextEl) {
      const canFix = Boolean(state.status === 'alert' && state.action && typeof window.api.repairSpoolerQueue === 'function');
      repairBtn.style.display = canFix ? 'inline-flex' : 'none';
      repairBtn.dataset.action = state.action || '';
      if (state.action === 'unlock') repairTextEl.textContent = 'Reiniciar Spooler';
      else if (state.action === 'repair-env') repairTextEl.textContent = 'Reparar Spooler (winprint)';
      else if (state.action === 'clear-queue') repairTextEl.textContent = 'Limpar Fila Travada';
      else repairTextEl.textContent = 'Corrigir Agora';
    }

    setStatusMessage(`TT-CORE Spooler Agent · ${settings?.enabled ? 'Monitoramento habilitado' : 'Monitoramento desabilitado'} · Proteção WMI de fila ativa`);
    if (state.status === 'alert') {
      const fingerprint = `${state.status}:${state.severity}:${state.simple}`;
      if (fingerprint !== lastLoggedState) addLog(state.simple || 'Alerta do agente detectado', state.severity === 'warning' ? 'warn' : 'error');
      lastLoggedState = fingerprint;
    } else lastLoggedState = '';
  }

  function updateRuleCards() {
    const enabledCard = enabled.closest('[data-rule-card]');
    if (enabledCard) enabledCard.classList.toggle('highlight-tech', enabled.checked);
  }
  overlay.querySelectorAll('[data-rule-card] input').forEach(input => input.addEventListener('change', updateRuleCards));

  async function loadSettings(refreshOnly = false) {
    const previous = select.value;
    const result = await window.api.getSpoolerAgentSettings();
    if (!result?.success) throw new Error(result?.error || 'Não foi possível carregar as configurações.');
    select.replaceChildren();
    const printers = Array.isArray(result.printers) ? result.printers : [];
    if (!printers.length) select.add(new Option('Nenhuma impressora instalada', ''));
    for (const printer of printers) if (printer?.name) select.add(new Option(printer.name, printer.name));
    settings = result.settings || {};
    const selectedPrinter = refreshOnly && previous ? previous : settings.printerName;
    if (selectedPrinter && !Array.from(select.options).some(option => option.value === selectedPrinter)) {
      select.add(new Option(`${selectedPrinter} (indisponível)`, selectedPrinter));
    }
    select.value = selectedPrinter || '';
    select.disabled = false;
    if (!refreshOnly) {
      enabled.checked = Boolean(settings.enabled);
      autoRestart.checked = Boolean(settings.autoRestartStopped);
      autoClear.checked = Boolean(settings.autoClearStalled);
      if (netMonitor) netMonitor.checked = settings.networkMonitorEnabled !== false;
      if (errorAlerts) errorAlerts.checked = settings.errorAlertsEnabled !== false;
      updateRuleCards();
    }
    let state = await window.api.getSpoolerAgentState();
    if ((!state || !state.diagnostic || state.diagnostic.spoolerRunning === undefined) && typeof window.api.checkSpoolerAgent === 'function') {
      try {
        const fresh = await window.api.checkSpoolerAgent();
        if (fresh?.state) state = fresh.state;
      } catch (_) {}
    }
    renderState(state);
    return printers.length;
  }

  async function runCheck(source) {
    const button = source;
    button.disabled = true;
    setStatusMessage('Consultando serviço e fila…');
    try {
      const result = await window.api.checkSpoolerAgent();
      if (result?.state) renderState(result.state);
      if (!result?.success) throw new Error(result?.error || 'Não foi possível verificar a fila.');
      addLog(result.state?.simple || 'Diagnóstico do Spooler concluído', result.state?.status === 'alert' ? 'warn' : 'ok');
      setStatusMessage('Verificação concluída.');
    } catch (error) {
      const msg = friendlyError(error, 'Não foi possível verificar o Spooler no momento.');
      setStatusMessage(msg);
      addLog(msg, 'error');
    } finally { button.disabled = false; }
  }

  $('#agent-test-spooler').addEventListener('click', event => runCheck(event.currentTarget));
  $('#agent-check-queue').addEventListener('click', event => runCheck(event.currentTarget));
  const repairActionBtn = $('#agent-repair-action');
  if (repairActionBtn) {
    repairActionBtn.addEventListener('click', async event => {
      const button = event.currentTarget;
      const action = button.dataset.action;
      if (!action || typeof window.api.repairSpoolerQueue !== 'function') return;
      button.disabled = true;
      setStatusMessage('Executando reparo automático do Spooler…');
      try {
        const res = await window.api.repairSpoolerQueue(action);
        if (res?.state) renderState(res.state);
        const msg = res?.success
          ? (res?.message || 'Reparo aplicado com sucesso.')
          : friendlyError(res?.message || res?.error, 'Não foi possível concluir o reparo.');
        addLog(msg, res?.success ? 'ok' : (res?.needsAdmin ? 'warn' : 'error'));
        setStatusMessage(msg);
      } catch (error) {
        const msg = friendlyError(error, 'Não foi possível concluir o reparo do Spooler.');
        setStatusMessage(msg);
        addLog(msg, 'error');
      } finally { button.disabled = false; }
    });
  }
  $('#agent-refresh-printers').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const count = await loadSettings(true);
      setStatusMessage(`${count} impressora(s) consultada(s) via WMI.`);
      addLog(`Lista WMI atualizada: ${count} impressora(s)`, 'info');
    } catch (error) {
      const msg = friendlyError(error, 'Falha ao atualizar a lista de impressoras do Windows.');
      setStatusMessage(msg);
      addLog(msg, 'error');
    }
    finally { button.disabled = false; }
  });
  $('#agent-restart-spooler').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    setStatusMessage('Reiniciando o serviço Spooler…');
    try {
      const result = await window.api.restartSpoolerService();
      if (!result?.success) throw new Error(result?.message || 'Não foi possível reiniciar o Spooler.');
      addLog(result.message, 'ok');
      setStatusMessage(result.message);
      const checked = await window.api.checkSpoolerAgent();
      if (checked?.state) renderState(checked.state);
    } catch (error) {
      const msg = friendlyError(error, 'Não foi possível reiniciar o serviço Spooler.');
      setStatusMessage(msg);
      addLog(msg, 'error');
    } finally { button.disabled = false; }
  });

  $('#agent-save-settings').addEventListener('click', async event => {
    const button = event.currentTarget;
    if (enabled.checked && !select.value) { setStatusMessage('Selecione uma impressora para ativar o agente.'); return; }
    button.disabled = true;
    setStatusMessage('Salvando e aplicando configurações…');
    try {
      const result = await window.api.saveSpoolerAgentSettings({
        enabled: enabled.checked,
        printerName: select.value,
        autoRestartStopped: autoRestart.checked,
        autoClearStalled: autoClear.checked,
        networkMonitorEnabled: netMonitor ? netMonitor.checked : true,
        errorAlertsEnabled: errorAlerts ? errorAlerts.checked : true
      });
      if (!result?.success) throw new Error(result?.error || 'Falha ao salvar configurações.');
      settings = result.settings || {
        enabled: enabled.checked,
        printerName: select.value,
        autoRestartStopped: autoRestart.checked,
        autoClearStalled: autoClear.checked,
        networkMonitorEnabled: netMonitor ? netMonitor.checked : true,
        errorAlertsEnabled: errorAlerts ? errorAlerts.checked : true
      };
      const state = await window.api.getSpoolerAgentState();
      renderState(state);
      $('#agent-kpi-config').textContent = 'Configurações salvas';
      setStatusMessage('TT-CORE Spooler Agent · Configurações salvas com sucesso');
      addLog('Configurações do agente salvas e aplicadas', 'ok');
    } catch (error) {
      const msg = friendlyError(error, 'Não foi possível salvar as configurações do agente.');
      setStatusMessage(msg);
      addLog(msg, 'error');
    } finally { button.disabled = false; }
  });
  const jobsListEl = $('#agent-jobs-list');
  if (jobsListEl) {
    jobsListEl.addEventListener('click', async event => {
      const cancelBtn = event.target.closest('[data-cancel-job]');
      if (!cancelBtn || cancelBtn.disabled) return;
      const jobId = cancelBtn.getAttribute('data-cancel-job');
      if (!jobId) return;
      cancelBtn.disabled = true;
      cancelBtn.innerHTML = '<span>Cancelando…</span>';
      setStatusMessage(`Cancelando seletivamente o trabalho #${jobId}…`);
      try {
        let res = null;
        if (typeof window.api.cancelSpoolerJob === 'function') {
          try {
            res = await window.api.cancelSpoolerJob(jobId);
          } catch (ipcErr) {
            if (isRestartError(ipcErr)) {
              res = await cancelJobPsFallback(jobId);
              if (res?.success && typeof window.api.checkSpoolerAgent === 'function') {
                const refreshed = await window.api.checkSpoolerAgent().catch(() => null);
                if (refreshed?.state) res.state = refreshed.state;
              }
            } else {
              throw ipcErr;
            }
          }
        } else {
          res = await cancelJobPsFallback(jobId);
        }
        if (res?.state) renderState(res.state);
        const msg = res?.success
          ? (res?.message || `Trabalho #${jobId} cancelado com sucesso.`)
          : friendlyError(res?.error || res?.message, `Não foi possível cancelar o trabalho #${jobId}.`);
        addLog(msg, res?.success ? 'ok' : 'error');
        setStatusMessage(msg);
      } catch (err) {
        const msg = friendlyError(err, `Não foi possível cancelar o trabalho #${jobId}.`);
        addLog(msg, 'error');
        setStatusMessage(msg);
      }
    });
  }
  async function runConnectionTest(acknowledgeIpChange = false) {
    const btn = acknowledgeIpChange ? $('#agent-ack-ip') : $('#agent-test-conn');
    if (!btn) return;
    btn.disabled = true;
    setStatusMessage('Testando porta IP/USB, socket 9100/515 e Ping…');
    try {
      const target = select.value || settings?.printerName || '';
      let conn = null;
      if (typeof window.api.testPrinterConnection === 'function') {
        try {
          conn = await window.api.testPrinterConnection(target, { acknowledgeIpChange });
        } catch (ipcErr) {
          if (isRestartError(ipcErr)) {
            conn = await runConnectionTestPsFallback(target);
          } else {
            throw ipcErr;
          }
        }
      } else {
        conn = await runConnectionTestPsFallback(target);
      }
      renderConnectionHealth(conn);
      const tone = conn?.severity === 'warning' ? 'warn' : (conn?.severity === 'error' ? 'error' : 'ok');
      const friendlySummary = conn?.severity === 'error' ? friendlyError(conn?.summary) : (conn?.summary || 'Diagnóstico de porta concluído.');
      addLog(friendlySummary, tone);
      setStatusMessage(friendlySummary);
    } catch (err) {
      const msg = friendlyError(err, 'Não foi possível concluir o teste de porta e ping.');
      renderConnectionHealth({
        portType: 'unknown',
        portName: 'Indisponível',
        severity: 'warning',
        summary: msg
      });
      addLog(msg, 'warn');
      setStatusMessage(msg);
    } finally {
      btn.disabled = false;
    }
  }
  const testConnBtn = $('#agent-test-conn');
  if (testConnBtn) testConnBtn.addEventListener('click', () => runConnectionTest(false));
  const ackIpBtn = $('#agent-ack-ip');
  if (ackIpBtn) ackIpBtn.addEventListener('click', () => runConnectionTest(true));
  $('#agent-clear-log').addEventListener('click', () => { logs.length = 0; renderLogs(); });
  select.addEventListener('change', () => {
    const chosen = select.value || 'Nenhuma impressora selecionada';
    const kpiPrinter = $('#agent-kpi-printer');
    kpiPrinter.textContent = chosen;
    kpiPrinter.title = chosen;
  });

  if (typeof window.api.onSpoolerAgentUpdate === 'function') {
    unsubscribe = window.api.onSpoolerAgentUpdate(state => renderState(state));
  }
  try {
    await loadSettings();
    setStatusMessage('TT-CORE Spooler Agent · Configurações carregadas · Proteção WMI de fila ativa');
  } catch (error) {
    const msg = friendlyError(error, 'Não foi possível carregar as configurações do agente.');
    setStatusMessage(msg);
    addLog(msg, 'error');
  }
}
