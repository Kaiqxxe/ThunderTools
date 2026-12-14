/**
 * ThunderTools — Gerenciador Automatizado de Build, Site & Upload via SFTP
 *
 * Automatiza todo o ciclo de lançamento e publicação em thundertools.app.br:
 *   1. Atualiza versão no package.json / package-lock.json (--bump=patch|minor|major ou --version=X.Y.Z)
 *   2. Atualiza/lê notas de lançamento no CHANGELOG.md
 *   3. Sela a chave da Thunder IA e compila o patch incremental .asar.gz (~1,2 MB)
 *      + opcionalmente recompila o Portátil e o Instalador WPF personalizado (padrão no release completo)
 *   4. Sincroniza website/config.php, website/config.example.php, website/sitemap.xml e website/index.html
 *   5. Faz upload atômico via SFTP (181.191.200.76:2222 -> /thundertools/public_html)
 *      enviando binários antes do manifesto config.php para transição zero-downtime
 *   6. Valida ao vivo os endpoints HTTPS (/api/update.php, /api/downloads.php) e o SHA-256 do patch
 *
 * Modos de uso:
 *   npm run release -- --bump=patch --title="Melhorias" --note="Item 1" --note="Item 2"
 *   npm run release:patch -- --bump=patch --note="Correção rápida em produção"
 *   npm run deploy:site                   (envia apenas alterações do portal website/)
 *   node scripts/publish-release.js --dry-run
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { runSftpBatch, buildAtomicUploadCommands } = require('./lib/sftpClient');
const { formatBytesPt } = require('../autoUpdater');

const ROOT = path.resolve(__dirname, '..');
const PKG_PATH = path.join(ROOT, 'package.json');
const LOCK_PATH = path.join(ROOT, 'package-lock.json');
const CHANGELOG_PATH = path.join(ROOT, 'CHANGELOG.md');
const WEBSITE_DIR = path.join(ROOT, 'website');
const CONFIG_PHP_PATH = path.join(WEBSITE_DIR, 'config.php');
const CONFIG_EXAMPLE_PATH = path.join(WEBSITE_DIR, 'config.example.php');
const WEBSITE_HTML_PATH = path.join(WEBSITE_DIR, 'index.html');
const SITEMAP_PATH = path.join(WEBSITE_DIR, 'sitemap.xml');
const DEPLOY_SECRET_PATH = path.join(ROOT, '.secrets', 'deploy.json');

function parseArgs(argv) {
  const opts = {
    bump: null,
    version: null,
    title: null,
    notes: [],
    patchOnly: false,
    siteOnly: false,
    buildOnly: false,
    skipBuild: false,
    withAssets: false,
    dryRun: false,
    noVerify: false,
    minPatchClient: null,
    baseUrl: null
  };

  for (const arg of argv) {
    if (arg === '--patch-only') opts.patchOnly = true;
    else if (arg === '--site-only') opts.siteOnly = true;
    else if (arg === '--build-only') opts.buildOnly = true;
    else if (arg === '--skip-build') opts.skipBuild = true;
    else if (arg === '--with-assets') opts.withAssets = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--no-verify') opts.noVerify = true;
    else if (arg.startsWith('--bump=')) opts.bump = arg.slice('--bump='.length).trim();
    else if (arg.startsWith('--version=')) opts.version = arg.slice('--version='.length).trim().replace(/^v/i, '');
    else if (arg.startsWith('--title=')) opts.title = arg.slice('--title='.length).trim();
    else if (arg.startsWith('--note=')) opts.notes.push(arg.slice('--note='.length).trim());
    else if (arg.startsWith('--min-patch-client=')) opts.minPatchClient = arg.slice('--min-patch-client='.length).trim().replace(/^v/i, '');
    else if (arg.startsWith('--base-url=')) opts.baseUrl = arg.slice('--base-url='.length).trim().replace(/\/+$/, '');
  }
  return opts;
}

function loadDeployConfig(opts) {
  let fileCfg = {};
  if (fs.existsSync(DEPLOY_SECRET_PATH)) {
    fileCfg = JSON.parse(fs.readFileSync(DEPLOY_SECRET_PATH, 'utf8'));
  }

  const siteUrl = (opts.baseUrl
    ? opts.baseUrl.replace(/\/releases$/, '')
    : (process.env.TT_SITE_URL || fileCfg.siteUrl || 'https://thundertools.app.br')).replace(/\/+$/, '');

  return {
    sftpHost: process.env.TT_SFTP_HOST || fileCfg.sftpHost || '181.191.200.76',
    sftpPort: Number(process.env.TT_SFTP_PORT || fileCfg.sftpPort || 2222),
    sftpUser: process.env.TT_SFTP_USER || fileCfg.sftpUser || 'thundertools',
    sftpPass: process.env.TT_SFTP_PASS || fileCfg.sftpPass || '',
    remotePublicHtml: (process.env.TT_REMOTE_PUBLIC_HTML || fileCfg.remotePublicHtml || '/thundertools/public_html').replace(/\/+$/, ''),
    siteUrl
  };
}

function bumpSemver(current, kind) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(current || '').trim());
  if (!m) throw new Error(`Versão atual inválida em package.json: ${current}`);
  let [maj, min, pat] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (kind === 'major') { maj += 1; min = 0; pat = 0; }
  else if (kind === 'minor') { min += 1; pat = 0; }
  else if (kind === 'patch') { pat += 1; }
  else throw new Error(`Tipo de bump inválido: ${kind} (use patch, minor ou major).`);
  return `${maj}.${min}.${pat}`;
}

function runStep(cmd, args) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
  const res = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: isWinCmd });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`Comando falhou (exit ${res.status}): ${cmd} ${args.join(' ')}`);
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function formatSizeMbPt(bytes) {
  const n = Number(bytes || 0);
  if (n < 1048576) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1048576).toFixed(1).replace('.', ',')} MB`;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripMarkdownToPlain(md) {
  return String(md || '')
    .replace(/^\*\*([^*]+):\*\*\s*/, '$1: ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim();
}

