'use strict'

const fs = require('fs')
const path = require('path')
const net = require('net')
const { execFile, spawn } = require('child_process')
const { formatFriendlyError } = require('./errorTranslator')
const {
  extractIpv4,
  classifyPrinterPort,
  probeTcpPort,
  probeHostAnyPort,
  matchUsbPnpDevice,
  matchWsdPnpDevice,
  PS_HARDWARE_TOPOLOGY_SNIPPET
} = require('./printerReachability')

const SPOOL_DIR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'spool', 'PRINTERS')
const CHECK_INTERVAL_MS = 12000
const NETWORK_PING_INTERVAL_MS = 45000
const JOB_ACTIVE_CONN_INTERVAL_MS = 5000
const WATCHER_HEARTBEAT_TTL_MS = 22000
const STALL_MS = 30000
const STALLED_NON_ERROR_MS = 120000

function isRetainedCompletedJob(jobBits) {
  const bits = Number(jobBits) || 0
  return (bits & (128 | 4096 | 8192)) !== 0 && !(bits & (1 | 2 | 4 | 8 | 16 | 32 | 64 | 512 | 1024))
}

function isValidJobId(jobId) {
  return /^\d{1,10}$/.test(String(jobId ?? '').trim())
}

function psQuote(value) {
  return `'${String(value).replace(/\0/g, '').replace(/['\u2018\u2019\u201A\u201B]/g, ch => ch + ch)}'`
}

function runPowerShell(script, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const wrapped = `$OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n${script}`
    const encoded = Buffer.from(wrapped, 'utf16le').toString('base64')
    const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      windowsHide: true,
      timeout,
      maxBuffer: 1024 * 1024,
      encoding: 'utf8'
    }, (error, stdout, stderr) => {
      if (error) return reject(new Error(String(stderr || stdout || error.message).trim()))
      const text = String(stdout || '').replace(/^\ufeff/, '').trim()
      try { resolve(text ? JSON.parse(text) : {}) } catch (_) { reject(new Error('Resposta PowerShell inválida')) }
    })
    try { if (child && child.stdin) child.stdin.end() } catch (_) {}
  })
}

function formatServiceError(err) {
  return formatFriendlyError(err, 'Falha ao acessar o serviço Spooler.')
}

/** Mock local da Thunder IA: converte o diagnóstico JSON em duas explicações. */
function summarizeDiagnosis(diagnostic) {
  const intervention = diagnostic.intervention
  const erroredJobs = Array.isArray(diagnostic.erroredJobs) ? diagnostic.erroredJobs : []
  const stuckJobs = Array.isArray(diagnostic.stuckJobs) ? diagnostic.stuckJobs : []
  if (intervention) {
    const simple = intervention === 'paper-jam' ? 'Papel preso na impressora; remova a folha e feche a tampa.'
      : intervention === 'cover-open' ? 'A tampa da impressora está aberta; feche-a para continuar.'
        : intervention === 'no-paper' ? 'Sem papel na bandeja da impressora.'
          : intervention === 'paused' ? 'A impressora está pausada no Windows; retome a impressão.'
            : intervention === 'no-toner' ? 'Toner ou tinta esgotados na impressora.'
              : intervention === 'operator' ? 'A impressora aguarda confirmação no painel físico.'
                : 'A impressora está offline; verifique a conexão e o painel.'
    return { simple, detailed: `${simple} A intervenção é física e exige ação do operador. Nenhum arquivo da fila foi removido.`, reason: explainWaitingReason(diagnostic) }
  }
  if (diagnostic.repairError) {
    return {
      simple: 'Falha ao destravar a fila automaticamente; tente Corrigir como Administrador.',
      detailed: `Falha ao reparar o Spooler ou os trabalhos confirmados como corrompidos: ${diagnostic.repairError}. Nenhum arquivo fora da fila de impressão foi alterado.`,
      reason: explainWaitingReason(diagnostic)
    }
  }
  if (diagnostic.winprintHealthy === false) {
    return {
      simple: 'Falha interna no Spooler do Windows (winprint ausente). Clique em Corrigir.',
      detailed: 'A chave Control\\Print\\Environments\\Windows x64\\Print Processors\\winprint está ausente no Registro (Erro 0x8007070D). Use Corrigir para reconstruir o ambiente do Spooler.',
      reason: explainWaitingReason(diagnostic)
    }
  }
  if (!diagnostic.spoolerRunning) {
    if (diagnostic.autoRestartEnabled === false) {
      return { simple: 'O serviço de impressão (Spooler) parou; clique em Corrigir para reiniciar.', detailed: 'A reinicialização automática está desativada e o serviço Spooler está parado. Nenhum arquivo foi removido.', reason: explainWaitingReason(diagnostic) }
    }
    return { simple: 'O serviço de impressão (Spooler) parou; clique em Corrigir para reiniciar.', detailed: 'O serviço Spooler não está em execução e não pôde ser reiniciado automaticamente. Nenhum documento foi excluído.', reason: explainWaitingReason(diagnostic) }
  }
  if (diagnostic.spoolerRestarted) {
    return {
      simple: 'O Spooler parou e foi reiniciado automaticamente; fila normalizada.',
      detailed: 'O serviço Spooler estava parado, foi reiniciado sem excluir documentos e já voltou ao estado Em Execução.',
      reason: explainWaitingReason(diagnostic)
    }
  }
  const stalledJobs = Array.isArray(diagnostic.stalledJobs) ? diagnostic.stalledJobs : []
  const conn = diagnostic.connectionHealth || null
  if (conn && conn.ipChanged && !stuckJobs.length && !erroredJobs.length) {
    return {
      simple: `IP da impressora alterado via DHCP (${conn.previousIp || 'anterior'} → ${conn.currentIp || 'novo'}).`,
      detailed: `${conn.summary || 'O roteador atribuiu um novo endereço IP para a impressora na rede.'}\nVerifique a porta configurada no Windows ou confirme o novo IP no diagnóstico de conectividade.`,
      reason: explainWaitingReason(diagnostic)
    }
  }
  if (conn && conn.possibleDhcpChange && (diagnostic.jobs || []).length > 0 && !stuckJobs.length && !erroredJobs.length) {
    return {
      simple: `Impressora não responde em ${conn.configuredIp || conn.portName} (possível troca de IP DHCP).`,
      detailed: `${conn.summary || 'Porta TCP/IP sem resposta de Ping e Socket 9100/515.'}\nTrabalhos na fila (${diagnostic.jobs.length}):\n${describeJobs(diagnostic)}`,
      reason: explainWaitingReason(diagnostic)
    }
  }
  if (conn && conn.success && conn.reachable === false && (diagnostic.activeJobsCount || 0) > 0 && !stuckJobs.length && !erroredJobs.length) {
    const connTitle = conn.portType === 'usb'
      ? `Impressora USB (${conn.printerName || conn.portName}) desconectada com trabalho na fila.`
      : (conn.portType === 'wsd'
          ? `Impressora WSD (${conn.printerName || conn.portName}) desconectada com trabalho na fila.`
          : `Impressora (${conn.printerName || conn.portName}) inacessível com trabalho na fila.`)
    return {
      simple: connTitle,
      detailed: `${conn.summary || connTitle}\nTrabalhos na fila (${diagnostic.jobs.length}):\n${describeJobs(diagnostic)}`,
      reason: explainWaitingReason(diagnostic)
    }
  }
  if (stuckJobs.length > 0) {
    const stuckCount = stuckJobs.length
    if (!diagnostic.repairCompleted) {
      const reason = explainWaitingReason(diagnostic)
      return {
        simple: stuckCount === 1
          ? 'Um trabalho travou na fila e impediu a impressão. Clique em Corrigir para limpar.'
          : `${stuckCount} trabalhos travaram na fila de impressão. Clique em Corrigir para limpar.`,
        detailed: `Motivo: ${reason.text}\nTrabalhos travados há pelo menos ${STALL_MS / 1000}s: ${stuckJobs.map(j => `#${j.jobId} (${j.size} bytes)`).join(', ')}.\n${describeJobs(diagnostic)}`,
        reason
      }
    }
    return {
      simple: stuckCount === 1
        ? 'Um trabalho travado foi removido e o Spooler reiniciado.'
        : `${stuckCount} trabalhos travados foram removidos e o Spooler reiniciado.`,
      detailed: `Trabalho(s) com erro e tamanho inalterado por pelo menos ${STALL_MS / 1000}s: ${stuckJobs.map(j => `${j.jobId} (${j.size} bytes)`).join(', ')}. Foram removidos somente os arquivos SPL/SHD com o ID desses trabalhos, depois o Spooler foi iniciado.`,
      reason: explainWaitingReason(diagnostic)
    }
  }
  if (stalledJobs.length > 0) {
    const stalledCount = stalledJobs.length
    const reason = explainWaitingReason(diagnostic)
    const firstDoc = stalledJobs[0] && stalledJobs[0].document ? ` ("${stalledJobs[0].document}")` : ''
    return {
      simple: stalledCount === 1
        ? `Um trabalho${firstDoc} estagnou na fila sem progresso. Clique em Corrigir para destravar.`
        : `${stalledCount} trabalhos estagnaram na fila há mais de ${Math.round(STALLED_NON_ERROR_MS / 60000)} min. Clique em Corrigir para destravar.`,
      detailed: `Motivo: ${reason.text}\nTrabalhos sem alteração de tamanho há pelo menos ${Math.round(STALLED_NON_ERROR_MS / 1000)}s:\n${describeJobs(diagnostic)}`,
      reason
    }
  }
  if (erroredJobs.length > 0) {
    const errCount = erroredJobs.length
    const reason = explainWaitingReason(diagnostic)
    const firstDoc = erroredJobs[0] && erroredJobs[0].document ? ` ("${erroredJobs[0].document}")` : ''
    return {
      simple: errCount === 1
        ? `Um trabalho com erro${firstDoc} bloqueou a impressão. Clique em Corrigir para limpar a fila.`
        : `${errCount} trabalhos com erro bloquearam a impressão. Clique em Corrigir para limpar a fila.`,
      detailed: `Motivo: ${reason.text}\nTrabalhos com erro na fila:\n${describeJobs(diagnostic)}`,
      reason
    }
  }
  if (!diagnostic.printerName) {
    return {
      simple: 'Spooler ativo. Selecione uma impressora nas configurações do agente.',
      detailed: 'O serviço Spooler do Windows está em execução, mas nenhuma impressora está vinculada para monitorar a fila.',
      reason: { code: 'no-printer', short: 'Nenhuma impressora vinculada.', text: 'Selecione uma impressora nas configurações do agente para monitorar os trabalhos da fila.' }
    }
  }
  const count = diagnostic.jobs.length
  const reason = explainWaitingReason(diagnostic)
  if (!count) return { simple: 'Fila de impressão vazia.', detailed: 'Serviço Spooler ativo. Nenhum trabalho pendente.', reason }
  const activeJobs = diagnostic.jobs.filter(j => !j.isRetainedCompleted)
  const queueTag = diagnostic.otherQueuePrinter ? ` em ${diagnostic.otherQueuePrinter}` : ''
  if (activeJobs.length > 0) {
    const first = activeJobs[0]
    const firstDoc = first && first.document ? ` "${first.document}"` : ''
    const isPrinting = activeJobs.some(j => (Number(j.jobStatus) || 0) & 16)
    const leadTxt = isPrinting
      ? (activeJobs.length === 1
          ? `Imprimindo${firstDoc}${queueTag}.`
          : `${activeJobs.length} trabalhos em impressão${queueTag}${firstDoc}.`)
      : `${activeJobs.length} trabalho(s) na fila${queueTag}: ${reason.short}`
    return {
      simple: leadTxt,
      detailed: `Fila ativa (${count})${queueTag}:\n${describeJobs(diagnostic)}`,
      reason
    }
  }
  return {
    simple: `${count} trabalho(s) retido(s) na fila${queueTag}.`,
    detailed: `Registros retidos no spooler (${count})${queueTag}:\n${describeJobs(diagnostic)}`,
    reason
  }
}

