/**
 * Gera os ativos visuais oficiais do executável e do instalador NSIS do ThunderTools:
 *  - icon.ico (multi-resolução: 16, 24, 32, 48, 64, 128, 256 px — preservando a arte original)
 *  - website/assets/icon.ico (cópia sincronizada do ícone multi-resolução)
 *  - build/installerIcon.ico (arte original + badge oficial de instalação, 7 resoluções)
 *  - build/uninstallerIcon.ico (arte original + badge de desinstalação, 7 resoluções)
 *  - build/installerSidebar.bmp (164x314, BMP 24-bit sem compressão)
 *  - build/uninstallerSidebar.bmp (164x314, BMP 24-bit sem compressão)
 *  - build/installerHeader.bmp (150x57, BMP 24-bit sem compressão)
 *
 * Executar via Node:
 *   node -e "const {spawnSync}=require('child_process');const e=require('electron');const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;process.exit(spawnSync(e,['scripts/build-installer-assets.js'],{env,stdio:'inherit'}).status??1)"
 */

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('force-device-scale-factor', '1');

const ROOT = path.resolve(__dirname, '..');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version || '1.1.1';

const SOURCE_ICON_PATH = path.join(ROOT, 'assets', 'app-icon-256.png');
const BUILD_DIR = path.join(ROOT, 'build');
const FONTS_CSS_URL = 'file:///' + path.join(ROOT, 'assets', 'fonts', 'fonts.css').replace(/\\/g, '/');

const previewIdx = process.argv.indexOf('--preview-dir');
const PREVIEW_DIR = previewIdx >= 0 && process.argv[previewIdx + 1]
  ? path.resolve(process.argv[previewIdx + 1])
  : null;

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function ensureUtf8BomCrlf(filePath) {
  if (!fs.existsSync(filePath)) return;
  let text = fs.readFileSync(filePath, 'utf8');
  text = text.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\r\n');
  const bom = Buffer.from([0xEF, 0xBB, 0xBF]);
  fs.writeFileSync(filePath, Buffer.concat([bom, Buffer.from(text, 'utf8')]));
}

/**
 * Converte buffer BGRA top-down (nativeImage.toBitmap()) em BMP 24-bit padrão Windows (bottom-up, BI_RGB).
 */
function bgraToBmp24(bgraBuf, width, height) {
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelDataSize = rowStride * height;
  const fileSize = 54 + pixelDataSize;
  const out = Buffer.alloc(fileSize);

  // BITMAPFILEHEADER (14 bytes)
  out.write('BM', 0, 'ascii');
  out.writeUInt32LE(fileSize, 2);
  out.writeUInt32LE(0, 6);
  out.writeUInt32LE(54, 10);

  // BITMAPINFOHEADER (40 bytes)
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22); // positivo = bottom-up
  out.writeUInt16LE(1, 26);     // planes
  out.writeUInt16LE(24, 28);    // 24 bpp
  out.writeUInt32LE(0, 30);     // BI_RGB
  out.writeUInt32LE(pixelDataSize, 34);
  out.writeInt32LE(2835, 38);   // ~72 DPI X
  out.writeInt32LE(2835, 42);   // ~72 DPI Y
  out.writeUInt32LE(0, 46);
  out.writeUInt32LE(0, 50);

  for (let bmpY = 0; bmpY < height; bmpY++) {
    const srcY = height - 1 - bmpY;
    const dstRow = 54 + bmpY * rowStride;
    for (let x = 0; x < width; x++) {
      const s = (srcY * width + x) * 4;
      const d = dstRow + x * 3;
      out[d] = bgraBuf[s];         // B
      out[d + 1] = bgraBuf[s + 1]; // G
      out[d + 2] = bgraBuf[s + 2]; // R
    }
  }
  return out;
}

/**
 * Converte buffer BGRA (premultiplied do Skia/Chromium) em entrada DIB 32-bit + máscara AND 1-bit para arquivo .ICO.
 */