function markdownInlineToHtml(md) {
  let out = escapeHtml(md);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  return out;
}

function parseChangelogSections(rawMd) {
  const lines = rawMd.split(/\r?\n/);
  const sections = [];
  let current = null;

  for (const line of lines) {
    const hMatch = /^##\s+v?(\d+\.\d+\.\d+)\s*(?:[—-]\s*(.+))?$/.exec(line.trim());
    if (hMatch) {
      if (current) sections.push(current);
      current = {
        version: hMatch[1],
        title: (hMatch[2] || `Atualização v${hMatch[1]}`).trim(),
        bullets: []
      };
      continue;
    }
    if (current) {
      const bMatch = /^-\s+(.+)$/.exec(line.trim());
      if (bMatch) current.bullets.push(bMatch[1].trim());
    }
  }
  if (current) sections.push(current);
  return sections;
}

function updateAppVersionFiles(newVersion) {
  const pkgRaw = fs.readFileSync(PKG_PATH, 'utf8');
  const pkg = JSON.parse(pkgRaw);
  const oldVersion = String(pkg.version || '').trim();

  if (oldVersion !== newVersion) {
    pkg.version = newVersion;
    fs.writeFileSync(PKG_PATH, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  }

  if (fs.existsSync(LOCK_PATH)) {
    const lock = JSON.parse(fs.readFileSync(LOCK_PATH, 'utf8'));
    lock.version = newVersion;
    if (lock.packages && lock.packages['']) {
      lock.packages[''].version = newVersion;
    }
    fs.writeFileSync(LOCK_PATH, JSON.stringify(lock, null, 2) + '\n', 'utf8');
  }

  // Atualiza fallback exibido no cabeçalho/rodapé/splash/modais antes do IPC responder
  const idxHtmlPath = path.join(ROOT, 'index.html');
  let idxHtml = fs.readFileSync(idxHtmlPath, 'utf8');
  idxHtml = idxHtml.replace(
    /<span id="app-update-btn-label">v[^<]+<\/span>/,
    `<span id="app-update-btn-label">v${newVersion}</span>`
  );
  idxHtml = idxHtml.replace(
    /<span class="tt-footer-version">ThunderTools v[^<\s]+ \(Windows 64-bit\)<\/span>/,
    `<span class="tt-footer-version">ThunderTools v${newVersion} (Windows 64-bit)</span>`
  );
  fs.writeFileSync(idxHtmlPath, idxHtml, 'utf8');

  const splashHtmlPath = path.join(ROOT, 'splash.html');
  if (fs.existsSync(splashHtmlPath)) {
    let splashHtml = fs.readFileSync(splashHtmlPath, 'utf8');
    splashHtml = splashHtml.replace(
      /<span class="version-pill" id="splash-version">v[^<]+<\/span>/,
      `<span class="version-pill" id="splash-version">v${newVersion}</span>`
    );
    fs.writeFileSync(splashHtmlPath, splashHtml, 'utf8');
  }

  const rendererPath = path.join(ROOT, 'renderer.js');
  let rendererSrc = fs.readFileSync(rendererPath, 'utf8');
  rendererSrc = rendererSrc.replace(
    /(currentVersion:\s*(?:info|cachedInfo)\?\.currentVersion\s*\|\|\s*')[^']+(')/g,
    `$1${newVersion}$2`
  );
  fs.writeFileSync(rendererPath, rendererSrc, 'utf8');

  const updateModalPath = path.join(ROOT, 'updateModal.js');
  if (fs.existsSync(updateModalPath)) {
    let updModalSrc = fs.readFileSync(updateModalPath, 'utf8');
    updModalSrc = updModalSrc.replace(
      /(currentInfo\.currentVersion\s*\|\|\s*')[^']+(')/g,
      `$1${newVersion}$2`
    );
    updModalSrc = updModalSrc.replace(
      /(currentInfo\?\.currentVersion\s*\|\|\s*')[^']+(')/g,
      `$1${newVersion}$2`
    );
    fs.writeFileSync(updateModalPath, updModalSrc, 'utf8');
  }

  console.log(`[Version] Arquivos do app sincronizados: v${oldVersion} -> v${newVersion}`);
}

function ensureChangelogForVersion(version, titleArg, notesArg) {
  const raw = fs.existsSync(CHANGELOG_PATH) ? fs.readFileSync(CHANGELOG_PATH, 'utf8') : '# ThunderTools — Changelog\n\n';
  const sections = parseChangelogSections(raw);
  const existing = sections.find(s => s.version === version);

  if (existing && notesArg.length === 0 && !titleArg) {
    return sections;
  }

  const effectiveTitle = titleArg || (existing && existing.title) || 'Melhorias, correções e otimizações de sistema';
  const effectiveBullets = notesArg.length > 0
    ? notesArg
    : ((existing && existing.bullets.length > 0) ? existing.bullets : ['Melhorias gerais de desempenho, estabilidade e segurança.']);

  const blockLines = [
    `## v${version} — ${effectiveTitle}`,
    '',
    ...effectiveBullets.map(b => `- ${b}`)
  ];

  let nextRaw;
  if (existing) {
    const sectionRegex = new RegExp(`##\\s+v?${version.replace(/\./g, '\\.')}[^\\n]*\\n(?:(?!##\\s+v?\\d+\\.\\d+\\.\\d+).)*`, 's');
    nextRaw = raw.replace(sectionRegex, blockLines.join('\n') + '\n\n---\n\n');
  } else {
    const headerMatch = /^#\s+[^\n]+\n+/.exec(raw);
    const header = headerMatch ? headerMatch[0] : '# ThunderTools — Changelog\n\n';
    const rest = headerMatch ? raw.slice(header.length) : raw;
    nextRaw = `${header}${blockLines.join('\n')}\n\n---\n\n${rest.replace(/^---\s*\n+/, '')}`;
  }

  fs.writeFileSync(CHANGELOG_PATH, nextRaw.replace(/\n{3,}/g, '\n\n'), 'utf8');
  return parseChangelogSections(nextRaw);
}

function phpEscape(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'");
}

function extractDbAndSaltFromConfigPhp() {
  const fallback = {
    ipSalt: 'troque-por-um-segredo-aleatorio',
    mysql: { host: '127.0.0.1', port: 3306, name: 'thundertools_db', user: 'thundertools', pass: 'SUA_SENHA_AQUI' },
    pgsql: { host: '127.0.0.1', port: 5432, name: 'thundertools_db', user: 'thundertools', pass: 'SUA_SENHA_AQUI' },
    minPatchClientVersion: '2.1.2'
  };
  if (!fs.existsSync(CONFIG_PHP_PATH)) return fallback;

  const raw = fs.readFileSync(CONFIG_PHP_PATH, 'utf8');
  const getMatch = (re, def) => {
    const m = re.exec(raw);
    return m ? m[1] : def;
  };
  const passMatches = [...raw.matchAll(/'pass'\s*=>\s*'([^']*)'/g)].map(m => m[1]);

  return {
    ipSalt: getMatch(/'ip_salt'\s*=>\s*'([^']*)'/, fallback.ipSalt),
    mysql: {
      host: getMatch(/'mysql'[\s\S]*?'host'\s*=>\s*'([^']*)'/, fallback.mysql.host),
      port: Number(getMatch(/'mysql'[\s\S]*?'port'\s*=>\s*(\d+)/, fallback.mysql.port)),
      name: getMatch(/'mysql'[\s\S]*?'name'\s*=>\s*'([^']*)'/, fallback.mysql.name),
      user: getMatch(/'mysql'[\s\S]*?'user'\s*=>\s*'([^']*)'/, fallback.mysql.user),
      pass: passMatches[0] || fallback.mysql.pass
    },
    pgsql: {
      host: getMatch(/'pgsql'[\s\S]*?'host'\s*=>\s*'([^']*)'/, fallback.pgsql.host),
      port: Number(getMatch(/'pgsql'[\s\S]*?'port'\s*=>\s*(\d+)/, fallback.pgsql.port)),
      name: getMatch(/'pgsql'[\s\S]*?'name'\s*=>\s*'([^']*)'/, fallback.pgsql.name),
      user: getMatch(/'pgsql'[\s\S]*?'user'\s*=>\s*'([^']*)'/, fallback.pgsql.user),
      pass: passMatches[1] || passMatches[0] || fallback.pgsql.pass
    },
    minPatchClientVersion: getMatch(/'min_patch_client_version'\s*=>\s*'([^']*)'/, fallback.minPatchClientVersion)
  };
}