/** Motivo humano para os trabalhos estarem parados na fila, a partir do diagnóstico WMI. */
function explainWaitingReason(diagnostic) {
  const jobs = Array.isArray(diagnostic.jobs) ? diagnostic.jobs : []
  const ps = Number(diagnostic.printerState) || 0
  const det = Number(diagnostic.detectedErrorState) || 0
  const ext = Number(diagnostic.extendedPrinterStatus) || 0
  const pStatus = Number(diagnostic.printerStatus) || 0
  const anyJob = (bit) => jobs.some(job => (Number(job.jobStatus) || 0) & bit)
  if (diagnostic.spoolerRunning === false) return { code: 'spooler-stopped', short: 'Spooler parado.', text: 'O serviço Spooler está parado; os trabalhos ficam na fila até ele voltar.' }
  if (diagnostic.winprintHealthy === false) return { code: 'winprint-missing', short: 'Erro Spooler (winprint).', text: 'A chave winprint do Spooler está ausente no Registro (Erro 0x8007070D).' }
  const conn = diagnostic.connectionHealth || null
  if (conn && conn.ipChanged) return { code: 'dhcp-ip-changed', short: `IP alterado via DHCP (${conn.currentIp || '?'}).`, text: conn.summary || 'O roteador mudou o endereço IP dinâmico (DHCP) da impressora.' }
  if (conn && conn.possibleDhcpChange) return { code: 'dhcp-unreachable', short: `IP ${conn.configuredIp || ''} sem resposta.`, text: conn.summary || 'A impressora não responde no IP TCP/IP configurado — verifique cabo/Wi-Fi ou se o roteador trocou o IP via DHCP.' }
  if (conn && conn.success && conn.reachable === false) {
    return {
      code: conn.portType === 'usb' ? 'usb-disconnected' : 'conn-unreachable',
      short: conn.portType === 'usb' ? 'USB desconectada.' : 'Impressora sem resposta.',
      text: conn.summary || 'Impressora desconectada ou sem resposta física/de rede.'
    }
  }
  if (diagnostic.printerFound === false && !jobs.length) return { code: 'printer-not-found', short: 'Impressora não encontrada.', text: 'A impressora configurada não foi encontrada no Windows — o nome pode ter mudado ou ela foi removida.' }
  if (diagnostic.workOffline || det === 9 || ext === 7 || (ps & 128)) return { code: 'offline', short: 'Impressora offline.', text: 'A impressora está offline — verifique a conexão de rede e o painel do equipamento.' }
  if ((ps & 1) || ext === 8 || pStatus === 6) return { code: 'paused', short: 'Impressora pausada.', text: 'A impressora está pausada no Windows; retome a impressão para liberar a fila.' }
  if (det === 3 || det === 4 || (ps & 16)) return { code: 'no-paper', short: 'Sem papel.', text: 'A impressora está sem papel; reponha a bandeja.' }
  if (det === 8 || (ps & 8)) return { code: 'paper-jam', short: 'Papel preso.', text: 'Há papel preso na impressora; remova o papel e feche a tampa.' }
  if (det === 7 || (ps & 4194304)) return { code: 'cover-open', short: 'Tampa aberta.', text: 'A tampa da impressora está aberta; feche-a para continuar.' }
  if (det === 5 || det === 6 || (ps & 131072) || (ps & 262144)) return { code: 'no-toner', short: 'Sem toner.', text: 'Toner baixo ou sem toner; troque o cartucho.' }
  if (det === 13 || (ps & 1048576)) return { code: 'operator', short: 'Aguardando operador.', text: 'A impressora pede intervenção do operador; verifique o painel do equipamento.' }
  if (anyJob(1)) return { code: 'job-paused', short: 'Trabalho pausado na fila.', text: 'Um trabalho está pausado na fila; retome-o no Windows.' }
  if (anyJob(2)) return { code: 'job-error', short: 'Trabalho com erro.', text: 'Um trabalho está com erro na fila.' }
  if (anyJob(32)) return { code: 'job-offline', short: 'Trabalho offline.', text: 'Um trabalho está marcado como offline na fila.' }
  if (anyJob(64)) return { code: 'job-no-paper', short: 'Trabalho parado por falta de papel.', text: 'Um trabalho parou por falta de papel; reponha a bandeja.' }
  if (anyJob(16) || (ps & 1024) || (ps & 512) || ext === 4) return { code: 'printing', short: 'Imprimindo agora.', text: 'Documento em processamento ativo pela impressora.' }
  if (anyJob(8)) return { code: 'spooling', short: 'Enfileirando impressão.', text: 'O Windows está transferindo os dados da impressão para o Spooler.' }
  if ((ps & 65536) || ext === 5) return { code: 'warming-up', short: 'Aquecendo.', text: 'A impressora está aquecendo; aguarde.' }
  if (ext === 13) return { code: 'power-save', short: 'Em modo espera.', text: 'A impressora está em modo de economia de energia (standby) e deve retomar ao receber o trabalho.' }
  return { code: 'waiting', short: 'Aguardando impressão.', text: 'Trabalho presente na fila aguardando processamento.' }
}

/** Rótulo legível do StatusMask/JobStatus (bitmask Win32_PrintJob). */
function jobStatusLabel(job) {
  const bits = Number(job.jobStatus ?? job.statusMask) || 0
  const parts = []
  if (bits & 1) parts.push('Pausado')
  if (bits & 2) parts.push('Erro')
  if (bits & 4) parts.push('Excluindo')
  if (bits & 8) parts.push('Enfileirando')
  if (bits & 16) parts.push('Imprimindo')
  if (bits & 32) parts.push('Offline')
  if (bits & 64) parts.push('Sem papel')
  if (bits & 128) parts.push('Impresso')
  if (bits & 256) parts.push('Excluído')
  if (bits & 512) parts.push('Bloqueado')
  if (bits & 1024) parts.push('Intervenção do usuário')
  if (bits & 2048) parts.push('Reiniciando')
  if (bits & 4096) parts.push('Concluído')
  if (bits & 8192) parts.push('Retido na fila')
  if (parts.length) return parts.join(' + ')
  const rawStr = String(job.rawJobStatus || '').trim()
  if (rawStr && !/^(unknown|ok)$/i.test(rawStr)) return rawStr
  return 'Aguardando na fila'
}

/** Uma linha por trabalho: documento, dono, tempo de espera e status. */
function describeJobs(diagnostic) {
  const jobs = Array.isArray(diagnostic.jobs) ? diagnostic.jobs : []
  if (!jobs.length) return 'Nenhum trabalho pendente.'
  return jobs.map(job => {
    const doc = job.document ? ` "${job.document}"` : ''
    const owner = job.owner ? ` (${job.owner})` : ''
    const wait = Number(job.waitingMin) > 0 ? `, há ${Math.round(Number(job.waitingMin))} min na fila` : ''
    return `#${job.jobId}${doc}${owner} — ${jobStatusLabel(job)}${wait}`
  }).join('\n')
}

const PS_SNAPSHOT_COLLECTOR = `
$sp = Get-Service -Name 'Spooler' -ErrorAction SilentlyContinue
$spOk = ($null -ne $sp -and $sp.Status -eq 'Running')
$envKey = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Print\\Environments\\Windows x64\\Print Processors\\winprint')
$winprintOk = ($null -ne $envKey)
if ($envKey) { $envKey.Close() }
$printers = @()
$jobs = @()
if ($spOk) {
  $printers = @(Get-CimInstance -ClassName Win32_Printer -ErrorAction SilentlyContinue | ForEach-Object {
    [PSCustomObject]@{
      name = [string]$_.Name
      workOffline = [bool]$_.WorkOffline
      detectedErrorState = [int]$_.DetectedErrorState
      extendedPrinterStatus = [int]$_.ExtendedPrinterStatus
      printerState = [int]$_.PrinterState
      printerStatus = [int]$_.PrinterStatus
      printerStatusText = [string]$_.Status
      portName = [string]$_.PortName
      driverName = [string]$_.DriverName
    }
  })
  $jobs = @(Get-CimInstance -ClassName Win32_PrintJob -ErrorAction SilentlyContinue | ForEach-Object {
    $doc = [string]$_.Document; if (-not $doc) { $doc = 'Documento sem titulo' }
    $owner = [string]$_.Owner; if (-not $owner) { $owner = 'Sistema' }
    $pName = (($_.Name -split ',')[0]).Trim()
    $mask = if ($null -ne $_.StatusMask) { [int]$_.StatusMask } elseif ($_.JobStatus -is [int]) { [int]$_.JobStatus } else { 0 }
    [PSCustomObject]@{
      jobId = [string]$_.JobId
      jobStatus = $mask
      statusMask = $mask
      rawJobStatus = [string]$_.JobStatus
      status = [string]$_.Status
      size = [int64]$_.Size
      totalPages = [int]$_.TotalPages
      pagesPrinted = [int]$_.PagesPrinted
      document = $doc
      owner = $owner
      printerName = $pName
      waitingMin = if ($_.TimeSubmitted) { [int][Math]::Max(0, ((Get-Date) - $_.TimeSubmitted).TotalMinutes) } else { 0 }
    }
  })
}
[PSCustomObject]@{
  spoolerRunning = [bool]$spOk
  winprintHealthy = [bool]$winprintOk
  printers = $printers
  jobs = $jobs
} | ConvertTo-Json -Compress -Depth 5
`

/**
 * Seleciona a fatia relevante de impressora + fila a partir do snapshot completo do Spooler.
 * Suporta tanto snapshots completos (`printers[] + jobs[]`) quanto payloads legados de impressora única.
 */