function bgraToIcoDibEntry(bgraBuf, size) {
  const xorSize = size * size * 4;
  const andStride = Math.ceil(size / 32) * 4;
  const andSize = andStride * size;
  const buf = Buffer.alloc(40 + xorSize + andSize);

  // BITMAPINFOHEADER (40 bytes)
  buf.writeUInt32LE(40, 0);
  buf.writeInt32LE(size, 4);
  buf.writeInt32LE(size * 2, 8); // XOR + AND = 2x height
  buf.writeUInt16LE(1, 12);
  buf.writeUInt16LE(32, 14);
  buf.writeUInt32LE(0, 16); // BI_RGB
  buf.writeUInt32LE(xorSize + andSize, 20);

  const xorOffset = 40;
  const andOffset = 40 + xorSize;

  for (let bmpY = 0; bmpY < size; bmpY++) {
    const srcY = size - 1 - bmpY;
    for (let x = 0; x < size; x++) {
      const s = (srcY * size + x) * 4;
      const a = bgraBuf[s + 3];
      let b = bgraBuf[s];
      let g = bgraBuf[s + 1];
      let r = bgraBuf[s + 2];

      // Desfaz premultiplied alpha do Skia para bordas limpas em fundos claros e escuros
      if (a > 0 && a < 255) {
        b = Math.min(255, Math.round((b * 255) / a));
        g = Math.min(255, Math.round((g * 255) / a));
        r = Math.min(255, Math.round((r * 255) / a));
      } else if (a === 0) {
        b = 0; g = 0; r = 0;
      }

      const d = xorOffset + (bmpY * size + x) * 4;
      buf[d] = b;
      buf[d + 1] = g;
      buf[d + 2] = r;
      buf[d + 3] = a;

      if (a < 128) {
        const maskByte = andOffset + bmpY * andStride + (x >> 3);
        buf[maskByte] |= (0x80 >> (x & 7));
      }
    }
  }
  return buf;
}

/**
 * Monta um arquivo .ICO multi-resolução válido (DIB 32-bit para <=128px e PNG para 256px).
 */
function buildIcoFile(entries) {
  const count = entries.length;
  const headerSize = 6 + count * 16;
  const totalSize = headerSize + entries.reduce((sum, e) => sum + e.data.length, 0);
  const out = Buffer.alloc(totalSize);

  out.writeUInt16LE(0, 0);     // reserved
  out.writeUInt16LE(1, 2);     // type = 1 (ICO)
  out.writeUInt16LE(count, 4); // image count

  let offset = headerSize;
  entries.forEach((entry, idx) => {
    const dir = 6 + idx * 16;
    const dim = entry.size >= 256 ? 0 : entry.size;
    out[dir] = dim;
    out[dir + 1] = dim;
    out[dir + 2] = 0;
    out[dir + 3] = 0;
    out.writeUInt16LE(1, dir + 4);  // planes
    out.writeUInt16LE(32, dir + 6); // bpp
    out.writeUInt32LE(entry.data.length, dir + 8);
    out.writeUInt32LE(offset, dir + 12);
    entry.data.copy(out, offset);
    offset += entry.data.length;
  });

  return out;
}