function readExistingReleaseFromConfigPhp() {
  if (!fs.existsSync(CONFIG_PHP_PATH)) return null;
  const raw = fs.readFileSync(CONFIG_PHP_PATH, 'utf8');
  const extractArtifact = (key) => {
    const blockRe = new RegExp(`'${key}'\\s*=>\\s*\\[([\\s\\S]*?)\\]`);
    const m = blockRe.exec(raw);
    if (!m) return null;
    const b = m[1];
    const get = (k) => {
      const km = new RegExp(`'${k}'\\s*=>\\s*(?:'([^']*)'|(\\d+))`).exec(b);
      return km ? (km[1] !== undefined ? km[1] : Number(km[2])) : null;
    };
    return {
      label: get('label'),
      filename: get('filename'),
      size_bytes: Number(get('size_bytes') || 0),
      size_label: get('size_label'),
      sha256: get('sha256'),
      url: get('url')
    };
  };
  return {
    setup: extractArtifact('setup'),
    portable: extractArtifact('portable')
  };
}

function renderConfigPhp({ siteUrl, ipSalt, db, releaseMeta, headerComment }) {
  const notesPhp = releaseMeta.notes.map(n => `            '${phpEscape(n)}',`).join('\n');
  const topComment = headerComment ? `${headerComment}\n` : '';
  return `<?php
${topComment}if (realpath(__FILE__) === realpath($_SERVER['SCRIPT_FILENAME'] ?? '')) {
    http_response_code(403);
    exit('Forbidden');
}

return [
    'site_url' => '${phpEscape(siteUrl)}',
    'ip_salt' => '${phpEscape(ipSalt)}',
    'db' => [
        'mysql' => [
            'host' => '${phpEscape(db.mysql.host)}',
            'port' => ${Number(db.mysql.port)},
            'name' => '${phpEscape(db.mysql.name)}',
            'user' => '${phpEscape(db.mysql.user)}',
            'pass' => '${phpEscape(db.mysql.pass)}',
        ],
        'pgsql' => [
            'host' => '${phpEscape(db.pgsql.host)}',
            'port' => ${Number(db.pgsql.port)},
            'name' => '${phpEscape(db.pgsql.name)}',
            'user' => '${phpEscape(db.pgsql.user)}',
            'pass' => '${phpEscape(db.pgsql.pass)}',
        ],
    ],
    'release' => [
        'version' => '${phpEscape(releaseMeta.version)}',
        'release_date' => '${phpEscape(releaseMeta.release_date)}',
        'min_electron_major' => ${Number(releaseMeta.min_electron_major)},
        'min_patch_client_version' => '${phpEscape(releaseMeta.min_patch_client_version)}',
        'notes' => [
${notesPhp}
        ],
        'patch' => [
            'available' => true,
            'filename' => '${phpEscape(releaseMeta.patch.filename)}',
            'url' => '${phpEscape(releaseMeta.patch.url)}',
            'size_bytes' => ${Number(releaseMeta.patch.size_bytes)},
            'sha256_gz' => '${phpEscape(releaseMeta.patch.sha256_gz)}',
            'sha256_asar' => '${phpEscape(releaseMeta.patch.sha256_asar)}',
        ],
        'github_repo' => 'https://github.com/Kaiqxxe/ThunderTools',
        'artifacts' => [
            'setup' => [
                'label' => '${phpEscape(releaseMeta.artifacts.setup.label)}',
                'filename' => '${phpEscape(releaseMeta.artifacts.setup.filename)}',
                'size_bytes' => ${Number(releaseMeta.artifacts.setup.size_bytes)},
                'size_label' => '${phpEscape(releaseMeta.artifacts.setup.size_label)}',
                'sha256' => '${phpEscape(releaseMeta.artifacts.setup.sha256)}',
                'url' => '${phpEscape(releaseMeta.artifacts.setup.url)}',
            ],
            'portable' => [
                'label' => '${phpEscape(releaseMeta.artifacts.portable.label)}',
                'filename' => '${phpEscape(releaseMeta.artifacts.portable.filename)}',
                'size_bytes' => ${Number(releaseMeta.artifacts.portable.size_bytes)},
                'size_label' => '${phpEscape(releaseMeta.artifacts.portable.size_label)}',
                'sha256' => '${phpEscape(releaseMeta.artifacts.portable.sha256)}',
                'url' => '${phpEscape(releaseMeta.artifacts.portable.url)}',
            ],
        ],
    ],
];
`;
}

