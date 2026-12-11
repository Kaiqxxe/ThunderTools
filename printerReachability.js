'use strict';

const net = require('net');
const dns = require('dns');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const IPV4_REGEX = /(?<!\d)((?:25[0-5]|2[0-4]\d|1?\d\d?)(?:\.(?:25[0-5]|2[0-4]\d|1?\d\d?)){3})(?!\d)/;

const STOP_TOKENS = new Set([
  'printer', 'impressora', 'series', 'driver', 'class', 'copy', 'copia',
  'network', 'rede', 'usb', 'wsd', 'mfp', 'all', 'one', 'pro', 'color',
  'laserjet', 'deskjet', 'officejet', 'ecotank', 'pixma', 'ink', 'tank'
]);

/**
 * Extrai o primeiro endereço IPv4 válido presente em uma string.
 * @param {string} value
 * @returns {string}
 */
function extractIpv4(value) {
  const match = String(value || '').match(IPV4_REGEX);
  return match ? match[1] : '';
}

/**
 * Extrai host UNC de compartilhamento de rede Windows (`\\servidor\impressora`).
 * @param {string} portName
 * @returns {string}
 */
function extractUncHost(portName) {
  const m = String(portName || '').trim().match(/^\\\\([^\\]+)/);
  return m ? m[1].trim() : '';
}

/**
 * Classifica o tipo de porta da impressora no Windows.
 * @param {string} [portName]
 * @param {string} [hostAddress]
 * @param {string} [driverName]
 * @returns {'virtual' | 'lpt' | 'usb' | 'shared' | 'wsd' | 'tcpip' | 'other' | 'unknown'}
 */
function classifyPrinterPort(portName = '', hostAddress = '', driverName = '') {
  const port = String(portName || '').trim();
  const host = String(hostAddress || '').trim();
  const driver = String(driverName || '').trim();

  if (/^(LPT|COM)\d+:?.*$/i.test(port)) {
    return 'lpt';
  }
  if (
    /^(PORTPROMPT:|FILE:|SHRFAX:|XPSPORT:|NUL:?|TS\d+|AD_Port|Microsoft|PDF\d*:)/i.test(port) ||
    /(Microsoft Print to PDF|Microsoft XPS Document Writer|OneNote|Send To OneNote|Fax|AnyDesk Printer|PDFCreator|CutePDF|Foxit|Adobe PDF|PDF24|Nitro PDF|Bullzip|doPDF)/i.test(driver)
  ) {
    return 'virtual';
  }
  if (/^(USB\d+|DOT4_\d+)/i.test(port)) return 'usb';
  if (/^\\\\/.test(port)) return 'shared';
  if (/^(WSD-|https?:\/\/|IPP-|CNBJNP|MFNP|BJNP)/i.test(port)) return 'wsd';
  if (host || extractIpv4(port) || /^IP_/i.test(port) || /TCPIP/i.test(port)) return 'tcpip';
  return port ? 'other' : 'unknown';
}

/**
 * Executa sonda TCP única com timeout curto e destruição limpa do socket.
 * @param {string} host
 * @param {number} [port=9100]
 * @param {number} [timeoutMs=800]
 * @returns {Promise<{ reachable: boolean; port: number; latencyMs: number | null; error?: string }>}
 */
function probeTcpPort(host, port = 9100, timeoutMs = 800) {
  return new Promise((resolve) => {
    const cleanHost = String(host || '').trim();
    const cleanPort = Number(port) || 9100;
    if (!cleanHost || cleanPort <= 0 || cleanPort > 65535) {
      resolve({ reachable: false, port: cleanPort, latencyMs: null, error: 'Host/porta inválida' });
      return;
    }
    const startedAt = Date.now();
    const socket = new net.Socket();
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch (_) {}
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      done({ reachable: true, port: cleanPort, latencyMs: Math.max(1, Date.now() - startedAt) });
    });
    socket.once('timeout', () => {
      done({ reachable: false, port: cleanPort, latencyMs: null, error: 'timeout' });
    });
    socket.once('error', (err) => {
      done({ reachable: false, port: cleanPort, latencyMs: null, error: err && err.code ? String(err.code) : 'error' });
    });
    try {
      socket.connect(cleanPort, cleanHost);
    } catch (err) {
      done({ reachable: false, port: cleanPort, latencyMs: null, error: err && err.message ? err.message : 'connect-fail' });
    }
  });
}

