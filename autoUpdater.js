/**
 * ThunderTools — Motor Seguro de Auto-Atualização por Patch (app.asar.gz ~1 MB)
 *
 * Recursos de blindagem:
 *  - Verificação semântica de versão (SemVer) sem erro lexicográfico
 *  - Whitelist estrita de hosts HTTPS (antes e depois de redirecionamentos)
 *  - Uso de electron.net.fetch (compatível com proxy corporativo e certificados Windows)
 *  - Dupla validação criptográfica SHA-256 (arquivo .asar.gz baixado + app.asar extraído)
 *  - Proteção contra zip-bomb (teto 30 MB comprimido / 50 MB extraído)
 *  - Validação estrutural do índice ASAR e leitura real do package.json interno
 *  - Troca atômica fora do processo com backup (.bak), retries contra lock de antivírus
 *    e rollback automático caso a nova versão falhe ao iniciar
 *  - Detecção automática de modo Instalado vs Portátil vs Desenvolvimento
 */

const crypto = require('crypto');
const fs = require('fs');
const rawFs = (() => {
  try {
    return require('original-fs');
  } catch (_) {
    return fs;
  }
})();
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const DEFAULT_MANIFEST_URL = 'https://thundertools.app.br/api/update.php';
const DEFAULT_SETUP_URL = 'https://thundertools.app.br/download.php?type=setup';
const DEFAULT_PORTABLE_URL = 'https://thundertools.app.br/download.php?type=portable';

const ALLOWED_UPDATE_HOSTS = new Set([
  'thundertools.app.br',
  'www.thundertools.app.br',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
]);

const MAX_COMPRESSED_BYTES = 30 * 1024 * 1024; // 30 MB
const MAX_EXTRACTED_BYTES = 50 * 1024 * 1024;  // 50 MB

let activeDownloadController = null;
let isDownloadingPatch = false;
let isApplyingPatch = false;
let downloadWasCancelledByUser = false;
let lastManifestCheck = null;

function getElectronModules() {
  try {
    return require('electron');
  } catch (_) {
    return null;
  }
}

function getHttpFetch() {
  try {
    const electron = getElectronModules();
    if (electron && electron.net && typeof electron.net.fetch === 'function') {
      if (!electron.app || typeof electron.app.isReady !== 'function' || electron.app.isReady()) {
        return electron.net.fetch.bind(electron.net);
      }
    }
  } catch (_) {}
  return globalThis.fetch;
}

