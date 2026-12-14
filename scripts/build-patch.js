/**
 * ThunderTools — Gerador de Patch Leve (app.asar.gz ~1 MB)
 *
 * Gera um pacote de atualização incremental sem precisar recompilar o instalador completo:
 *   1. Sela a chave oficial da Thunder IA (scripts/seal-ai-key.js --require-key)
 *   2. Empacota apenas `dist/win-unpacked/resources/app.asar` via `electron-builder --dir`
 *      (ou reaproveita o app.asar existente com `--from-existing`)
 *   3. Valida estruturalmente o app.asar e confere a versão interna do package.json
 *   4. Compacta em gzip nível 9 -> `dist/ThunderTools-patch-<version>.asar.gz`
 *   5. Calcula SHA-256 do `.asar.gz` e do `.asar` extraído e salva `dist/patch-manifest-<version>.json`
 *
 * Uso:
 *   npm run dist:patch                 (gera novo app.asar + patch .asar.gz)
 *   node scripts/build-patch.js --from-existing
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { validateAsarFile, formatBytesPt } = require('../autoUpdater');

const ROOT = path.resolve(__dirname, '..');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = String(PKG.version || '2.1.0').trim();
const ELECTRON_DEP = String((PKG.devDependencies && PKG.devDependencies.electron) || '28.0.0');
const MIN_ELECTRON_MAJOR = parseInt(ELECTRON_DEP.replace(/^[^0-9]*/, '').split('.')[0], 10) || 28;

const ASAR_PATH = path.join(ROOT, 'dist', 'win-unpacked', 'resources', 'app.asar');
const PATCH_FILENAME = `ThunderTools-patch-${VERSION}.asar.gz`;
const PATCH_OUT_PATH = path.join(ROOT, 'dist', PATCH_FILENAME);
const MANIFEST_OUT_PATH = path.join(ROOT, 'dist', `patch-manifest-${VERSION}.json`);

function run(cmd, args) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: isWinCmd
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Comando falhou (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function inspectAsarRequiredAssets(asarPath) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const prefix = Buffer.alloc(16);
    fs.readSync(fd, prefix, 0, 16, 0);
    const headerSize = prefix.readUInt32LE(4);
    const jsonByteLen = prefix.readUInt32LE(12);
    const headerBuf = Buffer.alloc(jsonByteLen);
    fs.readSync(fd, headerBuf, 0, jsonByteLen, 16);
    const headerObj = JSON.parse(headerBuf.toString('utf8'));
    const files = (headerObj && headerObj.files) || {};

    const requiredExtra = [
      'updateModal.html',
      'updateModal.js',
      'updateModalPreload.js',
      'widget.html',
      'widgetPreload.js',
      'splash.html',
      'aiVault.generated.js'
    ];
    for (const reqFile of requiredExtra) {
      if (!files[reqFile] || typeof files[reqFile].size !== 'number') {
        throw new Error(`Arquivo obrigatório ausente no app.asar: ${reqFile}`);
      }
    }

    const vaultEntry = files['aiVault.generated.js'];
    const vaultBuf = Buffer.alloc(vaultEntry.size);
    fs.readSync(fd, vaultBuf, 0, vaultEntry.size, 8 + headerSize + Number(vaultEntry.offset || 0));
    const vaultText = vaultBuf.toString('utf8');
    if (!/"sealed"\s*:\s*true/.test(vaultText)) {
      throw new Error('Cofre aiVault.generated.js no app.asar não está selado (sealed: false). Execute seal-ai-key.js --require-key.');
    }
  } finally {
    fs.closeSync(fd);
  }
}