/**
 * Testa múltiplas portas TCP de um mesmo host em paralelo e resolve imediatamente
 * assim que a primeira responder (sem aguardar timeout sequencial das demais).
 * @param {string} host
 * @param {number[]} ports
 * @param {number} [timeoutMs=750]
 */
function probeHostAnyPort(host, ports = [9100, 515, 631, 80], timeoutMs = 750) {
  const uniquePorts = [...new Set((Array.isArray(ports) ? ports : []).map(Number).filter(p => Number.isInteger(p) && p > 0 && p <= 65535))];
  if (!host || uniquePorts.length === 0) {
    return Promise.resolve({ reachable: false, portHit: null, latencyMs: null, portsChecked: [] });
  }
  return new Promise((resolve) => {
    let resolved = false;
    let remaining = uniquePorts.length;
    const checked = [];
    for (const p of uniquePorts) {
      probeTcpPort(host, p, timeoutMs).then((res) => {
        checked.push(res);
        if (!resolved && res.reachable) {
          resolved = true;
          resolve({
            reachable: true,
            portHit: res.port,
            latencyMs: res.latencyMs,
            portsChecked: checked
          });
          return;
        }
        remaining -= 1;
        if (!resolved && remaining <= 0) {
          resolve({
            reachable: false,
            portHit: null,
            latencyMs: null,
            portsChecked: checked
          });
        }
      }).catch(() => {
        remaining -= 1;
        if (!resolved && remaining <= 0) {
          resolve({ reachable: false, portHit: null, latencyMs: null, portsChecked: checked });
        }
      });
    }
  });
}

/**
 * Resolve hostname para IPv4 com timeout curto.
 * @param {string} host
 * @param {number} [timeoutMs=600]
 * @returns {Promise<string>}
 */
async function resolveIpv4Host(host, timeoutMs = 600) {
  const clean = String(host || '').trim();
  if (!clean) return '';
  const direct = extractIpv4(clean);
  if (direct) return direct;
  try {
    const res = await Promise.race([
      dns.promises.lookup(clean, { family: 4 }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('dns-timeout')), timeoutMs))
    ]);
    return res && res.address ? String(res.address) : '';
  } catch (_) {
    return '';
  }
}

/**
 * Dispara Ping ICMP assíncrono em lote via binário nativo PING.EXE (sem overhead de iniciar outro PowerShell).
 * Exige `TTL=` explícito na saída para evitar falsos positivos de ICMP "Destino inacessível" (exitCode 0 no Windows).
 * @param {string[]} hosts
 * @param {Function} [_runPowerShell]
 * @param {number} [timeoutMs=750]
 * @returns {Promise<Map<string, { pingOk: boolean; pingMs: number | null }>>}
 */
async function pingHostsBatch(hosts, _runPowerShell = null, timeoutMs = 750) {
  const resultMap = new Map();
  const unique = [...new Set((Array.isArray(hosts) ? hosts : []).map(h => String(h || '').trim()).filter(h => extractIpv4(h)))];
  if (!unique.length) return resultMap;

  const pingExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'PING.EXE');
  const waitMs = Math.max(300, Math.min(2000, Number(timeoutMs) || 750));

  await Promise.all(unique.map((ip) => new Promise((resolve) => {
    execFile(
      pingExe,
      ['-n', '1', '-w', String(waitMs), ip],
      { windowsHide: true, timeout: waitMs + 1000 },
      (err, stdout) => {
        const text = String(stdout || '');
        const ttlMatch = /\bTTL=\d+/i.test(text);
        const ok = !err && ttlMatch;
        let ms = null;
        if (ok) {
          const rttMatch = text.match(/(?:time|tempo)[=<]\s*(\d+)\s*ms/i);
          if (rttMatch) ms = Number(rttMatch[1]);
        }
        resultMap.set(ip, { pingOk: ok, pingMs: ms });
        resolve();
      }
    );
  })));

  return resultMap;
}

/**
 * Normaliza tokens significativos de modelo/nome de impressora para comparação segura USB/PnP.
 * @param {string} text
 * @returns {string[]}
 */