function selectDiagnosticFromSnapshot(snapshot, targetPrinterName = '') {
  if (!snapshot || typeof snapshot !== 'object') return snapshot
  if (!Array.isArray(snapshot.printers)) return snapshot

  const spoolerRunning = Boolean(snapshot.spoolerRunning)
  const winprintHealthy = snapshot.winprintHealthy !== false
  const printers = snapshot.printers.filter(p => p && p.name)
  const allJobs = (Array.isArray(snapshot.jobs) ? snapshot.jobs : []).map((j) => {
    let bits = Number(j.statusMask ?? j.jobStatus) || 0
    if (bits === 0 && (j.rawJobStatus || j.status)) {
      const hint = `${j.rawJobStatus || ''} ${j.status || ''}`
      if (/pause|pausad/i.test(hint)) bits |= 1
      if (/error|erro|fail|falha/i.test(hint)) bits |= 2
      if (/delet|exclu/i.test(hint)) bits |= 4
      if (/spool|enfileir/i.test(hint)) bits |= 8
      if (/print|imprim/i.test(hint)) bits |= 16
      if (/offline|desconect/i.test(hint)) bits |= 32
      if (/paper|papel/i.test(hint)) bits |= 64
    }
    return {
      ...j,
      jobStatus: bits,
      statusMask: bits
    }
  })

  const configured = String(targetPrinterName || '').trim()
  const configuredLower = configured.toLowerCase()
  const configuredPr = configured
    ? (printers.find(p => String(p.name || '').trim().toLowerCase() === configuredLower) || null)
    : null

  const findPrinterMeta = (name) => {
    const low = String(name || '').trim().toLowerCase()
    return low ? (printers.find(p => String(p.name || '').trim().toLowerCase() === low) || null) : null
  }

  let selectedPr = configuredPr
  let selectedJobs = []
  let detectedPrinterName = ''
  let otherQueuePrinter = ''

  if (configured) {
    selectedJobs = allJobs.filter(j => String(j.printerName || '').trim().toLowerCase() === configuredLower)
    const selectedActive = selectedJobs.filter(j => !isRetainedCompletedJob(j.jobStatus))
    const otherJobs = allJobs.filter(j => String(j.printerName || '').trim().toLowerCase() !== configuredLower)
    const otherActive = otherJobs.filter(j => !isRetainedCompletedJob(j.jobStatus))

    if (selectedActive.length === 0 && (otherActive.length > 0 || (!configuredPr && otherJobs.length > 0))) {
      const priorityPool = otherActive.length > 0 ? otherActive : otherJobs
      const preferred = priorityPool.find(j => (j.jobStatus & (1 | 2 | 4 | 32 | 64 | 512 | 1024)) !== 0) || priorityPool[0]
      if (preferred && preferred.printerName) {
        detectedPrinterName = String(preferred.printerName).trim()
        otherQueuePrinter = detectedPrinterName
        selectedPr = findPrinterMeta(detectedPrinterName)
        selectedJobs = allJobs.filter(j => String(j.printerName || '').trim().toLowerCase() === detectedPrinterName.toLowerCase())
      }
    }
  } else {
    const activeAll = allJobs.filter(j => !isRetainedCompletedJob(j.jobStatus))
    const pool = activeAll.length > 0 ? activeAll : allJobs
    const preferred = pool.find(j => (j.jobStatus & (1 | 2 | 4 | 32 | 64 | 512 | 1024)) !== 0) || pool[0]
    if (preferred && preferred.printerName) {
      detectedPrinterName = String(preferred.printerName).trim()
      selectedPr = findPrinterMeta(detectedPrinterName)
      selectedJobs = allJobs.filter(j => String(j.printerName || '').trim().toLowerCase() === detectedPrinterName.toLowerCase())
    }
  }

  return {
    spoolerRunning,
    winprintHealthy,
    detectedPrinterName,
    otherQueuePrinter,
    configuredPrinterFound: configured ? Boolean(configuredPr) : null,
    printerFound: Boolean(selectedPr),
    workOffline: selectedPr ? Boolean(selectedPr.workOffline) : false,
    detectedErrorState: selectedPr ? Number(selectedPr.detectedErrorState || 0) : 0,
    extendedPrinterStatus: selectedPr ? Number(selectedPr.extendedPrinterStatus || 0) : 0,
    printerState: selectedPr ? Number(selectedPr.printerState || 0) : 0,
    printerStatus: selectedPr ? Number(selectedPr.printerStatus || 0) : 0,
    printerStatusText: selectedPr ? String(selectedPr.printerStatusText || '') : '',
    portName: selectedPr ? String(selectedPr.portName || '') : '',
    driverName: selectedPr ? String(selectedPr.driverName || '') : '',
    jobs: selectedJobs,
    allJobsCount: allJobs.length
  }
}

class SpoolerMonitorAgent {
  constructor(onUpdate = () => {}, log = () => {}, settingsPath = '') {
    this.onUpdate = onUpdate
    this.log = log
    this.settingsPath = settingsPath
    this.settings = {
      enabled: true,
      printerName: '',
      autoRestartStopped: true,
      autoClearStalled: true,
      networkMonitorEnabled: true,
      errorAlertsEnabled: true,
      knownPrinterIps: {}
    }
    this._loadSettings()
    this.printerName = ''
    this.watcher = null
    this._spoolWatcher = null
    this._watcherHealthy = false
    this._lastWatcherMsgAt = 0
    this._lastRawSnapshot = null
    this.interval = null
    this.debounce = null
    this.running = false
    this._checkPromise = null
    this._evalQueue = Promise.resolve()
    this._lastPingCheckAt = 0
    this._lastConnectionResult = null
    this.lastSizes = new Map()
    this.lastState = null
  }

  getState() {
    return this.lastState
  }

  start(printerName) {
    if (!this.settings.printerName && printerName) this.settings.printerName = String(printerName).trim()
    this.printerName = this.settings.printerName
    if (this.settings.enabled) {
      this._startMonitoring()
      return this.check(true)
    }
    const disabledState = { status: 'normal', simple: 'Agente desativado.', detailed: 'O monitor de Spooler está desativado nas configurações.', action: null, diagnostic: { printerName: this.printerName } }
    this.lastState = disabledState
    this.onUpdate(disabledState)
    return Promise.resolve(disabledState)
  }

