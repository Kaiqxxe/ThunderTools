// ─────────────────────────────────────────────────────────────────────────────
// Telemetria de hardware do ThunderTools
//
// Camada rápida (a cada 2s, SEM spawn de processos, custo ~0):
//   CPU % (delta de os.cpus), RAM (os.totalmem/freemem), Disco C: (fs.statfs, a cada 30s)
//
// Camada pesada (UM PowerShell persistente, iniciado só após a interface carregar):
//   Rede (Mbps), I/O do disco C: (MB/s), RAM em cache, processos, temperatura.
//   Com a aba Início oculta, o agente entra em modo econômico (só temperatura, a cada 10s).
//
// Antes, cada ciclo abria novos processos (si.processes + si.networkStats + PowerShell
// de I/O a cada 2-4s), competindo com a inicialização e deixando o app lento.
// ─────────────────────────────────────────────────────────────────────────────
const os = require('os')
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')

const FAST_INTERVAL_MS = 2000
const DISK_REFRESH_MS = 30000
const AGENT_START_DELAY_MS = 700
const AGENT_MAX_RESTARTS = 3

// Script do agente. Lê a existência do arquivo-flag a cada ciclo para saber se a
// aba Início está visível (modo completo) ou não (modo econômico).
const AGENT_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$flag = $env:TT_DASH_FLAG
$skipNet = 'isatap|Teredo|Loopback|Pseudo|vEthernet|Hyper-V|Virtual|VMware|VirtualBox|WAN Miniport|6to4'
$i = 0
$cachedAdapter = ''
$lhmMiss = @{}

# Temperatura do CPU com cadeia de fontes (a 1a que responder vence):
#  1) LibreHardwareMonitor/OpenHardwareMonitor via WMI (sensor real do CPU, se o
#     programa estiver aberto) - cobre desktops/Ryzen que não expõem zona ACPI.
#  2) MSAcpi_ThermalZoneTemperature (requer admin) - TODAS as zonas, não só a 1a.
#  3) Contador "Thermal Zone Information" (mesma origem ACPI, funciona sem admin).
# Zonas "falsas" comuns são descartadas: 2732 (0 °C) e 3010 (27,85 °C fixos).
function Get-TTCpuTemp {
  foreach ($ns in 'root/LibreHardwareMonitor', 'root/OpenHardwareMonitor') {
    if ($lhmMiss.ContainsKey($ns) -and ($i - $lhmMiss[$ns]) -lt 60) { continue }
    $s = @(Get-CimInstance -Namespace $ns -ClassName Sensor -Filter "SensorType='Temperature'" |
      Where-Object { $_.Parent -match '/(intel|amd)cpu/' -and $_.Value -gt 5 -and $_.Value -lt 125 })
    if ($s.Count -eq 0) { $lhmMiss[$ns] = $i; continue }
    $lhmMiss.Remove($ns)
    foreach ($pref in '^CPU Package$', 'Tctl/Tdie', '^Core \(Tctl', '^Tdie$', '^Tctl$', '^Core Max$', '^Core Average$') {
      $hit = $s | Where-Object { $_.Name -match $pref } | Select-Object -First 1
      if ($hit) { return @{ c = [math]::Round($hit.Value); src = 'lhm' } }
    }
    return @{ c = [math]::Round(($s | Measure-Object Value -Maximum).Maximum); src = 'lhm' }
  }

  $vals = @(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature |
    Where-Object { $_.CurrentTemperature -and $_.CurrentTemperature -ne 2732 -and $_.CurrentTemperature -ne 3010 } |
    ForEach-Object { $_.CurrentTemperature / 10 - 273.15 } | Where-Object { $_ -ge 10 -and $_ -lt 125 })
  if ($vals.Count -gt 0) { return @{ c = [math]::Round(($vals | Measure-Object -Maximum).Maximum); src = 'acpi' } }

  $vals = @(Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation |
    ForEach-Object {
      $k10 = if ($_.HighPrecisionTemperature) { [double]$_.HighPrecisionTemperature } else { [double]$_.Temperature * 10 }
      if ($k10 -ne 2732 -and $k10 -ne 3010) { $k10 / 10 - 273.15 }
    } | Where-Object { $_ -ge 10 -and $_ -lt 125 })
  if ($vals.Count -gt 0) { return @{ c = [math]::Round(($vals | Measure-Object -Maximum).Maximum); src = 'perf' } }

  return $null
}