function extractModelTokens(text) {
  const clean = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!clean) return [];
  return [...new Set(clean.split(/\s+/).filter(t => t.length >= 3 && !STOP_TOKENS.has(t)))];
}

/**
 * Verifica se uma entrada USBPRINT/DOT4 PnP está fisicamente conectada e ativa.
 * @param {any} item
 * @returns {boolean}
 */
function isPnpItemAlive(item) {
  if (!item || typeof item !== 'object') return false;
  if (typeof item.present === 'boolean' && !item.present) return false;
  if (typeof item.Present === 'boolean' && !item.Present) return false;
  const st = String(item.status ?? item.Status ?? 'OK').trim().toUpperCase();
  const errCode = Number(item.err ?? item.ConfigManagerErrorCode ?? 0);
  return st === 'OK' && errCode === 0;
}

/**
 * Associa impressora de porta USB00x/DOT4_x aos dispositivos Plug & Play USBPRINT/DOT4.
 * @param {string} printerName
 * @param {string} portName
 * @param {any[] | null} usbPnpList
 * @param {string} [driverName='']
 * @returns {{ known: boolean; usbPresent: boolean | null; deviceName: string; instanceId: string }}
 */
function matchUsbPnpDevice(printerName, portName, usbPnpList, driverName = '') {
  if (!Array.isArray(usbPnpList)) {
    return { known: false, usbPresent: null, deviceName: '', instanceId: '' };
  }

  const portMatch = String(portName || '').trim().match(/^(USB\d+|DOT4_\d+)/i);
  const portToken = portMatch ? portMatch[1].toUpperCase() : '';
  const printerTokens = extractModelTokens(`${printerName || ''} ${driverName || ''}`);

  const scoreItem = (item) => {
    const id = String(item.id ?? item.PNPDeviceID ?? item.InstanceId ?? '').trim();
    const idUpper = id.toUpperCase();
    const fname = String(item.name ?? item.FriendlyName ?? item.Name ?? '').trim();
    const itemTokens = extractModelTokens(`${fname} ${id}`);
    const overlap = printerTokens.filter(t => itemTokens.includes(t));
    const portMatched = Boolean(portToken && (idUpper.endsWith(`&${portToken}`) || idUpper.includes(`&${portToken}\\`) || idUpper.includes(`\\${portToken}`)));
    return { item, id, fname, overlapCount: overlap.length, portMatched, alive: isPnpItemAlive(item) };
  };

  const scored = usbPnpList.map(scoreItem);

  // 1) Correspondência direta na mesma porta (&USB003) + sem conflito claro de nome
  const portCandidates = scored.filter(s => s.portMatched);
  if (portCandidates.length > 0) {
    // Se houver múltiplos registros históricos ou outra impressora reutilizando a porta, prioriza quem combina nome
    const withNameOverlap = portCandidates.filter(s => s.overlapCount > 0);
    const pool = withNameOverlap.length > 0
      ? withNameOverlap
      : portCandidates.filter(s => !s.fname || printerTokens.length === 0);

    if (pool.length > 0) {
      const aliveMatch = pool.find(s => s.alive) || pool[0];
      return {
        known: true,
        usbPresent: Boolean(pool.some(s => s.alive)),
        deviceName: aliveMatch.fname,
        instanceId: aliveMatch.id
      };
    }
    // Porta ocupada apenas por OUTRO modelo de impressora distinta -> esta impressora está desconectada
    return { known: true, usbPresent: false, deviceName: '', instanceId: '' };
  }

  // 2) Fallback: match forte por tokens de modelo mesmo se o sufixo da porta não coincidir exatamente
  const strongNameMatches = scored.filter(s => s.overlapCount >= 2 || (printerTokens.length === 1 && s.overlapCount === 1));
  if (strongNameMatches.length > 0) {
    const aliveMatch = strongNameMatches.find(s => s.alive) || strongNameMatches[0];
    return {
      known: true,
      usbPresent: Boolean(strongNameMatches.some(s => s.alive)),
      deviceName: aliveMatch.fname,
      instanceId: aliveMatch.id
    };
  }

  // Lista USBPRINT consultada com sucesso no Windows e nenhum dispositivo Plug&Play desta impressora ativo
  return { known: true, usbPresent: false, deviceName: '', instanceId: '' };
}