  _saveSettings() {
    if (!this.settingsPath) return
    try {
      fs.mkdirSync(path.dirname(this.settingsPath), { recursive: true })
      fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2), 'utf8')
    } catch (_) {}
  }

  setPrinter(printerName) {
    const next = typeof printerName === 'string' ? printerName.trim() : ''
    if (next === this.printerName) return
    this.printerName = next
    this.settings.printerName = next
    this.lastSizes.clear()
    this._lastPingCheckAt = 0
    this._lastConnectionResult = null
    if (next) this._saveSettings()
    if (this.settings.enabled) {
      this._startMonitoring()
      if (this._lastRawSnapshot) {
        this._enqueueSnapshotEvaluation(this._lastRawSnapshot)
      } else {
        this.check(true).catch(err => this.log(`[SpoolerAgent] ${err.message}`))
      }
    }
    else this.onUpdate({ status: 'normal', simple: 'Agente desativado.', detailed: 'O monitor de Spooler está desativado nas configurações.', action: null, diagnostic: { printerName: next } })
  }

  _loadSettings() {
    if (!this.settingsPath) return
    try {
      const saved = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'))
      const knownPrinterIps = {}
      if (saved && saved.knownPrinterIps && typeof saved.knownPrinterIps === 'object' && !Array.isArray(saved.knownPrinterIps)) {
        for (const [k, v] of Object.entries(saved.knownPrinterIps)) {
          if (typeof k === 'string' && k.trim() && v && typeof v === 'object') {
            knownPrinterIps[k.trim().slice(0, 160)] = {
              ip: typeof v.ip === 'string' ? extractIpv4(v.ip) || v.ip.slice(0, 64) : '',
              hostAddress: typeof v.hostAddress === 'string' ? v.hostAddress.slice(0, 128) : '',
              portName: typeof v.portName === 'string' ? v.portName.slice(0, 128) : '',
              portNumber: Number.isFinite(Number(v.portNumber)) ? Number(v.portNumber) : 9100,
              portType: typeof v.portType === 'string' ? v.portType.slice(0, 24) : 'unknown',
              updatedAt: Number.isFinite(Number(v.updatedAt)) ? Number(v.updatedAt) : Date.now()
            }
          }
        }
      }
      this.settings = {
        enabled: saved.enabled !== false,
        printerName: typeof saved.printerName === 'string' ? saved.printerName.trim() : '',
        autoRestartStopped: saved.autoRestartStopped !== false,
        autoClearStalled: saved.autoClearStalled !== false,
        networkMonitorEnabled: saved.networkMonitorEnabled !== false,
        errorAlertsEnabled: saved.errorAlertsEnabled !== false,
        knownPrinterIps
      }
    } catch (_) {}
  }

  getSettings() {
    return {
      ...this.settings,
      knownPrinterIps: { ...(this.settings.knownPrinterIps || {}) }
    }
  }

  async updateSettings(partial = {}) {
    const next = {
      enabled: typeof partial.enabled === 'boolean' ? partial.enabled : this.settings.enabled,
      printerName: typeof partial.printerName === 'string' ? partial.printerName.trim() : this.settings.printerName,
      autoRestartStopped: typeof partial.autoRestartStopped === 'boolean' ? partial.autoRestartStopped : this.settings.autoRestartStopped,
      autoClearStalled: typeof partial.autoClearStalled === 'boolean' ? partial.autoClearStalled : this.settings.autoClearStalled,
      networkMonitorEnabled: typeof partial.networkMonitorEnabled === 'boolean' ? partial.networkMonitorEnabled : this.settings.networkMonitorEnabled,
      errorAlertsEnabled: typeof partial.errorAlertsEnabled === 'boolean' ? partial.errorAlertsEnabled : this.settings.errorAlertsEnabled,
      knownPrinterIps: { ...(this.settings.knownPrinterIps || {}) }
    }
    if (next.enabled && !next.printerName) throw new Error('Selecione uma impressora antes de ativar o agente')
    this.settings = next
    this._saveSettings()
    const printerChanged = next.printerName !== this.printerName
    this.printerName = next.printerName
    if (printerChanged) {
      this.lastSizes.clear()
      this._lastPingCheckAt = 0
      this._lastConnectionResult = null
    }
    if (next.enabled) {
      this._startMonitoring()
      await this.check(true)
    } else {
      this._stopMonitoring()
      this.lastState = { status: 'normal', simple: 'Agente desativado.', detailed: 'O monitor de Spooler está desativado nas configurações.', action: null, diagnostic: { printerName: this.printerName } }
      this.onUpdate(this.lastState)
    }
    return this.getSettings()
  }

  _startMonitoring() {
    if (!this.interval) {
      this.interval = setInterval(() => {
        const watcherFresh = this._watcherHealthy && (Date.now() - this._lastWatcherMsgAt) < WATCHER_HEARTBEAT_TTL_MS
        if (watcherFresh) return
        this.check().catch(err => this.log(`[SpoolerAgent] ${err.message}`))
      }, CHECK_INTERVAL_MS)
    }
    this._watch()
  }

  _watch() {
    if (this.watcher) { try { this.watcher.close() } catch (_) {} this.watcher = null }
    if (!this.settings.enabled) return
    if (!this._spoolWatcher) {
      this._startSpoolWatcher()
    }
  }

  _startSpoolWatcher() {
    this._stopSpoolWatcher()
    if (!this.settings.enabled) return
    const watcherScript = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom
$parentPid = ${process.pid}
$lastJobSig = ''
$lastFullSig = ''
$tick = 0
while ($true) {
  $parent = Get-Process -Id $parentPid -ErrorAction SilentlyContinue
  if (-not $parent) { break }
  $tick++
  $sp = Get-Service -Name 'Spooler' -ErrorAction SilentlyContinue
  $spOk = ($null -ne $sp -and $sp.Status -eq 'Running')
  $rawJobs = @()
  $jobParts = @()
  if ($spOk) {
    $rawJobs = @(Get-CimInstance -ClassName Win32_PrintJob -ErrorAction SilentlyContinue)
    foreach ($j in $rawJobs) {
      $mask = if ($null -ne $j.StatusMask) { [int]$j.StatusMask } elseif ($j.JobStatus -is [int]) { [int]$j.JobStatus } else { 0 }
      $jobParts += ($j.Name + ':' + $j.JobId + ':' + $mask + ':' + [string]$j.JobStatus + ':' + [string]$j.Status + ':' + $j.Size + ':' + $j.PagesPrinted + ':' + [int]$j.TotalPages)
    }
  }
  $jobSig = "$spOk|" + ($jobParts -join ';')
  $needPrinterPoll = ($jobSig -ne $lastJobSig) -or (($tick % 4) -eq 0)
  if ($needPrinterPoll) {
    $lastJobSig = $jobSig
    $envKey = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Print\\Environments\\Windows x64\\Print Processors\\winprint')
    $winprintOk = ($null -ne $envKey)
    if ($envKey) { $envKey.Close() }
    $printers = @()
    $pParts = @()
    if ($spOk) {
      $printers = @(Get-CimInstance -ClassName Win32_Printer -ErrorAction SilentlyContinue | ForEach-Object {
        $pParts += ($_.Name + ':' + [bool]$_.WorkOffline + ':' + [int]$_.PrinterState + ':' + [int]$_.PrinterStatus + ':' + [int]$_.DetectedErrorState)
        [PSCustomObject]@{
          name = [string]$_.Name
          workOffline = [bool]$_.WorkOffline
          detectedErrorState = [int]$_.DetectedErrorState
          extendedPrinterStatus = [int]$_.ExtendedPrinterStatus
          printerState = [int]$_.PrinterState
          printerStatus = [int]$_.PrinterStatus
          printerStatusText = [string]$_.Status
          portName = [string]$_.PortName
          driverName = [string]$_.DriverName
        }
      })
    }
    $fullSig = $jobSig + '||' + [bool]$winprintOk + '||' + ($pParts -join ';')
    if ($fullSig -ne $lastFullSig) {
      $lastFullSig = $fullSig
      $jobsOut = @($rawJobs | ForEach-Object {
        $doc = [string]$_.Document; if (-not $doc) { $doc = 'Documento sem titulo' }
        $owner = [string]$_.Owner; if (-not $owner) { $owner = 'Sistema' }
        $pName = (($_.Name -split ',')[0]).Trim()
        $mask = if ($null -ne $_.StatusMask) { [int]$_.StatusMask } elseif ($_.JobStatus -is [int]) { [int]$_.JobStatus } else { 0 }
        [PSCustomObject]@{
          jobId = [string]$_.JobId
          jobStatus = $mask
          statusMask = $mask
          rawJobStatus = [string]$_.JobStatus
          status = [string]$_.Status
          size = [int64]$_.Size
          totalPages = [int]$_.TotalPages
          pagesPrinted = [int]$_.PagesPrinted
          document = $doc
          owner = $owner
          printerName = $pName
          waitingMin = if ($_.TimeSubmitted) { [int][Math]::Max(0, ((Get-Date) - $_.TimeSubmitted).TotalMinutes) } else { 0 }
        }
      })
      $snap = [PSCustomObject]@{
        spoolerRunning = [bool]$spOk
        winprintHealthy = [bool]$winprintOk
        printers = $printers
        jobs = $jobsOut
      } | ConvertTo-Json -Compress -Depth 5
      Write-Output ('SNAPSHOT:' + $snap)
    } else {
      Write-Output 'HEARTBEAT'
    }
    [Console]::Out.Flush()
  }
  Start-Sleep -Milliseconds 650
}
`
    try {
      const encoded = Buffer.from(watcherScript, 'utf16le').toString('base64')
      const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
      this._spoolWatcher = proc
      this._watcherHealthy = true
      this._lastWatcherMsgAt = Date.now()
      let buffer = ''
      proc.stderr.setEncoding('utf8')
      proc.stderr.on('data', (errChunk) => {
        const msg = String(errChunk || '').trim()
        if (msg) this.log(`[SpoolerAgent][Watcher] ${msg.slice(0, 240)}`)
      })
      proc.stdout.setEncoding('utf8')
      proc.stdout.on('data', (chunk) => {
        if (this._spoolWatcher !== proc) return
        this._lastWatcherMsgAt = Date.now()
        this._watcherHealthy = true
        buffer += chunk
        let idx
        while ((idx = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, idx).replace(/^\ufeff/, '').trim()
          buffer = buffer.slice(idx + 1)
          if (!line || line === 'HEARTBEAT') continue
          if (line.startsWith('SNAPSHOT:')) {
            try {
              const snapshot = JSON.parse(line.slice(9))
              this._lastRawSnapshot = snapshot
              this._enqueueSnapshotEvaluation(snapshot)
            } catch (_) {}
          }
        }
      })
      proc.on('exit', () => {
        if (this._spoolWatcher === proc) {
          this._spoolWatcher = null
          this._watcherHealthy = false
          if (this.settings.enabled) {
            clearTimeout(this.debounce)
            this.debounce = setTimeout(() => {
              if (this.settings.enabled && !this._spoolWatcher) this._startSpoolWatcher()
            }, 4000)
          }
        }
      })
      proc.on('error', () => {
        if (this._spoolWatcher === proc) {
          this._spoolWatcher = null
          this._watcherHealthy = false
        }
      })
    } catch (err) {
      this._watcherHealthy = false
      this.log(`[SpoolerAgent] Watcher indisponível: ${err.message}`)
    }
  }

  _stopSpoolWatcher() {
    this._watcherHealthy = false
    const proc = this._spoolWatcher
    this._spoolWatcher = null
    if (proc) {
      try { proc.kill() } catch (_) {}
    }
  }

  _enqueueSnapshotEvaluation(snapshot) {
    this._evalQueue = this._evalQueue.then(() => {
      if (!this.settings.enabled) return null
      return this._evaluateRawDiagnostic(snapshot, { allowAutoRestart: true, deferConnCheck: true })
    }).catch((err) => {
      this.log(`[SpoolerAgent] Erro no snapshot em tempo real: ${err.message}`)
    })
    return this._evalQueue
  }

  _scheduleBackgroundConnCheck(activePrinter) {
    if (!activePrinter || this._bgConnPromise) return
    this._bgConnPromise = (async () => {
      try {
        await this.testPrinterConnection(activePrinter, { silent: true })
        if (this.settings.enabled && this._lastRawSnapshot) {
          await this._evaluateRawDiagnostic(this._lastRawSnapshot, { allowAutoRestart: false, deferConnCheck: true })
        }
      } catch (_) {
      } finally {
        this._bgConnPromise = null
      }
    })()
  }

  async _readDiagnostic() {
    const script = `$ErrorActionPreference='SilentlyContinue'; $ProgressPreference='SilentlyContinue'\n${PS_SNAPSHOT_COLLECTOR}`
    return runPowerShell(script)
  }

  async check(force = false) {
    if (!force && !this.settings.enabled) return this.lastState
    if (this._checkPromise) return this._checkPromise
    this.running = true
    this._checkPromise = (async () => {
      try {
        let raw
        try {
          raw = await this._readDiagnostic()
          this._lastRawSnapshot = raw
        } catch (err) {
          const diagnostic = { printerName: this.printerName, spoolerRunning: null, winprintHealthy: true, printerFound: false, intervention: null, jobs: [], activeJobsCount: 0, stuckJobs: [], stalledJobs: [], repairError: formatServiceError(err) }
          const state = { status: 'alert', severity: 'error', action: null, ...summarizeDiagnosis(diagnostic), diagnostic }
          this.lastState = state
          this.onUpdate(state)
          throw err
        }
        return await this._evaluateRawDiagnostic(raw, { allowAutoRestart: true })
      } finally {
        this.running = false
        this._checkPromise = null
      }
    })()
    return this._checkPromise
  }

  async _evaluateRawDiagnostic(inputRaw, { allowAutoRestart = true, deferConnCheck = false } = {}) {
    let raw = selectDiagnosticFromSnapshot(inputRaw, this.printerName)
    let spoolerRestarted = false
    let repairError = ''
    if (allowAutoRestart && !raw.spoolerRunning && this.settings.enabled && this.settings.autoRestartStopped) {
      try {
        await this._restartSpooler([])
        spoolerRestarted = true
        const nextSnap = await this._readDiagnostic()
        this._lastRawSnapshot = nextSnap
        raw = selectDiagnosticFromSnapshot(nextSnap, this.printerName)
      } catch (err) {
        repairError = formatServiceError(err)
      }
    }

    const jobs = Array.isArray(raw.jobs) ? raw.jobs : []
    const ps = Number(raw.printerState) || 0
    const det = Number(raw.detectedErrorState) || 0
    const ext = Number(raw.extendedPrinterStatus) || 0
    const pStatus = Number(raw.printerStatus) || 0
    const hasJobs = jobs.length > 0
    const anyJob = (bit) => jobs.some(job => (Number(job.statusMask ?? job.jobStatus) || 0) & bit)
    const activeJobs = jobs.filter(j => !isRetainedCompletedJob(Number(j.statusMask ?? j.jobStatus) || 0))
    const hasActiveJobs = activeJobs.length > 0
    const activePrinter = raw.otherQueuePrinter || raw.detectedPrinterName || this.printerName || ''
    const hasPrinterOrJobs = Boolean((activePrinter && raw.printerFound) || hasJobs)
    const intervention = !raw.spoolerRunning || !hasPrinterOrJobs ? null
      : ((raw.printerFound && (raw.workOffline || det === 9 || ext === 7 || (ps & 128))) || anyJob(32)) ? 'offline'
        : (raw.printerFound && (det === 8 || (ps & 8))) ? 'paper-jam'
          : (raw.printerFound && (det === 7 || (ps & 4194304))) ? 'cover-open'
            : ((raw.printerFound && (det === 13 || (ps & 1048576))) || anyJob(1024)) ? 'operator'
              : (hasActiveJobs && ((raw.printerFound && (det === 3 || det === 4 || (ps & 16))) || anyJob(64))) ? 'no-paper'
                : (hasActiveJobs && ((raw.printerFound && ((ps & 1) || ext === 8 || pStatus === 6)) || anyJob(1))) ? 'paused'
                  : (hasActiveJobs && raw.printerFound && (det === 6 || (ps & 262144))) ? 'no-toner'
                    : null

    const now = Date.now()
    const erroredJobs = []
    const stuckJobs = []
    const stalledJobs = []
    const enrichedJobs = []
    if (raw.spoolerRunning) {
      for (const job of jobs) {
        const id = String(job.jobId || '')
        const jobBits = Number(job.statusMask ?? job.jobStatus) || 0
        if (!/^\d+$/.test(id)) continue
        const base = id.padStart(5, '0')
        const file = path.join(SPOOL_DIR, `${base}.SPL`)
        const fpFile = path.join(SPOOL_DIR, `FP${base}.SPL`)
        let splSize = 0
        let splFileName = `${base}.SPL`
        try { splSize = fs.statSync(file).size } catch (_) {
          try { splSize = fs.statSync(fpFile).size; splFileName = `FP${base}.SPL` } catch (_) {}
        }
        const size = splSize > 0 ? splSize : (Number.isFinite(Number(job.size)) ? Number(job.size) : 0)
        const old = this.lastSizes.get(id)
        this.lastSizes.set(id, { size, since: old && old.size === size ? old.since : now })
        const unchangedMs = now - (this.lastSizes.get(id).since)
        const isRetainedCompleted = isRetainedCompletedJob(jobBits)
        const isError = Boolean(jobBits & 2)
        const isDeleting = Boolean(jobBits & 4)
        const isPaused = Boolean(jobBits & 1)
        const isStuck = Boolean((jobBits & (2 | 4)) && unchangedMs >= STALL_MS)
        const isStalled = Boolean(!isRetainedCompleted && !(jobBits & (2 | 4 | 1)) && unchangedMs >= STALLED_NON_ERROR_MS)

        const fullJob = {
          ...job,
          jobId: id,
          jobStatus: jobBits,
          statusMask: jobBits,
          size,
          splSize,
          splFileName,
          unchangedMs,
          unchangedSec: Math.round(unchangedMs / 1000),
          jobStatusText: jobStatusLabel({ ...job, jobStatus: jobBits }),
          isRetainedCompleted,
          isError,
          isDeleting,
          isPaused,
          isStuck,
          isStalled,
          document: job.document || 'Documento sem título',
          owner: job.owner || 'Sistema',
          printerName: job.printerName || activePrinter || ''
        }
        enrichedJobs.push(fullJob)

        if (!intervention && (this.printerName || hasJobs)) {
          const entry = {
            jobId: id,
            size,
            unchangedMs,
            document: fullJob.document,
            printerName: fullJob.printerName
          }
          if (isError) erroredJobs.push(entry)
          if (isStuck) stuckJobs.push(entry)
          else if (isStalled) stalledJobs.push(entry)
        }
      }
    }
    for (const id of this.lastSizes.keys()) if (!enrichedJobs.some(job => String(job.jobId) === id)) this.lastSizes.delete(id)

    let connectionHealth = (this._lastConnectionResult && this._lastConnectionResult.printerName === activePrinter)
      ? this._lastConnectionResult
      : null
    const portClassHint = classifyPrinterPort(raw.portName || '', '', raw.driverName || '')
    const checkTtlMs = hasActiveJobs ? JOB_ACTIVE_CONN_INTERVAL_MS : NETWORK_PING_INTERVAL_MS
    const shouldCheckConn = Boolean(
      this.settings.networkMonitorEnabled &&
      activePrinter &&
      raw.printerFound !== false &&
      (portClassHint === 'tcpip' || portClassHint === 'wsd' || (hasActiveJobs && portClassHint === 'usb')) &&
      (!connectionHealth || (now - this._lastPingCheckAt) >= checkTtlMs)
    )
    if (shouldCheckConn && !deferConnCheck) {
      try {
        connectionHealth = await this.testPrinterConnection(activePrinter, { silent: true })
      } catch (_) {}
    }

    const activeCount = enrichedJobs.filter(j => !j.isRetainedCompleted).length
    const diagnostic = {
      printerName: activePrinter,
      configuredPrinterName: this.printerName || '',
      otherQueuePrinter: raw.otherQueuePrinter || '',
      spoolerRunning: Boolean(raw.spoolerRunning),
      winprintHealthy: raw.winprintHealthy !== false,
      spoolerRestarted,
      repairError,
      printerFound: activePrinter ? Boolean(raw.printerFound) : null,
      workOffline: Boolean(raw.workOffline),
      detectedErrorState: det,
      extendedPrinterStatus: ext,
      printerState: ps,
      printerStatus: pStatus,
      printerStatusText: raw.printerStatusText || '',
      portName: raw.portName || '',
      driverName: raw.driverName || '',
      portType: portClassHint,
      connectionHealth,
      intervention,
      jobs: enrichedJobs.length ? enrichedJobs : jobs,
      activeJobsCount: activeCount,
      allJobsCount: Number(raw.allJobsCount ?? jobs.length),
      erroredJobs,
      stuckJobs,
      stalledJobs,
      autoRestartEnabled: this.settings.autoRestartStopped,
      autoClearEnabled: this.settings.autoClearStalled
    }

    let state = { status: 'normal', action: null, ...summarizeDiagnosis(diagnostic), diagnostic }
    if (!diagnostic.spoolerRunning) {
      state = { status: 'alert', severity: 'error', action: 'unlock', ...summarizeDiagnosis(diagnostic), diagnostic }
    } else if (diagnostic.winprintHealthy === false) {
      state = { status: 'alert', severity: 'error', action: 'repair-env', ...summarizeDiagnosis(diagnostic), diagnostic }
    } else if (intervention) {
      state = { status: 'alert', severity: 'warning', action: null, ...summarizeDiagnosis(diagnostic), diagnostic }
    } else if (stuckJobs.length) {
      if (this.settings.enabled && this.settings.autoClearStalled) {
        try {
          await this._restartSpooler(stuckJobs)
          for (const job of stuckJobs) this.lastSizes.delete(String(job.jobId))
          diagnostic.repairCompleted = true
        } catch (err) { diagnostic.repairError = formatServiceError(err) }
      }
      state = diagnostic.repairCompleted
        ? { status: 'normal', action: null, ...summarizeDiagnosis(diagnostic), diagnostic }
        : { status: 'alert', severity: 'error', action: 'clear-queue', ...summarizeDiagnosis(diagnostic), diagnostic }
    } else if (connectionHealth && (connectionHealth.ipChanged || (connectionHealth.success && !connectionHealth.reachable && activeCount > 0))) {
      state = { status: 'alert', severity: 'warning', action: null, ...summarizeDiagnosis(diagnostic), diagnostic }
    } else if (stalledJobs.length) {
      state = { status: 'alert', severity: 'warning', action: 'clear-queue', ...summarizeDiagnosis(diagnostic), diagnostic }
    } else if (erroredJobs.length) {
      state = { status: 'alert', severity: 'error', action: 'clear-queue', ...summarizeDiagnosis(diagnostic), diagnostic }
    }
    this.lastState = state
    this.onUpdate(state)
    if (shouldCheckConn && deferConnCheck) {
      this._scheduleBackgroundConnCheck(activePrinter)
    }
    return state
  }

  async _restartSpooler(stuckJobs) {
    const ids = [...new Set(stuckJobs.map(job => String(job.jobId)).filter(id => /^\d+$/.test(id)))]
    const idList = ids.join(',')
    const script = `$ErrorActionPreference='Stop'; $sp=Get-Service -Name Spooler; try { if($sp.Status -ne 'Stopped'){ Stop-Service -Name Spooler -Force; $sp.WaitForStatus('Stopped',[TimeSpan]::FromSeconds(8)) }; ${ids.length ? `$dir=${psQuote(SPOOL_DIR)}; foreach($id in @(${idList})){ $base=([string]$id).PadLeft(5,'0'); foreach($prefix in @('','FP')) { foreach($ext in @('.SPL','.SHD')) { $file=Join-Path $dir ($prefix+$base+$ext); if(Test-Path -LiteralPath $file -PathType Leaf){ Remove-Item -LiteralPath $file -Force -ErrorAction Stop } } } }` : ''} } finally { $spAfter=Get-Service -Name Spooler -ErrorAction SilentlyContinue; if($spAfter -and $spAfter.Status -ne 'Running'){ Start-Service -Name Spooler; (Get-Service -Name Spooler).WaitForStatus('Running',[TimeSpan]::FromSeconds(10)) } }; [PSCustomObject]@{success=$true} | ConvertTo-Json -Compress`
    try {
      return await runPowerShell(script, 25000)
    } catch (err) {
      throw new Error(formatServiceError(err))
    }
  }

  async repair(action, repairEnvFn = null) {
    if (action !== 'unlock' && action !== 'clear-queue' && action !== 'repair-env') throw new Error('Ação de reparo inválida')
    if (this._checkPromise) {
      await this._checkPromise.catch(() => {})
    }
    const state = await this.check(true)
    if (!state || state.status !== 'alert') return { success: true, state, message: 'A fila e o serviço Spooler estão normais.' }
    if (!state.action) return { success: false, state, message: state.simple }
    if (action === 'repair-env' || state.action === 'repair-env') {
      if (typeof repairEnvFn !== 'function') throw new Error('Reparo do ambiente winprint indisponível.')
      const envRes = await repairEnvFn()
      const ok = Boolean(envRes && (envRes.ok || envRes.success))
      if (!ok) {
        return {
          success: false,
          needsAdmin: Boolean(envRes && envRes.needsAdmin),
          state,
          message: (envRes && (envRes.msg || envRes.message || envRes.error)) || 'Não foi possível reconstruir o ambiente do Spooler.'
        }
      }
      this.lastSizes.clear()
      const next = await this.check(true)
      return { success: true, state: next, message: (envRes && (envRes.msg || envRes.message)) || (next ? next.simple : 'Ambiente do Spooler reparado.') }
    }
    if (state.action === 'unlock' || state.action === 'clear-queue') {
      const diag = state.diagnostic || {}
      const stuck = Array.isArray(diag.stuckJobs) ? diag.stuckJobs : []
      const stalled = Array.isArray(diag.stalledJobs) ? diag.stalledJobs : []
      const errored = Array.isArray(diag.erroredJobs) ? diag.erroredJobs : []
      const targets = stuck.length ? stuck : (errored.length ? errored : stalled)
      const ids = action === 'clear-queue' && state.action === 'clear-queue'
        ? targets
        : []
      await this._restartSpooler(ids)
      this.lastSizes.clear()
      const next = await this.check(true)
      const ok = !next || next.status !== 'alert' || !next.action
      return { success: ok, state: next, message: next ? next.simple : 'Spooler verificado.' }
    }
    return { success: false, state, message: 'A falha requer intervenção no equipamento.' }
  }

  async cancelJob(jobId) {
    const cleanId = String(jobId ?? '').trim()
    if (!isValidJobId(cleanId)) {
      return { success: false, error: 'ID do trabalho de impressão inválido.' }
    }
    const script = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'
$idInt = [int]${cleanId}
$job = Get-CimInstance Win32_PrintJob -ErrorAction SilentlyContinue | Where-Object { [int]$_.JobId -eq $idInt } | Select-Object -First 1
if (-not $job) {
  [PSCustomObject]@{ found=$false; removed=$true; method='already-gone' } | ConvertTo-Json -Compress
  exit 0
}
try {
  Remove-CimInstance -InputObject $job -ErrorAction Stop
} catch {
  try {
    $wmiJob = Get-WmiObject -Class Win32_PrintJob -Filter ("JobId=" + $idInt) -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($wmiJob) { $null = $wmiJob.Delete() }
  } catch {}
}
Start-Sleep -Milliseconds 350
$still = Get-CimInstance Win32_PrintJob -ErrorAction SilentlyContinue | Where-Object { [int]$_.JobId -eq $idInt } | Select-Object -First 1
[PSCustomObject]@{
  found = $true
  removed = ($null -eq $still)
  method = if ($null -eq $still) { 'wmi' } else { 'locked' }
} | ConvertTo-Json -Compress`
    try {
      const res = await runPowerShell(script, 15000)
      if (res && res.removed) {
        this.lastSizes.delete(cleanId)
        const next = await this.check(true).catch(() => this.lastState)
        return {
          success: true,
          jobId: cleanId,
          method: res.method || 'wmi',
          state: next,
          message: res.found
            ? `Trabalho #${cleanId} cancelado com sucesso sem interromper os demais documentos da fila.`
            : `Trabalho #${cleanId} já havia sido finalizado na fila.`
        }
      }
      // Fallback isolado: remove somente o .SPL/.SHD / FP*.SPL/.SHD deste JobId mantendo demais trabalhos
      await this._restartSpooler([{ jobId: cleanId }])
      this.lastSizes.delete(cleanId)
      const next = await this.check(true).catch(() => this.lastState)
      return {
        success: true,
        jobId: cleanId,
        method: 'spool-isolation',
        state: next,
        message: `Trabalho preso #${cleanId} removido isoladamente do Spooler sem afetar outros usuários.`
      }
    } catch (err) {
      return { success: false, jobId: cleanId, error: formatServiceError(err), state: this.lastState }
    }
  }

  async testPrinterConnection(printerName = '', options = {}) {
    const targetPrinter = String(printerName || this.printerName || '').trim()
    if (!targetPrinter) {
      return {
        success: false,
        printerName: '',
        portType: 'none',
        severity: 'neutral',
        reachable: false,
        ipChanged: false,
        possibleDhcpChange: false,
        summary: 'Nenhuma impressora selecionada para testar conectividade.',
        testedAt: Date.now()
      }
    }
    const quotedPrinter = psQuote(targetPrinter)
    const script = `$ErrorActionPreference='SilentlyContinue'; $ProgressPreference='SilentlyContinue'
$wqlPrinter = (${quotedPrinter}).Replace('\\','\\\\').Replace("'","\\'")
$pr = Get-CimInstance Win32_Printer -Filter ("Name='" + $wqlPrinter + "'") | Select-Object -First 1
if (-not $pr) {
  [PSCustomObject]@{ found=$false; printerName=${quotedPrinter} } | ConvertTo-Json -Compress
  exit 0
}
$portName = [string]$pr.PortName
$driverName = [string]$pr.DriverName
$hostAddress = ''
$portNumber = 9100
$protocolName = ''
$tcpPort = $null
if ($portName) {
  $wqlPort = $portName.Replace('\\','\\\\').Replace("'","\\'")
  $tcpPort = Get-CimInstance Win32_TCPIPPrinterPort -Filter ("Name='" + $wqlPort + "'") | Select-Object -First 1
  if ($tcpPort) {
    $hostAddress = [string]$tcpPort.HostAddress
    if ($tcpPort.PortNumber) { $portNumber = [int]$tcpPort.PortNumber }
    $protocolName = [string]$tcpPort.Protocol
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
$tcpMap = @{}
$wsdMap = @{}
$wsdEnumMap = @{}
$pnpPrinters = $null
if ($portName -match '^(USB|DOT4_|WSD-|IPP-)' -or (-not $hostAddress -and $portName -notmatch '^(PORTPROMPT:|FILE:|SHRFAX:|XPSPORT:|NUL:?|TS\\d+|AD_Port|Microsoft)')) {
  ${PS_HARDWARE_TOPOLOGY_SNIPPET}
}
$wsdInfoPre = $null
if ($portName -match '^(WSD-|IPP-)' -and $wsdMap.ContainsKey($portName.ToLowerInvariant())) {
  $wUuid = [string]$wsdMap[$portName.ToLowerInvariant()].uuid
  if ($wUuid -and $wsdEnumMap.ContainsKey($wUuid.ToLowerInvariant())) {
    $loc = [string]$wsdEnumMap[$wUuid.ToLowerInvariant()].loc
    if (-not $hostAddress -and $loc -match '(?<!\\d)(\\d{1,3}(?:\\.\\d{1,3}){3})(?!\\d)') {
      $hostAddress = $Matches[1]
    }
  }
}
$resolvedIp = ''
if ($hostAddress) {
  if ($hostAddress -match '^\\d{1,3}(?:\\.\\d{1,3}){3}$') {
    $resolvedIp = $hostAddress
  } else {
    try {
      $ips = [System.Net.Dns]::GetHostAddresses($hostAddress) | Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork }
      if ($ips -and $ips.Count -gt 0) { $resolvedIp = [string]$ips[0].IPAddressToString }
    } catch {}
  }
}
$pingOk = $false
$pingMs = $null
$pingTarget = if ($resolvedIp) { $resolvedIp } elseif ($hostAddress) { $hostAddress } else { '' }
if ($pingTarget) {
  try {
    $pinger = New-Object System.Net.NetworkInformation.Ping
    $reply = $pinger.Send($pingTarget, 900)
    if ($reply -and $reply.Status -eq [System.Net.NetworkInformation.IPStatus]::Success) {
      $pingOk = $true
      $pingMs = [int]$reply.RoundtripTime
    }
    $pinger.Dispose()
  } catch {}
}
[PSCustomObject]@{
  found=$true
  printerName=[string]$pr.Name
  portName=$portName
  driverName=$driverName
  hostAddress=$hostAddress
  resolvedIp=$resolvedIp
  portNumber=$portNumber
  protocolName=$protocolName
  workOffline=[bool]$pr.WorkOffline
  pingOk=[bool]$pingOk
  pingMs=$pingMs
  tcpMap=$tcpMap
  wsdMap=$wsdMap
  wsdEnumMap=$wsdEnumMap
  pnpPrinters=if ($null -eq $pnpPrinters) { $null } else { @($pnpPrinters) }
} | ConvertTo-Json -Compress -Depth 5`

    let raw
    try {
      raw = await runPowerShell(script, 12000)
    } catch (err) {
      return {
        success: false,
        printerName: targetPrinter,
        portType: 'unknown',
        severity: 'error',
        reachable: false,
        ipChanged: false,
        possibleDhcpChange: false,
        summary: `Erro ao consultar porta da impressora: ${formatServiceError(err)}`,
        testedAt: Date.now()
      }
    }

    if (!raw || raw.found === false) {
      return {
        success: false,
        printerName: targetPrinter,
        portType: 'unknown',
        severity: 'error',
        reachable: false,
        ipChanged: false,
        possibleDhcpChange: false,
        summary: 'Impressora não localizada no WMI para diagnóstico de porta.',
        testedAt: Date.now()
      }
    }

    const portType = classifyPrinterPort(raw.portName, raw.hostAddress, raw.driverName)
    const pnpRawList = Array.isArray(raw.pnpPrinters)
      ? raw.pnpPrinters.filter(Boolean)
      : (raw.pnpPrinters && typeof raw.pnpPrinters === 'object' ? [raw.pnpPrinters] : null)
    const usbPnpList = pnpRawList ? pnpRawList.filter(d => /^(USBPRINT|DOT4)/i.test(String(d.id || ''))) : null
    const wsdPnpList = pnpRawList ? pnpRawList.filter(d => /^SWD\\DAFWSDPROVIDER/i.test(String(d.id || ''))) : null

    if (portType === 'usb') {
      const usbRes = matchUsbPnpDevice(targetPrinter, raw.portName, usbPnpList, raw.driverName)
      raw.usbPresent = usbRes.usbPresent
      raw.usbDeviceName = usbRes.deviceName || raw.usbDeviceName || ''
    }
    let wsdPresent = null
    let wsdCandidatePort = null
    if (portType === 'wsd') {
      const wsdRes = matchWsdPnpDevice(raw.portName, raw.wsdMap || {}, wsdPnpList, raw.wsdEnumMap || {})
      wsdPresent = wsdRes.wsdPresent
      wsdCandidatePort = wsdRes.candidatePort
      if (!raw.resolvedIp && wsdRes.resolvedIp) raw.resolvedIp = wsdRes.resolvedIp
    }

    const primaryPort = Number(raw.portNumber) > 0 ? Number(raw.portNumber) : 9100
    const probeHost = raw.resolvedIp || raw.hostAddress || extractIpv4(raw.portName)
    let tcpReachable = false
    let tcpPortHit = null
    let tcpLatencyMs = null
    let portsChecked = []

    if ((portType === 'tcpip' || portType === 'wsd' || portType === 'other') && probeHost && wsdPresent !== false) {
      const candidatePorts = portType === 'wsd'
        ? [wsdCandidatePort, 3910, 3911, 9100, 631, 80].filter(Boolean)
        : [primaryPort, 9100, 515, 631]
      const probeRes = await probeHostAnyPort(probeHost, candidatePorts, 950)
      tcpReachable = probeRes.reachable
      tcpPortHit = probeRes.portHit
      tcpLatencyMs = probeRes.latencyMs
      portsChecked = probeRes.portsChecked
    }

    const knownRecord = (this.settings.knownPrinterIps && this.settings.knownPrinterIps[targetPrinter]) || null
    const evaluation = evaluatePrinterConnection({
      printerName: targetPrinter,
      raw: { ...raw, wsdPresent },
      portType,
      tcpReachable,
      tcpPortHit,
      tcpLatencyMs,
      portsChecked,
      knownRecord
    })

    const nextIp = evaluation.currentIp || evaluation.configuredIp
    if (nextIp && (evaluation.reachable || options.acknowledgeIpChange)) {
      if (!evaluation.ipChanged || options.acknowledgeIpChange) {
        this.settings.knownPrinterIps = {
          ...(this.settings.knownPrinterIps || {}),
          [targetPrinter]: {
            ip: nextIp,
            hostAddress: raw.hostAddress || nextIp,
            portName: raw.portName || '',
            portNumber: tcpPortHit || primaryPort,
            portType,
            updatedAt: Date.now()
          }
        }
        this._saveSettings()
        if (options.acknowledgeIpChange) {
          evaluation.ipChanged = false
          evaluation.severity = evaluation.reachable ? 'ok' : 'warning'
        }
      }
    }

    this._lastPingCheckAt = Date.now()
    this._lastConnectionResult = evaluation
    if (!options.silent && this.lastState) {
      const nextDiag = { ...(this.lastState.diagnostic || {}), connectionHealth: evaluation }
      this.lastState = {
        ...this.lastState,
        diagnostic: nextDiag
      }
      this.onUpdate(this.lastState)
    }
    return evaluation
  }

  async restartService() {
    if (this._checkPromise) {
      await this._checkPromise.catch(() => {})
    }
    await this._restartSpooler([])
    this.lastSizes.clear()
    await this.check(true).catch(() => {})
    return { success: true, message: 'O serviço Spooler foi reiniciado sem remover trabalhos da fila.' }
  }

  /**
   * Diagnóstico profundo orientado pelo motor ThunderIA (WMI + Porta IP/USB + Event Log 24h)
   * executável diretamente pelo Widget sem abrir a janela principal.
   */
  async diagnoseWithThunderIa(printerName = '') {
    const targetPrinter = String(printerName || this.printerName || '').trim()
    const evScript = `$ErrorActionPreference='SilentlyContinue'; $ProgressPreference='SilentlyContinue'
$since = (Get-Date).AddHours(-24)
$evs = @()
$printOps = Get-WinEvent -ListLog 'Microsoft-Windows-PrintService/Operational' -ErrorAction SilentlyContinue
if ($printOps -and $printOps.IsEnabled) {
  $evs += Get-WinEvent -FilterHashtable @{ LogName='Microsoft-Windows-PrintService/Operational'; Id=@(372,6161,808,215); StartTime=$since } -MaxEvents 8 -ErrorAction SilentlyContinue
}
$sysEvs = Get-WinEvent -FilterHashtable @{ LogName='System'; ProviderName='Service Control Manager'; Id=@(7031,7034); StartTime=$since } -MaxEvents 6 -ErrorAction SilentlyContinue
foreach ($se in $sysEvs) {
  if ($se.Message -match 'Spooler') { $evs += $se }
}
$mapped = @($evs | Sort-Object TimeCreated -Descending | Select-Object -First 6 | ForEach-Object {
  [PSCustomObject]@{
    id = [int]$_.Id
    time = ([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds()
    msg = ([string]$_.Message).Replace("\`r",' ').Replace("\`n",' ').Trim()
  }
})
$mapped | ConvertTo-Json -Compress -Depth 3`

    const [rawSnap, conn, recentEvents] = await Promise.all([
      this._readDiagnostic().catch(() => null),
      targetPrinter ? this.testPrinterConnection(targetPrinter, { silent: true }).catch(() => null) : Promise.resolve(null),
      runPowerShell(evScript, 8000)
        .then(parsed => (Array.isArray(parsed) ? parsed : (parsed && parsed.id ? [parsed] : [])))
        .catch(() => [])
    ])

    let state = this.lastState
    if (rawSnap) {
      this._lastRawSnapshot = rawSnap
      state = await this._evaluateRawDiagnostic(rawSnap, { allowAutoRestart: true, deferConnCheck: true }).catch(() => this.lastState)
    }

    return buildThunderIaDiagnosticPlan({
      printerName: targetPrinter,
      state,
      conn,
      recentEvents
    })
  }

  /**
   * Executa a correção recomendada pela ThunderIA diretamente do Widget.
   */
  async applyThunderIaFix(fixAction, printerName = '', repairEnvFn = null) {
    const action = String(fixAction || '').trim()
    const targetPrinter = String(printerName || this.printerName || '').trim()
    if (!action) {
      return { success: false, message: 'Nenhuma ação corretiva selecionada para ThunderIA.' }
    }

    if (action === 'unlock' || action === 'clear-queue' || action === 'repair-env') {
      const res = await this.repair(action, repairEnvFn)
      return {
        success: Boolean(res && res.success),
        needsAdmin: Boolean(res && res.needsAdmin),
        state: (res && res.state) || this.lastState,
        message: (res && res.message) || 'ThunderIA: correção aplicada ao Spooler.'
      }
    }

    if (action === 'flush-spooler-safe') {
      const res = await this.restartService()
      return {
        success: Boolean(res && res.success),
        state: this.lastState,
        message: 'ThunderIA: Spooler reiniciado e buffer de driver higienizado sem apagar fila.'
      }
    }

    if (action === 'ack-ip') {
      const conn = await this.testPrinterConnection(targetPrinter, { acknowledgeIpChange: true })
      const next = await this.check(true).catch(() => this.lastState)
      return {
        success: Boolean(conn && conn.reachable),
        state: next,
        conn,
        message: conn && conn.reachable
          ? `ThunderIA: novo IP ${conn.currentIp || ''} confirmado e validado na rede.`
          : (conn && conn.summary) || 'Não foi possível validar o novo IP da impressora.'
      }
    }

    if (action === 'resume-online') {
      if (!targetPrinter) {
        return { success: false, message: 'Selecione uma impressora antes de retomar o modo Online.' }
      }
      const qPrinter = psQuote(targetPrinter)
      const script = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'
$wqlName = (${qPrinter}).Replace('\\','\\\\').Replace("'","\\'")
$wmi = Get-WmiObject -Class Win32_Printer -Filter ("Name='" + $wqlName + "'") -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $wmi) {
  [PSCustomObject]@{ ok=$false; msg='Impressora não encontrada no WMI.' } | ConvertTo-Json -Compress
  exit 0
}
try {
  if (([int]$wmi.PrinterState -band 1) -ne 0 -or [int]$wmi.PrinterStatus -eq 6) {
    $null = $wmi.Resume()
  }
} catch {}
if ($wmi.WorkOffline) {
  $wmi.WorkOffline = $false
  $null = $wmi.Put()
}
[PSCustomObject]@{ ok=$true; msg='Impressora retomada para modo Online / Ativa no Windows.' } | ConvertTo-Json -Compress`
      try {
        const res = await runPowerShell(script, 12000)
        if (!res || res.ok === false) {
          return {
            success: false,
            state: this.lastState,
            message: (res && res.msg) || 'Não foi possível tirar a impressora do modo Offline/Pausado.'
          }
        }
        const next = await this.check(true).catch(() => this.lastState)
        return {
          success: true,
          state: next,
          message: 'ThunderIA: impressora retomada do modo Offline/Pausada e pronta para imprimir.'
        }
      } catch (err) {
        return {
          success: false,
          state: this.lastState,
          message: formatServiceError(err)
        }
      }
    }

    return {
      success: false,
      state: this.lastState,
      message: `Ação ThunderIA desconhecida: ${action}`
    }
  }

  stop() {
    this._stopMonitoring()
  }

  _stopMonitoring() {
    if (this.interval) clearInterval(this.interval)
    if (this.debounce) clearTimeout(this.debounce)
    if (this.watcher) { try { this.watcher.close() } catch (_) {} }
    this._stopSpoolWatcher()
    this.interval = this.debounce = null
    this.watcher = null
  }
}

function evaluatePrinterConnection({
  printerName,
  raw = {},
  portType = 'unknown',
  tcpReachable = false,
  tcpPortHit = null,
  tcpLatencyMs = null,
  portsChecked = [],
  knownRecord = null
}) {
  const configuredIp = extractIpv4(raw.hostAddress || raw.portName)
  const resolvedIp = extractIpv4(raw.resolvedIp)
  const currentIp = resolvedIp || configuredIp
  const previousIp = knownRecord ? extractIpv4(knownRecord.ip) : ''
  const portNumber = Number(raw.portNumber) > 0 ? Number(raw.portNumber) : 9100
  const pingOk = Boolean(raw.pingOk)
  const pingMs = Number.isFinite(Number(raw.pingMs)) ? Number(raw.pingMs) : null
  const workOffline = Boolean(raw.workOffline)

  const dnsVsConfiguredChanged = Boolean(configuredIp && resolvedIp && configuredIp !== resolvedIp)
  const knownVsCurrentChanged = Boolean(previousIp && currentIp && previousIp !== currentIp)
  const ipChanged = dnsVsConfiguredChanged || knownVsCurrentChanged
  const wsdOffline = portType === 'wsd' && (raw.wsdPresent === false || Boolean(currentIp && !tcpReachable && !pingOk))
  const reachable = portType === 'tcpip'
    ? (tcpReachable || pingOk)
    : (portType === 'wsd'
        ? (!workOffline && !wsdOffline && (!currentIp || tcpReachable || pingOk))
        : (portType === 'usb' ? (raw.usbPresent !== false && !workOffline) : !workOffline))
  const possibleDhcpChange = Boolean(portType === 'tcpip' && configuredIp && !pingOk && !tcpReachable)

  let severity = 'ok'
  let summary = ''
  if (portType === 'virtual') {
    severity = 'ok'
    summary = `Porta virtual/arquivo (${raw.portName || 'Local'}) pronta para impressão em PDF/arquivo.`
  } else if (portType === 'usb' || portType === 'lpt') {
    if (workOffline || raw.usbPresent === false) {
      severity = 'warning'
      summary = `Porta ${raw.portName} offline ou cabo USB/impressora desligada (${workOffline ? 'WorkOffline ativo' : 'dispositivo PnP ausente'}).`
    } else {
      severity = 'ok'
      summary = `Conexão local ${raw.portName} operacional${raw.usbDeviceName ? ` (${raw.usbDeviceName})` : ''}.`
    }
  } else if (portType === 'shared') {
    severity = workOffline ? 'warning' : 'ok'
    summary = workOffline
      ? `Compartilhamento ${raw.portName} offline no servidor de impressão remoto.`
      : `Impressora compartilhada em rede (${raw.portName}) acessível no Windows.`
  } else if (portType === 'tcpip' || portType === 'wsd') {
    if (ipChanged) {
      severity = 'warning'
      const prevShow = previousIp || configuredIp
      summary = `Mudança de IP DHCP detectada: ${prevShow} → ${currentIp}. Atualize a porta no Windows ou confirme o novo endereço.`
    } else if (possibleDhcpChange) {
      severity = 'warning'
      summary = `Porta ${configuredIp}:${portNumber} sem resposta no Ping e Socket TCP (9100/515/631). Possível troca de IP via DHCP no roteador ou equipamento desligado.`
    } else if (portType === 'wsd' && wsdOffline) {
      severity = 'warning'
      summary = raw.wsdPresent === false
        ? `Dispositivo WSD (${raw.portName}) ausente ou desligado na rede local.`
        : `Impressora WSD (${currentIp || raw.portName}) não respondeu na rede local.`
    } else if (portType === 'wsd' && !currentIp) {
      severity = workOffline ? 'warning' : 'ok'
      summary = workOffline
        ? `Porta WSD (${raw.portName}) marcada como offline no Windows.`
        : `Porta WSD (${raw.portName}) ativa (considere fixar IP estático/Standard TCP/IP para maior estabilidade).`
    } else if (reachable) {
      severity = 'ok'
      const rttTxt = pingMs !== null ? `Ping ${pingMs}ms` : (tcpLatencyMs !== null ? `TCP ${tcpLatencyMs}ms` : 'OK')
      const portTxt = tcpPortHit ? `Porta TCP ${tcpPortHit} aberta` : 'Responde a Ping ICMP'
      summary = `Rede ${currentIp || raw.hostAddress} acessível (${rttTxt} • ${portTxt}).`
    } else {
      severity = 'warning'
      summary = `Impressora de rede (${raw.portName}) não respondeu aos testes de porta.`
    }
  } else {
    severity = workOffline ? 'warning' : 'neutral'
    summary = `Porta ${raw.portName || 'desconhecida'} (${workOffline ? 'Offline' : 'Ativa'}).`
  }

  return {
    success: true,
    printerName,
    portName: raw.portName || '',
    portType,
    hostAddress: raw.hostAddress || '',
    configuredIp,
    resolvedIp,
    currentIp,
    previousIp,
    portNumber,
    tcpPortHit,
    tcpReachable,
    tcpLatencyMs,
    pingOk,
    pingMs,
    usbPresent: raw.usbPresent,
    workOffline,
    reachable,
    ipChanged,
    possibleDhcpChange,
    portsChecked,
    severity,
    summary,
    testedAt: Date.now()
  }
}

/**
 * Avalia diagnóstico multi-camada da ThunderIA e define causa raiz + correção automática.
 */
function buildThunderIaDiagnosticPlan({ printerName = '', state = null, conn = null, recentEvents = [] } = {}) {
  const diag = (state && state.diagnostic) || {}
  const activeConn = conn || diag.connectionHealth || null
  const jobs = Array.isArray(diag.jobs) ? diag.jobs : []
  const stuckJobs = Array.isArray(diag.stuckJobs) ? diag.stuckJobs : []
  const stalledJobs = Array.isArray(diag.stalledJobs) ? diag.stalledJobs : []
  const erroredJobs = Array.isArray(diag.erroredJobs) ? diag.erroredJobs : []
  const ps = Number(diag.printerState) || 0
  const pStatus = Number(diag.printerStatus) || 0
  const ext = Number(diag.extendedPrinterStatus) || 0
  const events = Array.isArray(recentEvents) ? recentEvents : []
  const resolvedPrinter = printerName || diag.printerName || ''
  const steps = []

  if (diag.spoolerRunning === false) {
    steps.push('Serviço Spooler de Impressão do Windows parado (STOPPED).')
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'error',
      canAutoFix: true,
      fixAction: 'unlock',
      fixLabel: 'Corrigir IA',
      needsTechnicalIntervention: false,
      rootCause: 'Serviço Spooler parado',
      summary: 'O serviço Spooler do Windows parou. A ThunderIA pode reiniciá-lo automaticamente.',
      shortAnswer: 'Serviço Spooler parado. Reiniciando serviço automaticamente — sem necessidade de intervenção técnica.',
      resolvedSummary: 'Serviço Spooler reiniciado e fila normalizada. Não é necessária intervenção técnica.',
      causeDetails: 'O processo spoolsv.exe do Windows foi interrompido por falha de driver, atualização do sistema ou sobrecarga na fila, bloqueando o envio de qualquer impressão.',
      steps,
      recentEvents: events
    }
  }

  if (diag.winprintHealthy === false) {
    steps.push('Chave Control\\Print\\Environments\\Windows x64\\winprint ausente (Erro 0x8007070D).')
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'error',
      canAutoFix: true,
      fixAction: 'repair-env',
      fixLabel: 'Corrigir IA',
      needsTechnicalIntervention: false,
      rootCause: 'Erro Spooler 0x8007070D',
      summary: 'Processador de impressão winprint corrompido no Registro (Erro 0x8007070D).',
      shortAnswer: 'Chave winprint corrompida no Registro. Aplicando reconstrução automática...',
      resolvedSummary: 'Processador winprint (0x8007070D) reconstruído e Spooler ativo. Não é necessária intervenção técnica.',
      causeDetails: 'A chave de Registro Windows x64\\Print Processors\\winprint foi removida ou corrompida (comum após erro 0x8007070D ou conflito de driver), impedindo o Spooler de carregar impressoras.',
      steps,
      recentEvents: events
    }
  }

  const badJobsCount = new Set([...stuckJobs, ...stalledJobs, ...erroredJobs].map(j => String(j.jobId))).size
  if (badJobsCount > 0 || diag.intervention === 'job-paused' || diag.intervention === 'job-error') {
    const qty = badJobsCount || jobs.length
    steps.push(`${qty} trabalho(s) travado(s)/corrompido(s) bloqueando a fila.`)
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'error',
      canAutoFix: true,
      fixAction: 'clear-queue',
      fixLabel: 'Corrigir IA',
      needsTechnicalIntervention: false,
      rootCause: 'Fila presa (.SPL/.SHD)',
      summary: `${qty} trabalho(s) com erro estão bloqueando a fila e podem ser limpos seletivamente.`,
      shortAnswer: `${qty} documento(s) travado(s) na fila. Limpando spooler automaticamente...`,
      resolvedSummary: `${qty} trabalho(s) travado(s) removido(s) e Spooler reiniciado. Não é necessária intervenção técnica.`,
      causeDetails: 'Arquivos temporários (.SPL/.SHD) com erro ou estagnados na fila de impressão mantêm o Spooler ocupado, impedindo a impressão de novos documentos.',
      steps,
      recentEvents: events
    }
  }

  const isSoftwarePaused = Boolean((ps & 1) || ext === 8 || pStatus === 6 || diag.intervention === 'paused')
  const isSoftwareOffline = Boolean(diag.workOffline || diag.intervention === 'offline')
  const connAllowsSoftwareResume = Boolean(!activeConn || activeConn.tcpReachable || activeConn.pingOk || activeConn.portType === 'virtual')
  if (isSoftwarePaused || (isSoftwareOffline && connAllowsSoftwareResume)) {
    steps.push(isSoftwarePaused ? 'Fila marcada como Pausada no Windows.' : 'Propriedade WorkOffline ativada no Windows.')
    if (activeConn && activeConn.summary) steps.push(activeConn.summary)
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'warning',
      canAutoFix: true,
      fixAction: 'resume-online',
      fixLabel: 'Corrigir IA',
      needsTechnicalIntervention: false,
      rootCause: isSoftwarePaused ? 'Impressora pausada no Windows' : 'Modo Usar Offline ativado',
      summary: 'A fila foi pausada ou colocada offline pelo próprio Windows e pode ser retomada agora.',
      shortAnswer: 'Fila marcada como Offline/Pausada pelo Windows. Retomando automaticamente...',
      resolvedSummary: 'Impressora retomada para Online/Ativa e pronta para imprimir. Não é necessária intervenção técnica.',
      causeDetails: 'O Windows ativou o modo "Usar impressora offline" ou "Pausada" na fila (geralmente por falha breve de comunicação anterior ou clique acidental).',
      steps,
      recentEvents: events
    }
  }

  if (activeConn && activeConn.ipChanged) {
    steps.push(activeConn.summary)
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'warning',
      canAutoFix: true,
      fixAction: 'ack-ip',
      fixLabel: 'Corrigir IA',
      needsTechnicalIntervention: false,
      rootCause: `IP DHCP alterado (${activeConn.currentIp})`,
      summary: `Troca de IP dinâmico via DHCP detectada (${activeConn.previousIp || 'antigo'} → ${activeConn.currentIp}).`,
      shortAnswer: `Novo IP ${activeConn.currentIp} localizado na rede. Validando comunicação...`,
      resolvedSummary: `Novo IP ${activeConn.currentIp} validado na rede. Não é necessária intervenção técnica.`,
      causeDetails: 'O roteador atribuiu um novo endereço IP dinâmico (DHCP) à impressora após reinicialização ou expiração do lease de rede.',
      steps,
      recentEvents: events
    }
  }

  if (diag.intervention && diag.intervention !== 'waiting' && diag.intervention !== 'printing') {
    const label = (state && state.reason && state.reason.short) || 'Intervenção física necessária'
    const detailTxt = (state && state.reason && state.reason.text) || label
    steps.push(detailTxt)
    const causeMap = {
      'paper-jam': 'Sensor mecânico detectou folha presa nos roletes ou fusor. É preciso remover o papel manualmente com o equipamento desligado/aberto.',
      'cover-open': 'O sensor de tampa/tampa dos cartuchos indica porta aberta, travando o motor de impressão por segurança.',
      'no-paper': 'A bandeja principal reportou ausência de folhas ou erro no sensor de puxamento de papel.',
      'no-toner': 'O chip ou leitor ótico reportou toner/tinta completamente esgotado, bloqueando novos envios.',
      'operator': 'O painel físico da impressora está aguardando confirmação ou botão pressionado pelo operador.',
      'offline': 'O equipamento não está respondendo pela interface conectada (cabo, Wi-Fi ou energia desligada).'
    }
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'warning',
      canAutoFix: false,
      fixAction: null,
      fixLabel: '',
      needsTechnicalIntervention: true,
      rootCause: label,
      summary: `${label} Verifique o equipamento físico no local. É necessária intervenção técnica/manual.`,
      shortAnswer: `${label} É necessária intervenção manual/técnica no equipamento.`,
      resolvedSummary: '',
      causeDetails: causeMap[diag.intervention] || detailTxt,
      steps,
      recentEvents: events
    }
  }

  if (activeConn && activeConn.success && !activeConn.reachable) {
    steps.push(activeConn.summary)
    let rootCause = 'Impressora desconectada'
    let shortAnswer = 'Equipamento inacessível na porta configurada. É necessária intervenção técnica.'
    let causeDetails = activeConn.summary || 'Não houve resposta da impressora aos testes reais de conectividade.'
    if (activeConn.portType === 'usb') {
      rootCause = 'USB desconectada'
      shortAnswer = 'Impressora USB desconectada. Requer intervenção técnica no cabo ou energia.'
      causeDetails = 'O dispositivo Plug & Play (USBPRINT) não está ativo no Windows: cabo USB solto, porta USB com mau contato, cabo danificado ou impressora desligada.'
    } else if (activeConn.portType === 'wsd') {
      rootCause = 'WSD desconectada'
      shortAnswer = 'Impressora WSD ausente na rede. Requer intervenção técnica (energia/Wi-Fi).'
      causeDetails = 'O provedor WSD (Web Services on Devices) perdeu comunicação com o IP/UUID da impressora na rede local ou o equipamento foi desligado/trocou de rede.'
    } else if (activeConn.portType === 'shared') {
      rootCause = 'Servidor offline'
      shortAnswer = 'Servidor de compartilhamento offline. Requer intervenção técnica na rede.'
      causeDetails = 'O computador/servidor onde a impressora está compartilhada (porta UNC) não responde na porta SMB 445 nem via Ping ICMP.'
    } else {
      const ipShow = activeConn.configuredIp || activeConn.portName || 'TCP/IP'
      rootCause = `IP ${ipShow} inacessível`
      shortAnswer = `IP ${ipShow} sem resposta. Requer intervenção técnica na rede/equipamento.`
      causeDetails = `Falha simultânea de conexão TCP (portas 9100/515/631) e Ping ICMP no IP ${ipShow}: impressora desligada, desconectada do Wi-Fi/cabo ou com IP alterado pelo roteador (DHCP).`
    }
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'warning',
      canAutoFix: false,
      fixAction: null,
      fixLabel: '',
      needsTechnicalIntervention: true,
      rootCause,
      summary: shortAnswer,
      shortAnswer,
      resolvedSummary: '',
      causeDetails,
      steps,
      recentEvents: events
    }
  }

  if (resolvedPrinter && diag.printerFound === false && (!activeConn || !activeConn.success)) {
    const missingMsg = `Impressora "${resolvedPrinter}" não localizada no Windows (removida, renomeada ou desconectada).`
    steps.push(missingMsg)
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'warning',
      canAutoFix: false,
      fixAction: null,
      fixLabel: '',
      needsTechnicalIntervention: true,
      rootCause: 'Impressora não encontrada',
      summary: missingMsg,
      shortAnswer: 'Impressora removida ou renomeada no Windows. Troque a impressora no widget — é necessária intervenção técnica.',
      resolvedSummary: '',
      causeDetails: 'O nome configurado no ThunderTools não corresponde a nenhuma fila instalada no Spooler do Windows atualmente (ocorre após reinstalação de driver, troca de porta USB ou mudança de nome na rede).',
      steps,
      recentEvents: events
    }
  }

  const det = Number(diag.detectedErrorState) || 0
  if (det === 8 || (ps & 8)) {
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'warning',
      canAutoFix: false,
      fixAction: null,
      fixLabel: '',
      needsTechnicalIntervention: true,
      rootCause: 'Atolamento de papel',
      summary: 'Sensor reportou papel preso na impressora. É necessária intervenção técnica/manual.',
      shortAnswer: 'Papel preso detectado no equipamento. É necessária intervenção manual para desobstruir.',
      resolvedSummary: '',
      causeDetails: 'Sensor mecânico detectou folha presa nos roletes ou fusor. É preciso remover o papel manualmente com a tampa aberta.',
      steps: ['Sensor de papel preso ativo no hardware (WMI).'],
      recentEvents: events
    }
  }
  if (det === 7 || (ps & 4194304)) {
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'warning',
      canAutoFix: false,
      fixAction: null,
      fixLabel: '',
      needsTechnicalIntervention: true,
      rootCause: 'Tampa aberta',
      summary: 'A tampa da impressora está aberta. É necessária intervenção manual no equipamento.',
      shortAnswer: 'Tampa dos cartuchos/compartimento aberta. É necessária intervenção manual para fechar.',
      resolvedSummary: '',
      causeDetails: 'O sensor de tampa indica porta aberta, travando o motor de impressão por segurança.',
      steps: ['Sensor de tampa aberta reportado pelo hardware.'],
      recentEvents: events
    }
  }
  if (det === 3 || det === 4 || (ps & 16)) {
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'warning',
      canAutoFix: false,
      fixAction: null,
      fixLabel: '',
      needsTechnicalIntervention: true,
      rootCause: 'Sem papel',
      summary: 'Bandeja sem papel reportada pela impressora. É necessária intervenção manual.',
      shortAnswer: 'Bandeja sem papel. Reponha folhas na impressora — é necessária intervenção manual.',
      resolvedSummary: '',
      causeDetails: 'A bandeja principal reportou ausência de folhas ou erro no sensor de puxamento de papel.',
      steps: ['Hardware reportou bandeja sem papel.'],
      recentEvents: events
    }
  }
  if (det === 6 || (ps & 262144)) {
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'warning',
      canAutoFix: false,
      fixAction: null,
      fixLabel: '',
      needsTechnicalIntervention: true,
      rootCause: 'Sem tinta / Toner',
      summary: 'Cartucho de tinta ou toner esgotado. É necessária intervenção técnica/troca de suprimento.',
      shortAnswer: 'Tinta/toner esgotado na impressora. É necessária intervenção manual para reposição.',
      resolvedSummary: '',
      causeDetails: 'O chip ou leitor ótico reportou toner/tinta completamente esgotado, bloqueando novos envios.',
      steps: ['Nível crítico/esgotado de tinta/toner reportado.'],
      recentEvents: events
    }
  }

  if (events.length > 0) {
    steps.push(`Event ID ${events[0].id} detectado nas últimas 24h no log de impressão.`)
    return {
      ok: true,
      printerName: resolvedPrinter,
      healthy: false,
      severity: 'warning',
      canAutoFix: true,
      fixAction: 'flush-spooler-safe',
      fixLabel: 'Corrigir IA',
      needsTechnicalIntervention: false,
      rootCause: `Falha recente Event ID ${events[0].id}`,
      summary: `Event ID ${events[0].id} detectado no log do Windows nas últimas 24h.`,
      shortAnswer: `Falha recente (Event ID ${events[0].id}). Higienizando Spooler automaticamente...`,
      resolvedSummary: `Spooler higienizado após Event ID ${events[0].id}. Não é necessária intervenção técnica.`,
      causeDetails: `O log Microsoft-Windows-PrintService/System registrou falha crítica recente (Event ID ${events[0].id}), normalmente provocada por driver travado ou erro transitório de comunicação.`,
      steps,
      recentEvents: events
    }
  }

  steps.push('Serviço Spooler ativo, winprint íntegro e nenhum trabalho travado.')
  if (activeConn && activeConn.summary) steps.push(activeConn.summary)
  return {
    ok: true,
    printerName: resolvedPrinter,
    healthy: true,
    severity: 'normal',
    canAutoFix: false,
    fixAction: null,
    fixLabel: '',
    needsTechnicalIntervention: false,
    rootCause: 'Sem falhas detectadas',
    summary: 'Spooler ativo, fila limpa e impressora acessível. Não é necessária intervenção técnica.',
    shortAnswer: 'Subsistema de impressão saudável e fila limpa. Não é necessária intervenção técnica.',
    resolvedSummary: '',
    causeDetails: 'O serviço Spooler está em execução normal, a chave winprint está íntegra, não há trabalhos travados e a conexão com o equipamento respondeu normalmente.',
    steps,
    recentEvents: events
  }
}

module.exports = {
  SpoolerMonitorAgent,
  summarizeDiagnosis,
  explainWaitingReason,
  jobStatusLabel,
  isRetainedCompletedJob,
  selectDiagnosticFromSnapshot,
  classifyPrinterPort,
  extractIpv4,
  isValidJobId,
  probeTcpPort,
  evaluatePrinterConnection,
  buildThunderIaDiagnosticPlan
}
