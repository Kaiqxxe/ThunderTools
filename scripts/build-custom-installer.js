/**
 * Compila o Instalador + Desinstalador 100% personalizado em WPF (.NET Framework 4.7.2)
 * do ThunderTools e gera o executável único dist/ThunderTools Setup <version>.exe.
 *
 * Pré-requisito: dist/win-unpacked já gerado pelo electron-builder.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version || '2.1.0';

const UNPACKED_DIR = path.join(ROOT, 'dist', 'win-unpacked');
const INSTALLER_PROJ_DIR = path.join(ROOT, 'native', 'tt-installer');
const INSTALLER_CSPROJ = path.join(INSTALLER_PROJ_DIR, 'TTInstaller.csproj');
const OBJ_DIR = path.join(INSTALLER_PROJ_DIR, 'obj');
const PAYLOAD_ZIP = path.join(OBJ_DIR, 'payload.zip');
const STAGED_UNINSTALLER = path.join(OBJ_DIR, 'Uninstall ThunderTools.exe');
const FINAL_SETUP_EXE = path.join(ROOT, 'dist', `ThunderTools Setup ${VERSION}.exe`);

function run(cmd, args, opts = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    ...opts
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(1024 * 1024);
  try {
    let read;
    while ((read = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function main() {
  if (!fs.existsSync(UNPACKED_DIR) || !fs.existsSync(path.join(UNPACKED_DIR, 'ThunderTools.exe'))) {
    throw new Error(`Pasta ${UNPACKED_DIR} não encontrada. Execute primeiro o electron-builder (npm run dist).`);
  }

  fs.mkdirSync(OBJ_DIR, { recursive: true });

  // 1. Compacta dist/win-unpacked em obj/payload.zip (reaproveita cache se win-unpacked e app.asar não mudaram)
  const forceZip = process.argv.includes('--force-zip');
  const unpackedExeMtime = fs.statSync(path.join(UNPACKED_DIR, 'ThunderTools.exe')).mtimeMs;
  const unpackedAsarPath = path.join(UNPACKED_DIR, 'resources', 'app.asar');
  const unpackedAsarMtime = fs.existsSync(unpackedAsarPath) ? fs.statSync(unpackedAsarPath).mtimeMs : 0;
  const latestUnpackedMtime = Math.max(unpackedExeMtime, unpackedAsarMtime);
  const canReuseZip = !forceZip && fs.existsSync(PAYLOAD_ZIP) && fs.statSync(PAYLOAD_ZIP).mtimeMs >= latestUnpackedMtime;

  if (canReuseZip) {
    const zipSize = fs.statSync(PAYLOAD_ZIP).size;
    console.log(`\n[1/3] Reaproveitando payload.zip atualizado (${(zipSize / 1048576).toFixed(1)} MB)`);
  } else {
    console.log(`\n[1/3] Compactando ${UNPACKED_DIR} -> payload.zip...`);
    if (fs.existsSync(PAYLOAD_ZIP)) fs.unlinkSync(PAYLOAD_ZIP);

    const psZipScript = [
      "$ErrorActionPreference = 'Stop'",
      'Add-Type -AssemblyName System.IO.Compression.FileSystem',
      `[System.IO.Compression.ZipFile]::CreateFromDirectory('${UNPACKED_DIR.replace(/'/g, "''")}', '${PAYLOAD_ZIP.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`
    ].join('; ');
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psZipScript]);

    const zipSize = fs.statSync(PAYLOAD_ZIP).size;
    console.log(`payload.zip gerado: ${zipSize} bytes (${(zipSize / 1048576).toFixed(1)} MB)`);
  }

  // 2. Compila Pass 1: Desinstalador leve (~250 KB, sem payload embutido)
  console.log('\n[2/3] Compilando desinstalador dedicado (Uninstall ThunderTools.exe)...');
  const uninstOutDir = path.join(INSTALLER_PROJ_DIR, 'bin', 'Release-Uninstaller');
  run('dotnet', [
    'build',
    INSTALLER_CSPROJ,
    '-c', 'Release',
    '-p:Platform=x64',
    '-p:InstallerRole=Uninstaller',
    `-p:AppVersion=${VERSION}`,
    `-p:OutputPath=${uninstOutDir}${path.sep}`
  ]);

  const builtUninst = path.join(uninstOutDir, 'Uninstall ThunderTools.exe');
  if (!fs.existsSync(builtUninst)) {
    throw new Error(`Desinstalador não encontrado em ${builtUninst}`);
  }
  fs.copyFileSync(builtUninst, STAGED_UNINSTALLER);
  console.log(`Desinstalador preparado: ${fs.statSync(STAGED_UNINSTALLER).size} bytes`);

  // 3. Compila Pass 2: Instalador único com payload.zip + Uninstall ThunderTools.exe embutidos
  console.log('\n[3/3] Compilando instalador personalizado WPF (ThunderTools Setup)...');
  const instOutDir = path.join(INSTALLER_PROJ_DIR, 'bin', 'Release-Installer');
  run('dotnet', [
    'build',
    INSTALLER_CSPROJ,
    '-c', 'Release',
    '-p:Platform=x64',
    '-p:InstallerRole=Installer',
    `-p:AppVersion=${VERSION}`,
    `-p:OutputPath=${instOutDir}${path.sep}`
  ]);

  const builtSetup = path.join(instOutDir, 'ThunderTools Setup.exe');
  if (!fs.existsSync(builtSetup)) {
    throw new Error(`Instalador não encontrado em ${builtSetup}`);
  }

  fs.mkdirSync(path.dirname(FINAL_SETUP_EXE), { recursive: true });
  fs.copyFileSync(builtSetup, FINAL_SETUP_EXE);

  const finalSize = fs.statSync(FINAL_SETUP_EXE).size;
  const finalHash = sha256File(FINAL_SETUP_EXE);
  const mbStr = (finalSize / 1048576).toFixed(1).replace('.', ',');

  console.log('\n==============================================================');
  console.log(`Instalador WPF personalizado gerado com sucesso!`);
  console.log(`Arquivo: ${FINAL_SETUP_EXE}`);
  console.log(`Tamanho: ${finalSize} bytes (${mbStr} MB)`);
  console.log(`SHA-256: ${finalHash}`);
  console.log('==============================================================');
}

main();