/**
 * Resolve presença Plug&Play e IP de impressora em porta WSD usando Registro + Win32_PnPEntity.
 * @param {string} portName
 * @param {Record<string, { uuid?: string; uri?: string }>} wsdPortMap
 * @param {any[] | null} wsdPnpList
 * @param {Record<string, { friendly?: string; loc?: string }>} wsdEnumMap
 * @returns {{ uuid: string; wsdPresent: boolean | null; resolvedIp: string; candidatePort: number | null }}
 */
function matchWsdPnpDevice(portName, wsdPortMap = {}, wsdPnpList = null, wsdEnumMap = {}) {
  const keyLower = String(portName || '').trim().toLowerCase();
  const regEntry = (wsdPortMap && wsdPortMap[keyLower]) || null;
  const uuid = regEntry && regEntry.uuid ? String(regEntry.uuid).trim().toLowerCase() : '';
  const regUri = regEntry && regEntry.uri ? String(regEntry.uri).trim() : '';

  let resolvedIp = extractIpv4(regUri) || extractIpv4(portName);
  let candidatePort = null;
  const uriPortMatch = regUri.match(/:(\d{2,5})(?:\/|$)/);
  if (uriPortMatch) candidatePort = Number(uriPortMatch[1]);

  if (uuid && wsdEnumMap && wsdEnumMap[uuid]) {
    const enumInfo = wsdEnumMap[uuid];
    const loc = String(enumInfo.loc || '').trim();
    if (!resolvedIp) resolvedIp = extractIpv4(loc);
    if (!candidatePort && loc) {
      const m = loc.match(/:(\d{2,5})(?:\/|$)/);
      if (m) candidatePort = Number(m[1]);
    }
  }

  let wsdPresent = null;
  if (uuid && Array.isArray(wsdPnpList)) {
    const matched = wsdPnpList.find((item) => {
      const id = String(item.id ?? item.PNPDeviceID ?? item.InstanceId ?? '').toLowerCase();
      return id.includes(uuid) && !id.includes('/http') && !id.includes('/uri:');
    }) || wsdPnpList.find((item) => {
      const id = String(item.id ?? item.PNPDeviceID ?? item.InstanceId ?? '').toLowerCase();
      return id.includes(uuid);
    });
    wsdPresent = matched ? isPnpItemAlive(matched) : false;
  }

  return { uuid, wsdPresent, resolvedIp, candidatePort };
}

/**
 * Reconcilia avaliação base do WMI/Registro com a disponibilidade física real (TCP/Ping/WSD/USB).
 * Função pura e determinística, compartilhada entre listagem, hardware inspection e agente.
 */
function reconcileRealHardwareAvailability({
  baseEval,
  portName = '',
  portType = 'unknown',
  targetIp = '',
  hasNetworkTarget = false,
  tcpReachable = null,
  pingOk = null,
  wsdPresent = null,
  usbPresent = null
}) {
  if (!baseEval || !baseEval.online) {
    return baseEval ? { ...baseEval, portType } : baseEval;
  }

  if (portType === 'virtual' || portType === 'lpt') {
    return { ...baseEval, portType, realChecked: true };
  }

  if (portType === 'tcpip') {
    if (hasNetworkTarget && tcpReachable === false && pingOk === false) {
      const addrShow = targetIp || portName || 'TCP/IP';
      return {
        ...baseEval,
        online: false,
        workOffline: true,
        statusLabel: 'Offline (Rede)',
        portType,
        reachabilityOffline: true,
        realChecked: true,
        reason: `Impressora de rede (${addrShow}) não respondeu a TCP nem Ping ICMP. Verifique energia, cabo/Wi-Fi ou possível troca de IP DHCP.`
      };
    }
    return { ...baseEval, portType, realChecked: true };
  }

  if (portType === 'wsd') {
    const netDead = hasNetworkTarget && tcpReachable === false && pingOk === false;
    if (wsdPresent === false || netDead) {
      const addrShow = targetIp || portName || 'WSD';
      return {
        ...baseEval,
        online: false,
        workOffline: true,
        statusLabel: 'Offline (WSD)',
        portType,
        reachabilityOffline: true,
        realChecked: true,
        reason: wsdPresent === false
          ? `Dispositivo WSD (${portName}) ausente ou desligado na rede local.`
          : `Impressora WSD (${addrShow}) não respondeu na rede local.`
      };
    }
    return { ...baseEval, portType, realChecked: true };
  }

  if (portType === 'usb') {
    if (usbPresent === false) {
      return {
        ...baseEval,
        online: false,
        workOffline: true,
        statusLabel: 'Offline (USB)',
        portType,
        reachabilityOffline: true,
        realChecked: true,
        reason: `Impressora USB (${portName}) desconectada ou desligada (dispositivo Plug & Play ausente no Windows).`
      };
    }
    return { ...baseEval, portType, realChecked: true };
  }

  if (portType === 'shared') {
    if (hasNetworkTarget && tcpReachable === false && pingOk === false) {
      const hostShow = targetIp || portName || 'Servidor';
      return {
        ...baseEval,
        online: false,
        workOffline: true,
        statusLabel: 'Offline (Srv)',
        portType,
        reachabilityOffline: true,
        realChecked: true,
        reason: `Servidor de compartilhamento (${hostShow}) inacessível na rede local.`
      };
    }
    return { ...baseEval, portType, realChecked: true };
  }

  return { ...baseEval, portType, realChecked: true };
}

