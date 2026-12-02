const { spawn, spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const electron = require('electron')

// Garante que o cofre criptografado local da Thunder IA exista antes de abrir o app em dev
const vaultPath = path.join(process.cwd(), 'aiVault.generated.js')
const sealScript = path.join(__dirname, 'seal-ai-key.js')
if (!fs.existsSync(vaultPath) && fs.existsSync(sealScript)) {
  spawnSync(process.execPath, [sealScript], { cwd: process.cwd(), stdio: 'inherit' })
}

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const cliArgs = process.argv.slice(2)
const forceAdmin = cliArgs.includes('--admin')
const appArgs = cliArgs.filter(arg => arg !== '--admin')

function quoteWinArg(arg) {
  const s = String(arg)
  return '"' + s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"'
}

function escapePsSingle(value) {
  return String(value).replace(/'/g, "''")
}

if (forceAdmin && process.platform === 'win32') {
  const cwd = process.cwd()
  const argString = [cwd, ...appArgs].map(quoteWinArg).join(' ')
  const psScript = [
    "$ErrorActionPreference = 'Stop'",
    'Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue',
    'try {',
    `  Start-Process -FilePath '${escapePsSingle(electron)}' -ArgumentList '${escapePsSingle(argString)}' -WorkingDirectory '${escapePsSingle(cwd)}' -Verb RunAs`,
    '  exit 0',
    '} catch {',
    '  Write-Error $_.Exception.Message',
    '  exit 1',
    '}'
  ].join('\r\n')

  const encoded = Buffer.from(psScript, 'utf16le').toString('base64')
  const ps = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { cwd, env, stdio: 'inherit', windowsHide: true }
  )

  ps.on('exit', (code) => {
    process.exit(code ?? 0)
  })
} else {
  const child = spawn(electron, ['.', ...appArgs], {
    cwd: process.cwd(),
    env,
    stdio: 'inherit'
  })

  child.on('exit', (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal)
      return
    }

    process.exit(code ?? 0)
  })
}