let sharedWin = null;
function getRenderWindow() {
  if (!sharedWin || sharedWin.isDestroyed()) {
    sharedWin = new BrowserWindow({
      width: 520,
      height: 360,
      show: false,
      frame: false,
      transparent: true,
      enableLargerThanScreen: true,
      useContentSize: true,
      backgroundColor: '#00000000',
      webPreferences: {
        offscreen: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    });
  }
  return sharedWin;
}

let renderSeq = 0;
async function renderHtml(html, width, height) {
  const win = getRenderWindow();
  const tempHtml = path.join(BUILD_DIR, `_tmp_render_${++renderSeq}.html`);
  fs.writeFileSync(tempHtml, html, 'utf8');

  try {
    await win.loadFile(tempHtml);
    await win.webContents.executeJavaScript('document.fonts ? document.fonts.ready : Promise.resolve()');
    await new Promise((r) => setTimeout(r, 90));
    const image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
    const size = image.getSize();
    const finalImg = (size.width !== width || size.height !== height)
      ? image.resize({ width, height, quality: 'best' })
      : image;
    return {
      bitmap: finalImg.toBitmap(),
      png: finalImg.toPNG()
    };
  } finally {
    try { fs.unlinkSync(tempHtml); } catch (_) {}
  }
}

async function renderSplashPreview(filePath, width, height) {
  const win = getRenderWindow();
  await win.loadFile(filePath);
  await win.webContents.executeJavaScript('document.fonts ? document.fonts.ready : Promise.resolve()');
  await new Promise((r) => setTimeout(r, 150));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
  return image.toPNG();
}

function getIconDataUri() {
  const pngBuf = fs.readFileSync(SOURCE_ICON_PATH);
  return 'data:image/png;base64,' + pngBuf.toString('base64');
}

function htmlSidebarInstaller(iconDataUri) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<link rel="stylesheet" href="${FONTS_CSS_URL}" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: transparent; overflow: hidden; }
  .canvas {
    width: 164px;
    height: 314px;
    overflow: hidden;
    font-family: 'Poppins', 'Segoe UI', sans-serif;
    color: #f8fafc;
    background:
      radial-gradient(ellipse 115% 52% at 50% 24%, rgba(99, 102, 241, 0.34), transparent 72%),
      radial-gradient(ellipse 90% 45% at 50% 95%, rgba(79, 70, 229, 0.22), transparent 72%),
      linear-gradient(175deg, #070a17 0%, #0e142d 48%, #161840 100%);
    position: relative;
  }
  .grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgba(129, 140, 248, 0.065) 1px, transparent 1px),
      linear-gradient(90deg, rgba(129, 140, 248, 0.065) 1px, transparent 1px);
    background-size: 20px 20px;
    mask-image: linear-gradient(180deg, rgba(0,0,0,0.8) 0%, rgba(0,0,0,0.18) 85%, transparent 100%);
    -webkit-mask-image: linear-gradient(180deg, rgba(0,0,0,0.8) 0%, rgba(0,0,0,0.18) 85%, transparent 100%);
  }
  .top-bar {
    position: absolute;
    top: 0; left: 0; right: 0;
    height: 3.5px;
    background: linear-gradient(90deg, #4f46e5, #818cf8, #6366f1);
  }
  .right-edge {
    position: absolute;
    top: 0; right: 0; bottom: 0;
    width: 1px;
    background: linear-gradient(180deg, rgba(129, 140, 248, 0.4), rgba(99, 102, 241, 0.15));
  }
  .wrap {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    padding: 20px 13px 13px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
  }
  .hero {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }
  .icon-box {
    width: 64px;
    height: 64px;
    border-radius: 16px;
    padding: 4px;
    background: linear-gradient(145deg, rgba(129, 140, 248, 0.45), rgba(79, 70, 229, 0.14));
    box-shadow:
      0 10px 24px rgba(15, 23, 82, 0.65),
      0 0 22px rgba(99, 102, 241, 0.35);
    margin-bottom: 11px;
  }
  .icon-box img {
    width: 100%;
    height: 100%;
    border-radius: 12px;
    display: block;
  }
  h1 {
    font-size: 16.5px;
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.15;
    color: #ffffff;
  }
  .badge {
    margin-top: 6px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 8.5px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: #c7d2fe;
    background: rgba(99, 102, 241, 0.22);
    border: 1px solid rgba(129, 140, 248, 0.4);
    border-radius: 999px;
    padding: 2.5px 9px;
  }
  .badge-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #10b981;
  }
  .divider {
    width: 100%;
    height: 1px;
    background: linear-gradient(90deg, transparent, rgba(129, 140, 248, 0.35), transparent);
  }
  .features {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 2px;
  }
  .feat {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 9.5px;
    font-weight: 500;
    color: #dbe4ff;
    line-height: 1.2;
  }
  .feat svg {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
    color: #10b981;
  }
  .footer {
    width: 100%;
    background: rgba(15, 23, 42, 0.65);
    border: 1px solid rgba(129, 140, 248, 0.28);
    border-radius: 9px;
    padding: 6.5px 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    font-size: 9px;
    font-weight: 600;
    color: #c7d2fe;
    letter-spacing: 0.01em;
  }
  .footer svg {
    width: 11px;
    height: 11px;
    color: #818cf8;
    flex-shrink: 0;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="grid"></div>
    <div class="top-bar"></div>
    <div class="right-edge"></div>
    <div class="wrap">
      <div class="hero">
        <div class="icon-box">
          <img src="${iconDataUri}" alt="ThunderTools" />
        </div>
        <h1>ThunderTools</h1>
        <div class="badge"><span class="badge-dot"></span>v${VERSION} • Oficial</div>
      </div>

      <div class="divider"></div>

      <div class="features">
        <div class="feat">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" stroke="rgba(16,185,129,0.45)" fill="rgba(16,185,129,0.14)"/><path d="m8.5 12.5 2.3 2.3 4.8-5.2"/></svg>
          <span>Diagnóstico Seguro</span>
        </div>
        <div class="feat">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" stroke="rgba(16,185,129,0.45)" fill="rgba(16,185,129,0.14)"/><path d="m8.5 12.5 2.3 2.3 4.8-5.2"/></svg>
          <span>Telemetria Real</span>
        </div>
        <div class="feat">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" stroke="rgba(16,185,129,0.45)" fill="rgba(16,185,129,0.14)"/><path d="m8.5 12.5 2.3 2.3 4.8-5.2"/></svg>
          <span>Zero Anúncios</span>
        </div>
      </div>

      <div class="footer">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
          <path d="m9 12 2 2 4-4"/>
        </svg>
        <span>thundertools.app.br</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function htmlSidebarUninstaller(iconDataUri) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<link rel="stylesheet" href="${FONTS_CSS_URL}" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: transparent; overflow: hidden; }
  .canvas {
    width: 164px;
    height: 314px;
    overflow: hidden;
    font-family: 'Poppins', 'Segoe UI', sans-serif;
    color: #f8fafc;
    background:
      radial-gradient(ellipse 110% 48% at 50% 24%, rgba(244, 63, 94, 0.18), transparent 72%),
      radial-gradient(ellipse 90% 45% at 50% 95%, rgba(99, 102, 241, 0.14), transparent 72%),
      linear-gradient(175deg, #090c18 0%, #131626 52%, #191a2e 100%);
    position: relative;
  }
  .top-bar {
    position: absolute;
    top: 0; left: 0; right: 0;
    height: 3.5px;
    background: linear-gradient(90deg, #64748b, #f43f5e, #64748b);
  }
  .right-edge {
    position: absolute;
    top: 0; right: 0; bottom: 0;
    width: 1px;
    background: rgba(148, 163, 184, 0.25);
  }
  .wrap {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    padding: 22px 13px 13px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    text-align: center;
  }
  .hero {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .icon-box {
    width: 60px;
    height: 60px;
    border-radius: 15px;
    padding: 4px;
    background: rgba(148, 163, 184, 0.18);
    border: 1px solid rgba(148, 163, 184, 0.28);
    margin-bottom: 11px;
  }
  .icon-box img {
    width: 100%;
    height: 100%;
    border-radius: 11px;
    display: block;
  }
  h1 {
    font-size: 16px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #f8fafc;
  }
  .badge {
    margin-top: 6px;
    font-size: 8.5px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #fda4af;
    background: rgba(244, 63, 94, 0.15);
    border: 1px solid rgba(244, 63, 94, 0.35);
    border-radius: 999px;
    padding: 2.5px 9px;
  }
  .note {
    font-size: 9.5px;
    line-height: 1.45;
    color: #94a3b8;
    padding: 10px 8px;
    border-radius: 10px;
    background: rgba(15, 23, 42, 0.45);
    border: 1px solid rgba(148, 163, 184, 0.16);
  }
  .footer {
    width: 100%;
    padding: 6.5px 8px;
    border-radius: 9px;
    background: rgba(15, 23, 42, 0.6);
    border: 1px solid rgba(148, 163, 184, 0.22);
    font-size: 9px;
    font-weight: 600;
    color: #cbd5e1;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="top-bar"></div>
    <div class="right-edge"></div>
    <div class="wrap">
      <div class="hero">
        <div class="icon-box">
          <img src="${iconDataUri}" alt="ThunderTools" />
        </div>
        <h1>ThunderTools</h1>
        <div class="badge">Desinstalação</div>
      </div>

      <div class="note">
        Remoção limpa dos arquivos e atalhos sem alterar seus dados pessoais.
      </div>

      <div class="footer">thundertools.app.br</div>
    </div>
  </div>
</body>
</html>`;
}

function htmlHeaderBanner(iconDataUri) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<link rel="stylesheet" href="${FONTS_CSS_URL}" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: transparent; overflow: hidden; }
  .canvas {
    width: 150px;
    height: 57px;
    overflow: hidden;
    background: #ffffff;
    font-family: 'Poppins', 'Segoe UI', sans-serif;
    position: relative;
    display: flex;
    align-items: center;
    padding: 0 11px 0 8px;
  }
  .accent-right {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 4px;
    background: linear-gradient(180deg, #4f46e5 0%, #6366f1 60%, #818cf8 100%);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
  }
  .icon {
    width: 31px;
    height: 31px;
    border-radius: 7.5px;
    overflow: hidden;
    box-shadow: 0 2px 6px rgba(30, 27, 75, 0.24);
    flex-shrink: 0;
  }
  .icon img {
    width: 100%;
    height: 100%;
    display: block;
  }
  .txt {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
  }
  .title {
    font-size: 12px;
    font-weight: 700;
    color: #0f172a;
    line-height: 1.15;
    letter-spacing: -0.02em;
    white-space: nowrap;
  }
  .sub {
    font-size: 8.2px;
    font-weight: 600;
    color: #4f46e5;
    line-height: 1.25;
    margin-top: 1px;
    white-space: nowrap;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="accent-right"></div>
    <div class="row">
      <div class="icon">
        <img src="${iconDataUri}" alt="ThunderTools" />
      </div>
      <div class="txt">
        <div class="title">ThunderTools</div>
        <div class="sub">v${VERSION} • Oficial</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function htmlIconVariant(iconDataUri, size, variant) {
  if (variant === 'app') {
    return `<!DOCTYPE html><html><head><style>
      * { margin: 0; padding: 0; }
      html, body { background: transparent; overflow: hidden; }
      .canvas { width: ${size}px; height: ${size}px; position: relative; overflow: hidden; }
      img { width: ${size}px; height: ${size}px; display: block; image-rendering: auto; }
    </style></head><body><div class="canvas"><img src="${iconDataUri}" /></div></body></html>`;
  }

  const isInstall = variant === 'installer';
  const insetPx = size >= 48 ? Math.round(size * 0.025) : 0;
  const mainPx = Math.round(size * 0.86);
  const badgePx = Math.max(8, Math.round(size * (size <= 24 ? 0.54 : 0.44)));
  const borderPx = Math.max(1, Math.round(size * 0.042));
  const bgGrad = isInstall
    ? 'linear-gradient(145deg, #10b981 0%, #059669 100%)'
    : 'linear-gradient(145deg, #f43f5e 0%, #be123c 100%)';

  const glyphSvg = isInstall
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="${size <= 24 ? 3.4 : 2.8}" stroke-linecap="round" stroke-linejoin="round" style="width:62%;height:62%;display:block;">
         <path d="M12 4v12"/>
         <path d="m7 11 5 5 5-5"/>
         <path d="M6 19h12"/>
       </svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="${size <= 24 ? 3.4 : 2.8}" stroke-linecap="round" stroke-linejoin="round" style="width:56%;height:56%;display:block;">
         <path d="M6 6l12 12"/>
         <path d="M18 6 6 18"/>
       </svg>`;

  return `<!DOCTYPE html><html><head><style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { background: transparent; overflow: hidden; }
    .canvas {
      width: ${size}px;
      height: ${size}px;
      position: relative;
      overflow: hidden;
    }
    .base {
      position: absolute;
      top: ${insetPx}px;
      left: ${insetPx}px;
      width: ${mainPx}px;
      height: ${mainPx}px;
      display: block;
    }
    .badge {
      position: absolute;
      right: ${insetPx}px;
      bottom: ${insetPx}px;
      width: ${badgePx}px;
      height: ${badgePx}px;
      border-radius: 50%;
      background: ${bgGrad};
      border: ${borderPx}px solid #ffffff;
      box-shadow: 0 ${Math.max(1, Math.round(size * 0.015))}px ${Math.max(2, Math.round(size * 0.04))}px rgba(2, 6, 23, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
    }
  </style></head><body>
    <div class="canvas">
      <img class="base" src="${iconDataUri}" />
      <div class="badge">${glyphSvg}</div>
    </div>
  </body></html>`;
}

async function generateMultiResIco(iconDataUri, variant, outPath, previewName) {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const entries = [];
  let preview256 = null;

  for (const size of sizes) {
    if (variant === 'app' && size === 256) {
      const origPng = fs.readFileSync(SOURCE_ICON_PATH);
      entries.push({ size: 256, data: origPng });
      preview256 = origPng;
      continue;
    }

    const rendered = await renderHtml(htmlIconVariant(iconDataUri, size, variant), size, size);
    if (size === 256) {
      entries.push({ size: 256, data: rendered.png });
      preview256 = rendered.png;
    } else {
      entries.push({ size, data: bgraToIcoDibEntry(rendered.bitmap, size) });
    }
  }

  const icoBuf = buildIcoFile(entries);
  fs.writeFileSync(outPath, icoBuf);
  if (PREVIEW_DIR && preview256 && previewName) {
    fs.writeFileSync(path.join(PREVIEW_DIR, previewName), preview256);
  }
  console.log(`Generated ${path.relative(ROOT, outPath)} (${entries.length} sizes: ${sizes.join(', ')}, ${icoBuf.length} bytes)`);
}

async function main() {
  ensureDir(BUILD_DIR);
  if (PREVIEW_DIR) ensureDir(PREVIEW_DIR);

  // Limpa eventuais restos de arquivos temporários de execução anterior
  for (const f of fs.readdirSync(BUILD_DIR)) {
    if (f.startsWith('_tmp_render_') && f.endsWith('.html')) {
      try { fs.unlinkSync(path.join(BUILD_DIR, f)); } catch (_) {}
    }
  }

  if (!fs.existsSync(SOURCE_ICON_PATH)) {
    throw new Error(`Missing source icon PNG at ${SOURCE_ICON_PATH}`);
  }

  // Garante UTF-8 com BOM + CRLF nos arquivos NSIS/Licença para acentuação perfeita em PT-BR
  ensureUtf8BomCrlf(path.join(BUILD_DIR, 'installer.nsh'));
  ensureUtf8BomCrlf(path.join(BUILD_DIR, 'license_pt.txt'));

  const iconDataUri = getIconDataUri();

  // 1. Ícones multi-resolução (7 tamanhos: 16..256)
  const mainIcoPath = path.join(ROOT, 'icon.ico');
  await generateMultiResIco(iconDataUri, 'app', mainIcoPath, 'preview_icon_app.png');
  fs.copyFileSync(mainIcoPath, path.join(ROOT, 'website', 'assets', 'icon.ico'));
  console.log('Synced website/assets/icon.ico');

  await generateMultiResIco(iconDataUri, 'installer', path.join(BUILD_DIR, 'installerIcon.ico'), 'preview_icon_installer.png');
  await generateMultiResIco(iconDataUri, 'uninstaller', path.join(BUILD_DIR, 'uninstallerIcon.ico'), 'preview_icon_uninstaller.png');

  // 2. BMPs 24-bit do Instalador NSIS
  const sidebarInstall = await renderHtml(htmlSidebarInstaller(iconDataUri), 164, 314);
  const sidebarInstallBmp = bgraToBmp24(sidebarInstall.bitmap, 164, 314);
  fs.writeFileSync(path.join(BUILD_DIR, 'installerSidebar.bmp'), sidebarInstallBmp);
  if (PREVIEW_DIR) fs.writeFileSync(path.join(PREVIEW_DIR, 'preview_installerSidebar.png'), sidebarInstall.png);
  console.log(`Generated build/installerSidebar.bmp (164x314, 24-bit BMP, ${sidebarInstallBmp.length} bytes)`);

  const sidebarUninstall = await renderHtml(htmlSidebarUninstaller(iconDataUri), 164, 314);
  const sidebarUninstallBmp = bgraToBmp24(sidebarUninstall.bitmap, 164, 314);
  fs.writeFileSync(path.join(BUILD_DIR, 'uninstallerSidebar.bmp'), sidebarUninstallBmp);
  if (PREVIEW_DIR) fs.writeFileSync(path.join(PREVIEW_DIR, 'preview_uninstallerSidebar.png'), sidebarUninstall.png);
  console.log(`Generated build/uninstallerSidebar.bmp (164x314, 24-bit BMP, ${sidebarUninstallBmp.length} bytes)`);

  const headerBanner = await renderHtml(htmlHeaderBanner(iconDataUri), 150, 57);
  const headerBannerBmp = bgraToBmp24(headerBanner.bitmap, 150, 57);
  fs.writeFileSync(path.join(BUILD_DIR, 'installerHeader.bmp'), headerBannerBmp);
  if (PREVIEW_DIR) fs.writeFileSync(path.join(PREVIEW_DIR, 'preview_installerHeader.png'), headerBanner.png);
  console.log(`Generated build/installerHeader.bmp (150x57, 24-bit BMP, ${headerBannerBmp.length} bytes)`);

  // 3. Preview visual do splash.html (reutilizando a mesma janela offscreen)
  if (PREVIEW_DIR && fs.existsSync(path.join(ROOT, 'splash.html'))) {
    const splashPng = await renderSplashPreview(path.join(ROOT, 'splash.html'), 476, 300);
    fs.writeFileSync(path.join(PREVIEW_DIR, 'preview_splash.png'), splashPng);
    console.log('Generated preview_splash.png');
  }

  if (sharedWin && !sharedWin.isDestroyed()) {
    sharedWin.destroy();
    sharedWin = null;
  }

  console.log('ALL ASSETS GENERATED SUCCESSFULLY.');
}

app.whenReady()
  .then(main)
  .then(() => app.exit(0))
  .catch((err) => {
    console.error(err);
    app.exit(1);
  });
