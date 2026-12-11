/**
 * Cliente SFTP automatizado usando OpenSSH nativo do Windows (`sftp.exe`).
 * Usa arquivo SSH_ASKPASS temporário (removido no `finally`) para autenticação
 * não-interativa com senha sem vazar credenciais na linha de comando ou no Git.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

function escapeSftpPath(p) {
  const s = String(p || '').replace(/\\/g, '/');
  return `"${s.replace(/"/g, '\\"')}"`;
}

function createTempAskPass(password) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-sftp-'));
  const scriptPath = path.join(tmpDir, 'askpass.cmd');
  // Escapa metacaracteres de batch para imprimir a senha literalmente sem expansão
  const safePwd = String(password || '').replace(/([%^&|<>!])/g, '^$1');
  fs.writeFileSync(scriptPath, `@echo off\r\necho(${safePwd}\r\n`, 'utf8');
  return {
    scriptPath,
    cleanup: () => {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  };
}

/**
 * Executa um lote de comandos SFTP em uma única sessão autenticada.
 * @param {object} config { host, port, user, password }
 * @param {string[]} commands Comandos SFTP (put, rename, rm, -mkdir, ls, etc.)
 * @returns {{ stdout: string, stderr: string }}
 */
function runSftpBatch(config, commands) {
  const { host, port = 2222, user, password } = config;
  if (!host || !user || !password) {
    throw new Error('Credenciais SFTP incompletas (host, user e password são obrigatórios).');
  }
  if (!Array.isArray(commands) || commands.length === 0) {
    return { stdout: '', stderr: '' };
  }

  const askpass = createTempAskPass(password);
  try {
    const scriptBody = commands.join('\n') + '\nbye\n';
    const env = {
      ...process.env,
      SSH_ASKPASS: askpass.scriptPath,
      SSH_ASKPASS_REQUIRE: 'force',
      DISPLAY: ':0'
    };

    const res = spawnSync(
      'sftp.exe',
      [
        '-P', String(port),
        '-o', 'BatchMode=no',
        '-o', 'StrictHostKeyChecking=accept-new',
        '-o', 'ConnectTimeout=15',
        `${user}@${host}`
      ],
      {
        input: scriptBody,
        env,
        encoding: 'utf8',
        windowsHide: true
      }
    );

    if (res.error) throw res.error;
    const out = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
    if (res.status !== 0) {
      throw new Error(`Falha no envio SFTP (código ${res.status}):\n${out}`);
    }
    return { stdout: res.stdout || '', stderr: res.stderr || '' };
  } finally {
    askpass.cleanup();
  }
}

/**
 * Monta comandos SFTP para garantir diretórios e enviar arquivos com troca atômica (.uploading -> final).
 * @param {Array<{ localPath: string, remotePath: string }>} items
 */
function buildAtomicUploadCommands(items, remoteRoot) {
  const dirs = new Set();
  if (remoteRoot) dirs.add(remoteRoot.replace(/\/+$/, ''));

  for (const item of items) {
    const dir = path.posix.dirname(item.remotePath.replace(/\\/g, '/'));
    const parts = dir.split('/').filter(Boolean);
    let acc = dir.startsWith('/') ? '' : '.';
    for (const part of parts) {
      acc = acc === '' ? `/${part}` : `${acc}/${part}`;
      dirs.add(acc);
    }
  }

  const cmds = [];
  for (const dir of Array.from(dirs).sort((a, b) => a.length - b.length)) {
    cmds.push(`-mkdir ${escapeSftpPath(dir)}`);
  }

  for (const item of items) {
    const remote = item.remotePath.replace(/\\/g, '/');
    const tmpRemote = `${remote}.uploading`;
    cmds.push(`put ${escapeSftpPath(item.localPath)} ${escapeSftpPath(tmpRemote)}`);
    cmds.push(`-rm ${escapeSftpPath(remote)}`);
    cmds.push(`rename ${escapeSftpPath(tmpRemote)} ${escapeSftpPath(remote)}`);
  }

  return cmds;
}

module.exports = {
  runSftpBatch,
  buildAtomicUploadCommands
};