/**
 * Snippet PowerShell reutilizável que coleta metadados de portas TCP/IP, WSD, Enum DAFWSD e USBPRINT/DAFWSD ativos.
 * Popula `$tcpMap`, `$wsdMap`, `$wsdEnumMap`, `$pnpDevices` sem depender do lento Get-PnpDeviceProperty (~4s -> ~70ms).
 */
const PS_HARDWARE_TOPOLOGY_SNIPPET = `
$tcpMap = @{}
try {
  $cimTcp = @(Get-CimInstance -ClassName Win32_TCPIPPrinterPort -ErrorAction SilentlyContinue)
  foreach ($tp in $cimTcp) {
    if ($tp -and $tp.Name) {
      $tcpMap[$tp.Name.ToLowerInvariant()] = [PSCustomObject]@{
        host = [string]$tp.HostAddress
        port = [int]$tp.PortNumber
      }
    }
  }
} catch {}
try {
  $regTcpRoot = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Print\\Monitors\\Standard TCP/IP Port\\Ports')
  if ($regTcpRoot) {
    foreach ($sub in $regTcpRoot.GetSubKeyNames()) {
      $kl = $sub.ToLowerInvariant()
      if (-not $tcpMap.ContainsKey($kl)) {
        $sk = $regTcpRoot.OpenSubKey($sub)
        if ($sk) {
          $h = [string]$sk.GetValue('HostName', '')
          if (-not $h) { $h = [string]$sk.GetValue('IPAddress', '') }
          $pn = [int]$sk.GetValue('PortNumber', 9100)
          if ($h) { $tcpMap[$kl] = [PSCustomObject]@{ host = $h; port = $pn } }
          $sk.Close()
        }
      }
    }
    $regTcpRoot.Close()
  }
} catch {}

$wsdMap = @{}
try {
  $regWsdRoot = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Print\\Monitors\\WSD Port\\Ports')
  if ($regWsdRoot) {
    foreach ($sub in $regWsdRoot.GetSubKeyNames()) {
      $sk = $regWsdRoot.OpenSubKey($sub)
      if ($sk) {
        $uuid = [string]$sk.GetValue('Printer UUID', '')
        $uri = [string]$sk.GetValue('Device URI', '')
        if (-not $uri) { $uri = [string]$sk.GetValue('Printer URI', '') }
        $wsdMap[$sub.ToLowerInvariant()] = [PSCustomObject]@{ uuid = $uuid; uri = $uri }
        $sk.Close()
      }
    }
    $regWsdRoot.Close()
  }
} catch {}

$wsdEnumMap = @{}
try {
  $dafRoot = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Enum\\SWD\\DAFWSDPROVIDER')
  if ($dafRoot) {
    foreach ($sub in $dafRoot.GetSubKeyNames()) {
      if ($sub -match '(?i)urn:uuid:([0-9a-f-]+)$') {
        $u = $Matches[1].ToLowerInvariant()
        $sk = $dafRoot.OpenSubKey($sub)
        if ($sk) {
          $wsdEnumMap[$u] = [PSCustomObject]@{
            friendly = [string]$sk.GetValue('FriendlyName', '')
            loc = [string]$sk.GetValue('LocationInformation', '')
          }
          $sk.Close()
        }
      }
    }
    $dafRoot.Close()
  }
} catch {}

$pnpPrinters = $null
try {
  $pnpQuery = @(Get-CimInstance -ClassName Win32_PnPEntity -Filter "PNPDeviceID LIKE 'USBPRINT%' OR PNPDeviceID LIKE 'DOT4%' OR PNPDeviceID LIKE 'SWD\\\\DAFWSDPROVIDER\\\\URN:UUID:%'" -Property PNPDeviceID,Name,Status,ConfigManagerErrorCode -ErrorAction Stop)
  $pnpPrinters = @()
  foreach ($d in $pnpQuery) {
    if ($d -and $d.PNPDeviceID) {
      $pidStr = [string]$d.PNPDeviceID
      if ($pidStr -notmatch '/http|/uri:') {
        $pnpPrinters += [PSCustomObject]@{
          id = $pidStr
          name = [string]$d.Name
          status = [string]$d.Status
          err = [int]$d.ConfigManagerErrorCode
        }
      }
    }
  }
} catch {
  $pnpPrinters = $null
}
`;

