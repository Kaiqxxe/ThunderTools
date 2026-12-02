/**
 * ThunderTools — Selador Criptográfico do Cofre Local da Thunder IA
 *
 * Lê a chave da API Gemini exclusivamente de origem local fora do Git
 * (THUNDER_GEMINI_KEY, GEMINI_API_KEY ou .secrets/gemini.key) e gera o módulo
 * `aiVault.generated.js` (também listado no .gitignore) protegido com:
 *   - AES-256-GCM (confidencialidade + autenticidade/integridade via AAD e AuthTag)
 *   - PBKDF2-SHA256 (120.000 iterações com salt aleatório único por build)
 *   - Fragmentação XOR da semente (sem strings Base64 ou texto claro no app.asar)
 *
 * Uso:
 *   node scripts/seal-ai-key.js              (gera stub vazio se não houver chave local)
 *   node scripts/seal-ai-key.js --require-key (obrigatório em builds de distribuição)
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SECRET_FILE = path.join(ROOT, '.secrets', 'gemini.key');
const OUT_FILE = path.join(ROOT, 'aiVault.generated.js');

const VAULT_AAD = 'com.thundertools.app::thunder-ia-vault::v1';
const PBKDF2_ITERATIONS = 120000;

function deriveAppPepper() {
  return crypto
    .createHash('sha256')
    .update('com.thundertools.app|ThunderTools|neural-vault-v1|0x54544941', 'utf8')
    .digest();
}

function readRawKey() {
  const fromEnv = String(process.env.THUNDER_GEMINI_KEY || process.env.GEMINI_API_KEY || '').trim();
  if (fromEnv) return { key: fromEnv, source: 'env' };

  if (fs.existsSync(SECRET_FILE)) {
    const lines = fs.readFileSync(SECRET_FILE, 'utf8')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l && !l.startsWith('#'));
    if (lines.length > 0) {
      return { key: lines[0], source: '.secrets/gemini.key' };
    }
  }
  return { key: '', source: null };
}

function splitBytesIntoShards(buf, shardCount = 4) {
  const shards = [];
  const size = Math.ceil(buf.length / shardCount);
  for (let i = 0; i < shardCount; i++) {
    shards.push(Array.from(buf.subarray(i * size, (i + 1) * size)));
  }
  return shards;
}

function sealKey(apiKey) {
  const salt = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const material = crypto.randomBytes(32);
  const mask = crypto.randomBytes(32);
  const masked = Buffer.alloc(material.length);
  for (let i = 0; i < material.length; i++) {
    masked[i] = material[i] ^ mask[i];
  }

  const pepper = deriveAppPepper();
  const ikm = Buffer.concat([material, pepper]);
  const derivedKey = crypto.pbkdf2Sync(ikm, salt, PBKDF2_ITERATIONS, 32, 'sha256');
  const plainBuf = Buffer.from(apiKey, 'utf8');

  try {
    const cipher = crypto.createCipheriv('aes-256-gcm', derivedKey, iv);
    cipher.setAAD(Buffer.from(VAULT_AAD, 'utf8'));
    const ct = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
    const tag = cipher.getAuthTag();

    const sShards = splitBytesIntoShards(masked, 4);
    const mShards = splitBytesIntoShards(mask, 4);

    return {
      v: 1,
      sealed: true,
      iter: PBKDF2_ITERATIONS,
      salt: Array.from(salt),
      iv: Array.from(iv),
      tag: Array.from(tag),
      ct: Array.from(ct),
      s: [sShards[2], sShards[0], sShards[3], sShards[1]],
      m: [mShards[1], mShards[3], mShards[0], mShards[2]],
      p: [1, 3, 0, 2],
      q: [2, 0, 3, 1]
    };
  } finally {
    material.fill(0);
    ikm.fill(0);
    derivedKey.fill(0);
    plainBuf.fill(0);
    pepper.fill(0);
  }
}

function writeVaultModule(payload) {
  const content = [
    '// Arquivo gerado automaticamente por scripts/seal-ai-key.js — NAO VERSIONAR NO GIT.',
    'module.exports = Object.freeze(' + JSON.stringify(payload) + ');',
    ''
  ].join('\n');
  fs.writeFileSync(OUT_FILE, content, { encoding: 'utf8', mode: 0o600 });
}

function main() {
  const requireKey = process.argv.includes('--require-key');
  const { key, source } = readRawKey();

  if (!key) {
    if (requireKey) {
      console.error(
        '[Thunder IA Vault] ERRO: Nenhuma chave Gemini encontrada para selar o build de producao.\n' +
        'Crie o arquivo .secrets/gemini.key (ignorado pelo Git) com a chave ou defina THUNDER_GEMINI_KEY.'
      );
      process.exit(1);
    }
    writeVaultModule({ v: 1, sealed: false });
    console.log('[Thunder IA Vault] Nenhuma chave local encontrada — gerado cofre vazio (modo chave do usuario).');
    return;
  }

  const vault = sealKey(key);
  writeVaultModule(vault);
  console.log(
    `[Thunder IA Vault] Chave selada com sucesso (origem: ${source}, algoritmo: AES-256-GCM + PBKDF2-SHA256, ${vault.ct.length} bytes cifrados).`
  );
}

main();