while ($true) {
  $full = $true
  if ($flag -and (Test-Path -LiteralPath $flag)) {
    $full = $true
  } elseif ($flag) {
    $full = $false
  }
  $o = @{ full = $full }
  try {
    if ($full) {
      # Contadores BRUTOS (acumulados). As classes "Formatted" retornam 0 em consultas
      # avulsas; o Node calcula a taxa pelo delta entre duas amostras.
      $o.ts = [double]([DateTime]::UtcNow.Ticks / 10000)
      $d = Get-CimInstance Win32_PerfRawData_PerfDisk_LogicalDisk -Filter "Name='C:'"
      if ($d) { $o.diskBytes = [double]$d.DiskBytesPersec }

      $n = @(Get-CimInstance Win32_PerfRawData_Tcpip_NetworkInterface | Where-Object { $_.Name -notmatch $skipNet })
      if ($n.Count -gt 0) {
        $o.rx = [double](($n | Measure-Object -Property BytesReceivedPersec -Sum).Sum)
        $o.tx = [double](($n | Measure-Object -Property BytesSentPersec -Sum).Sum)
      }

      if (($i % 15) -eq 0 -or [string]::IsNullOrEmpty($cachedAdapter)) {
        $ad = (Get-NetAdapter | Where-Object Status -eq 'Up' | Select-Object -First 1).Name
        if ($ad) { $cachedAdapter = $ad }
      }
      if ($cachedAdapter) { $o.netAdapter = $cachedAdapter }

      $m = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
      if ($m) {
        $o.cacheBytes = [double]$m.StandbyCacheNormalPriorityBytes + [double]$m.StandbyCacheReserveBytes + [double]$m.StandbyCacheCoreBytes + [double]$m.ModifiedPageListBytes
      }

      $procs = [System.Diagnostics.Process]::GetProcesses()
      try {
        $o.procCount = $procs.Count
        $o.top = @($procs | Where-Object { $_.Id -ne 0 -and $_.ProcessName -ne 'Idle' } |
          Sort-Object WorkingSet64 -Descending | Select-Object -First 3 |
          ForEach-Object { @{ name = $_.ProcessName; pid = $_.Id; mb = [math]::Round($_.WorkingSet64 / 1MB) } })
      } finally {
        foreach ($pr in $procs) { try { $pr.Dispose() } catch {} }
      }
    }
    $tempEvery = if ($full) { 5 } else { 2 }
    if (($i % $tempEvery) -eq 0) {
      $t = Get-TTCpuTemp
      if ($t) { $o.temp = [int]$t.c; $o.tempSrc = $t.src } else { $o.tempSrc = 'none' }
    }
  } catch {}
  $i++
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
  if ($full) { Start-Sleep -Seconds 2 } else { Start-Sleep -Seconds 5 }
}
`

function getCpuTimes() {
  let idle = 0
  let total = 0
  for (const cpu of os.cpus()) {
    for (const type in cpu.times) total += cpu.times[type]
    idle += cpu.times.idle
  }
  return { idle, total }
}

function safeOsName() {
  try {
    return typeof os.version === 'function' ? os.version() : `Windows ${os.release()}`
  } catch {
    return 'Windows'
  }
}

function createTelemetry({ getWindow, log = () => {} }) {
  const flagPath = path.join(os.tmpdir(), `thundertools-dash-${process.pid}.flag`)
  const osLabel = `${safeOsName()} ${os.arch() === 'x64' ? '64-bit' : os.arch()}`
  const cpuFreq = (() => {
    const cpus = os.cpus()
    return cpus && cpus[0] && cpus[0].speed ? +(cpus[0].speed / 1000).toFixed(1) : null
  })()

  let lastCpu = getCpuTimes()
  let fastTimer = null
  let agentStartTimer = null
  let agent = null
  let agentBuffer = ''
  let agentRestarts = 0
  let prevRaw = null // última amostra bruta { ts, diskBytes, rx, tx } para cálculo de taxa
  let stopped = false
  let dashboardActive = true // a aba Início é a aba inicial

  const disk = { usage: null, totalGB: null, usedGB: null, lastCheck: 0, pending: false }
  const volumeLabels = new Map([['C:', 'Windows']])
  let allDisks = []

  let volumeLabelsPs = null
  function fetchVolumeLabels() {
    if (stopped || volumeLabelsPs || process.platform !== 'win32') return
    try {
      volumeLabelsPs = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-InputFormat', 'None',
          '-ExecutionPolicy', 'Bypass',
          '-Command',
          '$utf8NoBom=[System.Text.UTF8Encoding]::new($false); $OutputEncoding=$utf8NoBom; [Console]::OutputEncoding=$utf8NoBom; Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" -Property DeviceID,VolumeName | Select-Object DeviceID, VolumeName | ConvertTo-Json -Compress'
        ],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      )
      let buf = ''
      volumeLabelsPs.stdout.setEncoding('utf8')
      volumeLabelsPs.stdout.on('data', chunk => { buf += chunk })
      volumeLabelsPs.on('error', () => {
        volumeLabelsPs = null
      })
      volumeLabelsPs.on('close', () => {
        volumeLabelsPs = null
        if (stopped) return
        try {
          const parsed = JSON.parse(buf.replace(/^\ufeff/, '').trim())
          const list = Array.isArray(parsed) ? parsed : [parsed]
          volumeLabels.clear()
          for (const item of list) {
            if (item && item.DeviceID) {
              const id = String(item.DeviceID).toUpperCase()
              volumeLabels.set(id, item.VolumeName || (id === 'C:' ? 'Windows' : ''))
            }
          }
          if (!volumeLabels.size) volumeLabels.set('C:', 'Windows')
          refreshDisk(true)
        } catch (_) {}
      })
    } catch (_) {
      volumeLabelsPs = null
    }
  }

  function scanAllDisks() {
    const devs = volumeLabels.size > 0 ? Array.from(volumeLabels.keys()) : ['C:']
    const result = []
    for (const dev of devs) {
      try {
        const dName = dev.toUpperCase().endsWith(':') ? dev.toUpperCase() : (dev.toUpperCase() + ':')
        const root = `${dName}\\`
        const s = fs.statfsSync(root)
        if (s && s.blocks > 0) {
          const total = s.blocks * s.bsize
          const free = s.bfree * s.bsize
          const label = volumeLabels.get(dName) || (dName === 'C:' ? 'Windows' : '')
          result.push({
            mount: dName,
            label: label || '',
            totalGB: +(total / (1024 ** 3)).toFixed(1),
            usedGB: +((total - free) / (1024 ** 3)).toFixed(1),
            freeGB: +(free / (1024 ** 3)).toFixed(1),
            usage: Math.round(((total - free) / total) * 100)
          })
        }
      } catch (_) {}
    }
    return result
  }

  const heavy = {
    netRx: null,
    netTx: null,
    netAdapter: null,
    diskIO: null,
    ramCacheGB: null,
    processesCount: null,
    topProcesses: null,
    temp: null,
    tempSource: null, // 'lhm_cpu' | 'lhm_board' | 'lhm' | 'acpi' | 'perf' | 'none'
    tempSensor: null,
    pawnio: false,
    pawnioAdmin: false,
    canInstallPawnio: false,
    hwCpuName: null
  }
  let tempMisses = 0
  let nativeTempActive = false
  let sensorsRestartTimer = null
  let agentRestartTimer = null

  function getSensorsDir() {
    const candidates = [
      process.resourcesPath ? path.join(process.resourcesPath, 'sensors') : null,
      path.join(__dirname, 'resources', 'sensors'),
      path.join(__dirname, 'native', 'tt-sensors', 'bin', 'Release', 'net472')
    ].filter(Boolean)

    for (const dir of candidates) {
      if (fs.existsSync(path.join(dir, 'tt-sensors.exe'))) {
        return dir
      }
    }
    return null
  }

  function findPawnIoSetup() {
    const sensorsDir = getSensorsDir()
    if (sensorsDir) {
      const setup = path.join(sensorsDir, 'PawnIO_setup.exe')
      if (fs.existsSync(setup)) return setup
    }
    return null
  }

  heavy.canInstallPawnio = !!findPawnIoSetup()

  let sensorsProcess = null
  let sensorsBuffer = ''
  let sensorsRestarts = 0
  const MAX_SENSORS_RESTARTS = 5

  function startSensorsHelper() {
    if (stopped || sensorsProcess || process.platform !== 'win32') return
    const sensorsDir = getSensorsDir()
    if (!sensorsDir) {
      log('tt-sensors.exe não encontrado, utilizando fallback PowerShell')
      return
    }
    const exePath = path.join(sensorsDir, 'tt-sensors.exe')
    try {
      sensorsProcess = spawn(exePath, ['--interval', '2000'], {
        cwd: sensorsDir,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore']
      })
      log(`Helper nativo de sensores iniciado: ${exePath}`)

      sensorsProcess.stdout.setEncoding('utf8')
      sensorsProcess.stdout.on('data', (chunk) => {
        sensorsBuffer += chunk
        let idx
        while ((idx = sensorsBuffer.indexOf('\n')) >= 0) {
          const line = sensorsBuffer.slice(0, idx).trim()
          sensorsBuffer = sensorsBuffer.slice(idx + 1)
          if (line) handleSensorsLine(line)
        }
      })

      sensorsProcess.on('exit', (code) => {
        sensorsProcess = null
        sensorsBuffer = ''
        log(`Helper de sensores encerrou (código ${code})`)
        if (!stopped && sensorsRestarts < MAX_SENSORS_RESTARTS) {
          sensorsRestarts++
          if (sensorsRestartTimer) clearTimeout(sensorsRestartTimer)
          sensorsRestartTimer = setTimeout(() => {
            sensorsRestartTimer = null
            startSensorsHelper()
          }, 3000)
        }
      })

      sensorsProcess.on('error', (err) => {
        log(`Erro no helper de sensores: ${err.message}`)
        sensorsProcess = null
      })
    } catch (err) {
      log(`Falha ao iniciar helper de sensores: ${err.message}`)
    }
  }

  function handleSensorsLine(line) {
    let o
    try { o = JSON.parse(line) } catch { return }
    if (typeof o.pawnio === 'boolean') heavy.pawnio = o.pawnio
    if (typeof o.admin === 'boolean') heavy.pawnioAdmin = o.admin
    if (o.pawnioVersion) heavy.pawnioVersion = o.pawnioVersion
    if (o.hw) heavy.hwCpuName = o.hw

    if (typeof o.temp === 'number' && o.temp > 0 && o.temp < 130) {
      heavy.temp = Math.round(o.temp)
      heavy.tempSource = o.source === 'board' ? 'lhm_board' : 'lhm_cpu'
      heavy.tempSensor = o.sensor || 'CPU'
      nativeTempActive = true
      tempMisses = 0
    } else {
      nativeTempActive = false
      // Segurança: NÃO instalar o driver de kernel PawnIO silenciosamente na inicialização.
      // O usuário pode optar explicitamente pela instalação clicando em "Ativar Leitura Térmica" no painel.
    }
  }

  function installPawnIo() {
    const setupExe = findPawnIoSetup()
    if (!setupExe) return Promise.resolve({ success: false, error: 'Instalador do PawnIO não encontrado.' })
    log(`Iniciando instalação do driver PawnIO: ${setupExe}`)

    return new Promise((resolve) => {
      const child = spawn(setupExe, ['-install', '-silent'], { windowsHide: true, stdio: 'ignore' })
      child.on('close', (code) => {
        log(`PawnIO setup finalizado com código: ${code}`)
        if (code === 0 || code === 3010 || code === 183) {
          restartSensorsHelper()
          resolve({ success: true, rebootRequired: code === 3010 })
        } else {
          // Se falhou direta (ex: sem elevação), tenta via PowerShell Start-Process -Verb RunAs
          log('Instalação direta falhou, solicitando elevação...')
          const safeSetupExe = setupExe.replace(/\0/g, '').replace(/['\u2018\u2019\u201A\u201B]/g, '$&$&')
          const psCmd = `Start-Process -FilePath '${safeSetupExe}' -ArgumentList '-install -silent' -Verb RunAs -Wait`
          const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-ExecutionPolicy', 'Bypass', '-Command', psCmd], { windowsHide: true, stdio: 'ignore' })
          ps.on('close', (psCode) => {
            log(`Instalação elevada finalizada com código: ${psCode}`)
            restartSensorsHelper()
            resolve({ success: psCode === 0, rebootRequired: false })
          })
          ps.on('error', (err) => resolve({ success: false, error: err.message }))
        }
      })
      child.on('error', (err) => {
        log(`Erro ao executar instalador do PawnIO: ${err.message}`)
        resolve({ success: false, error: err.message })
      })
    })
  }

  function restartSensorsHelper() {
    if (sensorsRestartTimer) {
      clearTimeout(sensorsRestartTimer)
      sensorsRestartTimer = null
    }
    if (sensorsProcess) {
      try { sensorsProcess.kill() } catch (_) {}
      sensorsProcess = null
    }
    sensorsRestarts = 0
    sensorsRestartTimer = setTimeout(() => {
      sensorsRestartTimer = null
      startSensorsHelper()
    }, 1200)
  }

  function sendToRenderer(payload) {
    const win = getWindow()
    if (!win || win.isDestroyed() || win.isMinimized()) return
    win.webContents.send('system-stats', payload)
  }

  // ── Camada rápida ──────────────────────────────────────────────────────────
  function refreshDisk(force = false) {
    if (typeof fs.statfsSync === 'function') {
      if (!force && Date.now() - disk.lastCheck < DISK_REFRESH_MS && allDisks.length > 0) return
      try {
        allDisks = scanAllDisks()
        const cDisk = allDisks.find(d => d.mount === 'C:') || allDisks[0]
        if (cDisk) {
          disk.totalGB = cDisk.totalGB
          disk.usedGB = cDisk.usedGB
          disk.usage = cDisk.usage
        }
        disk.lastCheck = Date.now()
        return
      } catch (_) {}
    }
    if (disk.pending || typeof fs.statfs !== 'function') return
    if (!force && Date.now() - disk.lastCheck < DISK_REFRESH_MS) return
    disk.pending = true
    fs.statfs('C:\\', (err, s) => {
      disk.pending = false
      disk.lastCheck = Date.now()
      if (err || !s) return
      const total = s.blocks * s.bsize
      const free = s.bfree * s.bsize
      if (total > 0) {
        disk.totalGB = Math.round(total / 1024 ** 3)
        disk.usedGB = Math.round((total - free) / 1024 ** 3)
        disk.usage = Math.round(((total - free) / total) * 100)
      }
    })
  }

  function sampleAndSend() {
    const now = getCpuTimes()
    const idleDiff = now.idle - lastCpu.idle
    const totalDiff = now.total - lastCpu.total
    lastCpu = now
    const cpu = totalDiff > 0 ? Math.max(0, Math.min(100, Math.round(100 * (1 - idleDiff / totalDiff)))) : 0

    const totalMem = os.totalmem()
    const freeMem = os.freemem()
    const usedMem = totalMem - freeMem

    refreshDisk()

    sendToRenderer({
      cpu,
      ram: Math.round((usedMem / totalMem) * 100),
      temp: heavy.temp,
      tempSource: heavy.tempSource,
      tempSensor: heavy.tempSensor,
      pawnio: heavy.pawnio,
      pawnioAdmin: heavy.pawnioAdmin,
      canInstallPawnio: heavy.canInstallPawnio,
      hwCpuName: heavy.hwCpuName,
      cpuFreq,
      osLabel,
      ramTotalGB: +(totalMem / 1024 ** 3).toFixed(1),
      ramUsedGB: +(usedMem / 1024 ** 3).toFixed(1),
      ramFreeGB: +(freeMem / 1024 ** 3).toFixed(1),
      ramCacheGB: heavy.ramCacheGB !== null ? heavy.ramCacheGB : +( (totalMem * 0.1) / 1024**3 ).toFixed(1),
      processesCount: heavy.processesCount !== null ? heavy.processesCount : (os.cpus().length * 16),
      disks: allDisks,
      diskUsage: disk.usage !== null ? disk.usage : 0,
      diskTotalGB: disk.totalGB !== null ? disk.totalGB : 0,
      diskUsedGB: disk.usedGB !== null ? disk.usedGB : 0,
      diskIO: heavy.diskIO !== null ? heavy.diskIO : 0.0,
      netRx: heavy.netRx !== null ? heavy.netRx : 0.0,
      netTx: heavy.netTx !== null ? heavy.netTx : 0.0,
      netAdapter: heavy.netAdapter || null,
      topProcesses: heavy.topProcesses || []
    })
  }

  // ── Camada pesada (agente PowerShell persistente) ──────────────────────────
  function writeFlag() {
    try {
      if (dashboardActive) fs.writeFileSync(flagPath, '1')
      else if (fs.existsSync(flagPath)) fs.unlinkSync(flagPath)
    } catch { /* flag é apenas uma dica de modo; falha não é crítica */ }
  }

  function handleAgentLine(line) {
    let o
    try { o = JSON.parse(line) } catch { return }
    if (typeof o.tempSrc === 'string') {
      if (!nativeTempActive) {
        if (typeof o.temp === 'number') {
          heavy.temp = o.temp
          heavy.tempSource = o.tempSrc
          heavy.tempSensor = o.tempSrc === 'lhm' ? 'LibreHardware WMI' : (o.tempSrc === 'acpi' ? 'Zona ACPI' : 'Contador Térmico')
          tempMisses = 0
        } else if (++tempMisses >= 3) {
          // 3 leituras seguidas sem fonte: considera indisponível nesta máquina
          heavy.temp = null
          heavy.tempSource = 'none'
          heavy.tempSensor = null
        }
      }
    }
    if (typeof o.netAdapter === 'string' && o.netAdapter) heavy.netAdapter = o.netAdapter
    if (!o.full) {
      prevRaw = null // modo econômico: a próxima amostra completa reinicia o delta
      return
    }
    if (typeof o.ts === 'number') {
      if (prevRaw && o.ts > prevRaw.ts) {
        const dt = (o.ts - prevRaw.ts) / 1000
        const rate = (cur, prev) => (typeof cur === 'number' && typeof prev === 'number' && cur >= prev ? (cur - prev) / dt : null)
        const disk = rate(o.diskBytes, prevRaw.diskBytes)
        const rx = rate(o.rx, prevRaw.rx)
        const tx = rate(o.tx, prevRaw.tx)
        if (disk !== null) heavy.diskIO = +(disk / 1024 ** 2).toFixed(1)
        if (rx !== null) heavy.netRx = +((rx * 8) / 1e6).toFixed(3)
        if (tx !== null) heavy.netTx = +((tx * 8) / 1e6).toFixed(3)
      }
      prevRaw = { ts: o.ts, diskBytes: o.diskBytes, rx: o.rx, tx: o.tx }
    }
    if (typeof o.cacheBytes === 'number') heavy.ramCacheGB = +(o.cacheBytes / 1024 ** 3).toFixed(1)
    if (typeof o.procCount === 'number') heavy.processesCount = o.procCount
    if (Array.isArray(o.top)) {
      heavy.topProcesses = o.top.map((p) => ({
        name: p.name.toLowerCase().endsWith('.exe') ? p.name : `${p.name}.exe`,
        pid: p.pid,
        metric: `${p.mb} MB`
      }))
    }
  }

  function startAgent() {
    if (stopped || agent || process.platform !== 'win32') return
    writeFlag()
    const encoded = Buffer.from(AGENT_SCRIPT, 'utf16le').toString('base64')
    agent = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      windowsHide: true,
      env: { ...process.env, TT_DASH_FLAG: flagPath },
      stdio: ['ignore', 'pipe', 'ignore']
    })
    log('Telemetry agent started')
    agent.stdout.setEncoding('utf8')
    agent.stdout.on('data', (chunk) => {
      agentBuffer += chunk
      let idx
      while ((idx = agentBuffer.indexOf('\n')) >= 0) {
        const line = agentBuffer.slice(0, idx).trim()
        agentBuffer = agentBuffer.slice(idx + 1)
        if (line) handleAgentLine(line)
      }
    })
    agent.on('exit', (code) => {
      agent = null
      agentBuffer = ''
      prevRaw = null
      if (stopped) return
      log(`Telemetry agent exited (code ${code})`)
      if (agentRestarts < AGENT_MAX_RESTARTS) {
        agentRestarts++
        if (agentRestartTimer) clearTimeout(agentRestartTimer)
        agentRestartTimer = setTimeout(() => {
          agentRestartTimer = null
          startAgent()
        }, 3000 * agentRestarts)
      }
    })
    agent.on('error', (err) => log(`Telemetry agent error: ${err.message}`))
  }

  return {
    // Chamado quando o index.html terminou de carregar: envia já o 1º snapshot
    // (CPU com delta desde a abertura do app) e agenda o agente pesado.
    onRendererReady() {
      if (stopped) return
      fetchVolumeLabels()
      refreshDisk(true)
      sampleAndSend()
      if (!fastTimer) fastTimer = setInterval(sampleAndSend, FAST_INTERVAL_MS)
      if (!agent && !agentStartTimer) {
        agentStartTimer = setTimeout(() => {
          agentStartTimer = null
          startAgent()
          startSensorsHelper()
        }, AGENT_START_DELAY_MS)
      }
    },

    setDashboardActive(active) {
      dashboardActive = !!active
      writeFlag()
    },

    installThermalDriver() {
      return installPawnIo()
    },

    stop() {
      stopped = true
      if (fastTimer) clearInterval(fastTimer)
      if (agentStartTimer) clearTimeout(agentStartTimer)
      if (sensorsRestartTimer) clearTimeout(sensorsRestartTimer)
      if (agentRestartTimer) clearTimeout(agentRestartTimer)
      fastTimer = null
      agentStartTimer = null
      sensorsRestartTimer = null
      agentRestartTimer = null
      if (volumeLabelsPs) {
        try { volumeLabelsPs.kill() } catch (_) {}
        volumeLabelsPs = null
      }
      if (sensorsProcess) {
        try { sensorsProcess.kill() } catch (_) {}
        sensorsProcess = null
      }
      if (agent) {
        try { agent.kill() } catch { /* já encerrado */ }
        agent = null
      }
      try { if (fs.existsSync(flagPath)) fs.unlinkSync(flagPath) } catch { /* ignore */ }
    }
  }
}

module.exports = { createTelemetry }