function parseSemver(v) {
  const clean = String(v || '').trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map(n => {
    const parsed = parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

/**
 * Retorna > 0 se a > b, < 0 se a < b, 0 se iguais
 */
function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

function isAllowedUpdateUrl(urlStr) {
  try {
    const u = new URL(String(urlStr || '').trim());
    if (u.protocol !== 'https:') return false;
    return ALLOWED_UPDATE_HOSTS.has(u.hostname.toLowerCase());
  } catch (_) {
    return false;
  }
}

function formatBytesPt(bytes) {
  const b = Number(bytes || 0);
  if (!Number.isFinite(b) || b <= 0) return '—';
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function getCurrentAppVersion() {
  try {
    const electron = getElectronModules();
    if (electron && electron.app && typeof electron.app.getVersion === 'function') {
      return electron.app.getVersion();
    }
  } catch (_) {}
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    return pkg.version || '0.0.0';
  } catch (_) {
    return '0.0.0';
  }
}

function getInstallContext() {
  const electron = getElectronModules();
  const isPackaged = Boolean(electron && electron.app && electron.app.isPackaged);
  const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
  const electronMajor = parseInt(String(process.versions.electron || '0').split('.')[0], 10) || 0;

  let installMode = 'dev';
  if (isPackaged && isPortable) installMode = 'portable';
  else if (isPackaged) installMode = 'installed';

  const resourcesPath = process.resourcesPath || '';
  const targetAsarPath = resourcesPath ? path.join(resourcesPath, 'app.asar') : '';
  const hasTargetAsar = Boolean(targetAsarPath && rawFs.existsSync(targetAsarPath));

  let canWriteResources = false;
  if (installMode === 'installed' && hasTargetAsar) {
    const probeFile = path.join(resourcesPath, `.tt-update-probe-${process.pid}-${Date.now()}`);
    try {
      rawFs.writeFileSync(probeFile, 'ok');
      rawFs.unlinkSync(probeFile);
      canWriteResources = true;
    } catch (_) {
      canWriteResources = false;
    }
  }

  return {
    installMode,
    isPackaged,
    isPortable,
    electronMajor,
    resourcesPath,
    targetAsarPath,
    hasTargetAsar,
    canWriteResources
  };
}

/**
 * Valida estruturalmente um arquivo ASAR (formato Chromium Pickle) e confere o package.json interno.
 */
function validateAsarFile(asarPath, expectedVersion = '') {
  if (!asarPath || !rawFs.existsSync(asarPath)) {
    return { valid: false, reason: 'Arquivo app.asar extraído não encontrado.' };
  }

  const stat = rawFs.statSync(asarPath);
  if (stat.size < 64 || stat.size > MAX_EXTRACTED_BYTES) {
    return { valid: false, reason: `Tamanho do app.asar fora dos limites seguros (${stat.size} bytes).` };
  }

  const fd = rawFs.openSync(asarPath, 'r');
  try {
    const prefix = Buffer.alloc(16);
    if (rawFs.readSync(fd, prefix, 0, 16, 0) !== 16) {
      return { valid: false, reason: 'Cabeçalho ASAR incompleto.' };
    }

    const outerSize = prefix.readUInt32LE(0);
    const headerSize = prefix.readUInt32LE(4);
    const jsonByteLen = prefix.readUInt32LE(12);

    if (outerSize !== 4 || headerSize < 12 || jsonByteLen < 2 || (16 + jsonByteLen) > stat.size || headerSize > 10 * 1024 * 1024) {
      return { valid: false, reason: 'Assinatura/pickle do cabeçalho ASAR inválida.' };
    }

    const headerBuf = Buffer.alloc(jsonByteLen);
    if (rawFs.readSync(fd, headerBuf, 0, jsonByteLen, 16) !== jsonByteLen) {
      return { valid: false, reason: 'Falha ao ler índice JSON do ASAR.' };
    }

    const headerObj = JSON.parse(headerBuf.toString('utf8'));
    const files = headerObj && headerObj.files;
    if (!files || typeof files !== 'object') {
      return { valid: false, reason: 'Índice interno do ASAR sem mapa de arquivos.' };
    }

    const requiredEntries = ['main.js', 'preload.js', 'index.html', 'package.json'];
    for (const reqFile of requiredEntries) {
      if (!files[reqFile] || typeof files[reqFile].size !== 'number') {
        return { valid: false, reason: `Arquivo essencial ausente no pacote: ${reqFile}` };
      }
    }

    const pkgEntry = files['package.json'];
    const dataOffset = 8 + headerSize;
    const pkgOffset = dataOffset + Number(pkgEntry.offset || 0);
    const pkgSize = Number(pkgEntry.size || 0);

    if (pkgSize <= 0 || pkgSize > 1024 * 1024 || (pkgOffset + pkgSize) > stat.size) {
      return { valid: false, reason: 'Offset de package.json inválido no ASAR.' };
    }

    const pkgBuf = Buffer.alloc(pkgSize);
    if (rawFs.readSync(fd, pkgBuf, 0, pkgSize, pkgOffset) !== pkgSize) {
      return { valid: false, reason: 'Falha ao ler package.json interno do ASAR.' };
    }

    const pkgJson = JSON.parse(pkgBuf.toString('utf8'));
    if (pkgJson.name !== 'thundertools') {
      return { valid: false, reason: `Pacote não pertence ao ThunderTools (name=${pkgJson.name || 'desconhecido'}).` };
    }

    if (expectedVersion && compareSemver(pkgJson.version, expectedVersion) !== 0) {
      return { valid: false, reason: `Versão interna do ASAR (${pkgJson.version}) diverge da esperada (${expectedVersion}).` };
    }

    return {
      valid: true,
      internalVersion: pkgJson.version,
      fileCount: Object.keys(files).length
    };
  } catch (err) {
    return { valid: false, reason: `Erro ao inspecionar ASAR: ${err.message}` };
  } finally {
    rawFs.closeSync(fd);
  }
}

/**
 * Consulta o manifesto de atualização no servidor oficial.
 */
async function checkForAppUpdate(options = {}) {
  const manifestUrl = String(options.manifestUrl || DEFAULT_MANIFEST_URL).trim();
  const force = Boolean(options.force);
  const currentVersion = String(options.currentVersion || getCurrentAppVersion()).trim();

  if (!force && lastManifestCheck && (Date.now() - lastManifestCheck.checkedAt) < 120000) {
    return lastManifestCheck.result;
  }

  const httpFetch = options.fetchImpl || getHttpFetch();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const sep = manifestUrl.includes('?') ? '&' : '?';
    const res = await httpFetch(`${manifestUrl}${sep}v=${encodeURIComponent(currentVersion)}&_=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' }
    });
    clearTimeout(timer);

    if (!res.ok) {
      return { success: false, currentVersion, error: `Servidor de atualização retornou HTTP ${res.status}.` };
    }

    const data = await res.json();
    if (!data || data.ok !== true || !data.version) {
      return { success: false, currentVersion, error: 'Manifesto de atualização inválido.' };
    }

    const latestVersion = String(data.version).trim();
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
    const ctx = options.installContext || getInstallContext();

    const patch = data.patch && typeof data.patch === 'object' ? data.patch : null;
    const minElectronMajor = Number(data.minElectronMajor || patch?.minElectronMajor || 28);
    const electronCompatible = ctx.electronMajor === 0 || ctx.electronMajor >= minElectronMajor;

    const patchMetaValid = Boolean(
      patch &&
      patch.available !== false &&
      patch.url &&
      isAllowedUpdateUrl(patch.url) &&
      typeof patch.sha256Gz === 'string' && /^[a-f0-9]{64}$/i.test(patch.sha256Gz.trim()) &&
      typeof patch.sha256Asar === 'string' && /^[a-f0-9]{64}$/i.test(patch.sha256Asar.trim())
    );

    let strategy = 'none';
    if (hasUpdate) {
      if (ctx.installMode === 'portable') {
        strategy = 'portable';
      } else if (ctx.installMode === 'dev') {
        strategy = 'dev-only';
      } else if (patchMetaValid && electronCompatible && ctx.hasTargetAsar) {
        strategy = 'patch';
      } else {
        strategy = 'installer';
      }
    }

    const result = {
      success: true,
      checkedAt: Date.now(),
      currentVersion,
      latestVersion,
      hasUpdate,
      releaseDate: String(data.releaseDate || '').trim(),
      notes: Array.isArray(data.notes) ? data.notes.map(n => String(n || '').trim()).filter(Boolean).slice(0, 8) : [],
      installMode: ctx.installMode,
      strategy,
      canApplyPatch: strategy === 'patch' && ctx.canWriteResources,
      needsAdminForPatch: strategy === 'patch' && !ctx.canWriteResources,
      electronCompatible,
      minElectronMajor,
      patchAvailable: patchMetaValid,
      patchSizeBytes: Number(patch?.sizeBytes || 0),
      patchSizeLabel: formatBytesPt(patch?.sizeBytes || 0),
      fullSetupUrl: isAllowedUpdateUrl(data.fullSetupUrl) ? data.fullSetupUrl : DEFAULT_SETUP_URL,
      portableUrl: isAllowedUpdateUrl(data.portableUrl) ? data.portableUrl : DEFAULT_PORTABLE_URL,
      manifest: data
    };

    lastManifestCheck = { checkedAt: Date.now(), result };
    return result;
  } catch (err) {
    clearTimeout(timer);
    const isAbort = err && err.name === 'AbortError';
    return {
      success: false,
      currentVersion,
      error: isAbort ? 'Tempo limite esgotado ao verificar atualizações.' : (err?.message || 'Falha de rede ao consultar atualizações.')
    };
  }
}

function getStagingBaseDir() {
  try {
    const electron = getElectronModules();
    if (electron && electron.app && typeof electron.app.getPath === 'function') {
      return path.join(electron.app.getPath('userData'), 'update-staging');
    }
  } catch (_) {}
  return os.tmpdir();
}

/**
 * Baixa, verifica dupla integridade SHA-256, descompacta e valida estruturalmente o app.asar.
 */
async function downloadAndStagePatch(manifest, onProgress = null, options = {}) {
  if (isDownloadingPatch || isApplyingPatch) {
    return { success: false, error: 'Já existe uma atualização em andamento.' };
  }

  const patch = manifest?.patch;
  const targetVersion = String(manifest?.version || '').trim();
  const patchUrl = String(patch?.url || '').trim();
  const expectedShaGz = String(patch?.sha256Gz || '').trim().toLowerCase();
  const expectedShaAsar = String(patch?.sha256Asar || '').trim().toLowerCase();

  if (!targetVersion || !patchUrl || !isAllowedUpdateUrl(patchUrl)) {
    return { success: false, error: 'URL de atualização inválida ou fora dos domínios autorizados.' };
  }
  if (!/^[a-f0-9]{64}$/.test(expectedShaGz) || !/^[a-f0-9]{64}$/.test(expectedShaAsar)) {
    return { success: false, error: 'Assinatura SHA-256 do patch ausente ou malformada.' };
  }

  const emit = (payload) => {
    if (typeof onProgress === 'function') {
      try { onProgress(payload); } catch (_) {}
    }
  };

  const workDir = path.join(getStagingBaseDir(), `thundertools-update-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const gzPath = path.join(workDir, 'patch.asar.gz');
  // Nome sem sufixo ".asar" no staging para blindagem extra contra o hook virtual ASAR do Electron
  const asarPath = path.join(workDir, 'app.asar.staged');

  isDownloadingPatch = true;
  downloadWasCancelledByUser = false;
  activeDownloadController = new AbortController();
  const timeoutTimer = setTimeout(() => {
    try { activeDownloadController.abort(); } catch (_) {}
  }, 90000);

  const cleanupWorkDir = () => {
    try { rawFs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  };

  try {
    rawFs.mkdirSync(workDir, { recursive: true });
    emit({ stage: 'downloading', percent: 2, message: 'Conectando ao servidor oficial de atualização...' });

    const httpFetch = options.fetchImpl || getHttpFetch();
    const res = await httpFetch(patchUrl, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'follow',
      headers: { 'Cache-Control': 'no-cache' },
      signal: activeDownloadController.signal
    });

    if (!res.ok) {
      throw new Error(`Falha ao baixar patch (HTTP ${res.status}).`);
    }

    if (res.url && !options.allowLocalTestUrl && !isAllowedUpdateUrl(res.url)) {
      throw new Error('Redirecionamento para domínio não autorizado bloqueado por segurança.');
    }

    const totalBytes = Number(res.headers?.get('content-length') || patch.sizeBytes || 0);
    if (totalBytes > MAX_COMPRESSED_BYTES) {
      throw new Error('Tamanho do patch excede o limite máximo de segurança.');
    }

    const hashGz = crypto.createHash('sha256');
    const chunks = [];
    let downloadedBytes = 0;

    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        downloadedBytes += buf.length;
        if (downloadedBytes > MAX_COMPRESSED_BYTES) {
          throw new Error('Download excedeu o tamanho máximo permitido (30 MB).');
        }
        hashGz.update(buf);
        chunks.push(buf);
        const pct = totalBytes > 0
          ? Math.min(75, Math.max(5, Math.round((downloadedBytes / totalBytes) * 75)))
          : 40;
        emit({
          stage: 'downloading',
          percent: pct,
          downloadedBytes,
          totalBytes,
          message: `Baixando atualização (${formatBytesPt(downloadedBytes)}${totalBytes > 0 ? ` de ${formatBytesPt(totalBytes)}` : ''})...`
        });
      }
    } else {
      const arrBuf = await res.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      downloadedBytes = buf.length;
      if (downloadedBytes > MAX_COMPRESSED_BYTES) {
        throw new Error('Download excedeu o tamanho máximo permitido (30 MB).');
      }
      hashGz.update(buf);
      chunks.push(buf);
    }

    clearTimeout(timeoutTimer);
    const gzBuffer = Buffer.concat(chunks);
    rawFs.writeFileSync(gzPath, gzBuffer);

    // 1. Validar SHA-256 do .asar.gz
    emit({ stage: 'verifying', percent: 80, message: 'Validando assinatura criptográfica SHA-256...' });
    const actualShaGz = hashGz.digest('hex').toLowerCase();
    if (actualShaGz !== expectedShaGz) {
      throw new Error('Integridade SHA-256 do arquivo baixado falhou. Atualização abortada por segurança.');
    }

    // 2. Descompactar com proteção contra zip-bomb
    emit({ stage: 'extracting', percent: 88, message: 'Descompactando e verificando pacote do aplicativo...' });
    const extractedBuffer = await new Promise((resolve, reject) => {
      const gunzip = zlib.createGunzip({ maxOutputLength: MAX_EXTRACTED_BYTES });
      const outChunks = [];
      let outLen = 0;
      gunzip.on('data', (chunk) => {
        outLen += chunk.length;
        if (outLen > MAX_EXTRACTED_BYTES) {
          gunzip.destroy(new Error('Arquivo extraído excedeu o limite máximo de segurança (50 MB).'));
          return;
        }
        outChunks.push(chunk);
      });
      gunzip.on('end', () => resolve(Buffer.concat(outChunks)));
      gunzip.on('error', reject);
      gunzip.end(gzBuffer);
    });

    // 3. Validar SHA-256 do app.asar extraído
    const actualShaAsar = crypto.createHash('sha256').update(extractedBuffer).digest('hex').toLowerCase();
    if (actualShaAsar !== expectedShaAsar) {
      throw new Error('Integridade SHA-256 do app.asar extraído divergiu do esperado.');
    }

    rawFs.writeFileSync(asarPath, extractedBuffer);
    try { rawFs.unlinkSync(gzPath); } catch (_) {}

    // 4. Validação estrutural do índice ASAR e package.json interno
    emit({ stage: 'validating', percent: 95, message: 'Validando integridade estrutural do novo pacote...' });
    const validation = validateAsarFile(asarPath, targetVersion);
    if (!validation.valid) {
      throw new Error(`Validação estrutural do patch falhou: ${validation.reason}`);
    }

    emit({ stage: 'ready', percent: 100, message: `Atualização v${targetVersion} verificada e pronta para aplicar.` });
    return {
      success: true,
      workDir,
      stagedAsarPath: asarPath,
      targetVersion,
      validation
    };
  } catch (err) {
    clearTimeout(timeoutTimer);
    cleanupWorkDir();
    const isAbortErr = Boolean(err && err.name === 'AbortError');
    const cancelled = downloadWasCancelledByUser || isAbortErr;
    return {
      success: false,
      cancelled,
      error: cancelled
        ? (downloadWasCancelledByUser ? 'Download da atualização cancelado.' : 'Tempo limite esgotado durante o download da atualização.')
        : (err?.message || 'Erro desconhecido ao baixar atualização.')
    };
  } finally {
    isDownloadingPatch = false;
    downloadWasCancelledByUser = false;
    activeDownloadController = null;
  }
}

function cancelPatchDownload() {
  if (activeDownloadController) {
    downloadWasCancelledByUser = true;
    try { activeDownloadController.abort(); } catch (_) {}
    return true;
  }
  return false;
}

function escapePsSingle(str) {
  return String(str || '').replace(/\0/g, '').replace(/['\u2018\u2019\u201A\u201B]/g, '$&$&');
}

function escapeVbsString(str) {
  return String(str || '').replace(/[\0\r\n]/g, '').replace(/"/g, '""');
}

function resolveCanonicalPath(targetPath) {
  if (!targetPath) return '';
  try {
    if (typeof rawFs.realpathSync?.native === 'function') {
      return rawFs.realpathSync.native(targetPath);
    }
    return rawFs.realpathSync(targetPath);
  } catch (_) {
    return path.resolve(String(targetPath));
  }
}

function getWindowsSystemTool(relativeSubPath, fallbackName) {
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  const fullPath = path.join(sysRoot, 'System32', relativeSubPath);
  try {
    if (rawFs.existsSync(fullPath)) return fullPath;
  } catch (_) {}
  return fallbackName;
}

function getUpdaterLogPath() {
  try {
    const electron = getElectronModules();
    if (electron && electron.app && typeof electron.app.getPath === 'function') {
      const logDir = path.join(electron.app.getPath('userData'), 'logs');
      rawFs.mkdirSync(logDir, { recursive: true });
      return path.join(resolveCanonicalPath(logDir), 'updater.log');
    }
  } catch (_) {}
  return '';
}

/**
 * Gera o script PowerShell de substituição atômica com backup + watchdog de rollback.
 */
function buildApplyScriptContent({ parentPid, stagedAsarPath, targetAsarPath, backupAsarPath, exePath, workDir, logFilePath = '', skipRelaunch = false }) {
  const tempTargetPath = `${targetAsarPath}.new`;
  return [
    "$ErrorActionPreference = 'Stop'",
    `$ParentPid = ${Number(parentPid) || 0}`,
    `$Staged = '${escapePsSingle(stagedAsarPath)}'`,
    `$Target = '${escapePsSingle(targetAsarPath)}'`,
    `$TempTarget = '${escapePsSingle(tempTargetPath)}'`,
    `$Backup = '${escapePsSingle(backupAsarPath)}'`,
    `$Exe = '${escapePsSingle(exePath)}'`,
    `$WorkDir = '${escapePsSingle(workDir)}'`,
    `$LogFile = '${escapePsSingle(logFilePath)}'`,
    `$SkipRelaunch = ${skipRelaunch ? '$true' : '$false'}`,
    '',
    'function Write-UpdaterLog([string]$msg) {',
    '  if (-not $LogFile) { return }',
    '  try {',
    '    $dir = Split-Path -Parent $LogFile',
    '    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }',
    '    $line = "[{0}] {1}" -f ([DateTime]::UtcNow.ToString("o")), $msg',
    '    Add-Content -LiteralPath $LogFile -Value $line -Encoding UTF8 -ErrorAction SilentlyContinue',
    '  } catch {}',
    '}',
    '',
    'function Get-MatchingExeProcesses([string]$exeFullPath) {',
    '  if (-not $exeFullPath) { return @() }',
    '  $exeBase = [System.IO.Path]::GetFileNameWithoutExtension($exeFullPath)',
    '  if (-not $exeBase) { return @() }',
    '  $normalizedTarget = $exeFullPath',
    '  try { $normalizedTarget = [System.IO.Path]::GetFullPath($exeFullPath) } catch {}',
    '  $matched = @()',
    '  foreach ($proc in @(Get-Process -Name $exeBase -ErrorAction SilentlyContinue)) {',
    '    try {',
    '      $pPath = $proc.Path',
    '      if ($pPath) {',
    '        try { $pPath = [System.IO.Path]::GetFullPath($pPath) } catch {}',
    '        if ([string]::Equals($pPath, $normalizedTarget, [System.StringComparison]::OrdinalIgnoreCase)) {',
    '          $matched += $proc',
    '        }',
    '        continue',
    '      }',
    '      $matched += $proc',
    '    } catch {',
    '      $matched += $proc',
    '    }',
    '  }',
    '  return $matched',
    '}',
    '',
    'Write-UpdaterLog "Iniciando aplicador destacado (ParentPid=$ParentPid Target=$Target)"',
    '',
    '# 1. Aguardar encerramento completo do processo principal e filhos do mesmo executavel para liberar app.asar',
    'if ($ParentPid -gt 0) {',
    '  for ($w = 0; $w -lt 24; $w++) {',
    '    if (-not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }',
    '    Start-Sleep -Milliseconds 250',
    '  }',
    '  if (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue) {',
    '    Write-UpdaterLog "ParentPid=$ParentPid ainda ativo apos espera; forcando encerramento..."',
    '    try { Stop-Process -Id $ParentPid -Force -ErrorAction SilentlyContinue } catch {}',
    '    Start-Sleep -Milliseconds 400',
    '  }',
    '}',
    'if ($Exe) {',
    '  $lingering = @()',
    '  for ($w = 0; $w -lt 24; $w++) {',
    '    $lingering = @(Get-MatchingExeProcesses $Exe)',
    '    if ($lingering.Count -eq 0) { break }',
    '    Start-Sleep -Milliseconds 250',
    '  }',
    '  if ($lingering.Count -gt 0) {',
    '    Write-UpdaterLog ("Processos residuais detectados (" + $lingering.Count + "); forcando liberacao de app.asar...")',
    '    foreach ($lp in $lingering) {',
    '      try { Stop-Process -Id $lp.Id -Force -ErrorAction SilentlyContinue } catch {}',
    '    }',
    '    Start-Sleep -Milliseconds 600',
    '  }',
    '}',
    'Start-Sleep -Milliseconds 700',
    '',
    '# 2. Copia no mesmo volume + troca atomica com backup e retentativas (protecao contra lock temporario de antivirus)',
    '$swapped = $false',
    '$lastSwapErr = ""',
    '$expectedSize = if (Test-Path -LiteralPath $Staged) { (Get-Item -LiteralPath $Staged).Length } else { 0 }',
    'for ($attempt = 0; $attempt -lt 14; $attempt++) {',
    '  try {',
    '    if (Test-Path -LiteralPath $TempTarget) { Remove-Item -LiteralPath $TempTarget -Force -ErrorAction SilentlyContinue }',
    '    Copy-Item -LiteralPath $Staged -Destination $TempTarget -Force',
    '    if (Test-Path -LiteralPath $Backup) { Remove-Item -LiteralPath $Backup -Force -ErrorAction SilentlyContinue }',
    '    if (Test-Path -LiteralPath $Target) { Move-Item -LiteralPath $Target -Destination $Backup -Force }',
    '    Move-Item -LiteralPath $TempTarget -Destination $Target -Force',
    '    if ((Test-Path -LiteralPath $Target) -and ($expectedSize -le 0 -or (Get-Item -LiteralPath $Target).Length -eq $expectedSize)) {',
    '      $swapped = $true',
    '      break',
    '    }',
    '    throw "Tamanho de destino divergente apos troca atomica."',
    '  } catch {',
    '    $lastSwapErr = $_.Exception.Message',
    '    if (Test-Path -LiteralPath $TempTarget) { Remove-Item -LiteralPath $TempTarget -Force -ErrorAction SilentlyContinue }',
    '    if ((-not (Test-Path -LiteralPath $Target)) -and (Test-Path -LiteralPath $Backup)) {',
    '      try { Move-Item -LiteralPath $Backup -Destination $Target -Force -ErrorAction SilentlyContinue } catch {}',
    '    }',
    '    Start-Sleep -Milliseconds 450',
    '  }',
    '}',
    'if ($swapped) {',
    '  Write-UpdaterLog "Troca atomica de app.asar concluida ($expectedSize bytes)."',
    '} else {',
    '  Write-UpdaterLog "ERRO na troca de app.asar: $lastSwapErr"',
    '}',
    '',
    '# 3. Relancar ThunderTools e vigiar crash imediato (rollback automatico para .bak) ou lock residual',
    'if (-not $SkipRelaunch -and $Exe -and (Test-Path -LiteralPath $Exe)) {',
    '  $ExeDir = Split-Path -Parent $Exe',
    '  $p = $null',
    '  try {',
    '    $p = Start-Process -FilePath $Exe -WorkingDirectory $ExeDir -PassThru',
    '  } catch {',
    '    Write-UpdaterLog ("ERRO ao relancar aplicativo: " + $_.Exception.Message)',
    '  }',
    '  if ($swapped -and $p) {',
    '    Start-Sleep -Milliseconds 2600',
    '    try { $p.Refresh() } catch {}',
    '    if ($p.HasExited) {',
    '      if ($p.ExitCode -ne 0 -and (Test-Path -LiteralPath $Backup)) {',
    '        Write-UpdaterLog ("Crash imediato detectado (exit=" + $p.ExitCode + "); restaurando backup .bak")',
    '        try {',
    '          if (Test-Path -LiteralPath $Target) { Remove-Item -LiteralPath $Target -Force -ErrorAction SilentlyContinue }',
    '          Move-Item -LiteralPath $Backup -Destination $Target -Force',
    '          Start-Process -FilePath $Exe -WorkingDirectory $ExeDir',
    '        } catch {',
    '          Write-UpdaterLog ("ERRO ao restaurar backup e relancar: " + $_.Exception.Message)',
    '        }',
    '      } elseif ($p.ExitCode -eq 0) {',
    '        $other = @(Get-MatchingExeProcesses $Exe)',
    '        if ($other.Count -eq 0) {',
    '          Write-UpdaterLog "Nova instancia encerrou com exit=0 sem outra ativa (lock residual); relancando..."',
    '          Start-Sleep -Milliseconds 1500',
    '          try { Start-Process -FilePath $Exe -WorkingDirectory $ExeDir } catch {',
    '            Write-UpdaterLog ("ERRO ao relancar apos lock residual: " + $_.Exception.Message)',
    '          }',
    '        }',
    '      }',
    '    } else {',
    '      Write-UpdaterLog ("Nova versao em execucao estavel (PID=" + $p.Id + ").")',
    '    }',
    '  }',
    '}',
    '',
    '# 4. Limpeza silenciosa da pasta temporaria do patch',
    'try { if ($WorkDir -and (Test-Path -LiteralPath $WorkDir)) { Remove-Item -LiteralPath $WorkDir -Recurse -Force -ErrorAction SilentlyContinue } } catch {}',
    'try { if ($MyInvocation.MyCommand -and $MyInvocation.MyCommand.Path) { Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue } } catch {}'
  ].join('\r\n');
}

/**
 * Inicia o script PowerShell de forma verdadeiramente independente da arvore de processos
 * do Electron no Windows (evita encerramento silencioso provocado por detached:true do Node/libuv).
 */
function launchDetachedPowershellScript(psPath, scriptDir, { preferCmdFallback = false } = {}) {
  const psExe = getWindowsSystemTool(path.join('WindowsPowerShell', 'v1.0', 'powershell.exe'), 'powershell.exe');
  const errors = [];

  if (!preferCmdFallback) {
    try {
      const wscriptExe = getWindowsSystemTool('wscript.exe', 'wscript.exe');
      const vbsPath = path.join(scriptDir, 'launch-update.vbs');
      const psCmd = `"${escapeVbsString(psExe)}" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${escapeVbsString(psPath)}"`;
      const vbsContent = `CreateObject("WScript.Shell").Run "${escapeVbsString(psCmd)}", 0, False\r\n`;
      rawFs.writeFileSync(
        vbsPath,
        Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(vbsContent, 'utf16le')])
      );
      const wshRes = spawnSync(wscriptExe, ['//B', '//Nologo', vbsPath], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 8000
      });
      if (!wshRes.error && wshRes.status === 0) {
        return { success: true, launcher: 'wscript' };
      }
      errors.push(`wscript(${wshRes.status ?? 'err'}): ${wshRes.error ? wshRes.error.message : 'falha ao executar Windows Script Host'}`);
    } catch (wshErr) {
      errors.push(`wscript: ${wshErr?.message || wshErr}`);
    }
  }

  try {
    const cmdExe = getWindowsSystemTool('cmd.exe', 'cmd.exe');
    const cmdRes = spawnSync(
      cmdExe,
      ['/d', '/c', 'start', '""', '/min', psExe, '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psPath],
      {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 8000
      }
    );
    if (!cmdRes.error && cmdRes.status === 0) {
      return { success: true, launcher: 'cmd' };
    }
    errors.push(`cmd(${cmdRes.status ?? 'err'}): ${cmdRes.error ? cmdRes.error.message : 'falha ao executar cmd start'}`);
  } catch (cmdErr) {
    errors.push(`cmd: ${cmdErr?.message || cmdErr}`);
  }

  return { success: false, error: errors.join(' | ') || 'Falha ao iniciar aplicador da atualização.' };
}

/**
 * Dispara o script destacado de aplicação do patch e encerra o app atual.
 */
function applyStagedPatchAndRestart({ stagedAsarPath, workDir, targetAsarPath, exePath, parentPid, onBeforeQuit, logFn, preferCmdFallback = false } = {}) {
  if (isApplyingPatch) {
    return { success: false, error: 'Aplicação de atualização já iniciada.' };
  }
  const ctx = getInstallContext();
  const resolvedTarget = resolveCanonicalPath(targetAsarPath || ctx.targetAsarPath);
  const resolvedExe = resolveCanonicalPath(exePath || process.execPath);
  const resolvedPid = parentPid ?? process.pid;

  if (!stagedAsarPath || !rawFs.existsSync(stagedAsarPath)) {
    return { success: false, error: 'Pacote de atualização preparado não localizado.' };
  }
  if (!resolvedTarget || !rawFs.existsSync(resolvedTarget)) {
    return { success: false, error: 'Instalação alvo (resources/app.asar) não localizada.' };
  }

  const resolvedStaged = resolveCanonicalPath(stagedAsarPath);
  const scriptDir = workDir
    ? resolveCanonicalPath(workDir)
    : path.join(resolveCanonicalPath(getStagingBaseDir()), `thundertools-update-${Date.now()}`);
  rawFs.mkdirSync(scriptDir, { recursive: true });

  const backupAsarPath = `${resolvedTarget}.bak`;
  const logFilePath = getUpdaterLogPath();
  const scriptContent = buildApplyScriptContent({
    parentPid: resolvedPid,
    stagedAsarPath: resolvedStaged,
    targetAsarPath: resolvedTarget,
    backupAsarPath,
    exePath: resolvedExe,
    workDir: scriptDir,
    logFilePath
  });

  isApplyingPatch = true;
  try {
    const psPath = path.join(scriptDir, 'apply-update.ps1');
    rawFs.writeFileSync(psPath, `\ufeff${scriptContent}`, 'utf8');

    const launchRes = launchDetachedPowershellScript(psPath, scriptDir, { preferCmdFallback });
    if (!launchRes.success) {
      isApplyingPatch = false;
      if (typeof logFn === 'function') {
        logFn(`[AutoUpdater] Falha ao iniciar aplicador destacado: ${launchRes.error}`);
      }
      return { success: false, error: launchRes.error || 'Falha ao iniciar aplicador da atualização.' };
    }

    if (typeof logFn === 'function') {
      logFn(`[AutoUpdater] Aplicador destacado iniciado via ${launchRes.launcher}. Encerrando para trocar app.asar...`);
    }

    if (typeof onBeforeQuit === 'function') {
      setTimeout(() => {
        try { onBeforeQuit(); } catch (_) {}
      }, 200);
    }

    return { success: true, launcher: launchRes.launcher };
  } catch (err) {
    isApplyingPatch = false;
    return { success: false, error: err?.message || 'Falha ao iniciar aplicador da atualização.' };
  }
}

/**
 * Remove backup .bak e diretórios temporários antigos após boot estável da nova versão.
 */
function cleanupPostUpdateBackup(logFn = null) {
  try {
    const ctx = getInstallContext();
    if (ctx.installMode === 'installed' && ctx.targetAsarPath) {
      const bakPath = `${ctx.targetAsarPath}.bak`;
      if (rawFs.existsSync(bakPath)) {
        rawFs.unlinkSync(bakPath);
        if (typeof logFn === 'function') {
          logFn(`[AutoUpdater] Boot estável confirmado na v${getCurrentAppVersion()}. Backup app.asar.bak removido.`);
        }
      }
      const newPath = `${ctx.targetAsarPath}.new`;
      if (rawFs.existsSync(newPath)) {
        try { rawFs.unlinkSync(newPath); } catch (_) {}
      }
    }
    const stagingDirs = new Set([getStagingBaseDir(), os.tmpdir()]);
    for (const dir of stagingDirs) {
      if (!dir || !rawFs.existsSync(dir)) continue;
      try {
        for (const entry of rawFs.readdirSync(dir)) {
          if (/^thundertools-update-\d+/.test(entry)) {
            const full = path.join(dir, entry);
            try {
              const st = rawFs.statSync(full);
              if ((Date.now() - st.mtimeMs) > 60 * 60 * 1000) {
                rawFs.rmSync(full, { recursive: true, force: true });
              }
            } catch (_) {}
          }
        }
      } catch (_) {}
    }
  } catch (_) {}
}

function cleanupStagedWorkDir(workDir) {
  try {
    if (workDir && rawFs.existsSync(workDir)) {
      rawFs.rmSync(workDir, { recursive: true, force: true });
    }
  } catch (_) {}
}

module.exports = {
  DEFAULT_MANIFEST_URL,
  compareSemver,
  isAllowedUpdateUrl,
  formatBytesPt,
  getInstallContext,
  validateAsarFile,
  checkForAppUpdate,
  downloadAndStagePatch,
  cancelPatchDownload,
  buildApplyScriptContent,
  launchDetachedPowershellScript,
  applyStagedPatchAndRestart,
  cleanupPostUpdateBackup,
  cleanupStagedWorkDir
};