function syncWebsiteHtml(releaseMeta, changelogSections) {
  let html = fs.readFileSync(WEBSITE_HTML_PATH, 'utf8');
  const ver = releaseMeta.version;
  const setup = releaseMeta.artifacts.setup;
  const portable = releaseMeta.artifacts.portable;

  html = html.replace(/"softwareVersion":\s*"[^"]+"/, `"softwareVersion": "${ver}"`);
  html = html.replace(/<span class="js-dl-ver">v[^<]+<\/span>/g, `<span class="js-dl-ver">v${ver}</span>`);
  html = html.replace(/<strong class="js-dl-ver"([^>]*)>v[^<]+<\/strong>/g, `<strong class="js-dl-ver"$1>v${ver}</strong>`);
  html = html.replace(/<strong id="dl-live-version">v[^<]+<\/strong>/, `<strong id="dl-live-version">v${ver}</strong>`);
  html = html.replace(/<div class="dl-card-sub" id="dl-setup-filename">[^<]+<\/div>/, `<div class="dl-card-sub" id="dl-setup-filename">${escapeHtml(setup.filename)}</div>`);
  html = html.replace(/<strong id="dl-setup-size">[^<]+<\/strong>/, `<strong id="dl-setup-size">${escapeHtml(setup.size_label)}</strong>`);
  html = html.replace(/<span class="btn-size-tag" id="hero-setup-size">[^<]+<\/span>/, `<span class="btn-size-tag" id="hero-setup-size">${escapeHtml(setup.size_label)}</span>`);
  html = html.replace(/<strong id="dl-setup-sha">[^<]+<\/strong>/, `<strong id="dl-setup-sha">${escapeHtml(setup.sha256)}</strong>`);

  html = html.replace(/<div class="dl-card-sub" id="dl-portable-filename">[^<]+<\/div>/, `<div class="dl-card-sub" id="dl-portable-filename">${escapeHtml(portable.filename)}</div>`);
  html = html.replace(/<strong id="dl-portable-size">[^<]+<\/strong>/, `<strong id="dl-portable-size">${escapeHtml(portable.size_label)}</strong>`);
  html = html.replace(/<span class="btn-size-tag" id="hero-portable-size">[^<]+<\/span>/, `<span class="btn-size-tag" id="hero-portable-size">${escapeHtml(portable.size_label)}</span>`);
  html = html.replace(/<strong id="dl-portable-sha">[^<]+<\/strong>/, `<strong id="dl-portable-sha">${escapeHtml(portable.sha256)}</strong>`);
  if (releaseMeta.patch && releaseMeta.patch.size_bytes > 0) {
    const patchSizeLabel = `~${formatSizeMbPt(releaseMeta.patch.size_bytes)}`;
    html = html.replace(/<span class="js-patch-size">[^<]+<\/span>/g, `<span class="js-patch-size">${escapeHtml(patchSizeLabel)}</span>`);
  }
  html = html.replace(
    /(const verText = data\.version \? `v\$\{data\.version\}` : ')v[^']+(';)/,
    `$1v${ver}$2`
  );

  if (Array.isArray(changelogSections) && changelogSections.length > 0) {
    const itemsHtml = changelogSections.map((sec, idx) => {
      const badge = idx === 0 ? '\n                <span class="changelog-current">Versão atual</span>' : '';
      const bulletsHtml = sec.bullets.map(b => `                <li>${markdownInlineToHtml(b)}</li>`).join('\n');
      return [
        '            <article class="changelog-item">',
        '              <div class="changelog-meta">',
        `                <span class="changelog-ver">v${escapeHtml(sec.version)}</span>${badge}`,
        '              </div>',
        `              <h3>${escapeHtml(sec.title)}</h3>`,
        '              <ul>',
        bulletsHtml,
        '              </ul>',
        '            </article>'
      ].join('\n');
    }).join('\n\n');

    html = html.replace(
      /(<div class="changelog-collapsible" id="changelog-collapsible">\s*<div class="changelog-list">)[\s\S]*?(<\/div>\s*<\/div>\s*<div class="changelog-bar-wrap">)/,
      `$1\n${itemsHtml}\n          $2`
    );

    if (changelogSections.length > 1) {
      html = html.replace(
        /<span class="toggle-count-pill" id="changelog-toggle-count">[^<]+<\/span>/,
        `<span class="toggle-count-pill" id="changelog-toggle-count">+${changelogSections.length - 1} versões</span>`
      );
    }
  }

  fs.writeFileSync(WEBSITE_HTML_PATH, html, 'utf8');

  if (fs.existsSync(SITEMAP_PATH)) {
    const today = new Date().toISOString().slice(0, 10);
    let sm = fs.readFileSync(SITEMAP_PATH, 'utf8');
    sm = sm.replace(/<lastmod>[^<]+<\/lastmod>/g, `<lastmod>${today}</lastmod>`);
    fs.writeFileSync(SITEMAP_PATH, sm, 'utf8');
  }
}

async function verifyLiveDeploy(deployCfg, releaseMeta) {
  console.log('\n[Verify] Validando publicação HTTPS ao vivo em thundertools.app.br...');
  const bust = `_=${Date.now()}`;
  const updRes = await fetch(`${deployCfg.siteUrl}/api/update.php?v=0.0.0&${bust}`, { cache: 'no-store' });
  if (!updRes.ok) throw new Error(`api/update.php retornou HTTP ${updRes.status}`);
  const updJson = await updRes.json();
  if (!updJson.ok || updJson.version !== releaseMeta.version) {
    throw new Error(`api/update.php retornou versão inesperada: ${updJson.version} (esperada ${releaseMeta.version})`);
  }
  if (!updJson.patch || updJson.patch.sha256Gz !== releaseMeta.patch.sha256_gz) {
    throw new Error('api/update.php SHA-256 diverge do patch local.');
  }

  // Baixa os bytes reais do patch via HTTPS/Cloudflare e confere SHA-256 (garante que Cloudflare não corrompeu gzip)
  const patchRes = await fetch(`${updJson.patch.url}?${bust}`, { cache: 'no-store' });
  if (!patchRes.ok) throw new Error(`Download do patch retornou HTTP ${patchRes.status} (${updJson.patch.url})`);
  const patchBuf = Buffer.from(await patchRes.arrayBuffer());
  const actualSha = crypto.createHash('sha256').update(patchBuf).digest('hex');
  if (actualSha !== releaseMeta.patch.sha256_gz) {
    throw new Error(`Patch baixado via CDN diverge no SHA-256 (esperado ${releaseMeta.patch.sha256_gz}, obtido ${actualSha}).`);
  }

  const dlRes = await fetch(`${deployCfg.siteUrl}/api/downloads.php?${bust}`, { cache: 'no-store' });
  if (!dlRes.ok) throw new Error(`api/downloads.php retornou HTTP ${dlRes.status}`);
  const dlJson = await dlRes.json();
  if (!dlJson.ok || dlJson.version !== releaseMeta.version) {
    throw new Error(`api/downloads.php versão inesperada: ${dlJson.version}`);
  }

  for (const key of ['setup', 'portable']) {
    const art = releaseMeta.artifacts && releaseMeta.artifacts[key];
    if (!art || !art.url) continue;
    const headRes = await fetch(`${art.url}?${bust}`, { method: 'HEAD', cache: 'no-store' });
    if (!headRes.ok) {
      throw new Error(`Artefato ${key} retornou HTTP ${headRes.status} (${art.url})`);
    }
    const cl = Number(headRes.headers.get('content-length') || 0);
    if (cl > 0 && art.size_bytes > 0 && cl !== art.size_bytes) {
      throw new Error(`Artefato ${key} com tamanho divergente no CDN (${cl} vs ${art.size_bytes} bytes).`);
    }
  }

  console.log(`[Verify] OK! v${releaseMeta.version} ativa, api/update.php + api/downloads.php + patch CDN (${patchBuf.length} bytes, SHA-256 verificado) + instalador/portátil OK.`);
}

function collectWebsiteUploads(remotePublicHtml, withAssets) {
  const items = [
    { localPath: path.join(WEBSITE_DIR, 'index.html'), remotePath: `${remotePublicHtml}/index.html` },
    { localPath: path.join(WEBSITE_DIR, 'download.php'), remotePath: `${remotePublicHtml}/download.php` },
    { localPath: path.join(WEBSITE_DIR, 'robots.txt'), remotePath: `${remotePublicHtml}/robots.txt` },
    { localPath: path.join(WEBSITE_DIR, 'sitemap.xml'), remotePath: `${remotePublicHtml}/sitemap.xml` },
    { localPath: path.join(WEBSITE_DIR, 'api', 'db.php'), remotePath: `${remotePublicHtml}/api/db.php` },
    { localPath: path.join(WEBSITE_DIR, 'api', 'downloads.php'), remotePath: `${remotePublicHtml}/api/downloads.php` },
    { localPath: path.join(WEBSITE_DIR, 'api', 'update.php'), remotePath: `${remotePublicHtml}/api/update.php` }
  ];

  if (withAssets) {
    const assetsDir = path.join(WEBSITE_DIR, 'assets');
    if (fs.existsSync(assetsDir)) {
      for (const name of fs.readdirSync(assetsDir)) {
        const full = path.join(assetsDir, name);
        if (fs.statSync(full).isFile()) {
          items.push({ localPath: full, remotePath: `${remotePublicHtml}/assets/${name}` });
        }
      }
    }
  }

  return items.filter(it => fs.existsSync(it.localPath));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const deployCfg = loadDeployConfig(opts);
  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
  let targetVersion = String(pkg.version || '2.1.3').trim();

  if (opts.version) {
    if (!/^\d+\.\d+\.\d+$/.test(opts.version)) {
      throw new Error(`Versão inválida: ${opts.version} (use formato X.Y.Z).`);
    }
    targetVersion = opts.version;
  } else if (opts.bump) {
    targetVersion = bumpSemver(targetVersion, opts.bump);
  }

  console.log('==============================================================');
  console.log(`ThunderTools Release Manager — v${targetVersion}`);
  console.log(`Modo: ${opts.siteOnly ? 'Somente Website' : (opts.patchOnly ? 'Patch Leve (.asar.gz) + Website' : 'Release Completo (Patch + Setup + Portatil + Website)')}${opts.dryRun ? ' [DRY-RUN]' : ''}`);
  console.log('==============================================================');

  if (!opts.siteOnly) {
    if (!opts.dryRun) {
      updateAppVersionFiles(targetVersion);
    }

    const changelogSections = opts.dryRun
      ? parseChangelogSections(fs.readFileSync(CHANGELOG_PATH, 'utf8'))
      : ensureChangelogForVersion(targetVersion, opts.title, opts.notes);

    const activeSection = changelogSections.find(s => s.version === targetVersion) || changelogSections[0];
    const releaseNotesPlain = (opts.notes.length > 0 ? opts.notes : (activeSection?.bullets || []))
      .map(stripMarkdownToPlain)
      .filter(Boolean)
      .slice(0, 8);

    const patchLocalPath = path.join(ROOT, 'dist', `ThunderTools-patch-${targetVersion}.asar.gz`);
    const patchManifestPath = path.join(ROOT, 'dist', `patch-manifest-${targetVersion}.json`);
    const setupLocalPath = path.join(ROOT, 'dist', `ThunderTools Setup ${targetVersion}.exe`);
    const portableLocalPath = path.join(ROOT, 'dist', `ThunderTools ${targetVersion}.exe`);

    const releaseBaseUrl = `${deployCfg.siteUrl}/releases`;
    const patchRemoteName = `ThunderTools-patch-${targetVersion}.asar.gz`;
    const setupRemoteName = `ThunderTools.Setup.${targetVersion}.exe`;
    const portableRemoteName = `ThunderTools.${targetVersion}.exe`;

    if (!opts.skipBuild && !opts.dryRun) {
      if (opts.patchOnly) {
        runStep(process.execPath, [path.join(ROOT, 'scripts', 'build-patch.js'), `--base-url=${releaseBaseUrl}`]);
      } else {
        // Build único para garantir exatamente o mesmo app.asar entre patch, portátil e instalador
        const unpackedExe = path.join(ROOT, 'dist', 'win-unpacked', 'ThunderTools.exe');
        if (process.platform === 'win32' && fs.existsSync(unpackedExe)) {
          const checkLock = spawnSync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', `if (Get-Process -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -eq '${unpackedExe.replace(/'/g, "''")}' } catch { $false } }) { exit 2 }`],
            { windowsHide: true }
          );
          if (checkLock.status === 2) {
            throw new Error(`Feche o processo em execução ${unpackedExe} antes de compilar a release.`);
          }
        }
        runStep(process.execPath, [path.join(ROOT, 'scripts', 'seal-ai-key.js'), '--require-key']);
        const ebBin = process.platform === 'win32'
          ? path.join(ROOT, 'node_modules', '.bin', 'electron-builder.cmd')
          : path.join(ROOT, 'node_modules', '.bin', 'electron-builder');
        runStep(ebBin, ['--win', 'dir', 'portable', '--x64']);
        runStep(process.execPath, [path.join(ROOT, 'scripts', 'build-patch.js'), '--from-existing', `--base-url=${releaseBaseUrl}`]);
        runStep(process.execPath, [path.join(ROOT, 'scripts', 'build-custom-installer.js'), '--force-zip']);
      }
    }

    if (opts.dryRun) {
      console.log('[Dry-Run] Nenhum build/arquivo remoto foi alterado.');
      console.log(`  Patch alvo:    ${releaseBaseUrl}/${patchRemoteName}`);
      console.log(`  Setup alvo:    ${releaseBaseUrl}/${setupRemoteName}`);
      console.log(`  Portable alvo: ${releaseBaseUrl}/${portableRemoteName}`);
      console.log(`  SFTP destino:  ${deployCfg.sftpUser}@${deployCfg.sftpHost}:${deployCfg.sftpPort}${deployCfg.remotePublicHtml}`);
      return;
    }

    if (!fs.existsSync(patchLocalPath) || !fs.existsSync(patchManifestPath)) {
      throw new Error(`Patch ou manifesto não encontrado em dist/ para v${targetVersion}.`);
    }

    const patchManifest = JSON.parse(fs.readFileSync(patchManifestPath, 'utf8'));
    const winUnpackedAsar = path.join(ROOT, 'dist', 'win-unpacked', 'resources', 'app.asar');
    if (fs.existsSync(winUnpackedAsar)) {
      const unpackedSha = sha256File(winUnpackedAsar);
      if (unpackedSha !== patchManifest.patch.sha256_asar) {
        throw new Error(`app.asar de dist/win-unpacked (${unpackedSha}) diverge do patch (${patchManifest.patch.sha256_asar}).`);
      }
    }
    const existingArtifacts = readExistingReleaseFromConfigPhp();
    const binariesToUpload = [
      { localPath: patchLocalPath, remotePath: `${deployCfg.remotePublicHtml}/releases/${patchRemoteName}` }
    ];

    let setupMeta = existingArtifacts?.setup;
    if (!opts.patchOnly || fs.existsSync(setupLocalPath)) {
      if (!fs.existsSync(setupLocalPath)) {
        throw new Error(`Instalador não encontrado: ${setupLocalPath}`);
      }
      const sz = fs.statSync(setupLocalPath).size;
      setupMeta = {
        label: 'Instalador Oficial (Personalizado)',
        filename: setupRemoteName,
        size_bytes: sz,
        size_label: formatSizeMbPt(sz),
        sha256: sha256File(setupLocalPath),
        url: `${releaseBaseUrl}/${setupRemoteName}`
      };
      binariesToUpload.push({ localPath: setupLocalPath, remotePath: `${deployCfg.remotePublicHtml}/releases/${setupRemoteName}` });
    } else {
      console.log(`[Aviso] --patch-only: Setup mantido em ${setupMeta?.filename || 'anterior'}.`);
    }

    let portableMeta = existingArtifacts?.portable;
    if (!opts.patchOnly || fs.existsSync(portableLocalPath)) {
      if (!fs.existsSync(portableLocalPath)) {
        throw new Error(`Executável portátil não encontrado: ${portableLocalPath}`);
      }
      const sz = fs.statSync(portableLocalPath).size;
      portableMeta = {
        label: 'Versão Portátil (Sem Instalação)',
        filename: portableRemoteName,
        size_bytes: sz,
        size_label: formatSizeMbPt(sz),
        sha256: sha256File(portableLocalPath),
        url: `${releaseBaseUrl}/${portableRemoteName}`
      };
      binariesToUpload.push({ localPath: portableLocalPath, remotePath: `${deployCfg.remotePublicHtml}/releases/${portableRemoteName}` });
    } else {
      console.log(`[Aviso] --patch-only: Portátil mantido em ${portableMeta?.filename || 'anterior'}.`);
    }

    const credInfo = extractDbAndSaltFromConfigPhp();
    const releaseMeta = {
      version: targetVersion,
      release_date: patchManifest.release_date || new Date().toISOString().slice(0, 10),
      min_electron_major: patchManifest.min_electron_major || 28,
      min_patch_client_version: opts.minPatchClient || credInfo.minPatchClientVersion || '2.1.2',
      notes: releaseNotesPlain.length ? releaseNotesPlain : ['Melhorias gerais de desempenho e estabilidade.'],
      patch: {
        filename: patchRemoteName,
        url: `${releaseBaseUrl}/${patchRemoteName}`,
        size_bytes: patchManifest.patch.size_bytes,
        sha256_gz: patchManifest.patch.sha256_gz,
        sha256_asar: patchManifest.patch.sha256_asar
      },
      artifacts: {
        setup: setupMeta,
        portable: portableMeta
      }
    };

    // Sincroniza website/config.php, website/config.example.php e website/index.html
    fs.writeFileSync(
      CONFIG_PHP_PATH,
      renderConfigPhp({ siteUrl: deployCfg.siteUrl, ipSalt: credInfo.ipSalt, db: credInfo, releaseMeta }),
      'utf8'
    );
    fs.writeFileSync(
      CONFIG_EXAMPLE_PATH,
      renderConfigPhp({
        siteUrl: deployCfg.siteUrl,
        ipSalt: 'troque-por-um-segredo-aleatorio',
        db: {
          mysql: { ...credInfo.mysql, pass: 'SUA_SENHA_AQUI' },
          pgsql: { ...credInfo.pgsql, pass: 'SUA_SENHA_AQUI' }
        },
        releaseMeta,
        headerComment: '/**\n * Modelo de configuração do portal ThunderTools (thundertools.app.br).\n * Copie este arquivo para config.php no servidor e preencha as credenciais reais.\n * IMPORTANTE: nunca versione config.php no GitHub!\n */'
      }),
      'utf8'
    );
    syncWebsiteHtml(releaseMeta, changelogSections);

    if (opts.buildOnly) {
      console.log(`\n[Build-Only] Artefatos, manifesto e landing page preparados localmente para v${targetVersion} (upload SFTP ignorado).`);
      return;
    }

    const webUploads = collectWebsiteUploads(deployCfg.remotePublicHtml, opts.withAssets);
    // config.php vai POR ÚLTIMO para que a API só anuncie a nova versão depois dos binários prontos!
    const allUploads = [
      ...binariesToUpload,
      ...webUploads,
      { localPath: CONFIG_PHP_PATH, remotePath: `${deployCfg.remotePublicHtml}/config.php` }
    ];

    if (!deployCfg.sftpPass) {
      throw new Error('Senha SFTP não configurada (.secrets/deploy.json ou TT_SFTP_PASS).');
    }

    console.log(`\n[SFTP] Enviando ${allUploads.length} arquivo(s) para ${deployCfg.sftpHost}:${deployCfg.sftpPort}${deployCfg.remotePublicHtml}...`);
    const sftpCmds = buildAtomicUploadCommands(allUploads, deployCfg.remotePublicHtml);
    runSftpBatch(
      { host: deployCfg.sftpHost, port: deployCfg.sftpPort, user: deployCfg.sftpUser, password: deployCfg.sftpPass },
      sftpCmds
    );
    console.log('[SFTP] Upload atômico concluído com sucesso.');

    if (!opts.noVerify) {
      await verifyLiveDeploy(deployCfg, releaseMeta);
    }

    console.log(`\n[Concluído] ThunderTools v${targetVersion} (${formatBytesPt(releaseMeta.patch.size_bytes)} patch) publicado em ${deployCfg.siteUrl}!`);
    return;
  }

  // Modo --site-only
  const webUploads = collectWebsiteUploads(deployCfg.remotePublicHtml, opts.withAssets);
  if (fs.existsSync(CONFIG_PHP_PATH)) {
    webUploads.push({ localPath: CONFIG_PHP_PATH, remotePath: `${deployCfg.remotePublicHtml}/config.php` });
  }

  if (opts.dryRun) {
    console.log('[Dry-Run] Arquivos que seriam enviados (--site-only):');
    webUploads.forEach(u => console.log(`  ${path.relative(ROOT, u.localPath)} -> ${u.remotePath}`));
    return;
  }

  if (!deployCfg.sftpPass) {
    throw new Error('Senha SFTP não configurada (.secrets/deploy.json ou TT_SFTP_PASS).');
  }

  console.log(`\n[SFTP] Enviando ${webUploads.length} arquivo(s) do portal para ${deployCfg.sftpHost}:${deployCfg.sftpPort}...`);
  const sftpCmds = buildAtomicUploadCommands(webUploads, deployCfg.remotePublicHtml);
  runSftpBatch(
    { host: deployCfg.sftpHost, port: deployCfg.sftpPort, user: deployCfg.sftpUser, password: deployCfg.sftpPass },
    sftpCmds
  );
  console.log('[SFTP] Portal atualizado em produção com sucesso!');
}

main().catch((err) => {
  console.error(`\n[Erro] ${err.message}`);
  process.exit(1);
});