function main() {
  const fromExisting = process.argv.includes('--from-existing');

  if (!fromExisting) {
    const unpackedExe = path.join(ROOT, 'dist', 'win-unpacked', 'ThunderTools.exe');
    if (process.platform === 'win32' && fs.existsSync(unpackedExe)) {
      const checkLock = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `if (Get-Process -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -eq '${unpackedExe.replace(/'/g, "''")}' } catch { $false } }) { exit 2 }`],
        { windowsHide: true }
      );
      if (checkLock.status === 2) {
        throw new Error(`Feche o processo em execução ${unpackedExe} antes de gerar o patch.`);
      }
    }
    run(process.execPath, [path.join(ROOT, 'scripts', 'seal-ai-key.js'), '--require-key']);
    const ebBin = process.platform === 'win32'
      ? path.join(ROOT, 'node_modules', '.bin', 'electron-builder.cmd')
      : path.join(ROOT, 'node_modules', '.bin', 'electron-builder');
    run(ebBin, ['--dir']);
  }

  if (!fs.existsSync(ASAR_PATH)) {
    throw new Error(`Arquivo não encontrado: ${ASAR_PATH}. Rode sem --from-existing ou execute npm run dist antes.`);
  }

  const validation = validateAsarFile(ASAR_PATH, VERSION);
  if (!validation.valid) {
    throw new Error(`Validação do app.asar falhou: ${validation.reason}`);
  }
  inspectAsarRequiredAssets(ASAR_PATH);

  const asarBuf = fs.readFileSync(ASAR_PATH);
  const sha256Asar = sha256Buffer(asarBuf);

  const gzBuf = zlib.gzipSync(asarBuf, { level: 9 });
  const sha256Gz = sha256Buffer(gzBuf);

  fs.mkdirSync(path.dirname(PATCH_OUT_PATH), { recursive: true });
  fs.writeFileSync(PATCH_OUT_PATH, gzBuf);

  // Verificação round-trip em disco para garantir integridade antes da publicação
  const writtenGzBuf = fs.readFileSync(PATCH_OUT_PATH);
  if (sha256Buffer(writtenGzBuf) !== sha256Gz) {
    throw new Error('Falha na verificação round-trip SHA-256 do arquivo .asar.gz gravado em disco.');
  }
  const gunzippedBuf = zlib.gunzipSync(writtenGzBuf);
  if (sha256Buffer(gunzippedBuf) !== sha256Asar) {
    throw new Error('Falha na verificação round-trip SHA-256 do app.asar descompactado.');
  }

  const today = new Date().toISOString().slice(0, 10);
  const baseArg = process.argv.find(a => a.startsWith('--base-url='));
  const rawBase = baseArg ? baseArg.slice('--base-url='.length) : (process.env.TT_RELEASE_BASE_URL || 'https://thundertools.app.br/releases');
  const releaseBase = String(rawBase).trim().replace(/\/+$/, '');
  const releaseUrl = `${releaseBase}/${PATCH_FILENAME}`;

  const manifestSnippet = {
    version: VERSION,
    release_date: today,
    min_electron_major: MIN_ELECTRON_MAJOR,
    patch: {
      available: true,
      filename: PATCH_FILENAME,
      url: releaseUrl,
      size_bytes: gzBuf.length,
      size_label: formatBytesPt(gzBuf.length),
      asar_size_bytes: asarBuf.length,
      sha256_gz: sha256Gz,
      sha256_asar: sha256Asar
    }
  };

  fs.writeFileSync(MANIFEST_OUT_PATH, JSON.stringify(manifestSnippet, null, 2) + '\n', 'utf8');

  console.log('\n==============================================================');
  console.log('Patch leve gerado e validado com sucesso!');
  console.log(`Versao:        v${VERSION} (${validation.fileCount} arquivos no app.asar)`);
  console.log(`Arquivo:       ${PATCH_OUT_PATH}`);
  console.log(`Tamanho ASAR:  ${asarBuf.length} bytes (${formatBytesPt(asarBuf.length)})`);
  console.log(`Tamanho GZIP:  ${gzBuf.length} bytes (${formatBytesPt(gzBuf.length)})`);
  console.log(`SHA-256 GZ:    ${sha256Gz}`);
  console.log(`SHA-256 ASAR:  ${sha256Asar}`);
  console.log(`Manifesto:     ${MANIFEST_OUT_PATH}`);
  console.log('==============================================================');
}

main();