/**
 * Resolve disponibilidade física/rede real em lote para 1 ou N impressoras já avaliadas via WMI/Registro.
 * @param {Array<{ name: string; driverName?: string; portName?: string; baseEval: any }>} items
 * @param {{ tcpMap?: Record<string, any>; wsdMap?: Record<string, any>; wsdEnumMap?: Record<string, any>; pnpPrinters?: any[] | null }} topology
 * @param {(script: string, timeoutMs?: number) => Promise<{ success: boolean; output: string }>} runPowerShell
 * @returns {Promise<Array<any>>}
 */
function asPnpArray(value) {
  if (Array.isArray(value)) return value.filter(v => v && typeof v === 'object');
  if (value && typeof value === 'object' && (value.id || value.PNPDeviceID || value.InstanceId)) return [value];
  return null;
}

async function evaluateRealAvailabilityBatch(items, topology = {}, runPowerShell = null) {
  const safeItems = Array.isArray(items) ? items : [];
  const tcpMap = topology.tcpMap || {};
  const wsdMap = topology.wsdMap || {};
  const wsdEnumMap = topology.wsdEnumMap || {};
  const pnpList = asPnpArray(topology.pnpPrinters);
  const usbPnpList = pnpList
    ? pnpList.filter(d => /^(USBPRINT|DOT4)/i.test(String(d.id || d.PNPDeviceID || d.InstanceId || '')))
    : null;
  const wsdPnpList = pnpList
    ? pnpList.filter(d => /^SWD\\DAFWSDPROVIDER/i.test(String(d.id || d.PNPDeviceID || d.InstanceId || '')))
    : null;

  const localHostName = (os.hostname() || '').toLowerCase();

  // 1) Pré-resolve alvos de rede e hardware Plug&Play por impressora
  const prepared = await Promise.all(safeItems.map(async (item) => {
    const portName = String(item.portName || '').trim();
    const driverName = String(item.driverName || '').trim();
    const baseEval = item.baseEval;
    const tcpEntry = portName ? (tcpMap[portName.toLowerCase()] || null) : null;
    const hostAddress = tcpEntry && tcpEntry.host ? String(tcpEntry.host).trim() : '';
    const portType = classifyPrinterPort(portName, hostAddress, driverName);

    let wsdInfo = null;
    let usbInfo = null;
    let rawTargetHost = '';
    let candidatePorts = [9100, 515, 631, 80];

    if (portType === 'tcpip') {
      rawTargetHost = hostAddress || extractIpv4(portName);
      const pn = tcpEntry && Number(tcpEntry.port) > 0 ? Number(tcpEntry.port) : 9100;
      candidatePorts = [pn, 9100, 515, 631, 80];
    } else if (portType === 'wsd') {
      wsdInfo = matchWsdPnpDevice(portName, wsdMap, wsdPnpList, wsdEnumMap);
      rawTargetHost = wsdInfo.resolvedIp || extractIpv4(portName);
      const pCand = wsdInfo.candidatePort ? [wsdInfo.candidatePort] : [];
      candidatePorts = [...pCand, 3910, 3911, 9100, 631, 80];
    } else if (portType === 'usb') {
      usbInfo = matchUsbPnpDevice(item.name, portName, usbPnpList, driverName);
    } else if (portType === 'shared') {
      const uncHost = extractUncHost(portName);
      if (uncHost && uncHost !== '.' && uncHost.toLowerCase() !== 'localhost' && uncHost.toLowerCase() !== localHostName) {
        rawTargetHost = uncHost;
        candidatePorts = [445];
      }
    }

    let resolvedIp = '';
    if (rawTargetHost && baseEval && baseEval.online) {
      resolvedIp = await resolveIpv4Host(rawTargetHost, 550);
    }

    return {
      item,
      portName,
      driverName,
      baseEval,
      portType,
      rawTargetHost,
      resolvedIp,
      targetIp: resolvedIp || rawTargetHost,
      hasNetworkTarget: Boolean(rawTargetHost),
      candidatePorts,
      wsdInfo,
      usbInfo,
      tcpReachable: null,
      pingOk: null
    };
  }));

  // 2) Sondas TCP concorrentes apenas para impressoras online no WMI com alvo IP resolvido
  const tcpTasks = prepared.map(async (p) => {
    if (!p.baseEval || !p.baseEval.online || !p.resolvedIp) return;
    if (p.portType === 'wsd' && p.wsdInfo && p.wsdInfo.wsdPresent === false) return;
    const probe = await probeHostAnyPort(p.resolvedIp, p.candidatePorts, 750);
    p.tcpReachable = probe.reachable;
  });
  await Promise.all(tcpTasks);

  // 3) Para alvos TCP/IP ou WSD ou Shared cujo TCP falhou (ou DNS falhou -> offline), faz 1 único Ping ICMP em lote
  const ipsForPing = [];
  for (const p of prepared) {
    if (!p.baseEval || !p.baseEval.online) continue;
    if (!p.hasNetworkTarget) continue;
    if (p.portType === 'wsd' && p.wsdInfo && p.wsdInfo.wsdPresent === false) continue;
    if (!p.resolvedIp) {
      // Hostname DNS não resolvido -> marca unreachable direto
      p.tcpReachable = false;
      p.pingOk = false;
      continue;
    }
    if (p.tcpReachable === false) {
      ipsForPing.push(p.resolvedIp);
    }
  }

  let pingMap = new Map();
  if (ipsForPing.length > 0) {
    pingMap = await pingHostsBatch(ipsForPing, runPowerShell, 750);
  }

  // 4) Reconciliação final por impressora
  return prepared.map((p) => {
    let pingOk = p.pingOk;
    if (p.tcpReachable === true) {
      pingOk = true;
    } else if (p.resolvedIp && pingMap.has(p.resolvedIp)) {
      pingOk = Boolean(pingMap.get(p.resolvedIp).pingOk);
    } else if (p.hasNetworkTarget && p.tcpReachable === false && pingOk === null) {
      pingOk = false;
    }

    const reconciled = reconcileRealHardwareAvailability({
      baseEval: p.baseEval,
      portName: p.portName,
      portType: p.portType,
      targetIp: p.targetIp,
      hasNetworkTarget: p.hasNetworkTarget,
      tcpReachable: p.tcpReachable,
      pingOk,
      wsdPresent: p.wsdInfo ? p.wsdInfo.wsdPresent : null,
      usbPresent: p.usbInfo ? p.usbInfo.usbPresent : null
    });

    return {
      ...reconciled,
      portType: p.portType,
      resolvedIp: p.resolvedIp || ''
    };
  });
}

module.exports = {
  IPV4_REGEX,
  extractIpv4,
  extractUncHost,
  classifyPrinterPort,
  probeTcpPort,
  probeHostAnyPort,
  resolveIpv4Host,
  pingHostsBatch,
  matchUsbPnpDevice,
  matchWsdPnpDevice,
  reconcileRealHardwareAvailability,
  PS_HARDWARE_TOPOLOGY_SNIPPET,
  evaluateRealAvailabilityBatch
};
