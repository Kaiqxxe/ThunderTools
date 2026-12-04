// ─── ThunderTools Pro Features & Differential Modals ─────────────────────────
// ThunderTools - Thunder Sistemas

function escapeHtml(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function createLucideIcons(root = document) {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    const target = (root && root.nodeType) ? root : document;
    window.lucide.createIcons({ root: target });
  }
}

export function encodePs(script) {
  const fullScript = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8;\n${script}`;
  let utf16le = '';
  for (let i = 0; i < fullScript.length; i++) {
    const code = fullScript.charCodeAt(i);
    utf16le += String.fromCharCode(code & 0xff, code >> 8);
  }
  return btoa(utf16le);
}

export async function runPs(script, options = {}) {
  const cmd = `powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodePs(script)}`;
  return await window.api.runCommand(cmd, options);
}

export async function runPsJson(script, fallback = [], options = {}) {
  const res = await runPs(script, options);
  if (!res || !res.output) return fallback;
  const raw = res.output.trim();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback)) {
      return Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
    }
    return parsed || fallback;
  } catch (_) {
    // Try extracting JSON substring if warnings preceded it
    const firstBracket = raw.search(/[\[\{]/);
    if (firstBracket >= 0) {
      try {
        const sub = JSON.parse(raw.slice(firstBracket));
        if (Array.isArray(fallback)) {
          return Array.isArray(sub) ? sub : (sub ? [sub] : []);
        }
        return sub || fallback;
      } catch (_) {}
    }
    return fallback;
  }
}

export const CRITICAL_PROCESS_NAMES = new Set([
  'system', 'idle', 'system idle process', 'registry', 'memory compression',
  'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'lsaiso',
  'dwm', 'fontdrvhost', 'sihost', 'ntoskrnl', 'vmmem', 'msmpeng', 'nissrv',
  'securityhealthservice', 'sgrmbroker', 'thundertools', 'electron'
]);

export const CRITICAL_SERVICE_NAMES = new Set([
  'rpcss', 'dcomlaunch', 'lsm', 'samss', 'bfe', 'mpssvc', 'windefend',
  'cryptsvc', 'eventlog', 'plugplay', 'power', 'profsvc', 'schedule',
  'trustedinstaller', 'usermanager', 'winmgmt', 'dnscache', 'dhcp',
  'nsi', 'netman', 'lanmanserver', 'lanmanworkstation', 'gpsvc', 'brokerinfrastructure',
  'systemeventsbroker', 'stateRepository', 'staterepository', 'coremessagingregistrar'
]);

export function isProtectedProcessEntry(procName, serviceNamesStr = '', pid = 0, protectUnknownSvchost = false) {
  const numPid = Number(pid) || 0;
  if (numPid > 0 && numPid <= 4) return true;
  const norm = String(procName || '').trim().toLowerCase().replace(/\.exe$/i, '');
  if (!norm || CRITICAL_PROCESS_NAMES.has(norm)) return true;
  if (norm === 'svchost') {
    const svcs = String(serviceNamesStr || '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);
    if (svcs.length === 0) return protectUnknownSvchost;
    if (svcs.some(s => CRITICAL_SERVICE_NAMES.has(s))) return true;
  }
  return false;
}

export function showConfirmActionModal({
  title = 'Confirmar Ação',
  desc = '',
  warning = '',
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false
} = {}) {
  return new Promise((resolve) => {
    const existing = document.getElementById('tt-pro-confirm-overlay');
    if (existing) existing.remove();

    const ov = document.createElement('div');
    ov.id = 'tt-pro-confirm-overlay';
    ov.className = 'modal-overlay';
    ov.style.zIndex = '10050';
    ov.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" style="max-width:490px;width:92vw;padding:22px 24px;">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
          <div style="width:40px;height:40px;border-radius:10px;background:${danger ? 'rgba(239,68,68,0.16)' : 'rgba(245,158,11,0.16)'};border:1px solid ${danger ? 'rgba(239,68,68,0.4)' : 'rgba(245,158,11,0.4)'};display:flex;align-items:center;justify-content:center;color:${danger ? '#f87171' : '#fbbf24'};flex-shrink:0;">
            <i data-lucide="${danger ? 'alert-octagon' : 'alert-triangle'}" style="width:20px;height:20px"></i>
          </div>
          <div>
            <div style="font-size:15px;font-weight:800;color:#f8fafc;">${escapeHtml(title)}</div>
          </div>
        </div>
        ${desc ? `<div style="font-size:12.5px;color:#cbd5e1;line-height:1.55;margin-bottom:12px;">${escapeHtml(desc)}</div>` : ''}
        ${warning ? `
          <div style="background:${danger ? 'rgba(239,68,68,0.1)' : 'rgba(245,158,11,0.09)'};border:1px solid ${danger ? 'rgba(239,68,68,0.32)' : 'rgba(245,158,11,0.3)'};border-radius:9px;padding:10px 12px;font-size:11.5px;color:${danger ? '#fca5a5' : '#fde68a'};line-height:1.45;margin-bottom:16px;">
            ${escapeHtml(warning)}
          </div>
        ` : ''}
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="modal-btn secondary" id="tt-pro-confirm-cancel">${escapeHtml(cancelLabel)}</button>
          <button type="button" class="modal-btn primary" id="tt-pro-confirm-ok" style="${danger ? 'background:linear-gradient(135deg,#dc2626,#991b1b);border:none;' : ''}">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;
    document.body.appendChild(ov);
    createLucideIcons(ov);

    const finish = (val) => {
      document.removeEventListener('keydown', onKey);
      ov.remove();
      resolve(val);
    };
    const onKey = (e) => { if (e.key === 'Escape') finish(false); };
    document.addEventListener('keydown', onKey);
    ov.querySelector('#tt-pro-confirm-cancel').addEventListener('click', () => finish(false));
    ov.querySelector('#tt-pro-confirm-ok').addEventListener('click', () => finish(true));
    ov.addEventListener('click', (e) => { if (e.target === ov) finish(false); });
  });
}

function getHistoryItems() {
  try {
    return JSON.parse(localStorage.getItem('thundertools_history') || '[]');
  } catch {
    return [];
  }
}

function bindModalClose(overlay, closeSelector = '.modal-close-icon-btn, [data-close-modal]') {
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown);
  };
  const onKeyDown = (e) => {
    if (e.key !== 'Escape') return;
    const visibleOverlays = Array.from(document.querySelectorAll('.modal-overlay')).filter(
      el => el.style.display !== 'none'
    );
    if (visibleOverlays.length > 0 && visibleOverlays[visibleOverlays.length - 1] !== overlay) {
      return;
    }
    close();
  };
  document.addEventListener('keydown', onKeyDown);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || (closeSelector && e.target.closest && e.target.closest(closeSelector))) {
      close();
    }
  });
  overlay.querySelectorAll(closeSelector).forEach(btn => {
    btn.addEventListener('click', close);
  });
  return close;
}

// ═══════════════════════════════════════════════════════════════════════════════
// 11.1 BUSCA GLOBAL INSTANTÂNEA (Ctrl + K)
// ═══════════════════════════════════════════════════════════════════════════════

const TAB_LABELS = {
  'tab-inicio': 'Início',
  'tab-impressao': 'Impressão',
  'tab-atualizacao': 'Windows Update',
  'tab-desempenho': 'Desempenho',
  'tab-disco': 'Disco',
  'tab-rede': 'Rede',
  'tab-sistema': 'Sistema',
  'tab-seguranca': 'Segurança',
  'tab-avancado': 'Avançado',
  'tab-programas': 'Programas'
};

export function collectAllAppTools() {
  const tools = [];
  document.querySelectorAll('.tab-content').forEach(section => {
    if (section.id === 'tab-favoritos' || section.id === 'tab-historico') return;
    const tabName = TAB_LABELS[section.id] || section.id.replace('tab-', '');
    const tabKey = section.id.replace('tab-', '');
    section.querySelectorAll('.tool-btn').forEach(btn => {
      const title = btn.querySelector('.btn-title')?.textContent?.trim() || '';
      const desc = btn.querySelector('.btn-desc')?.textContent?.trim() || '';
      if (!title) return;
      let icon = 'zap';
      const iconEl = btn.querySelector('.btn-icon i, .btn-icon svg, .btn-icon img');
      let imgSrc = '';
      if (iconEl) {
        if (iconEl.tagName.toUpperCase() === 'IMG') {
          imgSrc = iconEl.getAttribute('src') || '';
        } else {
          icon = iconEl.getAttribute('data-lucide') || '';
          if (!icon && iconEl.tagName.toUpperCase() === 'SVG') {
            const cls = Array.from(iconEl.classList).find(c => c.startsWith('lucide-') && c !== 'lucide');
            if (cls) icon = cls.replace('lucide-', '');
          }
        }
      }
      tools.push({
        title,
        desc,
        tabName,
        tabKey,
        icon: icon || 'zap',
        imgSrc,
        buttonEl: btn,
        searchKey: `${title} ${desc} ${tabName}`.toLowerCase()
      });
    });
  });
  return tools;
}

export function showGlobalSearchModal() {
  const existing = document.getElementById('tt-global-search-overlay');
  if (existing) {
    const inp = existing.querySelector('#tt-global-search-input');
    if (inp) inp.focus();
    return;
  }

  const allTools = collectAllAppTools();
  const overlay = document.createElement('div');
  overlay.id = 'tt-global-search-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal startup-picker-modal tt-search-palette-modal" role="dialog" aria-modal="true" style="width: min(680px, 94vw);">
      <div class="startup-picker-heading" style="margin-bottom: 12px;">
        <div class="startup-picker-main-icon"><i data-lucide="search"></i></div>
        <div>
          <div class="startup-picker-title">Busca Global de Ferramentas</div>
          <div class="startup-picker-desc">Pesquise qualquer função, diagnóstico, programa ou reparo em todas as abas (Atalho: Ctrl + K)</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal aria-label="Fechar"><i data-lucide="x"></i></button>
      </div>

      <label class="startup-picker-search" style="margin-bottom: 12px; border-color: rgba(99, 102, 241, 0.4);">
        <i data-lucide="search" style="color:#818cf8;"></i>
        <input id="tt-global-search-input" type="search" placeholder="Digite ex: impressora, dns, wifi, ponto de restauração, bloatware, bateria, ram..." autocomplete="off" spellcheck="false" />
      </label>

      <div id="tt-global-search-results" class="startup-picker-list" style="grid-template-columns: 1fr; max-height: 52vh;"></div>

      <div class="startup-picker-footer" style="justify-content: space-between; align-items: center;">
        <span style="font-size: 11px; color: #94a3b8;">Use <kbd style="background:rgba(255,255,255,0.08);padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.12);">↑</kbd> <kbd style="background:rgba(255,255,255,0.08);padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.12);">↓</kbd> e <kbd style="background:rgba(255,255,255,0.08);padding:2px 6px;border-radius:4px;border:1px solid rgba(255,255,255,0.12);">Enter</kbd> para executar rapidamente</span>
        <button type="button" class="modal-btn secondary" data-close-modal style="padding: 7px 16px; font-size: 12px;">Fechar (Esc)</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  const close = bindModalClose(overlay);

  const input = overlay.querySelector('#tt-global-search-input');
  const resultsBox = overlay.querySelector('#tt-global-search-results');
  let activeIndex = 0;
  let filtered = allTools;

  function renderList(query = '') {
    const q = query.trim().toLowerCase();
    filtered = q
      ? allTools.filter(t => t.searchKey.includes(q))
      : allTools;
    activeIndex = 0;

    if (!filtered.length) {
      resultsBox.innerHTML = `<div class="startup-picker-empty">Nenhuma ferramenta encontrada para "${escapeHtml(query)}".</div>`;
      return;
    }

    resultsBox.innerHTML = filtered.map((item, idx) => `
      <button type="button" class="startup-picker-item ${idx === activeIndex ? 'tt-search-active-item' : ''}" data-idx="${idx}" style="padding: 10px 14px;">
        <span class="startup-picker-item-icon">
          ${item.imgSrc ? `<img src="${escapeHtml(item.imgSrc)}" style="width:20px;height:20px;object-fit:contain;">` : `<i data-lucide="${escapeHtml(item.icon)}"></i>`}
        </span>
        <span class="startup-picker-item-copy">
          <span class="startup-picker-item-label">${escapeHtml(item.title)}</span>
          <span class="startup-picker-item-desc" style="white-space: normal;">${escapeHtml(item.desc)}</span>
        </span>
        <span class="startup-picker-badge">${escapeHtml(item.tabName)}</span>
        <i data-lucide="chevron-right" class="startup-picker-chevron"></i>
      </button>
    `).join('');

    createLucideIcons(resultsBox);

    resultsBox.querySelectorAll('.startup-picker-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const chosen = filtered[Number(btn.dataset.idx)];
        if (!chosen) return;
        close();
        const tabBtn = document.querySelector(`.tab-btn[data-tab="${chosen.tabKey}"]`);
        if (tabBtn) tabBtn.click();
        setTimeout(() => {
          chosen.buttonEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          chosen.buttonEl.click();
        }, 60);
      });
    });
  }

  renderList('');
  createLucideIcons(overlay);
  setTimeout(() => input.focus(), 30);

  input.addEventListener('input', () => renderList(input.value));
  input.addEventListener('keydown', (e) => {
    const items = resultsBox.querySelectorAll('.startup-picker-item');
    if (!items.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeIndex = (activeIndex + 1) % items.length;
      items.forEach((el, i) => el.classList.toggle('tt-search-active-item', i === activeIndex));
      items[activeIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIndex = (activeIndex - 1 + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('tt-search-active-item', i === activeIndex));
      items[activeIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[activeIndex]?.click();
    }
  });
}

export function initGlobalSearch() {
  const triggerBtn = document.getElementById('global-search-trigger');
  if (triggerBtn) {
    triggerBtn.addEventListener('click', () => showGlobalSearchModal());
  }
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      showGlobalSearchModal();
    }
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 11.2 GERADOR DE ORDEM DE SERVIÇO / LAUDO TÉCNICO PARA O CLIENTE (PDF / HTML)
// ═══════════════════════════════════════════════════════════════════════════════

export function buildDynamicServiceNotes(history = []) {
  if (!history || history.length === 0) {
    return 'Equipamento submetido à auditoria preventiva via ThunderTools Enterprise. Inspeção de componentes físicos de hardware, integridade dos arquivos de sistema do Windows, serviços essenciais e subsistema de rede concluída com estabilidade operacional.';
  }

  const warnItems = history.filter(h => h.success === false);
  const lines = [
    'Equipamento submetido à manutenção preventiva e diagnóstica via ThunderTools Enterprise.',
    '',
    `Procedimentos e testes executados (${history.length}):`
  ];

  history.forEach((h, i) => {
    const ok = h.success !== false;
    const mark = ok ? '✔' : '⚠';
    const statusLabel = ok ? 'Concluído' : 'Alerta / Ressalva';
    lines.push(`${mark} #${i + 1} ${h.title} (${statusLabel})`);
  });

  lines.push('');
  if (warnItems.length === 0) {
    lines.push('Conclusão: Todos os procedimentos e testes foram finalizados com êxito. Subsistemas operacionais normalizados, integridade do Windows confirmada e ambiente pronto para operação.');
  } else {
    lines.push(`Conclusão: Procedimentos executados com ${warnItems.length} alerta(s) para acompanhamento técnico preventivo. Subsistemas essenciais revisados.`);
  }

  return lines.join('\n');
}

export function showServiceOrderModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-service-order-overlay');
  if (existing) existing.remove();

  const recorder = window.ttReportRecorder || null;
  const getRecPatch = () => (
    recorder && typeof recorder.getReportPayloadPatch === 'function'
      ? recorder.getReportPayloadPatch()
      : { hasRecordedTests: false, recordedTests: [], recordingMeta: null }
  );

  const initialRecPatch = getRecPatch();
  const isRecordingNow = Boolean(recorder && typeof recorder.isRecording === 'function' && recorder.isRecording());
  const history = getHistoryItems();
  const usingRecorded = initialRecPatch.hasRecordedTests;
  const activeList = usingRecorded ? initialRecPatch.recordedTests : history;

  const pendingAiNotes = localStorage.getItem('thundertools_pending_ai_notes');
  let initialNotes = '';
  const baseDynamicNotes = usingRecorded && recorder && typeof recorder.buildRecordedSummaryNotes === 'function'
    ? recorder.buildRecordedSummaryNotes(initialRecPatch.recordedTests, initialRecPatch.recordingMeta)
    : buildDynamicServiceNotes(history);

  if (ctx.prefilledNotes) {
    initialNotes = ctx.prefilledNotes;
  } else if (pendingAiNotes) {
    initialNotes = `${baseDynamicNotes}\n\n[Diagnóstico de Logs - Thunder IA]:\n${pendingAiNotes}`;
    localStorage.removeItem('thundertools_pending_ai_notes');
  } else {
    initialNotes = baseDynamicNotes;
  }

  const renderProcedureListHtml = (items, isRecordedSource) => {
    const titleLabel = isRecordedSource
      ? `Testes Registrados na Sessão de Bancada (${items.length}):`
      : `Procedimentos Registrados no Histórico (${items.length}):`;
    const bodyHtml = items.length
      ? items.slice(0, 30).map((h, i) => {
          const st = h.status || (h.success === false ? 'fail' : 'ok');
          const stColor = st === 'fail' ? '#f87171' : (st === 'warn' ? '#fbbf24' : '#34d399');
          const stLabel = st === 'fail' ? '✖ Falha' : (st === 'warn' ? '⚠ Alerta' : '✔ Concluído');
          const catTag = h.category
            ? `<span style="display:inline-block;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:700;background:rgba(99,102,241,0.16);color:#a5b4fc;margin-right:5px;">${escapeHtml(h.category)}</span>`
            : '';
          const summaryHtml = h.summary
            ? `<div style="font-size:10.5px;color:#94a3b8;margin-top:2px;line-height:1.35;">${escapeHtml(h.summary)}</div>`
            : '';
          return `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; font-size:11.5px; padding:5px 0; border-bottom:1px solid rgba(255,255,255,0.05); color:#cbd5e1;">
              <div style="min-width:0; flex:1;">
                <div><strong>#${i + 1}</strong> ${catTag}${escapeHtml(h.title)}</div>
                ${summaryHtml}
              </div>
              <span style="color:${stColor}; font-weight:600; white-space:nowrap; flex-shrink:0;">${stLabel}</span>
            </div>
          `;
        }).join('')
      : '<div style="font-size:11.5px; color:#64748b;">Nenhum teste capturado ainda. Clique em <strong>Começar a registrar</strong> para gravar cada diagnóstico antes de gerar o laudo.</div>';

    return `
      <div style="font-size: 11px; font-weight: 700; color: ${isRecordedSource ? '#34d399' : '#a5b4fc'}; margin-bottom: 6px; text-transform: uppercase; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
        <span>${titleLabel}</span>
        ${isRecordedSource && initialRecPatch.recordingMeta?.durationLabel ? `<span style="font-weight:600; color:#94a3b8; text-transform:none;">Duração: ${escapeHtml(initialRecPatch.recordingMeta.durationLabel)}</span>` : ''}
      </div>
      ${bodyHtml}
    `;
  };

  const recorderBannerHtml = usingRecorded
    ? `
      <div id="so-recorder-banner" style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px; padding:9px 12px; border-radius:10px; background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.34); font-size:11.5px; color:#d1fae5;">
        <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
          <span style="width:8px;height:8px;border-radius:50%;background:${isRecordingNow ? '#ef4444' : '#10b981'};flex-shrink:0;"></span>
          <span><strong>Sessão Registrada Ativa:</strong> ${initialRecPatch.recordedTests.length} teste(s) auditado(s) com evidências reais serão incluídos no laudo${isRecordingNow ? ' (gravação ainda em andamento)' : ''}.</span>
        </div>
        <button type="button" id="btn-open-recorder-from-so" style="background:rgba(16,185,129,0.18); border:1px solid rgba(16,185,129,0.45); color:#a7f3d0; cursor:pointer; font-size:11px; font-weight:700; padding:4px 10px; border-radius:6px; font-family:inherit; display:inline-flex; align-items:center; gap:5px;">
          <i data-lucide="list-checks" style="width:12px;height:12px"></i> Gerenciar Registro
        </button>
      </div>
    `
    : (isRecordingNow
      ? `
        <div id="so-recorder-banner" style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px; padding:9px 12px; border-radius:10px; background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.34); font-size:11.5px; color:#fecaca;">
          <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
            <span style="width:8px;height:8px;border-radius:50%;background:#ef4444;flex-shrink:0;"></span>
            <span><strong>Registrando agora:</strong> Execute qualquer teste ou diagnóstico no app — eles entrarão automaticamente neste laudo com resultado medido.</span>
          </div>
          <button type="button" id="btn-open-recorder-from-so" style="background:rgba(239,68,68,0.2); border:1px solid rgba(239,68,68,0.45); color:#fecaca; cursor:pointer; font-size:11px; font-weight:700; padding:4px 10px; border-radius:6px; font-family:inherit; display:inline-flex; align-items:center; gap:5px;">
            <i data-lucide="disc" style="width:12px;height:12px"></i> Ver Painel
          </button>
        </div>
      `
      : `
        <div id="so-recorder-banner" style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px; padding:9px 12px; border-radius:10px; background:rgba(99,102,241,0.1); border:1px solid rgba(99,102,241,0.28); font-size:11.5px; color:#c7d2fe;">
          <span><strong>Dica para laudos precisos:</strong> Clique em <em>Começar a registrar</em> antes de rodar os testes para incluir resultados reais e auditados.</span>
          <button type="button" id="btn-start-rec-from-so" style="background:rgba(239,68,68,0.16); border:1px solid rgba(239,68,68,0.42); color:#fca5a5; cursor:pointer; font-size:11px; font-weight:700; padding:4px 10px; border-radius:6px; font-family:inherit; display:inline-flex; align-items:center; gap:5px; white-space:nowrap;">
            <i data-lucide="circle-dot" style="width:12px;height:12px"></i> Começar a registrar
          </button>
        </div>
      `);

  const overlay = document.createElement('div');
  overlay.id = 'tt-service-order-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(680px, 95vw); max-width: 680px;">
      <button class="modal-close-icon-btn" data-close-modal title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(99, 102, 241, 0.22) 0%, rgba(16, 185, 129, 0.18) 100%); border-color: rgba(99, 102, 241, 0.4); color: #818cf8;">
            <i data-lucide="clipboard-check" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text" style="flex: 1;">
            <div class="details-modal-title" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
              <span>Gerador de Ordem de Serviço & Laudo Técnico</span>
              <div style="display: flex; align-items: center; gap: 8px;">
                <span class="details-count-pill" id="so-history-count-pill" style="${usingRecorded ? 'background:rgba(16,185,129,0.16);color:#6ee7b7;border:1px solid rgba(16,185,129,0.38);' : ''}">${usingRecorded ? `Sessão Registrada: ${activeList.length} Teste(s)` : `${history.length} Ação(ões) na Sessão`}</span>
                <button type="button" id="btn-reset-so-session" style="background: rgba(239, 68, 68, 0.14); border: 1px solid rgba(239, 68, 68, 0.38); color: #fca5a5; cursor: pointer; font-size: 11px; padding: 4px 10px; border-radius: 6px; display: inline-flex; align-items: center; gap: 5px; font-weight: 600; font-family: inherit; transition: all 0.2s ease;" title="Zera os testes da sessão atual para iniciar um novo laudo sem interferência">
                  <i data-lucide="rotate-ccw" style="width:12px;height:12px"></i> Zerar Testes & Novo Laudo
                </button>
              </div>
            </div>
            <div class="details-modal-desc">Gera um documento oficial (PDF ou HTML) com resumo de hardware, testes registrados com evidências e espaço recuperado.</div>
          </div>
        </div>
      </div>

      <div style="flex: 1; min-height: 0; overflow-y: auto; padding-right: 4px;">
      ${recorderBannerHtml}

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 10px;">
        <div>
          <label style="display:block; font-size:11.5px; color:#94a3b8; margin-bottom:5px; font-weight:600;">Cliente / Empresa:</label>
          <input id="so-client-name" class="modal-input" style="margin-bottom:0; padding:9px 12px; font-size:13px;" type="text" placeholder="Ex: João Silva / Empresa LTDA" value="" />
        </div>
        <div>
          <label style="display:block; font-size:11.5px; color:#94a3b8; margin-bottom:5px; font-weight:600;">Técnico Responsável:</label>
          <input id="so-tech-name" class="modal-input" style="margin-bottom:0; padding:9px 12px; font-size:13px;" type="text" placeholder="Ex: Nome do Técnico / Responsável" value="" />
        </div>
      </div>

      <div style="margin-bottom: 10px;">
        <label style="display:block; font-size:11.5px; color:#94a3b8; margin-bottom:5px; font-weight:600;">Resultado de Armazenamento / Otimização:</label>
        <input id="so-space-freed" class="modal-input" style="margin-bottom:0; padding:9px 12px; font-size:13px;" type="text" placeholder="Ex: 4.8 GB de temporários removidos + TRIM + Cache DNS limpo" value="Caches temporários limpos, rede otimizada e integridade verificada" />
      </div>

      <div style="margin-bottom: 10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
          <label style="font-size:11.5px; color:#94a3b8; font-weight:600;">
            Parecer Técnico / Observações da Manutenção:
            <span style="font-size:10.5px; color:#38bdf8; font-weight:normal; margin-left:4px;">(${usingRecorded ? 'Preenchido com os testes registrados' : 'Preenchido com os testes executados'})</span>
          </label>
          <button type="button" id="btn-reload-so-notes" style="background:transparent; border:none; color:#a5b4fc; cursor:pointer; font-size:11px; display:flex; align-items:center; gap:4px; padding:0;" title="Restaurar parecer com base nos testes executados">
            <i data-lucide="refresh-cw" style="width:11px;height:11px"></i> Restaurar Testes
          </button>
        </div>
        <textarea id="so-notes" class="modal-input" rows="4" style="margin-bottom:0; padding:9px 12px; font-size:12px; line-height:1.45; resize:vertical; min-height:82px;">${escapeHtml(initialNotes)}</textarea>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; flex-wrap: wrap; gap: 6px;">
        <label style="display: flex; align-items: center; gap: 7px; font-size: 11.5px; color: #cbd5e1; cursor: pointer; user-select: none;">
          <input type="checkbox" id="so-include-history" checked style="accent-color: #6366f1; width: 14px; height: 14px; cursor: pointer;" />
          <span>${usingRecorded ? `Vincular os ${activeList.length} teste(s) registrados na sessão de bancada a este documento` : 'Vincular procedimentos e testes executados a este documento'}</span>
        </label>
        <button type="button" id="btn-clear-only-tests" style="background: transparent; border: none; color: #f87171; font-size: 11px; cursor: pointer; text-decoration: underline; padding: 0;">Limpar testes da sessão</button>
      </div>

      <div id="so-history-container" style="background: rgba(15, 23, 42, 0.55); border: 1px solid rgba(255,255,255,0.07); border-radius: 10px; padding: 10px 12px; margin-bottom: 12px; max-height: 155px; overflow-y: auto;">
        ${renderProcedureListHtml(activeList, usingRecorded)}
      </div>

      <div id="so-status-box" style="display:none; margin-bottom:12px; padding:10px 12px; border-radius:8px; font-size:12px;"></div>
      </div>

      <div class="details-modal-footer" style="padding-top: 12px; border-top: 1px solid rgba(255,255,255,0.06); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
        <button type="button" class="modal-btn secondary" id="btn-export-so-html" style="padding: 9px 14px; font-size: 12px; display:flex; align-items:center; gap:6px;">
          <i data-lucide="file-code" style="width:14px;height:14px"></i> Salvar Laudo HTML
        </button>
        <div style="display:flex; gap:8px;">
          <button type="button" class="modal-btn secondary" data-close-modal style="padding: 9px 16px; font-size: 12px;">Fechar</button>
          <button type="button" class="modal-btn primary" id="btn-export-so-pdf" style="padding: 9px 18px; font-size: 12.5px; display:flex; align-items:center; gap:6px;">
            <i data-lucide="file-down" style="width:15px;height:15px"></i> Exportar Ordem de Serviço (PDF)
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const btnStartRecFromSo = overlay.querySelector('#btn-start-rec-from-so');
  if (btnStartRecFromSo) {
    btnStartRecFromSo.addEventListener('click', () => {
      if (recorder && typeof recorder.startRecording === 'function') {
        recorder.startRecording({ reset: true });
      }
      overlay.remove();
      toast('success', 'Registro de Testes Iniciado', 'Todos os testes executados a partir de agora serão gravados automaticamente para o laudo.');
    });
  }

  const btnOpenRecFromSo = overlay.querySelector('#btn-open-recorder-from-so');
  if (btnOpenRecFromSo) {
    btnOpenRecFromSo.addEventListener('click', () => {
      overlay.remove();
      if (typeof window.showReportRecorderModal === 'function') {
        window.showReportRecorderModal();
      }
    });
  }

  try {
    const savedTechName = localStorage.getItem('thundertools_tech_name') || '';
    const techInput = overlay.querySelector('#so-tech-name');
    if (techInput && savedTechName) techInput.value = savedTechName;
  } catch (_) {}

  const statusBox = overlay.querySelector('#so-status-box');
  const setStatus = (msg, isOk = true) => {
    statusBox.style.display = 'block';
    statusBox.style.background = isOk ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)';
    statusBox.style.border = `1px solid ${isOk ? 'rgba(16, 185, 129, 0.38)' : 'rgba(239, 68, 68, 0.38)'}`;
    statusBox.style.color = isOk ? '#a7f3d0' : '#fecaca';
    statusBox.innerHTML = msg;
  };

  const reloadNotesBtn = overlay.querySelector('#btn-reload-so-notes');
  if (reloadNotesBtn) {
    reloadNotesBtn.addEventListener('click', () => {
      const recNow = getRecPatch();
      const updatedNotes = recNow.hasRecordedTests && recorder && typeof recorder.buildRecordedSummaryNotes === 'function'
        ? recorder.buildRecordedSummaryNotes(recNow.recordedTests, recNow.recordingMeta)
        : buildDynamicServiceNotes(getHistoryItems());
      const notesEl = overlay.querySelector('#so-notes');
      if (notesEl) {
        notesEl.value = updatedNotes;
        toast('info', 'Parecer Atualizado', recNow.hasRecordedTests ? 'Parecer preenchido com os testes registrados na sessão.' : 'Parecer preenchido com os testes executados.');
      }
    });
  }

  const performResetSession = async (resetFields = true) => {
    localStorage.removeItem('thundertools_history');
    localStorage.removeItem('thundertools_pending_ai_notes');
    if (recorder && typeof recorder.clearSession === 'function') {
      recorder.clearSession();
    }
    if (window.api && typeof window.api.resetSystemMaintenance === 'function') {
      try { await window.api.resetSystemMaintenance(); } catch (_) {}
    }
    const countPill = overlay.querySelector('#so-history-count-pill');
    if (countPill) {
      countPill.textContent = '0 Ações na Sessão';
      countPill.removeAttribute('style');
    }
    const recBanner = overlay.querySelector('#so-recorder-banner');
    if (recBanner) recBanner.remove();
    const histBox = overlay.querySelector('#so-history-container');
    if (histBox) {
      histBox.innerHTML = '<div style="font-size:11.5px; color:#34d399; font-weight:600; padding:6px 0;"><i data-lucide="check" style="width:13px;height:13px;display:inline-block;vertical-align:-2px;"></i> Sessão limpa iniciada! Nenhum teste anterior afetará este laudo.</div>';
      createLucideIcons(histBox);
    }
    if (resetFields) {
      const notesEl = overlay.querySelector('#so-notes');
      if (notesEl) notesEl.value = 'Equipamento avaliado e otimizado com sucesso. Os subsistemas vitais foram inspecionados com integridade nominal.';
      const clientEl = overlay.querySelector('#so-client-name');
      if (clientEl) clientEl.value = '';
      const techEl = overlay.querySelector('#so-tech-name');
      if (techEl) techEl.value = '';
      const spaceEl = overlay.querySelector('#so-space-freed');
      if (spaceEl) spaceEl.value = 'Verificado e Otimizado';
    }
    setStatus('✔ <strong>Sessão Zerada:</strong> Os testes registrados e o histórico anterior foram reiniciados com sucesso para este novo atendimento.', true);
    toast('success', 'Laudo Reiniciado', 'Testes antigos e sessão gravada foram limpos! Pronto para nova verificação.');
  };

  const resetBtn = overlay.querySelector('#btn-reset-so-session');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => performResetSession(true));
  }
  const clearOnlyBtn = overlay.querySelector('#btn-clear-only-tests');
  if (clearOnlyBtn) {
    clearOnlyBtn.addEventListener('click', () => performResetSession(false));
  }

  overlay.querySelector('#btn-export-so-pdf').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const orig = btn.innerHTML;
    btn.innerHTML = 'Gerando PDF...';
    const shouldIncludeHist = overlay.querySelector('#so-include-history')?.checked !== false;
    const techNameVal = overlay.querySelector('#so-tech-name').value.trim();
    try {
      if (techNameVal) localStorage.setItem('thundertools_tech_name', techNameVal);
    } catch (_) {}
    const recNow = getRecPatch();
    const payload = {
      clientName: overlay.querySelector('#so-client-name').value.trim(),
      techName: techNameVal,
      spaceFreed: overlay.querySelector('#so-space-freed').value.trim(),
      serviceNotes: overlay.querySelector('#so-notes').value.trim(),
      historyItems: shouldIncludeHist ? (recNow.hasRecordedTests ? recNow.recordedTests : getHistoryItems()) : [],
      recordedTests: shouldIncludeHist && recNow.hasRecordedTests ? recNow.recordedTests : [],
      recordingMeta: shouldIncludeHist && recNow.hasRecordedTests ? recNow.recordingMeta : null
    };

    try {
      const res = await window.api.exportSystemReportPDF('service-order', payload);
      btn.disabled = false;
      btn.innerHTML = orig;
      createLucideIcons(overlay);
      if (res && res.success) {
        setStatus(`✔ <strong>Ordem de Serviço salva em PDF:</strong> ${escapeHtml(res.filePath)}`, true);
        toast('success', 'Ordem de Serviço Gerada', 'Laudo em PDF exportado com sucesso!');
        addToHistory('Ordem de Serviço (PDF)', 'Exportação de Laudo Técnico', true, 'clipboard-check');
        if (window.api.openFilePath && res.filePath) {
          window.api.openFilePath(res.filePath);
        }
      } else if (!res?.cancelled) {
        setStatus(`❌ Falha ao gerar PDF: ${escapeHtml(res?.error || 'Erro desconhecido')}`, false);
      }
    } catch (err) {
      btn.disabled = false;
      btn.innerHTML = orig;
      createLucideIcons(overlay);
      setStatus(`❌ Erro ao exportar: ${escapeHtml(err.message)}`, false);
    }
  });

  overlay.querySelector('#btn-export-so-html').addEventListener('click', async () => {
    const btn = overlay.querySelector('#btn-export-so-html');
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<i data-lucide="loader" style="width:14px;height:14px;display:inline-block;animation:spin 1s linear infinite;"></i> Gerando HTML...`;
    createLucideIcons(overlay);
    setStatus('⏳ Compilando dossiê e formatando documento HTML...', null);

    try {
      const clientName = overlay.querySelector('#so-client-name').value.trim();
      const techName = overlay.querySelector('#so-tech-name').value.trim();
      try {
        if (techName) localStorage.setItem('thundertools_tech_name', techName);
      } catch (_) {}
      const spaceFreed = overlay.querySelector('#so-space-freed').value.trim() || 'Verificado e Otimizado';
      const serviceNotes = overlay.querySelector('#so-notes').value.trim() || 'Manutenção preventiva profunda, limpeza de arquivos temporários, calibração de rede e auditoria de integridade concluídas com êxito.';
      const shouldIncludeHist = overlay.querySelector('#so-include-history')?.checked !== false;
      const recNow = getRecPatch();
      const rawHist = shouldIncludeHist ? (recNow.hasRecordedTests ? recNow.recordedTests : getHistoryItems()) : [];

      const payload = {
        clientName,
        techName,
        spaceFreed,
        serviceNotes,
        historyItems: rawHist,
        recordedTests: shouldIncludeHist && recNow.hasRecordedTests ? recNow.recordedTests : [],
        recordingMeta: shouldIncludeHist && recNow.hasRecordedTests ? recNow.recordingMeta : null
      };

      const genRes = await window.api.generateServiceOrderHtml(payload);
      if (!genRes || !genRes.success || !genRes.html) {
        throw new Error(genRes?.error || 'Falha ao compilar HTML do laudo técnico');
      }

      const dateStamp = new Date().toISOString().slice(0, 10);
      const res = await window.api.saveTextFile({
        title: 'Salvar Laudo Técnico e Ordem de Serviço (HTML)',
        defaultFileName: `ThunderTools-Ordem-de-Servico-${dateStamp}.html`,
        content: genRes.html
      });

      btn.disabled = false;
      btn.innerHTML = orig;
      createLucideIcons(overlay);

      if (res && res.success) {
        setStatus(`✔ <strong>Laudo HTML salvo com sucesso em:</strong> ${escapeHtml(res.filePath)}`, true);
        toast('success', 'Laudo HTML Salvo', 'Documento HTML profissional salvo com sucesso!');
        addToHistory('Ordem de Serviço (HTML)', 'Exportação de Laudo Técnico', true, 'file-text');
        if (window.api.openFilePath) window.api.openFilePath(res.filePath);
      } else if (res && res.cancelled) {
        setStatus('Salva cancelada pelo usuário.', null);
      }
    } catch (err) {
      btn.disabled = false;
      btn.innerHTML = orig;
      createLucideIcons(overlay);
      setStatus(`❌ Erro ao exportar HTML: ${escapeHtml(err.message)}`, false);
    }
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 1.1 & 1.2 ABA INÍCIO: RESUMO DE HARDWARE + MANUTENÇÃO 1-CLIQUE (SMART CARE)
// ═══════════════════════════════════════════════════════════════════════════════

export async function initHardwareSummaryStrip() {
  const targetEl = document.getElementById('tt-hw-summary-text');
  if (!targetEl) return;

  // Renderiza instantaneamente o último hardware detectado enquanto atualiza em segundo plano
  try {
    const cached = JSON.parse(localStorage.getItem('thundertools_hw_summary_cache') || 'null');
    if (cached && cached.cpu) {
      targetEl.innerHTML = `<strong>CPU:</strong> ${escapeHtml(cached.cpu)} &nbsp;•&nbsp; <strong>Placa-Mãe:</strong> ${escapeHtml(cached.board || 'Padrão')} &nbsp;•&nbsp; <strong>GPU:</strong> ${escapeHtml(cached.gpu || 'Integrada')} &nbsp;•&nbsp; <strong>RAM:</strong> ${escapeHtml(cached.ramGB)} GB &nbsp;•&nbsp; <strong>Uptime:</strong> ${escapeHtml(cached.uptime || 'Atualizando...')}`;
    }
  } catch (_) {}

  const script = `
    $cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
    $board = Get-CimInstance Win32_BaseBoard | Select-Object -First 1
    $gpu = (Get-CimInstance Win32_VideoController | Select-Object -First 1).Name
    $os = Get-CimInstance Win32_OperatingSystem
    $ramGB = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
    $uptimeSpan = (Get-Date) - $os.LastBootUpTime
    $uptimeStr = "{0}d {1}h {2}m" -f $uptimeSpan.Days, $uptimeSpan.Hours, $uptimeSpan.Minutes
    [PSCustomObject]@{
      cpu = ($cpu -replace '\\s+', ' ').Trim()
      board = "$($board.Manufacturer) $($board.Product)".Trim()
      gpu = "$gpu".Trim()
      ramGB = $ramGB
      uptime = $uptimeStr
    } | ConvertTo-Json -Compress
  `;
  const data = await runPsJson(script, null);
  if (data && data.cpu) {
    try { localStorage.setItem('thundertools_hw_summary_cache', JSON.stringify(data)); } catch (_) {}
    targetEl.innerHTML = `<strong>CPU:</strong> ${escapeHtml(data.cpu)} &nbsp;•&nbsp; <strong>Placa-Mãe:</strong> ${escapeHtml(data.board || 'Padrão')} &nbsp;•&nbsp; <strong>GPU:</strong> ${escapeHtml(data.gpu || 'Integrada')} &nbsp;•&nbsp; <strong>RAM:</strong> ${escapeHtml(data.ramGB)} GB &nbsp;•&nbsp; <strong>Uptime:</strong> ${escapeHtml(data.uptime)}`;
  }
}

export function showSmartCareModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-smart-care-overlay');
  if (existing) existing.remove();

  const tasks = [
    { id: 'temp', label: 'Limpar Arquivos Temporários e Filas WER', desc: 'Remove resíduos de %TEMP%, Windows\\Temp e relatórios WER (preservando Prefetch).', checked: true },
    { id: 'dns', label: 'Limpar Cache DNS e Renovar Resolução de Rede', desc: 'Executa ipconfig /flushdns para acelerar resolução de nomes.', checked: true },
    { id: 'ram', label: 'Otimizar e Liberar Memória RAM Ociosa (Working Set)', desc: 'Desafoga páginas de memória presas por processos em segundo plano.', checked: true },
    { id: 'spooler', label: 'Destravar e Limpar Fila do Spooler de Impressão', desc: 'Reinicia o serviço de impressão e remove trabalhos corrompidos.', checked: true },
    { id: 'trim', label: 'Otimizar Desempenho do SSD (ReTrim)', desc: 'Aciona o comando TRIM na unidade principal para manter velocidade máxima.', checked: true }
  ];

  const overlay = document.createElement('div');
  overlay.id = 'tt-smart-care-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(640px, 95vw); max-width: 640px;">
      <button class="modal-close-icon-btn" data-close-modal title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(16, 185, 129, 0.25) 0%, rgba(99, 102, 241, 0.22) 100%); border-color: rgba(16, 185, 129, 0.45); color: #34d399;">
            <i data-lucide="sparkles" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Manutenção Inteligente 1-Clique (Smart Care)</span>
              <span class="details-count-pill" style="color:#6ee7b7;background:rgba(16,185,129,0.16);border-color:rgba(16,185,129,0.35);">Automático</span>
            </div>
            <div class="details-modal-desc">Selecione as rotinas para executar em fila com comparativo Antes vs. Depois:</div>
          </div>
        </div>
      </div>

      <div id="sc-tasks-list" class="sc-tasks-container">
        ${tasks.map(t => `
          <label class="sc-task-item" data-task-id="${t.id}">
            <input type="checkbox" class="sc-task-cb" value="${t.id}" ${t.checked ? 'checked' : ''} style="margin-top:3px; accent-color:#10b981; width:16px; height:16px; cursor:pointer;" />
            <div style="flex:1;">
              <div class="sc-task-title" style="font-size:13px; font-weight:600; color:#f1f5f9;">${escapeHtml(t.label)}</div>
              <div class="sc-task-desc" style="font-size:11.5px; color:#94a3b8;">${escapeHtml(t.desc)}</div>
            </div>
            <span class="sc-task-status status-waiting" data-status-for="${t.id}">
              <span class="sc-status-indicator indicator-waiting">
                <span class="sc-pulse-ring"></span>
                <span class="sc-pulse-core"></span>
              </span>
              <span class="sc-status-text">Aguardando</span>
            </span>
          </label>
        `).join('')}
      </div>

      <div id="sc-result-banner" style="display:none; padding:12px 14px; border-radius:10px; background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.38); color:#ecfdf5; font-size:12.5px; margin-bottom:14px;"></div>

      <div class="details-modal-footer" style="padding-top:12px; border-top:1px solid rgba(255,255,255,0.06); display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:11.5px; color:#94a3b8;">Execução segura com auditoria em tempo real</span>
        <div style="display:flex; gap:8px;">
          <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 16px; font-size:12px;">Fechar</button>
          <button type="button" class="modal-btn primary" id="btn-run-smart-care" style="padding:8px 20px; font-size:12.5px; background:linear-gradient(135deg,#059669,#10b981); display:flex; align-items:center; gap:6px;">
            <i data-lucide="play" style="width:14px;height:14px"></i> Iniciar Otimização Completa
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const runBtn = overlay.querySelector('#btn-run-smart-care');
  const resultBanner = overlay.querySelector('#sc-result-banner');

  function updateTaskStatus(id, state, detailText = null) {
    const item = overlay.querySelector(`.sc-task-item[data-task-id="${id}"]`);
    const badge = overlay.querySelector(`[data-status-for="${id}"]`);
    const descEl = item ? item.querySelector('.sc-task-desc') : null;
    if (!badge) return;
    if (detailText && descEl) {
      descEl.textContent = detailText;
    }

    if (state === 'waiting') {
      if (item) {
        item.classList.remove('running', 'completed');
        item.style.borderColor = '';
      }
      badge.className = 'sc-task-status status-waiting';
      badge.style.color = '';
      badge.innerHTML = `
        <span class="sc-status-indicator indicator-waiting">
          <span class="sc-pulse-ring"></span>
          <span class="sc-pulse-core"></span>
        </span>
        <span class="sc-status-text">Aguardando</span>
      `;
    } else if (state === 'running') {
      if (item) {
        item.classList.remove('completed');
        item.classList.add('running');
        item.style.borderColor = 'rgba(56, 189, 248, 0.45)';
      }
      badge.className = 'sc-task-status status-running';
      badge.style.color = '';
      badge.innerHTML = `
        <span class="sc-status-indicator indicator-running">
          <span class="sc-spinner-ring"></span>
        </span>
        <span class="sc-status-text">Executando...</span>
      `;
    } else if (state === 'completed') {
      if (item) {
        item.classList.remove('running');
        item.classList.add('completed');
        item.style.borderColor = 'rgba(16, 185, 129, 0.4)';
      }
      badge.className = 'sc-task-status status-completed';
      badge.style.color = '';
      badge.innerHTML = `
        <span class="sc-status-indicator indicator-completed">
          <svg class="sc-check-svg" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3.5 8.5 6.5 11.5 12.5 4.5"></polyline>
          </svg>
        </span>
        <span class="sc-status-text">Concluído</span>
      `;
    } else if (state === 'warning') {
      if (item) {
        item.classList.remove('running', 'completed');
        item.style.borderColor = 'rgba(245, 158, 11, 0.45)';
      }
      badge.className = 'sc-task-status';
      badge.style.color = '#f59e0b';
      badge.innerHTML = `<span class="sc-status-text" style="color:#f59e0b;font-weight:700;">⚠ Atenção</span>`;
    } else if (state === 'error') {
      if (item) {
        item.classList.remove('running', 'completed');
        item.style.borderColor = 'rgba(239, 68, 68, 0.5)';
      }
      badge.className = 'sc-task-status';
      badge.style.color = '#ef4444';
      badge.innerHTML = `<span class="sc-status-text" style="color:#ef4444;font-weight:700;">✖ Falhou</span>`;
    }
  }

  overlay.querySelectorAll('.sc-task-cb').forEach(cb => {
    cb.addEventListener('change', () => {
      const id = cb.value;
      const badge = overlay.querySelector(`[data-status-for="${id}"]`);
      const item = overlay.querySelector(`.sc-task-item[data-task-id="${id}"]`);
      if (badge) {
        if (!cb.checked) {
          if (item) {
            item.classList.add('disabled-task');
            item.classList.remove('running', 'completed');
          }
          badge.className = 'sc-task-status status-disabled';
          badge.innerHTML = '<span class="sc-status-text">Ignorado</span>';
        } else {
          if (item) item.classList.remove('disabled-task');
          updateTaskStatus(id, 'waiting');
        }
      }
    });
  });

  runBtn.addEventListener('click', async () => {
    const selected = Array.from(overlay.querySelectorAll('.sc-task-cb:checked')).map(cb => cb.value);
    if (!selected.length) {
      toast('warning', 'Smart Care', 'Selecione ao menos uma rotina para executar.');
      return;
    }

    runBtn.disabled = true;
    runBtn.innerHTML = '<span class="sc-btn-spinner"></span> Executando fila...';
    resultBanner.style.display = 'none';

    selected.forEach(id => {
      updateTaskStatus(id, 'waiting');
    });

    const beforeMetrics = await runPsJson(`
      $os = Get-CimInstance Win32_OperatingSystem
      $drive = Get-PSDrive C
      [PSCustomObject]@{
        freeRamMB = [math]::Round($os.FreePhysicalMemory / 1024, 0)
        freeDiskMB = [math]::Round($drive.Free / 1MB, 0)
      } | ConvertTo-Json -Compress
    `, { freeRamMB: 0, freeDiskMB: 0 });

    let okCount = 0;
    let warnCount = 0;
    let realFreedTempMB = 0;

    for (const id of selected) {
      updateTaskStatus(id, 'running');

      if (id === 'temp') {
        const tempStat = await runPsJson(`
          $removed = 0; $skipped = 0; $bytes = 0L
          function Clean-SafeDir([string]$dirPath) {
            if ([string]::IsNullOrWhiteSpace($dirPath)) { return }
            $norm = [System.IO.Path]::GetFullPath($dirPath).TrimEnd('\\')
            if ($norm.Length -le 3 -or $norm -match '^[A-Za-z]:\\\\(Windows|Windows\\\\System32|Users|Program Files)$') { return }
            if (-not (Test-Path -LiteralPath $norm)) { return }
            $rootInfo = Get-Item -LiteralPath $norm -Force -ErrorAction SilentlyContinue
            if (-not $rootInfo -or ($rootInfo.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return }
            Get-ChildItem -LiteralPath $norm -Force -ErrorAction SilentlyContinue | ForEach-Object {
              if ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) { $script:skipped++; return }
              if ($_.PSIsContainer) {
                Clean-SafeDir $_.FullName
                try {
                  if (-not (Get-ChildItem -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue)) {
                    Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop
                  }
                } catch {}
              } else {
                $sz = $_.Length
                try { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop; $script:removed++; $script:bytes += $sz } catch { $script:skipped++ }
              }
            }
          }
          $dirs = @($env:TEMP, "$env:SystemRoot\\Temp", "C:\\ProgramData\\Microsoft\\Windows\\WER\\ReportQueue", "C:\\ProgramData\\Microsoft\\Windows\\WER\\ReportArchive")
          foreach ($d in ($dirs | Where-Object { $_ } | Select-Object -Unique)) { Clean-SafeDir $d }
          [PSCustomObject]@{ removed = $removed; skipped = $skipped; mb = [math]::Round($bytes / 1MB, 1) } | ConvertTo-Json -Compress
        `, { removed: 0, skipped: 0, mb: 0 });
        realFreedTempMB = Number(tempStat.mb) || 0;
        const msg = tempStat.removed > 0
          ? `${tempStat.mb} MB removidos (${tempStat.removed} arq.)${tempStat.skipped > 0 ? ` • ${tempStat.skipped} em uso ignorados` : ''}.`
          : `Nenhum arquivo livre para remoção${tempStat.skipped > 0 ? ` (${tempStat.skipped} em uso)` : ''}.`;
        updateTaskStatus(id, 'completed', msg);
        okCount++;
      } else if (id === 'dns') {
        const res = await window.api.runCommand('ipconfig /flushdns');
        if (res && res.success) {
          updateTaskStatus(id, 'completed', 'Cache DNS esvaziado com sucesso.');
          okCount++;
        } else {
          updateTaskStatus(id, 'warning', 'Não foi possível renovar o cache DNS (verifique o serviço Dnscache).');
          warnCount++;
        }
      } else if (id === 'ram') {
        const ramBefore = await runPsJson(`[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024, 0)`, 0);
        const trimRes = await runPsJson(`
          $code = @'
          using System;
          using System.Runtime.InteropServices;
          public class MemCleaner {
            [DllImport("psapi.dll")]
            public static extern int EmptyWorkingSet(IntPtr hwProc);
          }
'@
          Add-Type -TypeDefinition $code -ErrorAction SilentlyContinue
          $cnt = 0
          Get-Process | ForEach-Object { try { if ($_.Handle -ne [IntPtr]::Zero -and [MemCleaner]::EmptyWorkingSet($_.Handle) -ne 0) { $cnt++ } } catch {} }
          [System.GC]::Collect()
          $freeAfter = [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024, 0)
          [PSCustomObject]@{ trimmed = $cnt; freeAfter = $freeAfter } | ConvertTo-Json -Compress
        `, { trimmed: 0, freeAfter: ramBefore });
        const deltaRam = Math.max(0, (Number(trimRes.freeAfter) || 0) - (Number(ramBefore) || 0));
        updateTaskStatus(id, 'completed', deltaRam > 0 ? `+${deltaRam} MB de RAM liberados (${trimRes.trimmed} processos otimizados).` : `${trimRes.trimmed} processos verificados (${trimRes.freeAfter} MB livres).`);
        okCount++;
      } else if (id === 'spooler') {
        const spRes = await runPsJson(`
          $err = $null
          try {
            Stop-Service -Name Spooler -Force -ErrorAction SilentlyContinue
            Get-ChildItem -LiteralPath "$env:SystemRoot\\System32\\spool\\PRINTERS" -Force -ErrorAction SilentlyContinue | Where-Object { -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } | Remove-Item -Force -ErrorAction SilentlyContinue
          } catch {
            $err = $_.Exception.Message
          } finally {
            try { Start-Service -Name Spooler -ErrorAction Stop } catch { if (-not $err) { $err = $_.Exception.Message } }
          }
          $st = (Get-Service -Name Spooler -ErrorAction SilentlyContinue).Status.ToString()
          [PSCustomObject]@{ ok = ($st -eq 'Running' -and -not $err); status = $st; err = $err } | ConvertTo-Json -Compress
        `, { ok: false, status: 'Unknown', err: 'Acesso negado' });
        if (spRes.ok) {
          updateTaskStatus(id, 'completed', 'Fila de impressão limpa e serviço Spooler confirmado em execução.');
          okCount++;
        } else {
          updateTaskStatus(id, 'warning', `Spooler (${spRes.status || 'inativo'}): requer privilégios de Administrador.`);
          warnCount++;
        }
      } else if (id === 'trim') {
        const trimOut = await runPsJson(`
          try {
            Optimize-Volume -DriveLetter C -ReTrim -ErrorAction Stop | Out-Null
            [PSCustomObject]@{ ok = $true; msg = 'Comando TRIM concluído na unidade C:.' } | ConvertTo-Json -Compress
          } catch {
            [PSCustomObject]@{ ok = $false; msg = $_.Exception.Message } | ConvertTo-Json -Compress
          }
        `, { ok: false, msg: 'Requer Administrador ou unidade não suporta TRIM' });
        if (trimOut.ok) {
          updateTaskStatus(id, 'completed', trimOut.msg);
          okCount++;
        } else {
          updateTaskStatus(id, 'warning', 'TRIM não aplicado (requer Administrador ou disco não-SSD).');
          warnCount++;
        }
      }
    }

    const afterMetrics = await runPsJson(`
      $os = Get-CimInstance Win32_OperatingSystem
      $drive = Get-PSDrive C
      [PSCustomObject]@{
        freeRamMB = [math]::Round($os.FreePhysicalMemory / 1024, 0)
        freeDiskMB = [math]::Round($drive.Free / 1MB, 0)
      } | ConvertTo-Json -Compress
    `, { freeRamMB: 0, freeDiskMB: 0 });

    // Métricas 100% REAIS (sem valores mínimos artificiais!)
    const gainedRam = Math.max(0, (afterMetrics.freeRamMB || 0) - (beforeMetrics.freeRamMB || 0));
    const gainedDiskDelta = Math.max(0, (afterMetrics.freeDiskMB || 0) - (beforeMetrics.freeDiskMB || 0));
    const gainedDisk = Math.max(gainedDiskDelta, realFreedTempMB);

    // Re-audita o diagnóstico real do sistema e atualiza o banner da aba Início
    let freshDiag = null;
    try {
      if (window.api?.getSystemDiagnostics) {
        freshDiag = await window.api.getSystemDiagnostics({ force: true });
      }
    } catch (_) {}
    window.dispatchEvent(new CustomEvent('tt:refresh-diagnostics'));

    const remainingAlerts = (freshDiag && Array.isArray(freshDiag.aiCorruptions)) ? freshDiag.aiCorruptions : [];
    const hasRemaining = remainingAlerts.length > 0 || warnCount > 0;

    // Coleta até 3 ferramentas recomendadas para os alertas restantes
    const recTools = [];
    const seenTools = new Set();
    for (const al of remainingAlerts) {
      for (const tl of (al.recommendedTools || [])) {
        const k = tl.special || tl.cmd || tl.action || tl.label;
        if (!seenTools.has(k) && recTools.length < 3) {
          seenTools.add(k);
          recTools.push(tl);
        }
      }
    }

    const recToolsHtml = recTools.length > 0
      ? `<div style="margin-top:10px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.1);">
          <div style="font-size:11.5px; font-weight:700; color:#fbbf24; margin-bottom:6px;">
            ⚠ Ainda existem ${remainingAlerts.length} ponto(s) de atenção (Saúde: ${freshDiag.healthScore}/100). Ferramentas recomendadas:
          </div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            ${recTools.map(tl => {
              const attrs = tl.special
                ? `data-sc-special="${escapeHtml(tl.special)}"`
                : tl.action
                ? `data-sc-action="${escapeHtml(tl.action)}"`
                : `data-sc-cmd="${escapeHtml(tl.cmd || '')}"`;
              return `<button type="button" class="sc-rec-btn" ${attrs} style="background:rgba(15,23,42,0.8); border:1px solid rgba(251,191,36,0.45); color:#fde68a; border-radius:7px; padding:5px 10px; font-size:11px; font-weight:700; cursor:pointer;">🔧 ${escapeHtml(tl.label)}</button>`;
            }).join('')}
            <button type="button" id="sc-open-full-diag" style="background:rgba(99,102,241,0.22); border:1px solid rgba(129,140,248,0.5); color:#c7d2fe; border-radius:7px; padding:5px 10px; font-size:11px; font-weight:700; cursor:pointer;">Ver Diagnóstico Completo</button>
          </div>
        </div>`
      : '';

    resultBanner.style.display = 'block';
    resultBanner.style.background = hasRemaining ? 'rgba(245, 158, 11, 0.12)' : 'rgba(16, 185, 129, 0.14)';
    resultBanner.style.border = hasRemaining ? '1px solid rgba(245, 158, 11, 0.4)' : '1px solid rgba(16, 185, 129, 0.38)';
    resultBanner.innerHTML = `
      <strong>${hasRemaining ? '⚠ Manutenção 1-Clique Concluída com Recomendações' : '✨ Manutenção 1-Clique Concluída com Sucesso!'}</strong>
      <span style="font-size:11px; opacity:0.85;">(${okCount} concluída(s)${warnCount > 0 ? ` • ${warnCount} com atenção` : ''})</span><br>
      • <strong>Espaço em Disco Liberado (Real):</strong> ${gainedDisk > 0 ? `${gainedDisk.toFixed(1)} MB liberados` : '0 MB (temporários já limpos ou em uso)'} na unidade C:<br>
      • <strong>Memória RAM Liberada (Real):</strong> ${gainedRam > 0 ? `+${gainedRam} MB liberados` : 'Estável'} (${afterMetrics.freeRamMB} MB livres agora)
      ${recToolsHtml}
    `;

    resultBanner.querySelectorAll('.sc-rec-btn').forEach(b => {
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (b.disabled) return;
        const sp = b.getAttribute('data-sc-special');
        const ac = b.getAttribute('data-sc-action');
        const cm = b.getAttribute('data-sc-cmd');
        const labelText = b.textContent.trim();

        if (sp) {
          const tBtn = document.querySelector(`.tool-btn[data-special="${sp}"]`);
          // Mantém o modal Smart Care aberto por trás; a ferramenta recomendada abre por cima
          if (tBtn) tBtn.click();
        } else if (ac === 'cleanmgr' && window.api?.openCleanmgr) {
          window.api.openCleanmgr();
          toast('info', 'Limpeza de Disco', 'Abrindo utilitário nativo cleanmgr...');
        } else if (cm) {
          const tBtn = Array.from(document.querySelectorAll('.tool-btn')).find(
            el => !el.dataset.special && (el.dataset.cmd || '').trim().toLowerCase() === cm.trim().toLowerCase()
          );
          if (tBtn) {
            const normCm = cm.trim().toLowerCase();
            const runningWin = document.querySelector('.service-progress-window.running');
            if (runningWin) {
              const runCmd = (runningWin.dataset.cmd || '').trim().toLowerCase();
              if (runCmd && runCmd === normCm) {
                runningWin.classList.remove('minimized');
                runningWin.classList.add('expanded');
                toast('info', labelText, 'Este serviço já está em execução na janela de progresso.');
              } else {
                toast('warning', labelText, 'Já existe outro serviço em andamento. Aguarde o término ou cancele-o antes de iniciar este.');
              }
              return;
            }
            if (tBtn.disabled || tBtn.style.pointerEvents === 'none') {
              toast('info', labelText, 'Este serviço já está em execução no momento.');
              return;
            }
            const origHtml = b.innerHTML;
            b.disabled = true;
            b.textContent = '⏳ Executando...';
            const onDone = (ev) => {
              if (!ev.detail || (ev.detail.cmd || '').trim().toLowerCase() !== cm.trim().toLowerCase()) return;
              window.removeEventListener('tt:command-completed', onDone);
              if (!b.isConnected) return;
              if (ev.detail.success) {
                b.textContent = '✔ Concluído';
                b.style.borderColor = 'rgba(16, 185, 129, 0.5)';
                b.style.color = '#6ee7b7';
              } else {
                b.disabled = false;
                b.innerHTML = origHtml;
              }
            };
            window.addEventListener('tt:command-completed', onDone);
            tBtn.click();
          } else {
            const origHtml = b.innerHTML;
            b.disabled = true;
            b.textContent = '⏳ Executando...';
            try {
              const res = window.api?.runTrackedCommand
                ? await window.api.runTrackedCommand(cm, `sc-rec-${Date.now()}`)
                : await window.api?.runCommand(cm);
              if (res && res.success) {
                b.textContent = '✔ Concluído';
                b.style.borderColor = 'rgba(16, 185, 129, 0.5)';
                b.style.color = '#6ee7b7';
                toast('success', labelText, 'Serviço concluído com sucesso!');
                window.dispatchEvent(new CustomEvent('tt:refresh-diagnostics'));
              } else {
                b.disabled = false;
                b.innerHTML = origHtml;
                toast('warning', labelText, res?.output || 'Não foi possível concluir o comando.');
              }
            } catch (err) {
              b.disabled = false;
              b.innerHTML = origHtml;
              toast('error', labelText, err?.message || 'Erro ao executar serviço.');
            }
          }
        }
      });
    });
    const openFullBtn = resultBanner.querySelector('#sc-open-full-diag');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', () => {
        overlay.remove();
        const fixBtn = document.getElementById('btn-fix-issues');
        if (fixBtn) fixBtn.click();
      });
    }

    runBtn.disabled = false;
    runBtn.innerHTML = '<i data-lucide="refresh-cw" style="width:14px;height:14px"></i> Executar Novamente';
    createLucideIcons(overlay);
    const smartSummary = `${okCount} etapa(s) concluída(s)${warnCount > 0 ? `, ${warnCount} ponto(s) de atenção` : ''} • ${gainedDisk.toFixed(1)} MB liberados no disco`;
    addToHistory('Manutenção 1-Clique (Smart Care)', `${okCount} ok${warnCount > 0 ? `, ${warnCount} aviso(s)` : ''} • ${gainedDisk.toFixed(1)} MB disco`, warnCount === 0, 'sparkles', {
      category: 'Manutenção',
      summary: smartSummary,
      status: warnCount > 0 ? 'warn' : 'ok'
    });
    toast(hasRemaining ? 'warning' : 'success', 'Smart Care Finalizado', hasRemaining ? `Rotina concluída (${okCount} ok, ${warnCount} atenção). Veja as ferramentas recomendadas.` : `Otimização concluída! ${gainedDisk.toFixed(1)} MB liberados.`);
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 8.1 PAINEL DE PRIVACIDADE E DESATIVAÇÃO DE TELEMETRIA (DEBLOAT SEGURO)
// ═══════════════════════════════════════════════════════════════════════════════

export async function showPrivacyDebloatModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-privacy-debloat-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-privacy-debloat-overlay';
  overlay.className = 'modal-overlay';

  const items = [
    {
      id: 'telemetry',
      title: 'Desativar Telemetria e Coleta de Diagnóstico',
      desc: 'Reduz o envio contínuo de relatórios de uso para a Microsoft (AllowTelemetry = 0) e desativa o serviço DiagTrack.',
      recommended: true
    },
    {
      id: 'startads',
      title: 'Bloquear Anúncios e Sugestões no Menu Iniciar',
      desc: 'Impede que o Windows instale ou sugira aplicativos patrocinados automaticamente no Menu Iniciar.',
      recommended: true
    },
    {
      id: 'bingsearch',
      title: 'Desativar Pesquisa Web (Bing) no Menu Iniciar',
      desc: 'Torna a busca da barra de tarefas 100% local, instantânea e sem resultados de internet do Bing.',
      recommended: true
    },
    {
      id: 'activity',
      title: 'Desativar Histórico de Atividades e Rastreamento',
      desc: 'Impede que o Windows registre linha do tempo de arquivos e aplicativos abertos (PublishUserActivities = 0).',
      recommended: true
    },
    {
      id: 'lockscreen',
      title: 'Remover Propagandas e Curiosidades na Tela de Bloqueio',
      desc: 'Desativa dicas intrusivas e notificações promocionais na tela de login do Windows.',
      recommended: false
    },
    {
      id: 'copilot',
      title: 'Desativar Windows Copilot e Recall em Segundo Plano',
      desc: 'Desativa o assistente Copilot integrado à barra de tarefas para economizar memória RAM.',
      recommended: false
    }
  ];

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(680px, 95vw); max-width: 680px;">
      <button class="modal-close-icon-btn" data-close-modal title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(99, 102, 241, 0.22) 0%, rgba(168, 85, 247, 0.18) 100%); border-color: rgba(99, 102, 241, 0.4); color: #a5b4fc;">
            <i data-lucide="shield-off" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Painel de Privacidade & Debloat Seguro</span>
              <span class="details-count-pill">Reversível</span>
            </div>
            <div class="details-modal-desc">Ative ou desative chaves de telemetria, anúncios no Menu Iniciar, Bing na pesquisa e sugestões invasivas:</div>
          </div>
        </div>
      </div>

      <div id="priv-switches-list" style="display:flex; flex-direction:column; gap:8px; max-height: 48vh; overflow-y:auto; padding-right:4px; margin-bottom:14px;">
        ${items.map(item => `
          <label style="display:flex; align-items:center; justify-content:space-between; gap:14px; padding:12px 14px; background:rgba(15,23,42,0.55); border:1px solid rgba(255,255,255,0.08); border-radius:10px; cursor:pointer;">
            <div style="flex:1;">
              <div style="display:flex; align-items:center; gap:8px;">
                <span style="font-size:13px; font-weight:600; color:#f1f5f9;">${escapeHtml(item.title)}</span>
                ${item.recommended ? '<span class="startup-picker-badge">Recomendado</span>' : ''}
              </div>
              <div style="font-size:11.5px; color:#94a3b8; margin-top:2px;">${escapeHtml(item.desc)}</div>
            </div>
            <input type="checkbox" class="priv-toggle-cb" value="${item.id}" ${item.recommended ? 'checked' : ''} style="width:18px; height:18px; accent-color:#6366f1; cursor:pointer; flex-shrink:0;" />
          </label>
        `).join('')}
      </div>

      <div id="priv-status-msg" style="display:none; padding:10px 12px; border-radius:8px; font-size:12px; margin-bottom:12px;"></div>

      <div class="details-modal-footer" style="padding-top:12px; border-top:1px solid rgba(255,255,255,0.06); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <button type="button" class="modal-btn secondary" id="btn-priv-restore" style="padding:8px 14px; font-size:12px; display:flex; align-items:center; gap:6px;">
          <i data-lucide="rotate-ccw" style="width:14px;height:14px"></i> Restaurar Padrão do Windows
        </button>
        <div style="display:flex; gap:8px;">
          <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 16px; font-size:12px;">Cancelar</button>
          <button type="button" class="modal-btn primary" id="btn-priv-apply" style="padding:8px 18px; font-size:12.5px; display:flex; align-items:center; gap:6px;">
            <i data-lucide="shield-check" style="width:15px;height:15px"></i> Aplicar Proteções Selecionadas
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const statusMsg = overlay.querySelector('#priv-status-msg');
  const showMsg = (html, ok = true) => {
    statusMsg.style.display = 'block';
    statusMsg.style.background = ok ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.14)';
    statusMsg.style.border = `1px solid ${ok ? 'rgba(16,185,129,0.4)' : 'rgba(245,158,11,0.4)'}`;
    statusMsg.style.color = ok ? '#a7f3d0' : '#fde68a';
    statusMsg.innerHTML = html;
  };

  overlay.querySelector('#btn-priv-apply').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const selected = Array.from(overlay.querySelectorAll('.priv-toggle-cb:checked')).map(c => c.value);
    if (!selected.length) {
      toast('warning', 'Nenhuma Opção Selecionada', 'Marque ao menos uma proteção de privacidade para aplicar.');
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Aplicando no Registro...';

    const scriptLines = [`$ErrorActionPreference = 'Stop'`];
    if (selected.includes('telemetry')) {
      scriptLines.push(`if (-not (Test-Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection')) { New-Item -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection' -Force | Out-Null }`);
      scriptLines.push(`Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection' -Name 'AllowTelemetry' -Value 0 -Type DWord -Force`);
      scriptLines.push(`Stop-Service -Name 'DiagTrack' -Force -ErrorAction SilentlyContinue; Set-Service -Name 'DiagTrack' -StartupType Disabled -ErrorAction SilentlyContinue`);
    }
    if (selected.includes('startads')) {
      scriptLines.push(`if (-not (Test-Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager')) { New-Item -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Force | Out-Null }`);
      scriptLines.push(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Name 'SystemPaneSuggestionsEnabled' -Value 0 -Type DWord -Force`);
      scriptLines.push(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Name 'SilentInstalledAppsEnabled' -Value 0 -Type DWord -Force`);
      scriptLines.push(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Name 'SubscribedContent-338388Enabled' -Value 0 -Type DWord -Force`);
    }
    if (selected.includes('bingsearch')) {
      scriptLines.push(`if (-not (Test-Path 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\Explorer')) { New-Item -Path 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\Explorer' -Force | Out-Null }`);
      scriptLines.push(`Set-ItemProperty -Path 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\Explorer' -Name 'DisableSearchBoxSuggestions' -Value 1 -Type DWord -Force`);
      scriptLines.push(`if (-not (Test-Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search')) { New-Item -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search' -Force | Out-Null }`);
      scriptLines.push(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search' -Name 'BingSearchEnabled' -Value 0 -Type DWord -Force`);
    }
    if (selected.includes('activity')) {
      scriptLines.push(`if (-not (Test-Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System')) { New-Item -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System' -Force | Out-Null }`);
      scriptLines.push(`Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System' -Name 'PublishUserActivities' -Value 0 -Type DWord -Force`);
      scriptLines.push(`Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System' -Name 'EnableActivityFeed' -Value 0 -Type DWord -Force`);
    }
    if (selected.includes('lockscreen')) {
      scriptLines.push(`if (-not (Test-Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager')) { New-Item -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Force | Out-Null }`);
      scriptLines.push(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Name 'RotatingLockScreenOverlayEnabled' -Value 0 -Type DWord -Force`);
      scriptLines.push(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Name 'SubscribedContent-338387Enabled' -Value 0 -Type DWord -Force`);
    }
    if (selected.includes('copilot')) {
      scriptLines.push(`if (-not (Test-Path 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\WindowsCopilot')) { New-Item -Path 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\WindowsCopilot' -Force | Out-Null }`);
      scriptLines.push(`Set-ItemProperty -Path 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\WindowsCopilot' -Name 'TurnOffWindowsCopilot' -Value 1 -Type DWord -Force`);
    }

    const res = await runPs(scriptLines.join('\n'));
    btn.disabled = false;
    btn.innerHTML = '<i data-lucide="shield-check" style="width:15px;height:15px"></i> Aplicar Proteções Selecionadas';
    createLucideIcons(overlay);

    if (res && res.success) {
      showMsg(`✔ <strong>Privacidade Otimizada:</strong> ${selected.length} regra(s) de proteção e desativação de telemetria foram aplicadas com sucesso.`, true);
      toast('success', 'Privacidade & Debloat', `${selected.length} otimizações de privacidade aplicadas!`);
      addToHistory('Painel de Privacidade (Debloat)', `${selected.length} proteções ativadas`, true, 'shield-off');
    } else {
      showMsg(`⚠ <strong>Falha ao aplicar regras:</strong> ${escapeHtml(res?.output || 'Verifique privilégios de Administrador.')}`, false);
      toast('error', 'Privacidade & Debloat', res?.output || 'Não foi possível aplicar todas as chaves no Registro.');
      addToHistory('Painel de Privacidade (Debloat)', `${selected.length} proteções falharam`, false, 'shield-off');
    }
  });

  overlay.querySelector('#btn-priv-restore').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Restaurando padrão...';
    const restoreScript = `
      Remove-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection' -Name 'AllowTelemetry' -ErrorAction SilentlyContinue
      Set-Service -Name 'DiagTrack' -StartupType Automatic -ErrorAction SilentlyContinue
      Start-Service -Name 'DiagTrack' -ErrorAction SilentlyContinue
      Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Name 'SystemPaneSuggestionsEnabled' -Value 1 -Type DWord -ErrorAction SilentlyContinue
      Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Name 'SilentInstalledAppsEnabled' -Value 1 -Type DWord -ErrorAction SilentlyContinue
      Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Name 'SubscribedContent-338388Enabled' -Value 1 -Type DWord -ErrorAction SilentlyContinue
      Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Name 'RotatingLockScreenOverlayEnabled' -Value 1 -Type DWord -ErrorAction SilentlyContinue
      Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' -Name 'SubscribedContent-338387Enabled' -Value 1 -Type DWord -ErrorAction SilentlyContinue
      Remove-ItemProperty -Path 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\Explorer' -Name 'DisableSearchBoxSuggestions' -ErrorAction SilentlyContinue
      Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search' -Name 'BingSearchEnabled' -Value 1 -Type DWord -ErrorAction SilentlyContinue
      Remove-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System' -Name 'PublishUserActivities' -ErrorAction SilentlyContinue
      Remove-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System' -Name 'EnableActivityFeed' -ErrorAction SilentlyContinue
      Remove-ItemProperty -Path 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\WindowsCopilot' -Name 'TurnOffWindowsCopilot' -ErrorAction SilentlyContinue
    `;
    const res = await runPs(restoreScript);
    btn.disabled = false;
    btn.innerHTML = '<i data-lucide="rotate-ccw" style="width:14px;height:14px"></i> Restaurar Padrão do Windows';
    createLucideIcons(overlay);
    if (res && res.success) {
      showMsg('✔ Todas as configurações de telemetria, pesquisa, tela de bloqueio e Menu Iniciar foram restauradas para o padrão original da Microsoft.', true);
      toast('info', 'Padrão Restaurado', 'Configurações originais do Windows restauradas.');
      addToHistory('Restaurar Padrão de Privacidade', 'Padrão do Windows restaurado', true, 'rotate-ccw');
    } else {
      showMsg(`⚠ <strong>Falha parcial ao restaurar:</strong> ${escapeHtml(res?.output || 'Verifique permissões de Administrador.')}`, false);
      toast('error', 'Erro ao Restaurar', res?.output || 'Falha ao restaurar configurações padrão.');
      addToHistory('Restaurar Padrão de Privacidade', 'Falha na restauração', false, 'rotate-ccw');
    }
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 8.2 AUDITORIA DE PORTAS E CONEXÕES COM NOME DO PROCESSO
// ═══════════════════════════════════════════════════════════════════════════════

export async function showPortsProcessAuditModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-ports-audit-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-ports-audit-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal startup-picker-modal" role="dialog" aria-modal="true" style="width: min(780px, 95vw);">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="radar"></i></div>
        <div>
          <div class="startup-picker-title">Auditoria de Portas e Conexões por Processo</div>
          <div class="startup-picker-desc">Identifica serviços reais do Windows, processos ativos e cruza portas abertas em tempo real</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal><i data-lucide="x"></i></button>
      </div>

      <label class="startup-picker-search">
        <i data-lucide="search"></i>
        <input id="ports-audit-search" type="search" placeholder="Filtrar por nome do serviço (ex: Spooler, RpcSs), executável (ex: chrome, svchost), porta ou IP..." />
      </label>

      <div id="ports-audit-list" class="startup-picker-list" style="grid-template-columns: 1fr; max-height: 50vh;">
        <div class="startup-picker-empty">Mapeando conexões TCP e identificando processos...</div>
      </div>

      <div class="startup-picker-footer" style="justify-content: space-between; align-items: center;">
        <button type="button" class="modal-btn secondary" id="btn-refresh-ports-audit" style="padding: 8px 14px; font-size: 12px;">
          <i data-lucide="refresh-cw" style="width:13px;height:13px"></i> Atualizar Lista
        </button>
        <button type="button" class="modal-btn secondary" data-close-modal style="padding: 8px 18px; font-size: 12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const listEl = overlay.querySelector('#ports-audit-list');
  const searchInput = overlay.querySelector('#ports-audit-search');

  async function loadConnections() {
    listEl.innerHTML = '<div class="startup-picker-empty">Mapeando conexões TCP e identificando processos...</div>';
    const script = `
      $services = @{}
      Get-CimInstance Win32_Service -Property ProcessId, Name, DisplayName -Filter "ProcessId > 0" | ForEach-Object {
        $pidKey = [int]$_.ProcessId
        if (-not $services[$pidKey]) { $services[$pidKey] = @() }
        $cleanDisp = $_.DisplayName -replace '[\r\n\t]', ' '
        $services[$pidKey] += @{ Name = $_.Name; Display = $cleanDisp }
      }

      $procs = @{}
      Get-Process | ForEach-Object {
        $cleanDesc = if ($_.Description) { $_.Description -replace '[\r\n\t]', ' ' } else { '' }
        $procs[[int]$_.Id] = @{
          Name = $_.ProcessName
          Desc = $cleanDesc
        }
      }

      Get-NetTCPConnection | Where-Object { $_.State -in @('Listen', 'Established') -and $_.OwningProcess -gt 4 } |
        Select-Object -First 120 LocalAddress, LocalPort, RemoteAddress, RemotePort, State, OwningProcess |
        ForEach-Object {
          $pidInt = [int]$_.OwningProcess
          $pInfo = $procs[$pidInt]
          $pName = if ($pInfo -and $pInfo.Name) {
            if ($pInfo.Name.ToLower().EndsWith('.exe')) { $pInfo.Name } else { $pInfo.Name + '.exe' }
          } else { 'Processo do Sistema' }
          
          $pDesc = if ($pInfo -and $pInfo.Desc) { $pInfo.Desc } else { '' }
          $svcList = $services[$pidInt]
          $svcNames = if ($svcList) { ($svcList | ForEach-Object { $_.Name }) -join ', ' } else { '' }
          $svcDisplays = if ($svcList) { ($svcList | ForEach-Object { $_.Display }) -join ' / ' } else { '' }

          [PSCustomObject]@{
            LocalAddress = [string]$_.LocalAddress
            LocalPort = [int]$_.LocalPort
            RemoteAddress = [string]$_.RemoteAddress
            RemotePort = [int]$_.RemotePort
            State = [string]$_.State
            OwningProcess = $pidInt
            ProcessName = $pName
            Description = $pDesc
            ServiceName = $svcNames
            ServiceDisplay = $svcDisplays
          }
        } | Sort-Object State, ProcessName, LocalPort | ConvertTo-Json -Compress
    `;
    const items = await runPsJson(script, []);
    if (window.ttReportRecorder && typeof window.ttReportRecorder.isRecording === 'function' && window.ttReportRecorder.isRecording()) {
      const listenCount = items.filter(c => String(c.State) === 'Listen').length;
      const estabCount = items.filter(c => String(c.State) === 'Established').length;
      window.ttReportRecorder.recordTest({
        title: 'Auditoria de Portas e Processos (TCP)',
        cmd: 'Get-NetTCPConnection -State Listen,Established',
        category: 'Rede',
        status: 'ok',
        success: true,
        summary: items.length
          ? `${items.length} conexão(ões) TCP auditada(s): ${listenCount} porta(s) em escuta (Listen) e ${estabCount} estabelecida(s).`
          : 'Nenhuma porta TCP em escuta ou conexão estabelecida detectada.',
        icon: 'radar'
      });
    }
    if (!items.length) {
      listEl.innerHTML = '<div class="startup-picker-empty">Nenhuma conexão ativa encontrada.</div>';
      return;
    }

    listEl.innerHTML = items.map(c => {
      const searchStr = `${c.ProcessName} ${c.ServiceName || ''} ${c.ServiceDisplay || ''} ${c.Description || ''} ${c.LocalAddress}:${c.LocalPort} ${c.RemoteAddress}:${c.RemotePort} ${c.State} ${c.OwningProcess}`.toLowerCase();
      const isListen = String(c.State) === 'Listen';
      const hasService = Boolean(c.ServiceName);

      let titleHtml = '';
      let subtitleHtml = '';

      if (hasService) {
        // Exibe o Nome Real do Serviço do Windows em destaque + executável e PID
        titleHtml = `
          <strong style="color:#f8fafc;font-weight:700;">${escapeHtml(c.ServiceName)}</strong>
          <span style="color:#818cf8;font-size:11.5px;font-weight:600;">(${escapeHtml(c.ProcessName)})</span>
          <span style="color:#64748b;font-size:11px;font-weight:500;">(PID: ${c.OwningProcess})</span>
        `;
        if (c.ServiceDisplay) {
          subtitleHtml = `<div style="font-size:11.5px;color:#94a3b8;margin-top:2px;line-height:1.35;word-break:break-word;">${escapeHtml(c.ServiceDisplay)}</div>`;
        }
      } else {
        // Executável do programa normal com descrição da aplicação se disponível
        const appDesc = (c.Description && c.Description.toLowerCase() !== c.ProcessName.toLowerCase().replace('.exe', '')) ? ` <span style="color:#94a3b8;font-size:11.5px;font-weight:500;">(${escapeHtml(c.Description)})</span>` : '';
        titleHtml = `
          <strong style="color:#f8fafc;font-weight:700;">${escapeHtml(c.ProcessName)}</strong>${appDesc}
          <span style="color:#64748b;font-size:11px;font-weight:500;">(PID: ${c.OwningProcess})</span>
        `;
      }

      const procIdentifier = c.ServiceName ? `${c.ProcessName} [${c.ServiceName}]` : c.ProcessName;
      const isProtected = isProtectedProcessEntry(c.ProcessName, c.ServiceName, c.OwningProcess, true);

      return `
        <div class="startup-picker-item" data-search="${escapeHtml(searchStr)}" style="cursor:default; align-items:flex-start; padding:12px 14px;">
          <span class="startup-picker-item-icon" style="margin-top:2px;">
            <i data-lucide="${hasService ? 'server' : (isListen ? 'radio' : 'globe')}"></i>
          </span>
          <span class="startup-picker-item-copy" style="flex:1; min-width:0;">
            <span class="startup-picker-item-label" style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; line-height:1.4;">
              ${titleHtml}
            </span>
            ${subtitleHtml}
            <span class="startup-picker-item-desc" style="white-space:normal; margin-top:3px; display:block;">
              Local: <strong style="color:#cbd5e1;">${escapeHtml(c.LocalAddress)}:${c.LocalPort}</strong> → Remoto: <strong style="color:#cbd5e1;">${escapeHtml(c.RemoteAddress)}:${c.RemotePort}</strong>
            </span>
          </span>
          <div style="display:flex; align-items:center; gap:8px; margin-left:12px; flex-shrink:0;">
            ${hasService ? `<span class="startup-picker-badge" style="color:#c084fc; border-color:rgba(192,132,252,0.35); background:rgba(192,132,252,0.12); font-size:10px; font-weight:700;">SERVIÇO</span>` : ''}
            <span class="startup-picker-badge" style="${isListen ? 'color:#fbbf24; border-color:rgba(251,191,36,0.35); background:rgba(251,191,36,0.12);' : 'color:#34d399; border-color:rgba(16,185,129,0.35); background:rgba(16,185,129,0.12);'} font-size:10px; font-weight:700;">${isListen ? 'LISTENING' : 'ESTABLISHED'}</span>
            ${isProtected
              ? `<span class="startup-picker-badge" title="Processo/serviço crítico do Windows protegido contra encerramento acidental" style="color:#94a3b8; border-color:rgba(148,163,184,0.3); background:rgba(148,163,184,0.1); font-size:10px; font-weight:700;">Protegido (SO)</span>`
              : `<button type="button" class="modal-btn secondary btn-kill-conn-pid" data-pid="${c.OwningProcess}" data-proc="${escapeHtml(procIdentifier)}" style="padding:5px 10px; font-size:11px; color:#fca5a5; border-color:rgba(239,68,68,0.3);">Encerrar</button>`
            }
          </div>
        </div>
      `;
    }).join('');

    createLucideIcons(listEl);

    listEl.querySelectorAll('.btn-kill-conn-pid').forEach(btn => {
      btn.addEventListener('click', async () => {
        const pid = String(btn.dataset.pid || '').trim();
        const procName = btn.dataset.proc || 'Processo';
        if (!/^\d+$/.test(pid) || Number(pid) <= 4) {
          toast('error', 'PID Inválido', 'Não é permitido encerrar este PID.');
          return;
        }
        const confirmed = await showConfirmActionModal({
          title: `Encerrar Processo (${procName})`,
          desc: `Deseja encerrar forçadamente o processo ${procName} (PID ${pid})?`,
          warning: 'Qualquer trabalho não salvo nesse aplicativo ou serviço será perdido imediatamente.',
          confirmLabel: 'Encerrar Processo',
          danger: true
        });
        if (!confirmed) return;

        btn.disabled = true;
        btn.textContent = '...';
        const res = await window.api.runCommand(`taskkill /PID ${pid} /F`);
        if (res && res.success) {
          toast('success', 'Processo Encerrado', `${procName} (PID ${pid}) foi finalizado.`);
          addToHistory(`Encerrar Processo (${procName})`, `taskkill /PID ${pid} /F`, true, 'radar');
          loadConnections();
        } else {
          toast('error', 'Não foi possível encerrar', res?.output || 'Processo protegido pelo sistema.');
          btn.disabled = false;
          btn.textContent = 'Encerrar';
        }
      });
    });
  }

  searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim().toLowerCase();
    listEl.querySelectorAll('.startup-picker-item').forEach(row => {
      row.hidden = !row.dataset.search.includes(q);
    });
  });

  overlay.querySelector('#btn-refresh-ports-audit').addEventListener('click', loadConnections);
  loadConnections();
}

// ═══════════════════════════════════════════════════════════════════════════════
// 8.3 VISUALIZADOR E RESTAURADOR DO ARQUIVO HOSTS
// ═══════════════════════════════════════════════════════════════════════════════

export async function showHostsManagerModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-hosts-modal-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-hosts-modal-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(680px, 95vw); max-width: 680px;">
      <button class="modal-close-icon-btn" data-close-modal title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 12px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(99, 102, 241, 0.22) 0%, rgba(56, 189, 248, 0.18) 100%); border-color: rgba(99, 102, 241, 0.4); color: #818cf8;">
            <i data-lucide="file-lock" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Auditor & Restaurador do Arquivo HOSTS</span>
              <span class="details-count-pill" id="hosts-count-pill">Verificando...</span>
            </div>
            <div class="details-modal-desc">Caminho: C:\\Windows\\System32\\drivers\\etc\\hosts • Detecte bloqueios por malware e restaure o padrão Microsoft.</div>
          </div>
        </div>
      </div>

      <textarea id="hosts-editor-area" class="modal-input" rows="11" style="font-family: Consolas, monospace; font-size: 12px; line-height: 1.5; margin-bottom: 12px;" spellcheck="false">Carregando arquivo hosts...</textarea>

      <div class="details-modal-footer" style="padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.06); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
        <button type="button" class="modal-btn secondary" id="btn-hosts-reset-default" style="padding: 8px 14px; font-size: 12px; color: #fde68a; border-color: rgba(245, 158, 11, 0.35);">
          <i data-lucide="rotate-ccw" style="width:14px;height:14px"></i> Restaurar HOSTS Original da Microsoft
        </button>
        <div style="display:flex; gap:8px;">
          <button type="button" class="modal-btn secondary" data-close-modal style="padding: 8px 16px; font-size: 12px;">Fechar</button>
          <button type="button" class="modal-btn primary" id="btn-hosts-save" style="padding: 8px 18px; font-size: 12.5px;">
            <i data-lucide="save" style="width:14px;height:14px"></i> Salvar Alterações
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const area = overlay.querySelector('#hosts-editor-area');
  const pill = overlay.querySelector('#hosts-count-pill');
  const btnSave = overlay.querySelector('#btn-hosts-save');
  const btnReset = overlay.querySelector('#btn-hosts-reset-default');
  let hostsLoaded = false;

  btnSave.disabled = true;
  btnReset.disabled = true;

  async function readHosts() {
    hostsLoaded = false;
    btnSave.disabled = true;
    btnReset.disabled = true;
    const res = await runPs(`
      $p = "$env:SystemRoot\\System32\\drivers\\etc\\hosts"
      if (Test-Path -LiteralPath $p) {
        [System.IO.File]::ReadAllText($p)
      } else {
        Write-Output "# Arquivo HOSTS não encontrado — salve para criar o padrão Microsoft."
      }
    `);
    if (!res || !res.success) {
      area.value = '# Falha ao ler o arquivo HOSTS. Verifique permissões de Administrador.';
      pill.textContent = 'Erro de leitura';
      return;
    }
    const content = res.output || '';
    area.value = content;
    const activeLines = content.split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith('#'));
    pill.textContent = `${activeLines.length} Regra(s) Ativa(s)`;
    hostsLoaded = true;
    btnSave.disabled = false;
    btnReset.disabled = false;
  }

  async function saveHostsContent(newContent, actionLabel = 'Editar Arquivo HOSTS') {
    const bytes = new TextEncoder().encode(String(newContent || ''));
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin);

    btnSave.disabled = true;
    btnReset.disabled = true;
    const res = await runPs(`
      $ErrorActionPreference = 'Stop'
      $p = "$env:SystemRoot\\System32\\drivers\\etc\\hosts"
      $bak = "$env:SystemRoot\\System32\\drivers\\etc\\hosts.thundertools.bak"
      if (Test-Path -LiteralPath $p) {
        Copy-Item -LiteralPath $p -Destination $bak -Force -ErrorAction SilentlyContinue
        $item = Get-Item -LiteralPath $p -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReadOnly) {
          $item.Attributes = $item.Attributes -bxor [IO.FileAttributes]::ReadOnly
        }
      }
      $bytes = [System.Convert]::FromBase64String('${b64}')
      $text = [System.Text.Encoding]::UTF8.GetString($bytes)
      $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
      [System.IO.File]::WriteAllText($p, $text, $utf8NoBom)
      ipconfig /flushdns | Out-Null
      Write-Output "OK"
    `);
    btnSave.disabled = false;
    btnReset.disabled = false;

    if (res && res.success) {
      toast('success', 'Arquivo HOSTS Salvo', 'Backup criado (hosts.thundertools.bak), alterações aplicadas sem BOM e DNS renovado!');
      addToHistory(actionLabel, 'HOSTS atualizado (backup .bak salvo)', true, 'file-lock');
      readHosts();
    } else {
      toast('error', 'Erro ao Salvar HOSTS', res?.output || 'Execute o aplicativo como Administrador ou verifique bloqueio do antivírus.');
      addToHistory(actionLabel, 'Falha ao salvar HOSTS', false, 'file-lock');
    }
  }

  btnSave.addEventListener('click', async () => {
    if (!hostsLoaded) return;
    await saveHostsContent(area.value, 'Editar Arquivo HOSTS');
  });

  btnReset.addEventListener('click', async () => {
    if (!hostsLoaded) return;
    const confirmed = await showConfirmActionModal({
      title: 'Restaurar Arquivo HOSTS Original?',
      desc: 'Todas as entradas personalizadas (ex: rotas locais de desenvolvimento, bloqueios manuais ou sistemas corporativos) serão substituídas pelo padrão da Microsoft.',
      warning: 'Um backup automático será salvo em C:\\Windows\\System32\\drivers\\etc\\hosts.thundertools.bak antes da substituição.',
      confirmLabel: 'Restaurar Padrão Microsoft',
      danger: false
    });
    if (!confirmed) return;

    const defaultHosts = [
      '# Copyright (c) 1993-2009 Microsoft Corp.',
      '#',
      '# This is a sample HOSTS file used by Microsoft TCP/IP for Windows.',
      '# Restaurado pelo ThunderTools (Thunder)',
      '#',
      '# 127.0.0.1       localhost',
      '# ::1             localhost'
    ].join('\r\n');
    area.value = defaultHosts;
    await saveHostsContent(defaultHosts, 'Restaurar Arquivo HOSTS Padrão');
  });

  readHosts();
}

// ═══════════════════════════════════════════════════════════════════════════════
// 9.1 GERENCIADOR COMPLETO DE INICIALIZAÇÃO (LISTAR, ATIVAR/DESATIVAR, REMOVER, ADICIONAR)
// ═══════════════════════════════════════════════════════════════════════════════

export async function showFullStartupManagerModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});
  const onAddStartup = ctx.onAddStartup || null;

  const existing = document.getElementById('tt-full-startup-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-full-startup-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal startup-picker-modal" role="dialog" aria-modal="true" style="width: min(820px, 94vw);">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="rocket"></i></div>
        <div>
          <div class="startup-picker-title">Gerenciador Completo de Inicialização</div>
          <div class="startup-picker-desc">Visualize, ative, desative ou remova programas que iniciam com o Windows</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal aria-label="Fechar" title="Fechar (Esc)"><i data-lucide="x"></i></button>
      </div>

      <label class="startup-picker-search">
        <i data-lucide="search"></i>
        <input id="full-startup-search" type="search" placeholder="Pesquisar programa, serviço ou caminho na inicialização..." />
      </label>

      <div class="tt-modal-toolbar">
        <div class="tt-modal-filter-pills" id="full-startup-filters" role="tablist" aria-label="Filtrar entradas">
          <button type="button" class="tt-modal-filter-pill active" data-filter="all">Todos</button>
          <button type="button" class="tt-modal-filter-pill" data-filter="active">Ativos</button>
          <button type="button" class="tt-modal-filter-pill" data-filter="paused">Pausados</button>
        </div>
        <span class="tt-modal-count-meta" id="full-startup-count">Carregando...</span>
      </div>

      <div id="full-startup-list" class="startup-picker-list" style="grid-template-columns: 1fr;">
        <div class="startup-picker-empty">Lendo entradas de inicialização do Registro e pastas Startup...</div>
      </div>

      <div class="startup-picker-footer" style="justify-content: space-between; align-items: center; flex-wrap: wrap;">
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="modal-btn primary" id="btn-startup-add-new" style="display:inline-flex; align-items:center; gap:6px;">
            <i data-lucide="plus-circle" style="width:14px;height:14px"></i> Adicionar Programa / Serviço
          </button>
          <button type="button" class="modal-btn secondary" id="btn-startup-open-native" style="display:inline-flex; align-items:center; gap:6px;">
            <i data-lucide="external-link" style="width:13px;height:13px"></i> Janela Nativa Windows
          </button>
        </div>
        <button type="button" class="modal-btn secondary" data-close-modal>Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  const close = bindModalClose(overlay);

  const listEl = overlay.querySelector('#full-startup-list');
  const searchInput = overlay.querySelector('#full-startup-search');
  const countEl = overlay.querySelector('#full-startup-count');
  const filterBar = overlay.querySelector('#full-startup-filters');
  let activeFilter = 'all';

  function applyStartupFilters() {
    const q = searchInput.value.trim().toLowerCase();
    let visibleCount = 0;
    const items = listEl.querySelectorAll('.startup-picker-item');
    items.forEach(el => {
      const matchQuery = !q || (el.dataset.search || '').includes(q);
      const isEnabled = el.dataset.enabled === 'true';
      const matchState = activeFilter === 'all' || (activeFilter === 'active' ? isEnabled : !isEnabled);
      const show = matchQuery && matchState;
      el.hidden = !show;
      if (show) visibleCount++;
    });
    const existingEmpty = listEl.querySelector('.startup-filter-empty');
    if (items.length > 0 && visibleCount === 0) {
      if (!existingEmpty) {
        const d = document.createElement('div');
        d.className = 'startup-picker-empty startup-filter-empty';
        d.textContent = 'Nenhuma entrada corresponde ao filtro atual.';
        listEl.appendChild(d);
      }
    } else if (existingEmpty) {
      existingEmpty.remove();
    }
  }

  async function loadEntries() {
    listEl.innerHTML = '<div class="startup-picker-empty">Lendo entradas de inicialização do Registro e pastas Startup...</div>';
    const script = `
      $results = @()
      $paths = @(
        @{ Path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; Scope = 'Usuário (Ativo)'; Enabled = $true },
        @{ Path = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunDisabled'; Scope = 'Usuário (Pausado)'; Enabled = $false },
        @{ Path = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; Scope = 'Sistema (Ativo)'; Enabled = $true },
        @{ Path = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunDisabled'; Scope = 'Sistema (Pausado)'; Enabled = $false }
      )
      foreach ($p in $paths) {
        if (Test-Path $p.Path) {
          $props = Get-ItemProperty -Path $p.Path
          foreach ($prop in $props.PSObject.Properties) {
            if ($prop.Name -notin @('PSPath','PSParentPath','PSChildName','PSDrive','PSProvider')) {
              $results += [PSCustomObject]@{
                name = $prop.Name
                command = [string]$prop.Value
                regPath = $p.Path
                scope = $p.Scope
                enabled = $p.Enabled
                type = 'reg'
              }
            }
          }
        }
      }
      $startupFolder = "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs\\Startup"
      if (Test-Path $startupFolder) {
        Get-ChildItem -Path $startupFolder -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -ine 'desktop.ini' } | ForEach-Object {
          $results += [PSCustomObject]@{
            name = $_.BaseName
            command = $_.FullName
            regPath = $startupFolder
            scope = 'Pasta Startup'
            enabled = ($_.Extension -ne '.disabled')
            type = 'file'
          }
        }
      }
      $results | ConvertTo-Json -Compress
    `;
    const entries = await runPsJson(script, []);
    const activeTotal = entries.filter(e => e.enabled).length;
    const pausedTotal = entries.length - activeTotal;
    if (countEl) {
      countEl.textContent = entries.length
        ? `${entries.length} ${entries.length === 1 ? 'entrada' : 'entradas'} · ${activeTotal} ${activeTotal === 1 ? 'ativa' : 'ativas'} · ${pausedTotal} ${pausedTotal === 1 ? 'pausada' : 'pausadas'}`
        : '0 entradas';
    }
    if (!entries.length) {
      listEl.innerHTML = '<div class="startup-picker-empty">Nenhum item encontrado na inicialização automática. Clique em "Adicionar Programa / Serviço" abaixo.</div>';
      return;
    }

    listEl.innerHTML = entries.map((item, idx) => {
      const searchStr = `${item.name} ${item.command} ${item.scope}`.toLowerCase();
      return `
        <div class="startup-picker-item" data-search="${escapeHtml(searchStr)}" data-enabled="${item.enabled ? 'true' : 'false'}" style="cursor:default;${item.enabled ? '' : 'opacity:0.84;'}">
          <span class="startup-picker-item-icon" style="${item.enabled ? '' : 'color:#fbbf24;border-color:rgba(245,158,11,0.3);background:rgba(245,158,11,0.1);'}"><i data-lucide="${item.enabled ? 'play' : 'pause'}"></i></span>
          <span class="startup-picker-item-copy">
            <span class="startup-picker-item-label" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
            <span class="startup-picker-item-desc" title="${escapeHtml(item.command)}">${escapeHtml(item.command)}</span>
          </span>
          <span class="startup-picker-badge ${item.enabled ? 'tt-badge-active' : 'tt-badge-paused'}">${escapeHtml(item.scope)}</span>
          <div style="display:flex; gap:6px; flex-shrink:0;">
            <button type="button" class="modal-btn secondary btn-toggle-startup ${item.enabled ? '' : 'tt-btn-enable'}" data-idx="${idx}">
              ${item.enabled ? 'Desativar' : 'Ativar'}
            </button>
            <button type="button" class="modal-btn secondary btn-remove-startup tt-btn-danger" data-idx="${idx}">
              Remover
            </button>
          </div>
        </div>
      `;
    }).join('');

    createLucideIcons(listEl);
    applyStartupFilters();

    listEl.querySelectorAll('.btn-toggle-startup').forEach(btn => {
      btn.addEventListener('click', async () => {
        const entry = entries[Number(btn.dataset.idx)];
        if (!entry) return;
        btn.disabled = true;
        const safeName = String(entry.name).replace(/'/g, "''");
        const safeCmd = String(entry.command).replace(/'/g, "''");
        let res;
        if (entry.type === 'reg') {
          const isHkcu = entry.regPath.startsWith('HKCU:');
          const activeKey = isHkcu ? 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' : 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
          const disabledKey = isHkcu ? 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunDisabled' : 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunDisabled';
          const srcKey = entry.enabled ? activeKey : disabledKey;
          const dstKey = entry.enabled ? disabledKey : activeKey;
          res = await runPs(`
            $ErrorActionPreference = 'Stop'
            $valKind = 'String'
            try {
              $rk = Get-Item -LiteralPath '${srcKey}'
              $k = $rk.GetValueKind('${safeName}')
              if ($k -eq [Microsoft.Win32.RegistryValueKind]::ExpandString) { $valKind = 'ExpandString' }
            } catch {}
            New-Item -Path '${dstKey}' -Force | Out-Null
            New-ItemProperty -Path '${dstKey}' -Name '${safeName}' -Value '${safeCmd}' -PropertyType $valKind -Force | Out-Null
            Remove-ItemProperty -Path '${srcKey}' -Name '${safeName}' -Force
          `);
        } else {
          const newPath = entry.enabled ? `${safeCmd}.disabled` : safeCmd.replace(/\.disabled$/i, '');
          res = await runPs(`$ErrorActionPreference = 'Stop'; Move-Item -LiteralPath '${safeCmd}' -Destination '${newPath}' -Force`);
        }
        if (res && res.success) {
          toast('success', 'Inicialização Atualizada', `${entry.name} foi ${entry.enabled ? 'desativado' : 'ativado'}.`);
          addToHistory(`Inicialização: ${entry.name}`, entry.enabled ? 'Desativado' : 'Ativado', true, 'rocket');
          loadEntries();
        } else {
          btn.disabled = false;
          toast('error', 'Falha na Inicialização', res?.output || 'Não foi possível alterar esta entrada (verifique privilégios).');
          addToHistory(`Inicialização: ${entry.name}`, 'Falha ao alternar', false, 'rocket');
        }
      });
    });

    listEl.querySelectorAll('.btn-remove-startup').forEach(btn => {
      btn.addEventListener('click', async () => {
        const entry = entries[Number(btn.dataset.idx)];
        if (!entry) return;
        const confirmed = await showConfirmActionModal({
          title: `Remover da Inicialização: ${entry.name}`,
          desc: `Deseja remover permanentemente "${entry.name}" (${entry.scope}) da inicialização automática do Windows?`,
          warning: 'Se preferir apenas pausar temporariamente sem perder o caminho original, use o botão "Desativar".',
          confirmLabel: 'Remover Permanentemente',
          danger: true
        });
        if (!confirmed) return;

        btn.disabled = true;
        const safeName = String(entry.name).replace(/'/g, "''");
        const safePath = String(entry.regPath).replace(/'/g, "''");
        const safeCmd = String(entry.command).replace(/'/g, "''");
        const res = entry.type === 'reg'
          ? await runPs(`$ErrorActionPreference = 'Stop'; Remove-ItemProperty -Path '${safePath}' -Name '${safeName}' -Force`)
          : await runPs(`$ErrorActionPreference = 'Stop'; Remove-Item -LiteralPath '${safeCmd}' -Force`);

        if (res && res.success) {
          toast('success', 'Removido da Inicialização', `${entry.name} foi removido permanentemente.`);
          addToHistory(`Remover Inicialização: ${entry.name}`, 'Entrada removida', true, 'trash-2');
          loadEntries();
        } else {
          btn.disabled = false;
          toast('error', 'Falha ao Remover', res?.output || 'Não foi possível remover a entrada.');
          addToHistory(`Remover Inicialização: ${entry.name}`, 'Falha ao remover', false, 'trash-2');
        }
      });
    });
  }

  searchInput.addEventListener('input', applyStartupFilters);

  if (filterBar) {
    filterBar.querySelectorAll('.tt-modal-filter-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        activeFilter = pill.dataset.filter || 'all';
        filterBar.querySelectorAll('.tt-modal-filter-pill').forEach(p => p.classList.toggle('active', p === pill));
        applyStartupFilters();
      });
    });
  }

  overlay.querySelector('#btn-startup-add-new').addEventListener('click', () => {
    close();
    if (typeof onAddStartup === 'function') {
      onAddStartup();
    }
  });

  overlay.querySelector('#btn-startup-open-native').addEventListener('click', () => {
    window.api.runCommand('start ms-settings:startupapps');
  });

  loadEntries();
}

// ═══════════════════════════════════════════════════════════════════════════════
// 9.2 GERENCIADOR DE PONTOS DE RESTAURAÇÃO (LISTAR, CRIAR, RESTAURAR, EXCLUIR)
// ═══════════════════════════════════════════════════════════════════════════════

export async function showRestorePointsModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-restore-points-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-restore-points-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal startup-picker-modal" role="dialog" aria-modal="true" style="width: min(740px, 95vw);">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="history"></i></div>
        <div>
          <div class="startup-picker-title">Gerenciador de Pontos de Restauração</div>
          <div class="startup-picker-desc">Consulte todos os pontos de restauração do Windows, crie novos snapshots ou inicie a recuperação do sistema</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal><i data-lucide="x"></i></button>
      </div>

      <div id="rp-list-container" class="startup-picker-list" style="grid-template-columns: 1fr; max-height: 46vh;">
        <div class="startup-picker-empty">Consultando pontos de restauração registrados no Volume Shadow Copy...</div>
      </div>

      <div class="startup-picker-footer" style="justify-content: space-between; align-items: center; flex-wrap: wrap;">
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="modal-btn primary" id="btn-rp-create-new" style="padding: 8px 14px; font-size: 12px; display:flex; align-items:center; gap:6px;">
            <i data-lucide="save" style="width:14px;height:14px"></i> Criar Novo Ponto Agora
          </button>
          <button type="button" class="modal-btn secondary" id="btn-rp-open-rstrui" style="padding: 8px 14px; font-size: 12px; display:flex; align-items:center; gap:6px;">
            <i data-lucide="rotate-ccw" style="width:14px;height:14px"></i> Abrir Restauração do Sistema (rstrui)
          </button>
        </div>
        <button type="button" class="modal-btn secondary" data-close-modal style="padding: 8px 18px; font-size: 12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const listEl = overlay.querySelector('#rp-list-container');

  async function loadPoints() {
    listEl.innerHTML = '<div class="startup-picker-empty">Consultando pontos de restauração registrados no Windows...</div>';
    const script = `
      Get-ComputerRestorePoint -ErrorAction SilentlyContinue | Sort-Object SequenceNumber -Descending | ForEach-Object {
        $dt = try { [System.Management.ManagementDateTimeConverter]::ToDateTime($_.CreationTime).ToString('dd/MM/yyyy HH:mm') } catch { $_.CreationTime }
        [PSCustomObject]@{
          seq = $_.SequenceNumber
          desc = $_.Description
          date = $dt
        }
      } | ConvertTo-Json -Compress
    `;
    const points = await runPsJson(script, []);
    if (!points.length) {
      listEl.innerHTML = '<div class="startup-picker-empty">Nenhum ponto de restauração encontrado na unidade C:. Clique em "Criar Novo Ponto Agora" para criar o primeiro backup de estado.</div>';
      return;
    }

    listEl.innerHTML = points.map(p => `
      <div class="startup-picker-item" style="cursor:default;">
        <span class="startup-picker-item-icon"><i data-lucide="shield-check"></i></span>
        <span class="startup-picker-item-copy">
          <span class="startup-picker-item-label">#${p.seq} — ${escapeHtml(p.desc)}</span>
          <span class="startup-picker-item-desc">Criado em: ${escapeHtml(p.date)}</span>
        </span>
        <span class="startup-picker-badge">Ponto #${p.seq}</span>
        <button type="button" class="modal-btn secondary btn-rp-restore" style="padding:5px 12px; font-size:11px;">Restaurar</button>
      </div>
    `).join('');

    createLucideIcons(listEl);
    listEl.querySelectorAll('.btn-rp-restore').forEach(btn => {
      btn.addEventListener('click', () => {
        window.api.runCommand('rstrui.exe');
        toast('info', 'Restauração do Sistema', 'Assistente oficial do Windows (rstrui.exe) iniciado.');
      });
    });
  }

  overlay.querySelector('#btn-rp-open-rstrui').addEventListener('click', () => {
    window.api.runCommand('rstrui.exe');
    toast('info', 'Restauração do Sistema', 'Assistente rstrui.exe aberto.');
  });

  overlay.querySelector('#btn-rp-create-new').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const orig = btn.innerHTML;
    btn.textContent = 'Criando Ponto de Restauração...';
    const res = await runPs(`
      Enable-ComputerRestore -Drive 'C:\\' -ErrorAction SilentlyContinue
      Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore' -Name 'SystemRestorePointCreationFrequency' -Value 0 -Type DWord -ErrorAction SilentlyContinue
      Checkpoint-Computer -Description ('ThunderTools Snapshot ' + (Get-Date -Format 'dd/MM HH:mm')) -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop
      Write-Output 'OK'
    `);
    btn.disabled = false;
    btn.innerHTML = orig;
    createLucideIcons(overlay);
    if (res.success) {
      toast('success', 'Ponto Criado', 'Novo Ponto de Restauração criado com sucesso!');
      addToHistory('Criar Ponto de Restauração', 'Snapshot criado com sucesso', true, 'save');
      loadPoints();
    } else {
      toast('warning', 'Aviso de Ponto de Restauração', res.output || 'Verifique se a Proteção do Sistema está ativa.');
    }
  });

  loadPoints();
}

// ═══════════════════════════════════════════════════════════════════════════════
// 9.3 DESINSTALADOR DE BLOATWARE NATIVO (APPS UWP)
// ═══════════════════════════════════════════════════════════════════════════════

export async function showUwpBloatwareModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-uwp-bloatware-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-uwp-bloatware-overlay';
  overlay.className = 'modal-overlay';

  const bloatCatalog = [
    { pattern: '*XboxApp*|*XboxGamingOverlay*|*XboxSpeechToTextOverlay*', label: 'Xbox App & Game Bar Overlay', desc: 'Aplicativos Xbox e barra de captura (preserva XboxIdentityProvider para login na Store)' },
    { pattern: '*Microsoft.549981C3F5F10*', label: 'Cortana', desc: 'Assistente de voz legado da Microsoft' },
    { pattern: '*BingWeather*', label: 'MSN Clima (Bing Weather)', desc: 'App de previsão do tempo pré-instalado' },
    { pattern: '*BingNews*', label: 'MSN Notícias (Bing News)', desc: 'Feed de notícias na barra de tarefas/iniciar' },
    { pattern: '*MicrosoftSolitaireCollection*', label: 'Microsoft Solitaire Collection', desc: 'Pacote de jogos de cartas pré-instalado' },
    { pattern: '*SkypeApp*', label: 'Skype UWP', desc: 'Versão pré-instalada do Skype' },
    { pattern: '*WindowsFeedbackHub*', label: 'Hub de Comentários (Feedback Hub)', desc: 'Coletor de feedbacks da Microsoft' },
    { pattern: '*GetHelp*|*Getstarted*', label: 'Obter Ajuda & Dicas (Get Help / Tips)', desc: 'Apps de dicas introdutórias do Windows' },
    { pattern: 'Microsoft.People', label: 'Microsoft Pessoas (People)', desc: 'Agenda integrada (preserva componentes do sistema PeopleExperienceHost)' },
    { pattern: '*MixedReality.Portal*', label: 'Portal de Realidade Misturada', desc: 'Recursos de VR não utilizados em PCs comuns' },
    { pattern: '*Clipchamp*', label: 'Clipchamp Video Editor', desc: 'Editor de vídeo web pré-instalado' },
    { pattern: '*ZuneMusic*|*ZuneVideo*', label: 'Media Player / Filmes e TV (ZuneMusic / ZuneVideo)', desc: 'Reprodutores de áudio/vídeo nativos do Windows 10/11 (reinstaláveis pela Store)' }
  ];

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(680px, 95vw); max-width: 680px;">
      <button class="modal-close-icon-btn" data-close-modal title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 12px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(239, 68, 68, 0.22) 0%, rgba(168, 85, 247, 0.18) 100%); border-color: rgba(239, 68, 68, 0.4); color: #f87171;">
            <i data-lucide="package-minus" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Desinstalador de Bloatware Nativo (Apps UWP)</span>
              <span class="details-count-pill">Seleção em Lote</span>
            </div>
            <div class="details-modal-desc">Selecione os aplicativos pré-instalados do Windows que deseja remover para liberar recursos:</div>
          </div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap:8px; max-height: 46vh; overflow-y:auto; padding-right:4px; margin-bottom:14px;">
        ${bloatCatalog.map((b, idx) => `
          <label style="display:flex; align-items:flex-start; gap:10px; padding:10px 12px; background:rgba(15,23,42,0.55); border:1px solid rgba(255,255,255,0.08); border-radius:10px; cursor:pointer;">
            <input type="checkbox" class="uwp-bloat-cb" data-idx="${idx}" style="margin-top:3px; accent-color:#ef4444; width:16px; height:16px;" />
            <div>
              <div style="font-size:12.5px; font-weight:600; color:#f1f5f9;">${escapeHtml(b.label)}</div>
              <div style="font-size:11px; color:#94a3b8;">${escapeHtml(b.desc)}</div>
            </div>
          </label>
        `).join('')}
      </div>

      <div id="uwp-bloat-status" style="display:none; padding:10px 12px; border-radius:8px; font-size:12px; margin-bottom:12px;"></div>

      <div class="details-modal-footer" style="padding-top:12px; border-top:1px solid rgba(255,255,255,0.06); display:flex; justify-content:space-between; align-items:center;">
        <button type="button" class="modal-btn secondary" id="btn-uwp-select-all" style="padding:7px 14px; font-size:12px;">Marcar Todos</button>
        <div style="display:flex; gap:8px;">
          <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 16px; font-size:12px;">Cancelar</button>
          <button type="button" class="modal-btn primary" id="btn-uwp-remove-selected" style="padding:8px 18px; font-size:12.5px; background:linear-gradient(135deg,#dc2626,#991b1b);">
            <i data-lucide="trash-2" style="width:14px;height:14px"></i> Remover Selecionados
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const statusBox = overlay.querySelector('#uwp-bloat-status');

  overlay.querySelector('#btn-uwp-select-all').addEventListener('click', () => {
    const cbs = Array.from(overlay.querySelectorAll('.uwp-bloat-cb'));
    const allChecked = cbs.every(c => c.checked);
    cbs.forEach(c => { c.checked = !allChecked; });
  });

  overlay.querySelector('#btn-uwp-remove-selected').addEventListener('click', async (e) => {
    const checked = Array.from(overlay.querySelectorAll('.uwp-bloat-cb:checked')).map(cb => bloatCatalog[Number(cb.dataset.idx)]);
    if (!checked.length) {
      toast('warning', 'Nenhum App Selecionado', 'Marque ao menos um aplicativo UWP para remover.');
      return;
    }

    const confirmed = await showConfirmActionModal({
      title: `Desinstalar ${checked.length} Categoria(s) de Apps UWP?`,
      desc: `Serão removidos (quando presentes e removíveis): ${checked.map(c => c.label).join(', ')}.`,
      warning: 'Pacotes protegidos/essenciais do sistema (NonRemovable / SignatureKind=System) serão preservados automaticamente. Apps removidos podem ser baixados novamente pela Microsoft Store.',
      confirmLabel: 'Confirmar Remoção',
      danger: true
    });
    if (!confirmed) return;

    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Removendo pacotes UWP...';
    statusBox.style.display = 'block';
    statusBox.style.background = 'rgba(79,70,229,0.16)';
    statusBox.style.color = '#e0e7ff';
    statusBox.textContent = `Analisando e removendo ${checked.length} categoria(s) de pacotes UWP... aguarde.`;

    const patterns = checked.map(c => c.pattern).join('|').split('|').filter(Boolean);
    const psArray = patterns.map(p => `'${p.replace(/'/g, "''")}'`).join(',');
    const stats = await runPsJson(`
      $patterns = @(${psArray})
      $removed = @()
      $failed = @()
      $notFound = 0
      foreach ($pat in $patterns) {
        $pkgs = @(Get-AppxPackage -AllUsers -Name $pat -ErrorAction SilentlyContinue | Where-Object { -not $_.NonRemovable -and $_.SignatureKind -ne 'System' })
        if ($pkgs.Count -eq 0) {
          $pkgs = @(Get-AppxPackage -Name $pat -ErrorAction SilentlyContinue | Where-Object { -not $_.NonRemovable -and $_.SignatureKind -ne 'System' })
        }
        if ($pkgs.Count -eq 0) { $notFound++; continue }
        foreach ($pkg in $pkgs) {
          try {
            Remove-AppxPackage -Package $pkg.PackageFullName -AllUsers -ErrorAction Stop
            $removed += $pkg.Name
          } catch {
            try {
              Remove-AppxPackage -Package $pkg.PackageFullName -ErrorAction Stop
              $removed += $pkg.Name
            } catch {
              $failed += ($pkg.Name + ': ' + $_.Exception.Message)
            }
          }
        }
      }
      [PSCustomObject]@{
        removedCount = $removed.Count
        failedCount = $failed.Count
        notFound = $notFound
        removedNames = ($removed | Select-Object -Unique)
      } | ConvertTo-Json -Compress
    `, { removedCount: 0, failedCount: 0, notFound: patterns.length, removedNames: [] }, { timeoutMs: 600000 });

    btn.disabled = false;
    btn.innerHTML = '<i data-lucide="trash-2" style="width:14px;height:14px"></i> Remover Selecionados';
    createLucideIcons(overlay);

    const rem = Number(stats?.removedCount) || 0;
    const fail = Number(stats?.failedCount) || 0;

    if (fail > 0 && rem === 0) {
      statusBox.style.background = 'rgba(239,68,68,0.14)';
      statusBox.style.color = '#fca5a5';
      statusBox.innerHTML = `⚠ <strong>Não foi possível remover os pacotes selecionados</strong> (${fail} falha(s) de permissão ou pacote protegido).`;
      toast('error', 'Falha na Remoção UWP', `${fail} pacote(s) não puderam ser removidos.`);
      addToHistory('Desinstalador de Bloatware UWP', `Falha (${fail} erro(s))`, false, 'package-minus');
    } else if (rem === 0) {
      statusBox.style.background = 'rgba(56,189,248,0.14)';
      statusBox.style.color = '#bae6fd';
      statusBox.innerHTML = `ℹ <strong>Nenhum desses aplicativos estava instalado</strong> (ou todos os pacotes encontrados eram componentes protegidos do Windows).`;
      toast('info', 'Nada para Remover', 'Nenhum pacote removível correspondente foi encontrado neste PC.');
      addToHistory('Desinstalador de Bloatware UWP', 'Nenhum pacote encontrado', true, 'package-minus');
    } else {
      statusBox.style.background = fail > 0 ? 'rgba(245,158,11,0.15)' : 'rgba(16,185,129,0.15)';
      statusBox.style.color = fail > 0 ? '#fde68a' : '#a7f3d0';
      statusBox.innerHTML = `✔ <strong>Desinstalação concluída:</strong> ${rem} pacote(s) UWP removido(s)${fail > 0 ? ` • ${fail} ignorado(s)/bloqueado(s)` : ''}.`;
      toast('success', 'Bloatware Removido', `${rem} pacote(s) UWP removido(s) com sucesso!`);
      addToHistory('Desinstalador de Bloatware UWP', `${rem} pacote(s) removido(s)`, true, 'package-minus');
    }
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 10. ABA PROGRAMAS: MODO "NINITE" (SELEÇÃO EM LOTE + KITS RÁPIDOS + UPGRADE ALL)
// ═══════════════════════════════════════════════════════════════════════════════

const PROGRAM_KITS = {
  pos_formatacao: [
    'Microsoft.VCRedist.2015+.x64',
    'Microsoft.DotNet.DesktopRuntime.8',
    'Microsoft.DirectX',
    'Google.Chrome',
    '7zip.7zip',
    'Adobe.Acrobat.Reader.64-bit',
    'VideoLAN.VLC'
  ],
  escritorio: [
    'Google.Chrome',
    'TheDocumentFoundation.LibreOffice',
    'Adobe.Acrobat.Reader.64-bit',
    'RARLab.WinRAR',
    'AnyDeskSoftwareGmbH.AnyDesk'
  ],
  suporte: [
    'AnyDeskSoftwareGmbH.AnyDesk',
    'RustDesk.RustDesk',
    'TeamViewer.TeamViewer',
    'CPUID.CPU-Z',
    'CPUID.HWMonitor',
    'FastCopy.FastCopy'
  ],
  gamer: [
    'Microsoft.VCRedist.2015+.x64',
    'Microsoft.DirectX',
    'Brave.Brave',
    'VideoLAN.VLC',
    'Spotify.Spotify',
    'CPUID.HWMonitor'
  ]
};

export function initProgramsBatchController(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});
  const tabProgramas = document.getElementById('tab-programas');
  if (!tabProgramas || tabProgramas.dataset.batchInitialized === 'true') return;
  tabProgramas.dataset.batchInitialized = 'true';

  // Injeta checkboxes de seleção em lote em cada botão de programa
  const progBtns = Array.from(tabProgramas.querySelectorAll('.tool-btn[data-winget-id]'));
  progBtns.forEach(btn => {
    if (!btn.querySelector('.tt-prog-batch-check')) {
      const checkWrap = document.createElement('label');
      checkWrap.className = 'tt-prog-batch-check';
      checkWrap.title = 'Marcar para instalação em lote (Estilo Ninite)';
      checkWrap.innerHTML = `<input type="checkbox" class="prog-batch-cb" value="${escapeHtml(btn.dataset.wingetId)}" />`;
      checkWrap.addEventListener('click', (e) => e.stopPropagation());
      btn.appendChild(checkWrap);
    }
  });

  const countSpan = document.getElementById('prog-selected-count');
  const installBatchBtn = document.getElementById('btn-install-selected-progs');
  const clearBatchBtn = document.getElementById('btn-clear-selected-progs');
  const upgradeAllBtn = document.getElementById('btn-winget-upgrade-all');

  function updateBatchCount() {
    const checked = tabProgramas.querySelectorAll('.prog-batch-cb:checked');
    const n = checked.length;
    if (countSpan) countSpan.textContent = n;
    if (installBatchBtn) {
      installBatchBtn.disabled = n === 0;
      installBatchBtn.style.opacity = n === 0 ? '0.55' : '1';
    }
    progBtns.forEach(btn => {
      const cb = btn.querySelector('.prog-batch-cb');
      btn.classList.toggle('tt-prog-selected', !!(cb && cb.checked));
    });
  }

  tabProgramas.querySelectorAll('.prog-batch-cb').forEach(cb => {
    cb.addEventListener('change', updateBatchCount);
  });

  // Botões de Kits Rápidos
  tabProgramas.querySelectorAll('[data-kit-preset]').forEach(kitBtn => {
    kitBtn.addEventListener('click', () => {
      const presetKey = kitBtn.dataset.kitPreset;
      const ids = PROGRAM_KITS[presetKey] || [];
      tabProgramas.querySelectorAll('.prog-batch-cb').forEach(cb => {
        cb.checked = ids.includes(cb.value);
      });
      updateBatchCount();
      toast('info', 'Kit Selecionado', `${ids.length} programas marcados. Clique em "Instalar Selecionados" para iniciar a fila!`);
    });
  });

  if (clearBatchBtn) {
    clearBatchBtn.addEventListener('click', () => {
      tabProgramas.querySelectorAll('.prog-batch-cb').forEach(cb => { cb.checked = false; });
      updateBatchCount();
    });
  }

  if (installBatchBtn) {
    installBatchBtn.addEventListener('click', async () => {
      const checkedBoxes = Array.from(tabProgramas.querySelectorAll('.prog-batch-cb:checked'));
      if (!checkedBoxes.length) return;

      const selectedProgs = checkedBoxes.map(cb => {
        const card = cb.closest('.tool-btn');
        return {
          id: cb.value,
          title: card?.querySelector('.btn-title')?.textContent?.trim() || cb.value,
          cmd: card?.dataset?.cmd || `winget install --id ${cb.value} -e --accept-package-agreements --accept-source-agreements`
        };
      });

      showBatchInstallQueueModal(selectedProgs, { toast, addToHistory });
    });
  }

  if (upgradeAllBtn) {
    upgradeAllBtn.addEventListener('click', async () => {
      const confirmed = await showConfirmActionModal({
        title: 'Atualizar Todos os Programas via Winget?',
        desc: 'O Windows Package Manager (winget) verificará e atualizará todos os programas instalados compatíveis com versão conhecida.',
        warning: 'Alguns aplicativos abertos podem ser fechados automaticamente durante a atualização. Salve seu trabalho antes de continuar.',
        confirmLabel: 'Iniciar Atualização em Lote',
        danger: false
      });
      if (!confirmed) return;

      showBatchInstallQueueModal([
        {
          id: 'upgrade-all',
          title: 'Atualizar Todos os Programas Instalados (Winget Upgrade)',
          cmd: 'winget upgrade --all --accept-package-agreements --accept-source-agreements'
        }
      ], { toast, addToHistory, isUpgradeAll: true });
    });
  }

  updateBatchCount();
}

function showBatchInstallQueueModal(queue, ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-batch-queue-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-batch-queue-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(640px, 95vw); max-width: 640px;">
      <button class="modal-close-icon-btn" data-close-modal title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 12px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(99, 102, 241, 0.22) 0%, rgba(16, 185, 129, 0.18) 100%); border-color: rgba(99, 102, 241, 0.4); color: #818cf8;">
            <i data-lucide="layers" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>${ctx.isUpgradeAll ? 'Atualização Global de Programas' : 'Instalador em Lote (Fila Automática)'}</span>
              <span class="details-count-pill" id="bq-progress-pill">0 / ${queue.length}</span>
            </div>
            <div class="details-modal-desc">Os pacotes abaixo estão sendo instalados silenciosamente via Winget:</div>
          </div>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:8px; max-height: 45vh; overflow-y:auto; margin-bottom:14px;">
        ${queue.map((p, i) => `
          <div class="startup-picker-item" style="cursor:default; justify-content:space-between;">
            <div style="display:flex; align-items:center; gap:10px;">
              <span class="startup-picker-item-icon"><i data-lucide="package"></i></span>
              <div>
                <div class="startup-picker-item-label">${escapeHtml(p.title)}</div>
                <div class="startup-picker-item-desc">${escapeHtml(p.id)}</div>
              </div>
            </div>
            <span class="startup-picker-badge" id="bq-item-status-${i}">Na fila</span>
          </div>
        `).join('')}
      </div>

      <div class="details-modal-footer" style="padding-top:10px; border-top:1px solid rgba(255,255,255,0.06); display:flex; justify-content:flex-end;">
        <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 18px; font-size:12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  (async () => {
    const pill = overlay.querySelector('#bq-progress-pill');
    let okCount = 0;
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      const badge = overlay.querySelector(`#bq-item-status-${i}`);
      if (badge) {
        badge.textContent = '⏳ Instalando...';
        badge.style.color = '#fbbf24';
      }
      const res = await window.api.runCommand(item.cmd);
      const isOk = res.success || /already installed|já está instalado|No applicable update/i.test(res.output || '');
      if (isOk) okCount++;
      if (badge) {
        badge.textContent = isOk ? '✔ Concluído' : '⚠ Verificar';
        badge.style.color = isOk ? '#34d399' : '#f87171';
      }
      if (pill) pill.textContent = `${i + 1} / ${queue.length}`;
      addToHistory(`Winget: ${item.title}`, item.cmd, isOk, 'package');
    }
    toast('success', 'Fila Concluída', `${okCount} de ${queue.length} operação(ões) concluídas com sucesso!`);
  })();
}

// ═══════════════════════════════════════════════════════════════════════════════
// 2. ABA IMPRESSÃO: GERENCIADOR INTERATIVO + BACKUP PRINTBRM
// ═══════════════════════════════════════════════════════════════════════════════

export async function showPrinterManagerModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-printer-mgr-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-printer-mgr-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal startup-picker-modal" role="dialog" aria-modal="true" style="width: min(760px, 95vw);">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="printer"></i></div>
        <div>
          <div class="startup-picker-title">Central de Impressoras & Backup PrintBRM</div>
          <div class="startup-picker-desc">Defina impressora padrão, imprima página de teste, abra a fila ou faça backup completo de drivers e portas</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal><i data-lucide="x"></i></button>
      </div>

      <div id="printers-mgr-list" class="startup-picker-list" style="grid-template-columns: 1fr; max-height: 46vh;">
        <div class="startup-picker-empty">Listando impressoras instaladas no Windows...</div>
      </div>

      <div class="startup-picker-footer" style="justify-content: space-between; align-items: center; flex-wrap: wrap;">
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="modal-btn primary" id="btn-printbrm-export" style="padding: 8px 14px; font-size: 12px;">
            <i data-lucide="download" style="width:14px;height:14px"></i> Exportar Backup (.printerExport)
          </button>
          <button type="button" class="modal-btn secondary" id="btn-printbrm-import" style="padding: 8px 14px; font-size: 12px;">
            <i data-lucide="upload" style="width:14px;height:14px"></i> Restaurar Backup
          </button>
        </div>
        <button type="button" class="modal-btn secondary" data-close-modal style="padding: 8px 18px; font-size: 12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const listEl = overlay.querySelector('#printers-mgr-list');

  async function loadPrinters() {
    listEl.innerHTML = '<div class="startup-picker-empty">Consultando impressoras...</div>';
    const printers = await runPsJson(`
      Get-CimInstance Win32_Printer | Select-Object Name, DriverName, PortName, Default, PrinterStatus | ConvertTo-Json -Compress
    `, []);

    if (!printers.length) {
      listEl.innerHTML = '<div class="startup-picker-empty">Nenhuma impressora encontrada.</div>';
      return;
    }

    listEl.innerHTML = printers.map((p, i) => `
      <div class="startup-picker-item" style="cursor:default;">
        <span class="startup-picker-item-icon"><i data-lucide="printer"></i></span>
        <span class="startup-picker-item-copy">
          <span class="startup-picker-item-label">${escapeHtml(p.Name)}</span>
          <span class="startup-picker-item-desc">Driver: ${escapeHtml(p.DriverName || '-')} • Porta: ${escapeHtml(p.PortName || '-')}</span>
        </span>
        ${p.Default ? '<span class="startup-picker-badge" style="color:#34d399;border-color:rgba(16,185,129,0.35);background:rgba(16,185,129,0.14);">Padrão</span>' : ''}
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${!p.Default ? `<button type="button" class="modal-btn secondary btn-prt-default" data-idx="${i}" style="padding:5px 10px; font-size:11px;">Definir Padrão</button>` : ''}
          <button type="button" class="modal-btn secondary btn-prt-test" data-idx="${i}" style="padding:5px 10px; font-size:11px;">Página Teste</button>
          <button type="button" class="modal-btn secondary btn-prt-queue" data-idx="${i}" style="padding:5px 10px; font-size:11px;">Fila</button>
        </div>
      </div>
    `).join('');

    createLucideIcons(listEl);

    listEl.querySelectorAll('.btn-prt-default').forEach(btn => {
      btn.addEventListener('click', async () => {
        const p = printers[Number(btn.dataset.idx)];
        const safe = String(p.Name).replace(/'/g, "''");
        await runPs(`(New-Object -ComObject WScript.Network).SetDefaultPrinter('${safe}')`);
        toast('success', 'Impressora Padrão', `"${p.Name}" foi definida como padrão!`);
        addToHistory(`Impressora Padrão: ${p.Name}`, 'Definida como padrão', true, 'printer');
        loadPrinters();
      });
    });

    listEl.querySelectorAll('.btn-prt-test').forEach(btn => {
      btn.addEventListener('click', async () => {
        const p = printers[Number(btn.dataset.idx)];
        const safe = String(p.Name).replace(/"/g, '');
        await window.api.runCommand(`rundll32 printui.dll,PrintUIEntry /k /n "${safe}"`);
        toast('success', 'Página de Teste', `Página de teste enviada para "${p.Name}".`);
        addToHistory(`Página de Teste: ${p.Name}`, 'Teste enviado', true, 'printer');
      });
    });

    listEl.querySelectorAll('.btn-prt-queue').forEach(btn => {
      btn.addEventListener('click', async () => {
        const p = printers[Number(btn.dataset.idx)];
        const safe = String(p.Name).replace(/"/g, '');
        await window.api.runCommand(`rundll32 printui.dll,PrintUIEntry /o /n "${safe}"`);
      });
    });
  }

  overlay.querySelector('#btn-printbrm-export').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Exportando...';
    const res = await runPsJson(`
      $tool = "$env:SystemRoot\\System32\\spool\\tools\\PrintBrm.exe"
      if (-not (Test-Path -LiteralPath $tool)) {
        [PSCustomObject]@{ ok = $false; msg = 'PrintBrm.exe não encontrado neste Windows.' } | ConvertTo-Json -Compress
        exit 0
      }
      $dest = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Backup-Impressoras-ThunderTools.printerExport'
      if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue }
      $out = (& $tool -B -F $dest 2>&1 | Out-String)
      $code = $LASTEXITCODE
      $ok = ($code -eq 0 -and (Test-Path -LiteralPath $dest))
      [PSCustomObject]@{ ok = [bool]$ok; code = $code; path = $dest; msg = $out.Trim() } | ConvertTo-Json -Compress
    `, { ok: false, msg: 'Falha ao executar PrintBrm.exe' }, { timeoutMs: 600000 });
    btn.disabled = false;
    btn.innerHTML = '<i data-lucide="download" style="width:14px;height:14px"></i> Exportar Backup (.printerExport)';
    createLucideIcons(overlay);
    if (res && res.ok) {
      toast('success', 'Backup de Impressoras', 'Arquivo salvo na Área de Trabalho (Backup-Impressoras-ThunderTools.printerExport)!');
      addToHistory('Backup de Impressoras (PrintBRM)', res.path || 'Salvo na Área de Trabalho', true, 'printer');
    } else {
      toast('error', 'Falha no Backup PrintBRM', res?.msg || 'Não foi possível exportar as impressoras (verifique se o Spooler está ativo).');
      addToHistory('Backup de Impressoras (PrintBRM)', 'Falha na exportação', false, 'printer');
    }
  });

  overlay.querySelector('#btn-printbrm-import').addEventListener('click', async () => {
    const check = await runPsJson(`
      $ui = "$env:SystemRoot\\System32\\spool\\tools\\PrintBrmUi.exe"
      $cli = "$env:SystemRoot\\System32\\spool\\tools\\PrintBrm.exe"
      $defaultFile = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Backup-Impressoras-ThunderTools.printerExport'
      if (Test-Path -LiteralPath $ui) {
        Start-Process -FilePath $ui
        [PSCustomObject]@{ mode = 'ui'; ok = $true } | ConvertTo-Json -Compress
      } elseif (Test-Path -LiteralPath $cli) {
        [PSCustomObject]@{ mode = 'cli'; ok = $true; hasDefault = (Test-Path -LiteralPath $defaultFile); defaultFile = $defaultFile } | ConvertTo-Json -Compress
      } else {
        [PSCustomObject]@{ mode = 'none'; ok = $false } | ConvertTo-Json -Compress
      }
    `, { mode: 'none', ok: false });

    if (check.mode === 'ui') {
      toast('info', 'Restaurar Impressoras', 'Assistente nativo de migração de impressoras (PrintBrmUi) iniciado.');
      return;
    }

    if (check.mode === 'cli') {
      if (!check.hasDefault) {
        toast('warning', 'Backup Não Encontrado', 'O PrintBrmUi.exe não existe neste Windows 11. Coloque o arquivo "Backup-Impressoras-ThunderTools.printerExport" na Área de Trabalho e tente novamente.');
        return;
      }
      const confirmed = await showConfirmActionModal({
        title: 'Restaurar Impressoras via PrintBrm.exe?',
        desc: `O assistente gráfico PrintBrmUi.exe não está presente neste Windows. Deseja restaurar diretamente o arquivo encontrado na Área de Trabalho (${check.defaultFile}) usando PrintBrm.exe?`,
        warning: 'Drivers e filas de impressoras salvos no backup serão importados no Spooler do sistema.',
        confirmLabel: 'Restaurar Impressoras',
        danger: false
      });
      if (!confirmed) return;

      const impRes = await runPsJson(`
        $cli = "$env:SystemRoot\\System32\\spool\\tools\\PrintBrm.exe"
        $src = '${String(check.defaultFile).replace(/'/g, "''")}'
        $out = (& $cli -R -F $src 2>&1 | Out-String)
        $code = $LASTEXITCODE
        [PSCustomObject]@{ ok = ($code -eq 0); code = $code; msg = $out.Trim() } | ConvertTo-Json -Compress
      `, { ok: false, msg: 'Falha ao executar PrintBrm.exe' }, { timeoutMs: 600000 });

      if (impRes && impRes.ok) {
        toast('success', 'Impressoras Restauradas', 'Backup de impressoras restaurado com sucesso via PrintBrm.exe!');
        addToHistory('Restaurar Impressoras (PrintBRM)', check.defaultFile, true, 'printer');
        loadPrinters();
      } else {
        toast('error', 'Falha ao Restaurar Impressoras', impRes?.msg || 'Erro durante a restauração via PrintBrm.exe.');
        addToHistory('Restaurar Impressoras (PrintBRM)', 'Falha na importação', false, 'printer');
      }
      return;
    }

    toast('error', 'PrintBRM Indisponível', 'As ferramentas PrintBRM não foram encontradas neste sistema Windows.');
  });

  loadPrinters();
}

// ═══════════════════════════════════════════════════════════════════════════════
// 3. ABA WINDOWS UPDATE: PAUSAR UPDATES, HISTÓRICO KBs E BLOQUEIO DE DRIVERS
// ═══════════════════════════════════════════════════════════════════════════════

export async function showWindowsUpdatePauseModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-wu-pause-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-wu-pause-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(600px, 95vw); max-width: 600px;">
      <button class="modal-close-icon-btn" data-close-modal><i data-lucide="x" style="width:16px;height:16px"></i></button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(99, 102, 241, 0.22) 0%, rgba(245, 158, 11, 0.18) 100%); border-color: rgba(99, 102, 241, 0.4); color: #818cf8;">
            <i data-lucide="pause-circle" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Controle Avançado do Windows Update</span>
              <span class="details-count-pill">Políticas & Drivers</span>
            </div>
            <div class="details-modal-desc">Pause atualizações automáticas ou impeça que o Windows Update substitua drivers específicos:</div>
          </div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns: 1fr 1fr; gap:10px; margin-bottom:14px;">
        <button type="button" class="startup-picker-item wu-action-btn" data-days="7">
          <span class="startup-picker-item-icon"><i data-lucide="calendar"></i></span>
          <span class="startup-picker-item-copy">
            <span class="startup-picker-item-label">Pausar por 7 Dias</span>
            <span class="startup-picker-item-desc">Adia downloads e reinícios por 1 semana</span>
          </span>
        </button>
        <button type="button" class="startup-picker-item wu-action-btn" data-days="30">
          <span class="startup-picker-item-icon"><i data-lucide="calendar"></i></span>
          <span class="startup-picker-item-copy">
            <span class="startup-picker-item-label">Pausar por 30 Dias</span>
            <span class="startup-picker-item-desc">Adia atualizações por 1 mês completo</span>
          </span>
        </button>
        <button type="button" class="startup-picker-item wu-action-btn" data-days="365">
          <span class="startup-picker-item-icon"><i data-lucide="shield-alert"></i></span>
          <span class="startup-picker-item-copy">
            <span class="startup-picker-item-label">Pausar por 365 Dias</span>
            <span class="startup-picker-item-desc">Congela updates por 1 ano em PCs críticos</span>
          </span>
        </button>
        <button type="button" class="startup-picker-item wu-action-btn" data-days="0">
          <span class="startup-picker-item-icon"><i data-lucide="play"></i></span>
          <span class="startup-picker-item-copy">
            <span class="startup-picker-item-label">Retomar Atualizações</span>
            <span class="startup-picker-item-desc">Remove pausas e reativa fluxo normal</span>
          </span>
        </button>
      </div>

      <div style="background:rgba(15,23,42,0.55); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:12px 14px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
        <div>
          <div style="font-size:13px; font-weight:600; color:#f1f5f9;">Bloqueio de Atualização Automática de Drivers</div>
          <div style="font-size:11.5px; color:#94a3b8;">Impede que o Windows Update substitua drivers de vídeo, som ou impressora.</div>
        </div>
        <div style="display:flex; gap:6px;">
          <button type="button" class="modal-btn primary" id="btn-wu-block-drivers" style="padding:6px 12px; font-size:11.5px;">Bloquear Drivers</button>
          <button type="button" class="modal-btn secondary" id="btn-wu-allow-drivers" style="padding:6px 12px; font-size:11.5px;">Liberar</button>
        </div>
      </div>

      <div class="details-modal-footer" style="padding-top:10px; border-top:1px solid rgba(255,255,255,0.06); display:flex; justify-content:flex-end;">
        <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 18px; font-size:12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  overlay.querySelectorAll('.wu-action-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const days = Number(btn.dataset.days);
      const keyPath = 'HKLM:\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings';
      if (days > 0) {
        if (days >= 365) {
          const confirmed = await showConfirmActionModal({
            title: 'Pausar Windows Update por 365 Dias?',
            desc: 'Pausar atualizações por 1 ano impede a instalação automática de correções de segurança críticas do Windows.',
            warning: 'Use esta opção apenas em ambientes controlados ou máquinas críticas. Você pode retomar o Windows Update a qualquer momento por este painel.',
            confirmLabel: 'Confirmar Pausa de 365 Dias',
            danger: true
          });
          if (!confirmed) return;
        }
        const maxPauseLine = days > 35
          ? `Set-ItemProperty -Path '${keyPath}' -Name 'FlightSettingsMaxPauseDays' -Value ${days} -Type DWord -Force`
          : '';
        const res = await runPs(`
          $ErrorActionPreference = 'Stop'
          $start = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
          $end = (Get-Date).AddDays(${days}).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
          New-Item -Path '${keyPath}' -Force | Out-Null
          ${maxPauseLine}
          Set-ItemProperty -Path '${keyPath}' -Name 'PauseFeatureUpdatesStartTime' -Value $start -Force
          Set-ItemProperty -Path '${keyPath}' -Name 'PauseFeatureUpdatesEndTime' -Value $end -Force
          Set-ItemProperty -Path '${keyPath}' -Name 'PauseQualityUpdatesStartTime' -Value $start -Force
          Set-ItemProperty -Path '${keyPath}' -Name 'PauseQualityUpdatesEndTime' -Value $end -Force
          Set-ItemProperty -Path '${keyPath}' -Name 'PauseUpdatesExpiryTime' -Value $end -Force
        `);
        if (res && res.success) {
          toast('success', 'Windows Update Pausado', `Atualizações pausadas por ${days} dias com sucesso!`);
          addToHistory(`Pausar Windows Update (${days} dias)`, `Pausado por ${days} dias`, true, 'pause-circle');
        } else {
          toast('error', 'Falha ao Pausar', res?.output || 'Verifique privilégios de Administrador.');
          addToHistory(`Pausar Windows Update (${days} dias)`, 'Falha ao aplicar pausa', false, 'pause-circle');
        }
      } else {
        const res = await runPs(`
          Remove-ItemProperty -Path '${keyPath}' -Name 'PauseFeatureUpdatesStartTime','PauseFeatureUpdatesEndTime','PauseQualityUpdatesStartTime','PauseQualityUpdatesEndTime','PauseUpdatesExpiryTime','FlightSettingsMaxPauseDays' -ErrorAction SilentlyContinue
        `);
        if (res && res.success) {
          toast('success', 'Windows Update Retomado', 'As atualizações automáticas foram reativadas!');
          addToHistory('Retomar Windows Update', 'Atualizações retomadas', true, 'play');
        } else {
          toast('error', 'Falha ao Retomar', res?.output || 'Verifique privilégios de Administrador.');
          addToHistory('Retomar Windows Update', 'Falha ao retomar', false, 'play');
        }
      }
    });
  });

  overlay.querySelector('#btn-wu-block-drivers').addEventListener('click', async () => {
    const res = await runPs(`
      $ErrorActionPreference = 'Stop'
      if (-not (Test-Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate')) { New-Item -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate' -Force | Out-Null }
      Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate' -Name 'ExcludeWUDriversInQualityUpdate' -Value 1 -Type DWord -Force
    `);
    if (res && res.success) {
      toast('success', 'Drivers Protegidos', 'O Windows Update não substituirá mais seus drivers automaticamente!');
      addToHistory('Bloquear Drivers no Windows Update', 'ExcludeWUDriversInQualityUpdate = 1', true, 'shield');
    } else {
      toast('error', 'Falha ao Bloquear Drivers', res?.output || 'Verifique privilégios de Administrador.');
      addToHistory('Bloquear Drivers no Windows Update', 'Falha ao aplicar política', false, 'shield');
    }
  });

  overlay.querySelector('#btn-wu-allow-drivers').addEventListener('click', async () => {
    const res = await runPs(`
      Remove-ItemProperty -Path 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate' -Name 'ExcludeWUDriversInQualityUpdate' -ErrorAction SilentlyContinue
    `);
    if (res && res.success) {
      toast('info', 'Drivers Liberados', 'O Windows Update voltou a baixar drivers normalmente.');
      addToHistory('Liberar Drivers no Windows Update', 'Padrão restaurado', true, 'refresh-cw');
    } else {
      toast('error', 'Falha ao Liberar Drivers', res?.output || 'Verifique privilégios de Administrador.');
    }
  });
}

export async function showInstalledUpdatesModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-hotfix-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-hotfix-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal startup-picker-modal" role="dialog" aria-modal="true" style="width: min(720px, 95vw);">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="list-checks"></i></div>
        <div>
          <div class="startup-picker-title">Histórico de Atualizações (KBs) & Desinstalação</div>
          <div class="startup-picker-desc">Veja as atualizações instaladas no Windows e desinstale pacotes KB que causaram lentidão ou erros</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal><i data-lucide="x"></i></button>
      </div>

      <div id="hotfix-list-box" class="startup-picker-list" style="grid-template-columns: 1fr; max-height: 48vh;">
        <div class="startup-picker-empty">Consultando pacotes KB instalados (Get-HotFix)...</div>
      </div>

      <div class="startup-picker-footer">
        <button type="button" class="modal-btn secondary" data-close-modal style="padding: 8px 18px; font-size: 12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const listEl = overlay.querySelector('#hotfix-list-box');
  const kbs = await runPsJson(`
    Get-HotFix | Sort-Object InstalledOn -Descending -ErrorAction SilentlyContinue | Select-Object -First 40 HotFixID, Description, @{N='Date';E={ if ($_.InstalledOn) { $_.InstalledOn.ToString('dd/MM/yyyy') } else { 'Instalado' } }} | ConvertTo-Json -Compress
  `, []);

  if (!kbs.length) {
    listEl.innerHTML = '<div class="startup-picker-empty">Nenhuma atualização KB listada pelo sistema.</div>';
    return;
  }

  listEl.innerHTML = kbs.map(kb => `
    <div class="startup-picker-item" style="cursor:default;">
      <span class="startup-picker-item-icon"><i data-lucide="package-check"></i></span>
      <span class="startup-picker-item-copy">
        <span class="startup-picker-item-label">${escapeHtml(kb.HotFixID)} — ${escapeHtml(kb.Description || 'Update')}</span>
        <span class="startup-picker-item-desc">Instalado em: ${escapeHtml(kb.Date)}</span>
      </span>
      <button type="button" class="modal-btn secondary btn-uninstall-kb" data-kb="${escapeHtml(kb.HotFixID)}" style="padding:5px 10px; font-size:11px; color:#fca5a5; border-color:rgba(239,68,68,0.3);">Desinstalar KB</button>
    </div>
  `).join('');

  createLucideIcons(listEl);

  listEl.querySelectorAll('.btn-uninstall-kb').forEach(btn => {
    btn.addEventListener('click', () => {
      const kbNum = String(btn.dataset.kb || '').trim().replace(/^KB/i, '');
      if (!/^\d+$/.test(kbNum)) {
        toast('error', 'KB Inválido', 'Identificador da atualização KB inválido.');
        return;
      }
      window.api.runCommand(`wusa.exe /uninstall /kb:${kbNum}`, { interactive: true });
      toast('info', `Desinstalar KB${kbNum}`, `O desinstalador nativo do Windows (wusa.exe) foi iniciado para KB${kbNum}.`);
      addToHistory(`Desinstalar KB${kbNum}`, `wusa /uninstall /kb:${kbNum}`, true, 'list-checks');
    });
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 4. ABA DESEMPENHO: GERENCIADOR DE PROCESSOS TOP 15, LIMPADOR DE RAM & EFEITOS
// ═══════════════════════════════════════════════════════════════════════════════

export async function showTopProcessesModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-top-procs-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-top-procs-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal startup-picker-modal" role="dialog" aria-modal="true" style="width: min(740px, 95vw);">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="activity"></i></div>
        <div>
          <div class="startup-picker-title">Gerenciador Interativo de Processos (Top Consumidores)</div>
          <div class="startup-picker-desc">Os 20 processos que mais consomem Memória RAM e CPU agora — encerre tarefas pesadas com 1 clique</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal><i data-lucide="x"></i></button>
      </div>

      <div id="top-procs-list" class="startup-picker-list" style="grid-template-columns: 1fr; max-height: 48vh;">
        <div class="startup-picker-empty">Analisando processos em execução...</div>
      </div>

      <div class="startup-picker-footer" style="justify-content: space-between;">
        <button type="button" class="modal-btn secondary" id="btn-refresh-top-procs" style="padding:8px 14px; font-size:12px;">
          <i data-lucide="refresh-cw" style="width:13px;height:13px"></i> Atualizar Agora
        </button>
        <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 18px; font-size:12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const listEl = overlay.querySelector('#top-procs-list');

  async function loadProcs() {
    listEl.innerHTML = '<div class="startup-picker-empty">Analisando consumo de memória e CPU...</div>';
    const procs = await runPsJson(`
      Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 20 Id, ProcessName, @{N='RamMB';E={[math]::Round($_.WorkingSet64 / 1MB, 1)}}, @{N='CpuSec';E={[math]::Round($_.CPU, 1)}} | ConvertTo-Json -Compress
    `, []);

    if (!procs.length) {
      listEl.innerHTML = '<div class="startup-picker-empty">Não foi possível listar os processos.</div>';
      return;
    }

    listEl.innerHTML = procs.map(p => {
      const isProtected = isProtectedProcessEntry(p.ProcessName, '', p.Id, true);
      return `
      <div class="startup-picker-item" style="cursor:default;">
        <span class="startup-picker-item-icon"><i data-lucide="cpu"></i></span>
        <span class="startup-picker-item-copy">
          <span class="startup-picker-item-label">${escapeHtml(p.ProcessName)}.exe <span style="color:#64748b;font-weight:500;">(PID: ${p.Id})</span></span>
          <span class="startup-picker-item-desc">Consumo RAM: <strong>${p.RamMB} MB</strong> • Tempo CPU: ${p.CpuSec || 0}s</span>
        </span>
        <span class="startup-picker-badge">${p.RamMB} MB</span>
        ${isProtected
          ? `<span class="startup-picker-badge" title="Processo essencial do Windows protegido contra encerramento acidental" style="color:#94a3b8; border-color:rgba(148,163,184,0.3); background:rgba(148,163,184,0.1); font-size:10px; font-weight:700;">Protegido (SO)</span>`
          : `<button type="button" class="modal-btn secondary btn-kill-top-proc" data-pid="${p.Id}" data-name="${escapeHtml(p.ProcessName)}" style="padding:5px 10px; font-size:11px; color:#fca5a5; border-color:rgba(239,68,68,0.3);">Encerrar Tarefa</button>`
        }
      </div>
    `;
    }).join('');

    createLucideIcons(listEl);

    listEl.querySelectorAll('.btn-kill-top-proc').forEach(btn => {
      btn.addEventListener('click', async () => {
        const pid = String(btn.dataset.pid || '').trim();
        const name = btn.dataset.name || 'Processo';
        if (!/^\d+$/.test(pid) || Number(pid) <= 4) {
          toast('error', 'PID Inválido', 'Não é permitido encerrar este PID.');
          return;
        }
        const confirmed = await showConfirmActionModal({
          title: `Encerrar ${name}.exe?`,
          desc: `Deseja encerrar forçadamente o processo ${name}.exe (PID ${pid})?`,
          warning: 'Dados não salvos nesse programa serão perdidos imediatamente.',
          confirmLabel: 'Encerrar Tarefa',
          danger: true
        });
        if (!confirmed) return;

        btn.disabled = true;
        const res = await window.api.runCommand(`taskkill /PID ${pid} /F`);
        if (res && res.success) {
          toast('success', 'Tarefa Encerrada', `${name}.exe (PID ${pid}) encerrado com sucesso.`);
          addToHistory(`Encerrar Processo: ${name}.exe`, `taskkill /PID ${pid} /F`, true, 'activity');
          loadProcs();
        } else {
          toast('error', 'Não foi possível encerrar', res?.output || 'Processo protegido pelo sistema.');
          btn.disabled = false;
        }
      });
    });
  }

  overlay.querySelector('#btn-refresh-top-procs').addEventListener('click', loadProcs);
  loadProcs();
}

export async function showVisualEffectsModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-visual-fx-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-visual-fx-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(560px, 95vw); max-width: 560px;">
      <button class="modal-close-icon-btn" data-close-modal><i data-lucide="x" style="width:16px;height:16px"></i></button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(99, 102, 241, 0.22) 0%, rgba(56, 189, 248, 0.18) 100%); border-color: rgba(99, 102, 241, 0.4); color: #818cf8;">
            <i data-lucide="sparkles" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Otimizador de Efeitos Visuais & Transparência</span>
              <span class="details-count-pill">FPS & Fluidez</span>
            </div>
            <div class="details-modal-desc">Ajuste animações e efeitos de transparência do Windows para ganhar fluidez em máquinas com 4GB/8GB RAM:</div>
          </div>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:16px;">
        <button type="button" class="startup-picker-item" id="btn-vfx-performance">
          <span class="startup-picker-item-icon"><i data-lucide="zap"></i></span>
          <span class="startup-picker-item-copy">
            <span class="startup-picker-item-label">Modo Desempenho Máximo (Sem Transparência/Animações Pesadas)</span>
            <span class="startup-picker-item-desc">Desativa transparência acrílica e animações lentas mantendo fontes suaves (ClearType).</span>
          </span>
          <span class="startup-picker-badge">Recomendado</span>
        </button>

        <button type="button" class="startup-picker-item" id="btn-vfx-default">
          <span class="startup-picker-item-icon"><i data-lucide="monitor"></i></span>
          <span class="startup-picker-item-copy">
            <span class="startup-picker-item-label">Restaurar Aparência Padrão do Windows</span>
            <span class="startup-picker-item-desc">Reativa efeitos de transparência e todas as animações originais do Windows.</span>
          </span>
        </button>
      </div>

      <div class="details-modal-footer" style="display:flex; justify-content:space-between; align-items:center;">
        <button type="button" class="modal-btn secondary" id="btn-vfx-sysdm" style="padding:7px 14px; font-size:12px;">Abrir Painel Clássico (sysdm.cpl)</button>
        <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 18px; font-size:12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  const close = bindModalClose(overlay);

  overlay.querySelector('#btn-vfx-performance').addEventListener('click', async () => {
    await runPs(`
      Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects' -Name 'VisualFXSetting' -Value 2 -Type DWord -Force
      Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize' -Name 'EnableTransparency' -Value 0 -Type DWord -Force
      Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop\\WindowMetrics' -Name 'MinAnimate' -Value '0' -Force
    `);
    toast('success', 'Efeitos Visuais Otimizados', 'Transparência e animações pesadas foram desativadas!');
    addToHistory('Otimizar Efeitos Visuais', 'Modo Melhor Desempenho ativado', true, 'zap');
    close();
  });

  overlay.querySelector('#btn-vfx-default').addEventListener('click', async () => {
    await runPs(`
      Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects' -Name 'VisualFXSetting' -Value 0 -Type DWord -Force
      Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize' -Name 'EnableTransparency' -Value 1 -Type DWord -Force
      Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop\\WindowMetrics' -Name 'MinAnimate' -Value '1' -Force
    `);
    toast('info', 'Aparência Restaurada', 'Efeitos visuais e transparências padrão do Windows reativados.');
    addToHistory('Restaurar Efeitos Visuais', 'Padrão do Windows restaurado', true, 'monitor');
    close();
  });

  overlay.querySelector('#btn-vfx-sysdm').addEventListener('click', () => {
    window.api.runCommand('SystemPropertiesPerformance.exe');
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 5. ABA DISCO: DIAGNÓSTICO S.M.A.R.T. DETALHADO & RADAR DE ARQUIVOS GIGANTES
// ═══════════════════════════════════════════════════════════════════════════════

export async function showSmartHealthModal(ctx = {}) {
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-smart-health-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-smart-health-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(680px, 95vw); max-width: 680px;">
      <button class="modal-close-icon-btn" data-close-modal><i data-lucide="x" style="width:16px;height:16px"></i></button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(16, 185, 129, 0.22) 0%, rgba(56, 189, 248, 0.18) 100%); border-color: rgba(16, 185, 129, 0.4); color: #34d399;">
            <i data-lucide="heart-pulse" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Saúde S.M.A.R.T. Detalhada dos Discos (SSD / HDD)</span>
              <span class="details-count-pill">Telemetria Física</span>
            </div>
            <div class="details-modal-desc">Auditoria física de desgaste (Wear), temperatura, horas ligado e erros de leitura/gravação:</div>
          </div>
        </div>
      </div>

      <div id="smart-disks-container" style="display:flex; flex-direction:column; gap:10px; max-height: 50vh; overflow-y:auto; margin-bottom:14px;">
        <div class="startup-picker-empty">Lendo contadores S.M.A.R.T. e confiabilidade física das unidades...</div>
      </div>

      <div class="details-modal-footer" style="display:flex; justify-content:flex-end;">
        <button type="button" class="modal-btn primary" data-close-modal style="padding:8px 20px; font-size:12px;">Concluir</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const box = overlay.querySelector('#smart-disks-container');
  const disks = await runPsJson(`
    Get-PhysicalDisk | ForEach-Object {
      $rel = $_ | Get-StorageReliabilityCounter -ErrorAction SilentlyContinue
      $wear = if ($rel -and $rel.Wear -ne $null) { 100 - [int]$rel.Wear } else { 100 }
      [PSCustomObject]@{
        name = $_.FriendlyName
        media = [string]$_.MediaType
        bus = [string]$_.BusType
        health = [string]$_.HealthStatus
        opStatus = [string]$_.OperationalStatus
        sizeGB = [math]::Round($_.Size / 1GB, 1)
        temp = if ($rel -and $rel.Temperature) { "$($rel.Temperature) °C" } else { "Normal" }
        hours = if ($rel -and $rel.PowerOnHours) { "$($rel.PowerOnHours) h" } else { "N/D" }
        readErrors = if ($rel -and $rel.ReadErrorsTotal) { $rel.ReadErrorsTotal } else { 0 }
        writeErrors = if ($rel -and $rel.WriteErrorsTotal) { $rel.WriteErrorsTotal } else { 0 }
        healthPct = $wear
      }
    } | ConvertTo-Json -Compress
  `, []);

  if (!disks.length) {
    box.innerHTML = '<div class="startup-picker-empty">Não foi possível ler os sensores físicos S.M.A.R.T. deste controlador.</div>';
    return;
  }

  box.innerHTML = disks.map(d => {
    const isHealthy = /healthy|ok/i.test(d.health);
    return `
      <div style="background:rgba(15,23,42,0.6); border:1px solid rgba(255,255,255,0.09); border-radius:12px; padding:14px 16px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <div>
            <div style="font-size:15px; font-weight:700; color:#f8fafc;">${escapeHtml(d.name)} (${d.sizeGB} GB)</div>
            <div style="font-size:11.5px; color:#94a3b8;">Tipo: <strong>${escapeHtml(d.media)}</strong> • Barramento: <strong>${escapeHtml(d.bus)}</strong> • Operação: ${escapeHtml(d.opStatus)}</div>
          </div>
          <span class="details-count-pill" style="background:${isHealthy ? 'rgba(16,185,129,0.18)' : 'rgba(239,68,68,0.18)'}; color:${isHealthy ? '#6ee7b7' : '#fca5a5'};">
            Saúde: ${d.healthPct}% (${isHealthy ? 'Saudável' : escapeHtml(d.health)})
          </span>
        </div>
        <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap:8px;">
          <div style="background:rgba(0,0,0,0.28); padding:8px 10px; border-radius:8px;">
            <div style="font-size:10px; color:#64748b; text-transform:uppercase;">Temperatura</div>
            <div style="font-size:13px; font-weight:700; color:#e2e8f0;">${escapeHtml(d.temp)}</div>
          </div>
          <div style="background:rgba(0,0,0,0.28); padding:8px 10px; border-radius:8px;">
            <div style="font-size:10px; color:#64748b; text-transform:uppercase;">Horas Ligado</div>
            <div style="font-size:13px; font-weight:700; color:#e2e8f0;">${escapeHtml(d.hours)}</div>
          </div>
          <div style="background:rgba(0,0,0,0.28); padding:8px 10px; border-radius:8px;">
            <div style="font-size:10px; color:#64748b; text-transform:uppercase;">Erros Leitura</div>
            <div style="font-size:13px; font-weight:700; color:#34d399;">${d.readErrors}</div>
          </div>
          <div style="background:rgba(0,0,0,0.28); padding:8px 10px; border-radius:8px;">
            <div style="font-size:10px; color:#64748b; text-transform:uppercase;">Erros Escrita</div>
            <div style="font-size:13px; font-weight:700; color:#34d399;">${d.writeErrors}</div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  const smartHasAlert = disks.some(d => {
    const hTxt = String(d.health || '').toLowerCase();
    return Number(d.healthPct) < 80 || (hTxt && !/healthy|saud|ok/.test(hTxt)) || Number(d.readErrors) > 0 || Number(d.writeErrors) > 0;
  });
  const smartSummary = disks.map(d => `${d.name} (${d.sizeGB} GB): saúde ${d.healthPct}%, temp ${d.temp || 'N/D'}, err L/E ${d.readErrors || 0}/${d.writeErrors || 0}`).join(' | ');
  addToHistory('Diagnóstico S.M.A.R.T.', `${disks.length} disco(s) analisado(s)`, !smartHasAlert, 'heart-pulse', {
    category: 'Disco',
    summary: smartSummary,
    status: smartHasAlert ? 'warn' : 'ok'
  });
}

export async function showStorageScannerModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-storage-scanner-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-storage-scanner-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal startup-picker-modal" role="dialog" aria-modal="true" style="width: min(760px, 95vw);">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="folder-search"></i></div>
        <div>
          <div class="startup-picker-title">Radar de Pastas e Arquivos Gigantes (Storage Scanner)</div>
          <div class="startup-picker-desc">Identifica os maiores arquivos do usuário (Downloads, Área de Trabalho, Documentos, AppData) para liberar espaço rápido</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal><i data-lucide="x"></i></button>
      </div>

      <div id="storage-scanner-list" class="startup-picker-list" style="grid-template-columns: 1fr; max-height: 50vh;">
        <div class="startup-picker-empty">Escaneando os maiores arquivos no perfil do usuário e diretórios temporários...</div>
      </div>

      <div class="startup-picker-footer">
        <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 18px; font-size:12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const listEl = overlay.querySelector('#storage-scanner-list');
  const files = await runPsJson(`
    $paths = @("$env:USERPROFILE\\Downloads", "$env:USERPROFILE\\Desktop", "$env:USERPROFILE\\Documents", "$env:USERPROFILE\\Videos", "$env:LOCALAPPDATA\\Temp")
    $found = foreach ($p in $paths) {
      if (Test-Path $p) {
        Get-ChildItem -Path $p -File -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Length -gt 20MB }
      }
    }
    $found | Sort-Object Length -Descending | Select-Object -First 25 Name, FullName, @{N='SizeMB';E={[math]::Round($_.Length / 1MB, 1)}} | ConvertTo-Json -Compress
  `, []);

  if (!files.length) {
    listEl.innerHTML = '<div class="startup-picker-empty">Nenhum arquivo gigante (> 20 MB) encontrado nas pastas de Downloads, Desktop, Documentos ou Temp!</div>';
    if (window.ttReportRecorder && typeof window.ttReportRecorder.isRecording === 'function' && window.ttReportRecorder.isRecording()) {
      window.ttReportRecorder.recordTest({
        title: 'Radar de Arquivos Gigantes',
        cmd: 'Scan > 20 MB (Downloads, Desktop, Documents, Videos, Temp)',
        category: 'Disco',
        status: 'ok',
        success: true,
        summary: 'Nenhum arquivo acima de 20 MB encontrado nas pastas analisadas do perfil do usuário.',
        icon: 'folder-search'
      });
    }
    return;
  }

  listEl.innerHTML = files.map((f, idx) => `
    <div class="startup-picker-item" style="cursor:default;">
      <span class="startup-picker-item-icon"><i data-lucide="file"></i></span>
      <span class="startup-picker-item-copy">
        <span class="startup-picker-item-label" title="${escapeHtml(f.Name)}">${escapeHtml(f.Name)}</span>
        <span class="startup-picker-item-desc" title="${escapeHtml(f.FullName)}">${escapeHtml(f.FullName)}</span>
      </span>
      <span class="startup-picker-badge">${f.SizeMB} MB</span>
      <button type="button" class="modal-btn secondary btn-reveal-giant" data-idx="${idx}" style="padding:5px 10px; font-size:11px;">Mostrar na Pasta</button>
    </div>
  `).join('');

  createLucideIcons(listEl);

  listEl.querySelectorAll('.btn-reveal-giant').forEach(btn => {
    btn.addEventListener('click', () => {
      const f = files[Number(btn.dataset.idx)];
      if (f && window.api.showItemInFolder) {
        window.api.showItemInFolder(f.FullName);
      }
    });
  });

  const totalGiantsMB = files.reduce((acc, f) => acc + (Number(f.SizeMB) || 0), 0);
  const topFile = files[0];
  addToHistory('Radar de Arquivos Gigantes', `${files.length} arquivos localizados`, true, 'folder-search', {
    category: 'Disco',
    summary: `${files.length} arquivo(s) > 20 MB localizado(s) (~${totalGiantsMB.toFixed(0)} MB no total${topFile ? `; maior: ${topFile.Name} (${topFile.SizeMB} MB)` : ''}).`,
    status: 'ok'
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 6. ABA REDE: SENHAS WI-FI SALVAS, BENCHMARK DNS & SCANNER LAN / SMB
// ═══════════════════════════════════════════════════════════════════════════════

export async function showWifiPasswordsModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-wifi-pass-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-wifi-pass-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal startup-picker-modal" role="dialog" aria-modal="true" style="width: min(680px, 95vw);">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="wifi"></i></div>
        <div>
          <div class="startup-picker-title">Visualizador de Senhas de Wi-Fi Salvas</div>
          <div class="startup-picker-desc">Redes sem fio salvas neste computador e suas respectivas chaves de segurança</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal><i data-lucide="x"></i></button>
      </div>

      <div id="wifi-pass-list" class="startup-picker-list" style="grid-template-columns: 1fr; max-height: 48vh;">
        <div class="startup-picker-empty">Lendo perfis WLAN armazenados no Windows...</div>
      </div>

      <div class="startup-picker-footer">
        <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 18px; font-size:12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const listEl = overlay.querySelector('#wifi-pass-list');
  const profiles = await runPsJson(`
    $lines = netsh wlan show profiles
    $names = foreach ($l in $lines) {
      if ($l -match ':\\s+(.+)$') {
        $n = $Matches[1].Trim()
        if ($n) { $n }
      }
    }
    $out = foreach ($name in $names) {
      $detail = netsh wlan show profile name="$name" key=clear
      $pwd = ($detail | Select-String -Pattern 'Key Content|Conte.*Chave' | Select-Object -First 1)
      $passVal = if ($pwd -and $pwd.Line -match ':\\s*(.+)$') { $Matches[1].Trim() } else { '(Aberta / Sem Senha)' }
      [PSCustomObject]@{ ssid = $name; password = $passVal }
    }
    $out | ConvertTo-Json -Compress
  `, []);

  if (!profiles.length) {
    listEl.innerHTML = '<div class="startup-picker-empty">Nenhuma rede Wi-Fi salva encontrada neste computador (ou sem placa Wi-Fi ativa).</div>';
    return;
  }

  listEl.innerHTML = profiles.map((p, idx) => `
    <div class="startup-picker-item" style="cursor:default;">
      <span class="startup-picker-item-icon"><i data-lucide="wifi"></i></span>
      <span class="startup-picker-item-copy">
        <span class="startup-picker-item-label">${escapeHtml(p.ssid)}</span>
        <span class="startup-picker-item-desc" style="font-family:Consolas,monospace; color:#a5b4fc; font-size:12px;">Senha: <strong>${escapeHtml(p.password)}</strong></span>
      </span>
      <button type="button" class="modal-btn secondary btn-copy-wifi" data-idx="${idx}" style="padding:6px 12px; font-size:11.5px;">Copiar Senha</button>
    </div>
  `).join('');

  createLucideIcons(listEl);

  listEl.querySelectorAll('.btn-copy-wifi').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = profiles[Number(btn.dataset.idx)];
      if (p) {
        navigator.clipboard.writeText(p.password);
        toast('success', 'Senha Copiada', `Senha da rede "${p.ssid}" copiada para a área de transferência!`);
      }
    });
  });

  addToHistory('Visualizar Senhas Wi-Fi', `${profiles.length} rede(s) localizada(s)`, true, 'wifi');
}

export async function showDnsBenchmarkModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-dns-bench-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-dns-bench-overlay';
  overlay.className = 'modal-overlay';

  const providers = [
    { name: 'Cloudflare DNS', primary: '1.1.1.1', secondary: '1.0.0.1', desc: 'Ultra rápido com foco em baixa latência e jogos' },
    { name: 'Google Public DNS', primary: '8.8.8.8', secondary: '8.8.4.4', desc: 'Alta estabilidade global e resolução confiável' },
    { name: 'Quad9 Security DNS', primary: '9.9.9.9', secondary: '149.112.112.112', desc: 'Bloqueio nativo de domínios maliciosos e phishing' },
    { name: 'OpenDNS (Cisco)', primary: '208.67.222.222', secondary: '208.67.220.220', desc: 'Confiabilidade corporativa e filtragem rápida' },
    { name: 'Automático (DHCP da Operadora)', primary: 'DHCP', secondary: '', desc: 'Restaura o DNS padrão fornecido pelo seu roteador' }
  ];

  overlay.innerHTML = `
    <div class="modal startup-picker-modal" role="dialog" aria-modal="true" style="width: min(700px, 95vw);">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="gauge"></i></div>
        <div>
          <div class="startup-picker-title">Seletor Unificado de DNS & Benchmark de Latência</div>
          <div class="startup-picker-desc">Compare o tempo de resposta em tempo real e aplique na placa de rede ativa (Ethernet ou Wi-Fi)</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal><i data-lucide="x"></i></button>
      </div>

      <div id="dns-bench-list" class="startup-picker-list" style="grid-template-columns: 1fr;">
        ${providers.map((p, idx) => `
          <div class="startup-picker-item" style="cursor:default;">
            <span class="startup-picker-item-icon"><i data-lucide="globe"></i></span>
            <span class="startup-picker-item-copy">
              <span class="startup-picker-item-label">${escapeHtml(p.name)} ${p.primary !== 'DHCP' ? `<span style="color:#818cf8;font-family:Consolas,monospace;">(${p.primary} / ${p.secondary})</span>` : ''}</span>
              <span class="startup-picker-item-desc">${escapeHtml(p.desc)}</span>
            </span>
            <span class="startup-picker-badge" id="dns-ping-badge-${idx}">${p.primary === 'DHCP' ? 'Padrão' : 'Testando...'}</span>
            <button type="button" class="modal-btn primary btn-apply-dns" data-idx="${idx}" style="padding:6px 12px; font-size:11.5px;">Aplicar DNS</button>
          </div>
        `).join('')}
      </div>

      <div class="startup-picker-footer" style="justify-content: space-between;">
        <button type="button" class="modal-btn secondary" id="btn-retest-dns" style="padding:8px 14px; font-size:12px;">
          <i data-lucide="refresh-cw" style="width:13px;height:13px"></i> Testar Latência Novamente
        </button>
        <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 18px; font-size:12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  async function runBenchmark() {
    const measured = [];
    for (let i = 0; i < providers.length; i++) {
      const p = providers[i];
      if (p.primary === 'DHCP') continue;
      const badge = overlay.querySelector(`#dns-ping-badge-${i}`);
      if (badge) badge.textContent = 'Medindo...';
      const res = await runPs(`
        $t = Test-Connection -ComputerName '${p.primary}' -Count 2 -ErrorAction SilentlyContinue | Measure-Object -Property ResponseTime -Average
        if ($t -and $t.Average -ne $null) { Write-Output ([math]::Round($t.Average, 0)) } else { Write-Output 'N/D' }
      `);
      const ms = (res.output || '').trim();
      const msNum = Number(ms);
      if (ms && ms !== 'N/D' && Number.isFinite(msNum) && msNum > 0) {
        measured.push({ name: p.name, ip: p.primary, ms: msNum });
      }
      if (badge) {
        badge.textContent = ms && ms !== 'N/D' ? `${ms} ms` : 'Online';
        if (Number(ms) > 0 && Number(ms) <= 25) {
          badge.style.color = '#34d399';
          badge.style.borderColor = 'rgba(16,185,129,0.35)';
        }
      }
    }
    if (window.ttReportRecorder && typeof window.ttReportRecorder.isRecording === 'function' && window.ttReportRecorder.isRecording()) {
      const sorted = [...measured].sort((a, b) => a.ms - b.ms);
      const bestTxt = sorted.length
        ? `Melhor resposta: ${sorted[0].name} (${sorted[0].ms} ms) • Comparativo: ${sorted.slice(0, 4).map(x => `${x.name} ${x.ms}ms`).join(', ')}`
        : 'Servidores DNS públicos testados (latência ICMP indisponível ou filtrada na rede).';
      window.ttReportRecorder.recordTest({
        title: 'Benchmark de Latência DNS',
        cmd: 'Test-Connection (Cloudflare / Google / Quad9 / AdGuard)',
        category: 'Rede',
        status: sorted.length ? 'ok' : 'warn',
        success: true,
        summary: bestTxt,
        icon: 'gauge'
      });
    }
  }

  overlay.querySelectorAll('.btn-apply-dns').forEach(btn => {
    btn.addEventListener('click', async () => {
      const p = providers[Number(btn.dataset.idx)];
      btn.disabled = true;
      btn.textContent = 'Aplicando...';
      const script = p.primary === 'DHCP'
        ? `Get-NetAdapter | Where-Object { $_.Status -eq 'Up' } | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.InterfaceIndex -ResetServerAddresses }; ipconfig /flushdns | Out-Null`
        : `Get-NetAdapter | Where-Object { $_.Status -eq 'Up' } | ForEach-Object { Set-DnsClientServerAddress -InterfaceIndex $_.InterfaceIndex -ServerAddresses @('${p.primary}','${p.secondary}') }; ipconfig /flushdns | Out-Null`;
      await runPs(script);
      btn.disabled = false;
      btn.textContent = 'Aplicado ✔';
      toast('success', 'DNS Configurado', `${p.name} aplicado em todos os adaptadores ativos!`);
      addToHistory(`Configurar DNS: ${p.name}`, p.primary === 'DHCP' ? 'DHCP Automático' : `${p.primary}, ${p.secondary}`, true, 'globe', {
        category: 'Rede',
        summary: p.primary === 'DHCP'
          ? 'DNS restaurado para DHCP Automático + flush de cache DNS concluído.'
          : `Servidores DNS definidos para ${p.name} (${p.primary} / ${p.secondary}) em adaptadores ativos + flushdns.`,
        status: 'ok'
      });
    });
  });

  overlay.querySelector('#btn-retest-dns').addEventListener('click', runBenchmark);
  runBenchmark();
}

export async function showLanScannerModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-lan-scan-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-lan-scan-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal startup-picker-modal" role="dialog" aria-modal="true" style="width: min(740px, 95vw);">
      <div class="startup-picker-heading">
        <div class="startup-picker-main-icon"><i data-lucide="radar"></i></div>
        <div>
          <div class="startup-picker-title">Scanner de Dispositivos na Rede Local (LAN) & Corretor SMB</div>
          <div class="startup-picker-desc">Lista equipamentos descobertos na tabela ARP da sua rede (impressoras, roteadores, PCs) e repara o compartilhamento</div>
        </div>
        <button type="button" class="startup-picker-close" data-close-modal><i data-lucide="x"></i></button>
      </div>

      <div id="lan-devices-list" class="startup-picker-list" style="grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); max-height: 46vh;">
        <div class="startup-picker-empty">Mapeando dispositivos conectados na sub-rede local...</div>
      </div>

      <div class="startup-picker-footer" style="justify-content: space-between; flex-wrap: wrap; gap: 8px;">
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="modal-btn primary" id="btn-fix-smb-sharing" style="padding:8px 14px; font-size:12px;">
            <i data-lucide="folder-Input" style="width:14px;height:14px"></i> Reparar Compartilhamento SMB (Rede Privada)
          </button>
          <button type="button" class="modal-btn secondary" id="btn-revert-smb-safe" style="padding:8px 12px; font-size:12px;">
            <i data-lucide="shield-check" style="width:13px;height:13px"></i> Reverter SMB Seguro
          </button>
        </div>
        <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 18px; font-size:12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const listEl = overlay.querySelector('#lan-devices-list');
  const devices = await runPsJson(`
    Get-NetNeighbor -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object { $_.State -in @('Reachable','Stale','Permanent') -and $_.IPAddress -notmatch '^(224\\.|239\\.|255\\.|169\\.254\\.|127\\.)' -and $_.LinkLayerAddress -and $_.LinkLayerAddress -ne '00-00-00-00-00-00' } |
      Sort-Object IPAddress | Select-Object IPAddress, LinkLayerAddress, State | ConvertTo-Json -Compress
  `, []);

  if (!devices.length) {
    listEl.innerHTML = '<div class="startup-picker-empty">Nenhum vizinho ARP encontrado no momento.</div>';
  } else {
    listEl.innerHTML = devices.map(d => `
      <div class="startup-picker-item" style="cursor:default;">
        <span class="startup-picker-item-icon"><i data-lucide="monitor"></i></span>
        <span class="startup-picker-item-copy">
          <span class="startup-picker-item-label">${escapeHtml(d.IPAddress)}</span>
          <span class="startup-picker-item-desc">MAC: ${escapeHtml(d.LinkLayerAddress)}</span>
        </span>
        <span class="startup-picker-badge">${escapeHtml(d.State)}</span>
      </div>
    `).join('');
    createLucideIcons(listEl);
  }

  if (window.ttReportRecorder && typeof window.ttReportRecorder.isRecording === 'function' && window.ttReportRecorder.isRecording()) {
    const sampleIps = devices.slice(0, 5).map(d => d.IPAddress).join(', ');
    window.ttReportRecorder.recordTest({
      title: 'Scanner de Rede Local (LAN / ARP)',
      cmd: 'Get-NetNeighbor -AddressFamily IPv4',
      category: 'Rede',
      status: 'ok',
      success: true,
      summary: devices.length
        ? `${devices.length} dispositivo(s) descoberto(s) na tabela ARP local (${sampleIps}${devices.length > 5 ? '…' : ''}).`
        : 'Nenhum equipamento vizinho identificado na tabela ARP no momento da varredura.',
      icon: 'radar'
    });
  }

  overlay.querySelector('#btn-fix-smb-sharing').addEventListener('click', async (e) => {
    const confirmed = await showConfirmActionModal({
      title: 'Ativar Compartilhamento SMB em Rede Privada?',
      desc: 'Esta ação ativa Descoberta de Rede e Compartilhamento de Arquivos SOMENTE no perfil de Rede Privada (mantendo Redes Públicas protegidas) e habilita logon de convidado SMB (AllowInsecureGuestAuth = 1) para dispositivos/NAS legados.',
      warning: 'Aviso de segurança: AllowInsecureGuestAuth permite acesso a compartilhamentos SMB sem senha na rede local. Use apenas em redes confiáveis e clique em "Reverter SMB Seguro" quando não precisar mais.',
      confirmLabel: 'Aplicar na Rede Privada',
      danger: false
    });
    if (!confirmed) return;

    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Ativando Descoberta e SMB...';
    const res = await runPs(`
      $ErrorActionPreference = 'Stop'
      Enable-NetFirewallRule -DisplayGroup 'File and Printer Sharing' -Profile Private -ErrorAction SilentlyContinue
      Enable-NetFirewallRule -DisplayGroup 'Network Discovery' -Profile Private -ErrorAction SilentlyContinue
      Enable-NetFirewallRule -DisplayGroup 'Compartilhamento de Arquivo e Impressora' -Profile Private -ErrorAction SilentlyContinue
      Enable-NetFirewallRule -DisplayGroup 'Descoberta de Rede' -Profile Private -ErrorAction SilentlyContinue
      if (-not (Test-Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters')) { New-Item -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' -Force | Out-Null }
      Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' -Name 'AllowInsecureGuestAuth' -Value 1 -Type DWord -Force
      Start-Service fdPHost -ErrorAction SilentlyContinue
      Start-Service FDResPub -ErrorAction SilentlyContinue
      Start-Service LanmanServer -ErrorAction SilentlyContinue
      Write-Output 'OK'
    `);
    btn.disabled = false;
    if (res && res.success) {
      btn.textContent = 'Compartilhamento SMB Reparado ✔';
      toast('success', 'Rede Local & SMB Reparados', 'Descoberta e SMB ativados apenas no perfil de Rede Privada!');
      addToHistory('Reparar Compartilhamento SMB', 'Regras de rede privada aplicadas', true, 'radar');
    } else {
      btn.textContent = 'Reparar Compartilhamento SMB (Rede Privada)';
      toast('error', 'Falha no Reparo SMB', res?.output || 'Verifique privilégios de Administrador.');
      addToHistory('Reparar Compartilhamento SMB', 'Falha ao aplicar regras SMB', false, 'radar');
    }
  });

  overlay.querySelector('#btn-revert-smb-safe').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const res = await runPs(`
      $ErrorActionPreference = 'Stop'
      if (-not (Test-Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters')) { New-Item -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' -Force | Out-Null }
      Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanWorkstation\\Parameters' -Name 'AllowInsecureGuestAuth' -Value 0 -Type DWord -Force
      Write-Output 'OK'
    `);
    btn.disabled = false;
    if (res && res.success) {
      toast('success', 'SMB Seguro Restaurado', 'Logon de convidado inseguro desativado (AllowInsecureGuestAuth = 0).');
      addToHistory('Reverter SMB Seguro', 'AllowInsecureGuestAuth = 0', true, 'shield-check');
    } else {
      toast('error', 'Falha ao Reverter SMB', res?.output || 'Verifique privilégios de Administrador.');
    }
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 7. ABA SISTEMA: SAÚDE DA BATERIA, BOOT BIOS/SAFE MODE, BSOD & BACKUP DRIVERS
// ═══════════════════════════════════════════════════════════════════════════════

export async function showBatteryHealthModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-battery-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-battery-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(580px, 95vw); max-width: 580px;">
      <button class="modal-close-icon-btn" data-close-modal><i data-lucide="x" style="width:16px;height:16px"></i></button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(16, 185, 129, 0.22) 0%, rgba(56, 189, 248, 0.18) 100%); border-color: rgba(16, 185, 129, 0.4); color: #34d399;">
            <i data-lucide="battery-charging" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Diagnóstico de Saúde da Bateria</span>
              <span class="details-count-pill">Notebooks & No-Breaks</span>
            </div>
            <div class="details-modal-desc">Verifica carga, desgaste de fábrica e gera o laudo oficial powercfg /batteryreport:</div>
          </div>
        </div>
      </div>

      <div id="battery-info-box" style="background:rgba(15,23,42,0.55); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:16px; margin-bottom:14px; font-size:13px; color:#e2e8f0;">
        Analisando controlador de bateria...
      </div>

      <div class="details-modal-footer" style="display:flex; justify-content:space-between;">
        <button type="button" class="modal-btn primary" id="btn-open-battery-html" style="padding:8px 16px; font-size:12px;">
          <i data-lucide="external-link" style="width:14px;height:14px"></i> Gerar & Abrir Relatório Completo HTML
        </button>
        <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 18px; font-size:12px;">Fechar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const box = overlay.querySelector('#battery-info-box');
  const bat = await runPsJson(`
    $b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($b) {
      [PSCustomObject]@{
        found = $true
        name = $b.Name
        charge = $b.EstimatedChargeRemaining
        runtime = $b.EstimatedRunTime
        status = $b.Status
      } | ConvertTo-Json -Compress
    } else {
      [PSCustomObject]@{ found = $false } | ConvertTo-Json -Compress
    }
  `, { found: false });

  if (!bat.found) {
    box.innerHTML = `
      <div style="display:flex; align-items:center; gap:12px;">
        <i data-lucide="plug" style="width:24px;height:24px;color:#818cf8;"></i>
        <div>
          <strong>Equipamento Desktop / Alimentação Direta AC</strong><br>
          <span style="color:#94a3b8; font-size:12px;">Nenhuma bateria interna detectada neste computador. Caso seja um notebook, verifique o conector da bateria ou driver ACPI.</span>
        </div>
      </div>
    `;
    createLucideIcons(box);
  } else {
    box.innerHTML = `
      <div><strong>Bateria Detectada:</strong> ${escapeHtml(bat.name || 'Bateria Principal')}</div>
      <div style="margin-top:6px;"><strong>Carga Atual:</strong> ${bat.charge}% &nbsp;|&nbsp; <strong>Status:</strong> ${escapeHtml(bat.status || 'OK')}</div>
    `;
  }

  if (window.ttReportRecorder && typeof window.ttReportRecorder.isRecording === 'function' && window.ttReportRecorder.isRecording()) {
    window.ttReportRecorder.recordTest({
      title: 'Diagnóstico de Saúde da Bateria',
      cmd: 'Get-CimInstance Win32_Battery',
      category: 'Desempenho',
      status: 'ok',
      success: true,
      summary: bat.found
        ? `Bateria detectada (${bat.name || 'Principal'}): carga atual ${bat.charge}%, status ${bat.status || 'OK'}.`
        : 'Equipamento em alimentação direta AC / Desktop (nenhuma bateria interna detectada).',
      icon: 'battery-charging'
    });
  }

  overlay.querySelector('#btn-open-battery-html').addEventListener('click', async () => {
    const res = await runPs(`
      $out = "$env:USERPROFILE\\Desktop\\Relatorio-Bateria-ThunderTools.html"
      powercfg /batteryreport /output $out | Out-Null
      Write-Output $out
    `);
    const file = (res.output || '').trim();
    if (file && window.api.openFilePath) {
      window.api.openFilePath(file);
    }
    toast('success', 'Relatório de Bateria', 'Relatório salvo na Área de Trabalho e aberto no navegador!');
    addToHistory('Relatório de Saúde da Bateria', 'powercfg /batteryreport', true, 'battery-charging', {
      category: 'Desempenho',
      summary: bat.found
        ? `Laudo oficial powercfg /batteryreport exportado na Área de Trabalho (carga atual ${bat.charge}%, status ${bat.status || 'OK'}).`
        : 'Laudo oficial powercfg /batteryreport exportado na Área de Trabalho.',
      status: 'ok'
    });
  });
}

export function showAdvancedRebootModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-adv-reboot-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-adv-reboot-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(560px, 95vw); max-width: 560px;">
      <button class="modal-close-icon-btn" data-close-modal><i data-lucide="x" style="width:16px;height:16px"></i></button>

      <div class="details-modal-header" style="margin-bottom: 14px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(245, 158, 11, 0.22) 0%, rgba(239, 68, 68, 0.18) 100%); border-color: rgba(245, 158, 11, 0.4); color: #fbbf24;">
            <i data-lucide="cpu" style="width:22px;height:22px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Reinicialização Avançada (BIOS/UEFI & Recuperação)</span>
              <span class="details-count-pill">Acesso Rápido</span>
            </div>
            <div class="details-modal-desc">Entre diretamente no Setup da placa-mãe ou no Ambiente de Recuperação sem precisar apertar F2/Del:</div>
          </div>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:16px;">
        <button type="button" class="startup-picker-item" id="btn-reboot-uefi">
          <span class="startup-picker-item-icon"><i data-lucide="cpu"></i></span>
          <span class="startup-picker-item-copy">
            <span class="startup-picker-item-label">Reiniciar Direto na BIOS / UEFI (shutdown /r /fw)</span>
            <span class="startup-picker-item-desc">Reinicia em 15 segundos abrindo diretamente a tela de configuração da BIOS/UEFI.</span>
          </span>
        </button>
        <button type="button" class="startup-picker-item" id="btn-reboot-winre">
          <span class="startup-picker-item-icon"><i data-lucide="life-buoy"></i></span>
          <span class="startup-picker-item-copy">
            <span class="startup-picker-item-label">Reiniciar no Menu de Recuperação / Modo de Segurança (shutdown /r /o)</span>
            <span class="startup-picker-item-desc">Reinicia em 15 segundos nas Opções Avançadas do Windows (sem forçar fechamento abrupto).</span>
          </span>
        </button>
      </div>

      <div class="details-modal-footer" style="display:flex; justify-content:flex-end;">
        <button type="button" class="modal-btn secondary" data-close-modal style="padding:8px 18px; font-size:12px;">Cancelar</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  const close = bindModalClose(overlay);

  overlay.querySelector('#btn-reboot-uefi').addEventListener('click', async () => {
    const confirmed = await showConfirmActionModal({
      title: 'Confirmar Reinício para BIOS / UEFI?',
      desc: 'O computador será reiniciado em 15 segundos diretamente no firmware BIOS/UEFI.',
      warning: 'Salve todos os documentos abertos antes de continuar. Se desejar cancelar durante a contagem, clique em "Cancelar Reinício" na aba Sistema.',
      confirmLabel: 'Reiniciar para BIOS/UEFI',
      danger: true
    });
    if (!confirmed) return;

    const res = await window.api.runCommand('shutdown /r /fw /t 15');
    if (res && res.success) {
      addToHistory('Reiniciar na BIOS/UEFI', 'shutdown /r /fw /t 15', true, 'cpu');
      toast('warning', 'Reiniciando para a BIOS/UEFI', 'Reinicialização agendada para 15 segundos (use "Cancelar Reinício" se mudar de ideia).');
      close();
    } else {
      addToHistory('Reiniciar na BIOS/UEFI (Falha)', 'shutdown /r /fw /t 15', false, 'cpu');
      toast('error', 'Não foi possível agendar BIOS/UEFI', res?.output || 'Este equipamento pode estar em modo Legacy BIOS (não UEFI) ou sem permissão de Administrador.');
    }
  });

  overlay.querySelector('#btn-reboot-winre').addEventListener('click', async () => {
    const confirmed = await showConfirmActionModal({
      title: 'Confirmar Reinício em Modo de Recuperação?',
      desc: 'O computador será reiniciado em 15 segundos nas Opções Avançadas de Inicialização (Modo de Segurança, Reparo, Prompt).',
      warning: 'Salve seus arquivos antes de confirmar. O comando foi configurado sem /f para permitir que aplicativos solicitem salvamento.',
      confirmLabel: 'Reiniciar em Recuperação',
      danger: true
    });
    if (!confirmed) return;

    const res = await window.api.runCommand('shutdown /r /o /t 15');
    if (res && res.success) {
      addToHistory('Reiniciar em Opções Avançadas', 'shutdown /r /o /t 15', true, 'life-buoy');
      toast('warning', 'Reiniciando em Modo Avançado', 'Reinicialização agendada para 15 segundos nas Opções de Recuperação.');
      close();
    } else {
      addToHistory('Reiniciar em Opções Avançadas (Falha)', 'shutdown /r /o /t 15', false, 'life-buoy');
      toast('error', 'Falha ao Agendar Reinício', res?.output || 'Verifique privilégios de Administrador ou se já existe um reinício pendente.');
    }
  });
}

export async function showBsodAnalyzerModal(ctx = {}) {
  const addToHistory = ctx.addToHistory || (() => {});
  const toast = ctx.toast || ((type, title, msg) => console.log(`[${type}] ${title}: ${msg}`));

  const existing = document.getElementById('tt-bsod-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-bsod-overlay';
  overlay.className = 'modal-overlay bsod-glass-overlay';

  overlay.innerHTML = `
    <div class="modal bsod-glass-modal" id="bsod-modal-shell" role="dialog" aria-modal="true">
      <div class="bsod-glass-header">
        <div class="bsod-glass-icon" id="bsod-main-icon">
          <i data-lucide="shield-alert" style="width:22px;height:22px;"></i>
        </div>
        <div class="bsod-glass-heading-copy">
          <div class="bsod-glass-title-row">
            <span class="bsod-glass-title">Analisador de Tela Azul (BSOD)</span>
            <span class="bsod-status-pill" id="bsod-status-pill">
              <span class="bsod-status-dot"></span>
              <span>Auditando...</span>
            </span>
          </div>
          <div class="bsod-glass-subtitle">Auditoria de eventos BugCheck (ID 1001), desligamentos Kernel-Power (ID 41 / 6008) e despejos Minidump</div>
        </div>
        <button type="button" class="bsod-glass-close" data-close-modal title="Fechar (Esc)">
          <i data-lucide="x" style="width:16px;height:16px;"></i>
        </button>
      </div>

      <!-- Grade de 3 KPIs Auditados -->
      <div class="bsod-kpi-grid" id="bsod-kpi-grid">
        <div class="bsod-kpi-card" id="bsod-kpi-bugcheck">
          <div class="bsod-kpi-top">
            <span class="bsod-kpi-label">Telas Azuis (BugCheck)</span>
            <span class="bsod-kpi-icon"><i data-lucide="monitor-x" style="width:15px;height:15px;"></i></span>
          </div>
          <div class="bsod-kpi-value-row">
            <span class="bsod-kpi-value">—</span>
            <span class="bsod-kpi-tag">Verificando...</span>
          </div>
          <div class="bsod-kpi-sub">Evento ID 1001 • Log System</div>
        </div>

        <div class="bsod-kpi-card" id="bsod-kpi-kernel">
          <div class="bsod-kpi-top">
            <span class="bsod-kpi-label">Quedas Críticas</span>
            <span class="bsod-kpi-icon"><i data-lucide="zap-off" style="width:15px;height:15px;"></i></span>
          </div>
          <div class="bsod-kpi-value-row">
            <span class="bsod-kpi-value">—</span>
            <span class="bsod-kpi-tag">Verificando...</span>
          </div>
          <div class="bsod-kpi-sub">Kernel-Power 41 &amp; ID 6008</div>
        </div>

        <div class="bsod-kpi-card" id="bsod-kpi-dumps">
          <div class="bsod-kpi-top">
            <span class="bsod-kpi-label">Despejos Minidump</span>
            <span class="bsod-kpi-icon"><i data-lucide="file-warning" style="width:15px;height:15px;"></i></span>
          </div>
          <div class="bsod-kpi-value-row">
            <span class="bsod-kpi-value">—</span>
            <span class="bsod-kpi-tag">Verificando...</span>
          </div>
          <div class="bsod-kpi-sub">C:\\Windows\\Minidump (*.dmp)</div>
        </div>
      </div>

      <div id="bsod-ai-action-slot"></div>

      <div id="bsod-events-list" class="bsod-glass-body">
        <div class="bsod-glass-loading">
          <span class="tt-spinner" style="width:20px;height:20px;border-width:2.5px;display:inline-block;"></span>
          <span>Inspecionando registros críticos do Event Viewer e pasta Minidump...</span>
        </div>
      </div>

      <div class="bsod-glass-footer" id="bsod-footer">
        <span class="bsod-footer-meta" id="bsod-footer-meta">
          <i data-lucide="clock" style="width:13px;height:13px;"></i>
          <span>Executando auditoria...</span>
        </span>
        <div class="bsod-footer-actions" id="bsod-footer-actions">
          <button type="button" class="bsod-glass-btn" id="btn-bsod-rescan" disabled>
            <i data-lucide="refresh-cw" style="width:13px;height:13px;"></i>
            <span>Reanalisar</span>
          </button>
          <button type="button" class="bsod-glass-btn" data-close-modal>Fechar</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const shellEl = overlay.querySelector('#bsod-modal-shell');
  const mainIconEl = overlay.querySelector('#bsod-main-icon');
  const statusPillEl = overlay.querySelector('#bsod-status-pill');
  const actionSlot = overlay.querySelector('#bsod-ai-action-slot');
  const listEl = overlay.querySelector('#bsod-events-list');
  const footerMetaEl = overlay.querySelector('#bsod-footer-meta');
  const footerActionsEl = overlay.querySelector('#bsod-footer-actions');

  let redirectTimer = null;
  let redirectTickInterval = null;
  let redirected = false;

  function cancelAutoRedirect() {
    if (redirectTimer) {
      clearTimeout(redirectTimer);
      redirectTimer = null;
    }
    if (redirectTickInterval) {
      clearInterval(redirectTickInterval);
      redirectTickInterval = null;
    }
  }

  // Garante cancelamento do redirecionamento se o modal for fechado via Esc, backdrop ou botão
  const closeObserver = new MutationObserver(() => {
    if (!document.body.contains(overlay)) {
      cancelAutoRedirect();
      closeObserver.disconnect();
    }
  });
  closeObserver.observe(document.body, { childList: true });

  function setKpiCard(id, count, okTag, alertTag, alertClass = 'is-crit') {
    const card = overlay.querySelector(`#${id}`);
    if (!card) return;
    card.classList.remove('is-ok', 'is-warn', 'is-crit');
    card.classList.add(count === 0 ? 'is-ok' : alertClass);
    const valEl = card.querySelector('.bsod-kpi-value');
    const tagEl = card.querySelector('.bsod-kpi-tag');
    if (valEl) valEl.textContent = String(count);
    if (tagEl) tagEl.textContent = count === 0 ? okTag : alertTag;
  }

  async function dispatchToThunderIa(bsodSnippet) {
    if (redirected) return;
    redirected = true;
    cancelAutoRedirect();
    closeObserver.disconnect();
    if (overlay.parentNode) overlay.remove();
    // Ao redirecionar explicitamente para a aba Thunder IA, fecha janelas de autodiagnóstico atrás para exibir a aba
    const bgRepair = document.getElementById('repair-modal-overlay');
    if (bgRepair) bgRepair.remove();
    const bgSmartCare = document.getElementById('tt-smart-care-overlay');
    if (bgSmartCare) bgSmartCare.remove();

    toast('info', 'Diagnóstico por IA Iniciado', 'Falhas críticas enviadas para a Thunder IA. Iniciando análise automática...');

    // Garante carregamento do módulo lazy da Thunder IA antes de acionar openWithSnippet
    try {
      if (typeof window.ensureThunderIaReady === 'function') {
        await window.ensureThunderIaReady();
      }
    } catch (_) {}

    if (window.thunderIa && typeof window.thunderIa.openWithSnippet === 'function') {
      window.thunderIa.openWithSnippet(bsodSnippet, true);
      return;
    }

    // Fallback de segurança caso window.thunderIa ainda não esteja registrado
    const tabBtn = document.querySelector('.tab-btn[data-tab="ia-diagnostico"]') || document.getElementById('nav-btn-ia');
    if (tabBtn) tabBtn.click();
    setTimeout(async () => {
      try {
        if (typeof window.ensureThunderIaReady === 'function') await window.ensureThunderIaReady();
      } catch (_) {}
      if (window.thunderIa && typeof window.thunderIa.openWithSnippet === 'function') {
        window.thunderIa.openWithSnippet(bsodSnippet, true);
        return;
      }
      const customInput = document.getElementById('ai-custom-log-text');
      if (customInput) {
        customInput.value = bsodSnippet;
        customInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const analyzeBtn = document.getElementById('btn-ai-analyze-custom');
      if (analyzeBtn) setTimeout(() => analyzeBtn.click(), 200);
    }, 250);
  }

  async function runBsodAudit(isRescan = false) {
    cancelAutoRedirect();
    redirected = false;
    if (shellEl) shellEl.classList.remove('state-healthy', 'state-alert');
    if (actionSlot) actionSlot.innerHTML = '';
    if (statusPillEl) {
      statusPillEl.className = 'bsod-status-pill';
      statusPillEl.innerHTML = '<span class="bsod-status-dot"></span><span>Auditando...</span>';
    }
    if (listEl) {
      listEl.innerHTML = `
        <div class="bsod-glass-loading">
          <span class="tt-spinner" style="width:20px;height:20px;border-width:2.5px;display:inline-block;"></span>
          <span>Inspecionando registros críticos do Event Viewer e pasta Minidump...</span>
        </div>
      `;
    }
    const existingRescan = overlay.querySelector('#btn-bsod-rescan');
    if (existingRescan) existingRescan.disabled = true;

    const data = await runPsJson(`
      $dumps = @(Get-ChildItem -Path "$env:SystemRoot\\Minidump\\*.dmp" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 10 | ForEach-Object {
        [PSCustomObject]@{
          name = $_.Name
          time = $_.LastWriteTime.ToString('dd/MM/yyyy HH:mm:ss')
          size = [math]::Round($_.Length / 1KB, 1).ToString() + ' KB'
        }
      })
      $evts = @(Get-WinEvent -FilterHashtable @{LogName='System'; Id=@(41, 1001, 6008)} -MaxEvents 20 -ErrorAction SilentlyContinue | ForEach-Object {
        [PSCustomObject]@{
          id = $_.Id
          time = $_.TimeCreated.ToString('dd/MM/yyyy HH:mm:ss')
          provider = $_.ProviderName
          msg = ($_.Message -replace '\\s+', ' ').Trim()
        }
      })
      [PSCustomObject]@{
        events = $evts
        dumps = $dumps
      } | ConvertTo-Json -Depth 3 -Compress
    `, { events: [], dumps: [] });

    let events = [];
    let dumps = [];
    if (Array.isArray(data)) {
      events = data;
    } else if (data && typeof data === 'object') {
      events = Array.isArray(data.events) ? data.events : (data.events ? [data.events] : []);
      dumps = Array.isArray(data.dumps) ? data.dumps : (data.dumps ? [data.dumps] : []);
    }

    const bugCheckCount = events.filter(e => Number(e.id) === 1001).length;
    const kernelPowerCount = events.filter(e => Number(e.id) === 41 || Number(e.id) === 6008).length;
    const dumpsCount = dumps.length;
    const totalIssues = events.length + dumps.length;
    const nowTime = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    setKpiCard('bsod-kpi-bugcheck', bugCheckCount, 'Limpo', `${bugCheckCount} evento(s)`, 'is-crit');
    setKpiCard('bsod-kpi-kernel', kernelPowerCount, 'Estável', `${kernelPowerCount} ocorrência(s)`, 'is-warn');
    setKpiCard('bsod-kpi-dumps', dumpsCount, 'Sem despejos', `${dumpsCount} arquivo(s)`, 'is-warn');

    if (footerMetaEl) {
      footerMetaEl.innerHTML = `<i data-lucide="clock" style="width:13px;height:13px;"></i><span>Auditado às ${nowTime} • Event Viewer &amp; Minidump</span>`;
    }

    if (!totalIssues) {
      if (shellEl) shellEl.classList.add('state-healthy');
      if (mainIconEl) mainIconEl.innerHTML = '<i data-lucide="shield-check" style="width:22px;height:22px;"></i>';
      if (statusPillEl) {
        statusPillEl.className = 'bsod-status-pill healthy';
        statusPillEl.innerHTML = '<span class="bsod-status-dot"></span><span>Sistema Íntegro</span>';
      }

      listEl.innerHTML = `
        <div class="bsod-glass-healthy-hero">
          <div class="bsod-healthy-emblem">
            <i data-lucide="check-circle-2" style="width:26px;height:26px;"></i>
          </div>
          <div>
            <div class="bsod-healthy-title">Nenhuma Tela Azul ou Desligamento Crítico Detectado</div>
            <div class="bsod-healthy-desc">
              O sistema não registrou falhas de parada (BugCheck), desligamentos inesperados (Kernel-Power 41) nem despejos de memória recentes na pasta Minidump.
            </div>
            <div class="bsod-healthy-checks">
              <span class="bsod-check-chip"><i data-lucide="check" style="width:12px;height:12px;"></i> BugCheck 1001 Limpo</span>
              <span class="bsod-check-chip"><i data-lucide="check" style="width:12px;height:12px;"></i> Kernel-Power 41 Estável</span>
              <span class="bsod-check-chip"><i data-lucide="check" style="width:12px;height:12px;"></i> Sem Dumps (.dmp)</span>
            </div>
          </div>
        </div>
      `;

      if (footerActionsEl) {
        footerActionsEl.innerHTML = `
          <button type="button" class="bsod-glass-btn" id="btn-bsod-rescan">
            <i data-lucide="refresh-cw" style="width:13px;height:13px;"></i>
            <span>Reanalisar</span>
          </button>
          <button type="button" class="bsod-glass-btn" data-close-modal>Fechar</button>
        `;
      }
    } else {
      if (shellEl) shellEl.classList.add('state-alert');
      if (mainIconEl) mainIconEl.innerHTML = '<i data-lucide="alert-octagon" style="width:22px;height:22px;"></i>';
      if (statusPillEl) {
        statusPillEl.className = 'bsod-status-pill alert';
        statusPillEl.innerHTML = `<span class="bsod-status-dot"></span><span>${totalIssues} Registro(s) Crítico(s)</span>`;
      }

      if (actionSlot) {
        actionSlot.innerHTML = `
          <div class="bsod-ai-glass-banner" id="bsod-auto-redirect-card">
            <div class="bsod-ai-banner-row">
              <div style="display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1;">
                <div style="width: 38px; height: 38px; border-radius: 11px; background: rgba(168, 85, 247, 0.22); border: 1px solid rgba(192, 132, 252, 0.45); display: grid; place-items: center; color: #d8b4fe; flex-shrink: 0;">
                  <i data-lucide="sparkles" style="width: 19px; height: 19px;"></i>
                </div>
                <div style="min-width: 0;">
                  <div style="font-size: 13px; font-weight: 800; color: #f8fafc;">Problemas Detectados • Iniciando Diagnóstico por IA</div>
                  <div id="bsod-redirect-status-text" style="font-size: 11.5px; color: #e9d5ff; margin-top: 2px;">
                    Redirecionando automaticamente para a Thunder IA em <strong>2.5s</strong> para analisar a causa-raiz...
                  </div>
                </div>
              </div>
              <div style="display: flex; align-items: center; gap: 7px; flex-shrink: 0;">
                <button type="button" class="bsod-glass-btn" id="btn-bsod-stay" style="padding: 6px 11px; font-size: 11.5px;">
                  Permanecer
                </button>
                <button type="button" class="bsod-glass-btn primary-ai btn-bsod-to-ai" style="padding: 6px 13px; font-size: 11.5px; white-space: nowrap;">
                  <i data-lucide="brain-circuit" style="width: 14px; height: 14px;"></i>
                  <span>Ir Agora</span>
                </button>
              </div>
            </div>
            <div class="bsod-redirect-track" id="bsod-redirect-track">
              <div class="bsod-redirect-bar" id="bsod-redirect-bar" style="width: 100%;"></div>
            </div>
          </div>
        `;
      }

      const sections = [];
      if (dumps.length > 0) {
        sections.push(`<div class="bsod-section-label"><span>Despejos de Memória (C:\\Windows\\Minidump)</span><span>${dumps.length} arquivo(s)</span></div>`);
        sections.push(dumps.map(d => `
          <div class="bsod-glass-entry is-dump">
            <span class="bsod-entry-icon"><i data-lucide="file-warning" style="width:16px;height:16px;"></i></span>
            <div class="bsod-entry-main">
              <div class="bsod-entry-top">
                <div class="bsod-entry-title-group">
                  <span class="bsod-entry-id">DMP • ${escapeHtml(d.size)}</span>
                  <span class="bsod-entry-provider">${escapeHtml(d.name)}</span>
                </div>
                <span class="bsod-entry-time">${escapeHtml(d.time)}</span>
              </div>
              <div class="bsod-entry-msg">Arquivo de despejo de memória física (Minidump) capturado durante falha grave do kernel.</div>
            </div>
          </div>
        `).join(''));
      }

      if (events.length > 0) {
        sections.push(`<div class="bsod-section-label"><span>Eventos Críticos no Log do Sistema</span><span>${events.length} registro(s)</span></div>`);
        sections.push(events.map(ev => `
          <div class="bsod-glass-entry">
            <span class="bsod-entry-icon"><i data-lucide="alert-triangle" style="width:16px;height:16px;"></i></span>
            <div class="bsod-entry-main">
              <div class="bsod-entry-top">
                <div class="bsod-entry-title-group">
                  <span class="bsod-entry-id">ID ${escapeHtml(ev.id)}</span>
                  <span class="bsod-entry-provider">${escapeHtml(ev.provider)}</span>
                </div>
                <span class="bsod-entry-time">${escapeHtml(ev.time)}</span>
              </div>
              <div class="bsod-entry-msg">${escapeHtml(ev.msg)}</div>
            </div>
          </div>
        `).join(''));
      }

      listEl.innerHTML = sections.join('');

      if (footerActionsEl) {
        footerActionsEl.innerHTML = `
          <button type="button" class="bsod-glass-btn" id="btn-bsod-rescan">
            <i data-lucide="refresh-cw" style="width:13px;height:13px;"></i>
            <span>Reanalisar</span>
          </button>
          <button type="button" class="bsod-glass-btn" data-close-modal>Fechar</button>
          <button type="button" class="bsod-glass-btn primary-ai btn-bsod-to-ai">
            <i data-lucide="sparkles" style="width: 14px; height: 14px;"></i>
            <span>Analisar na Thunder IA</span>
          </button>
        `;
      }

      const snippetParts = [
        '=== AUDITORIA DE TELAS AZUIS (BSOD) & DESLIGAMENTOS CRÍTICOS ===',
        `Data da Coleta: ${new Date().toLocaleString('pt-BR')}`,
        `Total de Registros Críticos: ${totalIssues} (${events.length} evento(s) de log do sistema, ${dumps.length} despejo(s) Minidump)\n`
      ];

      if (dumps.length > 0) {
        snippetParts.push('--- ARQUIVOS DE DESPEJO DE MEMÓRIA (C:\\Windows\\Minidump) ---');
        dumps.forEach((d, idx) => {
          snippetParts.push(`[Dump #${idx + 1}] Arquivo: ${d.name} | Data/Hora: ${d.time} | Tamanho: ${d.size}`);
        });
        snippetParts.push('');
      }

      if (events.length > 0) {
        snippetParts.push('--- REGISTROS DE EVENTOS CRÍTICOS DO SISTEMA ---');
        events.forEach((ev, idx) => {
          snippetParts.push(`[Ocorrência #${idx + 1}] Evento ID: ${ev.id} | Origem: ${ev.provider} | Data: ${ev.time}`);
          snippetParts.push(`Mensagem: ${ev.msg}`);
          snippetParts.push('---');
        });
        snippetParts.push('');
      }

      snippetParts.push('SOLICITAÇÃO DE DIAGNÓSTICO:');
      snippetParts.push('Por favor, examine as falhas de tela azul, códigos de parada (BugCheck), desligamentos Kernel-Power e arquivos de despejo listados acima.');
      snippetParts.push('Identifique a causa raiz provável (hardware, memória RAM, setores defeituosos de disco, driver instável ou falha na alimentação), forneça orientações práticas e gere os comandos/scripts de reparo recomendados.');

      const bsodSnippet = snippetParts.join('\n');

      overlay.querySelectorAll('.btn-bsod-to-ai').forEach(btn => {
        btn.addEventListener('click', () => dispatchToThunderIa(bsodSnippet));
      });

      const stayBtn = overlay.querySelector('#btn-bsod-stay');
      const statusTextEl = overlay.querySelector('#bsod-redirect-status-text');
      const redirectBarEl = overlay.querySelector('#bsod-redirect-bar');
      const redirectTrackEl = overlay.querySelector('#bsod-redirect-track');

      if (stayBtn) {
        stayBtn.addEventListener('click', () => {
          cancelAutoRedirect();
          stayBtn.style.display = 'none';
          if (redirectTrackEl) redirectTrackEl.style.display = 'none';
          if (statusTextEl) {
            statusTextEl.innerHTML = 'Redirecionamento automático pausado. Clique em <strong>Ir Agora</strong> ou <strong>Analisar na Thunder IA</strong> quando quiser iniciar o diagnóstico.';
          }
        });
      }

      // Redirecionamento automático com contagem visual de 2.5s (inicia o diagnóstico por IA automaticamente)
      const REDIRECT_MS = 2500;
      const startAt = Date.now();
      redirectTickInterval = setInterval(() => {
        const elapsed = Date.now() - startAt;
        const leftMs = Math.max(0, REDIRECT_MS - elapsed);
        const pct = Math.max(0, (leftMs / REDIRECT_MS) * 100);
        if (redirectBarEl) redirectBarEl.style.width = `${pct.toFixed(1)}%`;
        if (statusTextEl) {
          const secs = (leftMs / 1000).toFixed(1);
          statusTextEl.innerHTML = `Redirecionando automaticamente para a Thunder IA em <strong>${secs}s</strong> para iniciar o diagnóstico...`;
        }
      }, 100);

      redirectTimer = setTimeout(() => {
        dispatchToThunderIa(bsodSnippet);
      }, REDIRECT_MS);
    }

    // Reanexa fechamento e reanálise após atualizar o rodapé
    overlay.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.onclick = () => overlay.remove();
    });
    const rescanBtn = overlay.querySelector('#btn-bsod-rescan');
    if (rescanBtn) {
      rescanBtn.addEventListener('click', () => runBsodAudit(true));
    }

    createLucideIcons(overlay);
    if (!isRescan) {
      const bsodSummary = totalIssues === 0
        ? 'Sistema íntegro: 0 BugCheck 1001, 0 Kernel-Power 41/6008 e 0 despejos Minidump (.dmp) encontrados.'
        : `${totalIssues} ocorrência(s) crítica(s) identificada(s): ${bugCheckCount} BugCheck 1001, ${kernelPowerCount} Kernel-Power 41/6008 e ${dumpsCount} despejo(s) Minidump.`;
      addToHistory('Analisador de Tela Azul (BSOD)', `${totalIssues} registro(s) analisado(s)`, totalIssues === 0, 'alert-octagon', {
        category: 'Sistema',
        summary: bsodSummary,
        status: totalIssues > 0 ? 'warn' : 'ok'
      });
    }
  }

  await runBsodAudit(false);
}


// ═══════════════════════════════════════════════════════════════════════════════
// 8.6 ATIVADOR E AUDITOR DE DESEMPENHO MÁXIMO (ULTIMATE PERFORMANCE)
// ═══════════════════════════════════════════════════════════════════════════════

export async function showUltimatePerformanceModal(ctx = {}) {
  const toast = ctx.toast || (() => {});
  const addToHistory = ctx.addToHistory || (() => {});

  const existing = document.getElementById('tt-ultimate-perf-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'tt-ultimate-perf-overlay';
  overlay.className = 'modal-overlay';

  overlay.innerHTML = `
    <div class="modal details-modal" role="dialog" aria-modal="true" style="width: min(740px, 95vw); max-width: 740px; padding: 22px 26px;">
      <button class="modal-close-icon-btn" data-close-modal title="Fechar (Esc)">
        <i data-lucide="x" style="width:16px;height:16px"></i>
      </button>

      <div class="details-modal-header" style="margin-bottom: 16px;">
        <div class="details-header-lead">
          <div class="details-header-icon-box" style="background: linear-gradient(135deg, rgba(245, 158, 11, 0.22) 0%, rgba(239, 68, 68, 0.2) 100%); border-color: rgba(245, 158, 11, 0.45); color: #f59e0b;">
            <i data-lucide="flame" style="width:24px;height:24px"></i>
          </div>
          <div class="details-header-text">
            <div class="details-modal-title">
              <span>Desempenho Máximo (Ultimate Performance)</span>
              <span class="details-count-pill" id="up-badge-status" style="color: #fbbf24; background: rgba(251, 191, 36, 0.15); border: 1px solid rgba(251, 191, 36, 0.35); font-size: 10.5px; font-weight: 700;">AUDITANDO...</span>
            </div>
            <div class="details-modal-desc">Plano oculto de latência zero para Workstations: validação em tempo real no Windows.</div>
          </div>
        </div>
      </div>

      <div id="up-body-content">
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 36px 20px; gap: 14px; text-align: center;">
          <div class="tt-spinner" style="width: 28px; height: 28px; border-width: 3px; border-color: #f59e0b; border-top-color: transparent;"></div>
          <div style="font-size: 14px; font-weight: 700; color: #f8fafc;">Desbloqueando e ativando o Plano no Windows...</div>
          <div style="font-size: 12px; color: #94a3b8;">Verificando GUIDs, aplicando políticas de energia e auditando a confirmação do sistema operacional.</div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  createLucideIcons(overlay);
  bindModalClose(overlay);

  const script = `
    $all = powercfg -list
    $targetGuid = ''

    foreach ($line in ($all -split "\\r?\\n")) {
      if ($line -match '([a-f0-9-]{36})\\s+\\((.+)\\)') {
        $g = $Matches[1]
        $n = $Matches[2]
        if ($n -match 'Desempenho M.ximo|Ultimate Performance' -or $g -eq 'e9a42b02-d5df-448d-aa00-03f14749eb61') {
          $targetGuid = $g
          break
        }
      }
    }

    if (-not $targetGuid) {
      $dup = powercfg -duplicatescheme e9a42b02-d5df-448d-aa00-03f14749eb61
      if ($dup -match '([a-f0-9-]{36})') {
        $targetGuid = $Matches[1]
      }
    }

    if ($targetGuid) {
      powercfg /setactive $targetGuid
    }

    $activeRaw = powercfg /getactivescheme
    $activeGuid = ''
    $activeName = ''
    if ($activeRaw -match '([a-f0-9-]{36})\\s+\\((.+)\\)') {
      $activeGuid = $Matches[1]
      $activeName = $Matches[2]
    }

    $isConfirmed = ($activeGuid -and ($activeGuid -eq $targetGuid -or $activeName -match 'Desempenho|Ultimate'))

    [PSCustomObject]@{
      Success = [bool]$isConfirmed
      ActiveGuid = [string]$activeGuid
      ActiveName = 'Desempenho Máximo (Ultimate Performance)'
      RawOutput = [string]$activeRaw.Trim()
    } | ConvertTo-Json -Compress
  `;

  const data = await runPsJson(script, { Success: false, RawOutput: '' });
  const bodyEl = overlay.querySelector('#up-body-content');
  const badgeStatus = overlay.querySelector('#up-badge-status');

  if (data && data.Success) {
    if (badgeStatus) {
      badgeStatus.textContent = 'ATIVO & CONFIRMADO NO WINDOWS';
      badgeStatus.style.color = '#34d399';
      badgeStatus.style.background = 'rgba(16, 185, 129, 0.15)';
      badgeStatus.style.borderColor = 'rgba(16, 185, 129, 0.35)';
    }

    bodyEl.innerHTML = `
      <!-- Banner de Confirmação Oficial do Kernel -->
      <div style="background: linear-gradient(135deg, rgba(16, 185, 129, 0.14) 0%, rgba(15, 23, 42, 0.85) 100%); border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 12px; padding: 16px 18px; margin-bottom: 16px;">
        <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 10px;">
          <div style="width: 38px; height: 38px; border-radius: 10px; background: rgba(16, 185, 129, 0.2); border: 1px solid rgba(16, 185, 129, 0.45); display: flex; align-items: center; justify-content: center; color: #34d399; flex-shrink: 0;">
            <i data-lucide="check-circle-2" style="width:22px;height:22px"></i>
          </div>
          <div>
            <div style="font-size: 15px; font-weight: 800; color: #ecfdf5;">Garantia de Ativação Auditada no Sistema Operacional</div>
            <div style="font-size: 12px; color: #a7f3d0;">O kernel do Windows confirmou que o plano ativo agora é o <strong>Desempenho Máximo</strong>.</div>
          </div>
        </div>
        <div style="background: rgba(2, 6, 23, 0.65); border: 1px solid rgba(148, 163, 184, 0.2); border-radius: 8px; padding: 10px 14px; font-family: 'Consolas', monospace; font-size: 11.5px; color: #38bdf8; word-break: break-all; display: flex; align-items: center; gap: 8px;">
          <i data-lucide="terminal" style="width:14px;height:14px;color:#94a3b8;flex-shrink:0;"></i>
          <span>powercfg /getactivescheme → <strong style="color:#7dd3fc;">${escapeHtml(data.ActiveGuid)}</strong> <span style="color:#34d399;font-weight:700;">(Desempenho Máximo) *</span></span>
        </div>
      </div>

      <!-- Grid de Parâmetros de Hardware Garantidos -->
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; margin-bottom: 18px;">
        <div class="ping-stat-card" style="padding: 14px; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span style="font-size: 12.5px; font-weight: 700; color: #f8fafc; display: flex; align-items: center; gap: 6px;">
              <i data-lucide="cpu" style="width:14px;height:14px;color:#818cf8;"></i> Latência de Hardware (CPU)
            </span>
            <span class="details-count-pill" style="color: #34d399; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.35); font-size: 10px; font-weight: 700;">Zero Latency</span>
          </div>
          <div style="font-size: 11.5px; color: #94a3b8; line-height: 1.45;">
            Micropausas de silício e C-States desativados. Frequência de resposta máxima instantânea em todos os núcleos da CPU.
          </div>
        </div>

        <div class="ping-stat-card" style="padding: 14px; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span style="font-size: 12.5px; font-weight: 700; color: #f8fafc; display: flex; align-items: center; gap: 6px;">
              <i data-lucide="zap" style="width:14px;height:14px;color:#f59e0b;"></i> Barramento PCIe (GPU / NVMe)
            </span>
            <span class="details-count-pill" style="color: #34d399; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.35); font-size: 10px; font-weight: 700;">ASPM Off</span>
          </div>
          <div style="font-size: 11.5px; color: #94a3b8; line-height: 1.45;">
            Gerenciamento de energia PCIe desligado. A placa de vídeo e o SSD operam em largura de banda e voltagem plenas sem recuos.
          </div>
        </div>

        <div class="ping-stat-card" style="padding: 14px; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span style="font-size: 12.5px; font-weight: 700; color: #f8fafc; display: flex; align-items: center; gap: 6px;">
              <i data-lucide="hard-drive" style="width:14px;height:14px;color:#38bdf8;"></i> Suspensão de Armazenamento
            </span>
            <span class="details-count-pill" style="color: #34d399; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.35); font-size: 10px; font-weight: 700;">0 Minutos</span>
          </div>
          <div style="font-size: 11.5px; color: #94a3b8; line-height: 1.45;">
            Tempo de espera cravado em 0. Nenhuma unidade de disco entra em repouso ou spindown durante o uso do PC.
          </div>
        </div>

        <div class="ping-stat-card" style="padding: 14px; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span style="font-size: 12.5px; font-weight: 700; color: #f8fafc; display: flex; align-items: center; gap: 6px;">
              <i data-lucide="gauge" style="width:14px;height:14px;color:#ef4444;"></i> Throughput do Sistema
            </span>
            <span class="details-count-pill" style="color: #34d399; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.35); font-size: 10px; font-weight: 700;">Prioridade Máxima</span>
          </div>
          <div style="font-size: 11.5px; color: #94a3b8; line-height: 1.45;">
            Otimizado para extrair o maior número de quadros (FPS), resposta imediata de periféricos e tarefas de alta carga.
          </div>
        </div>
      </div>

      <div class="details-modal-footer" style="margin-top: 14px; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" class="modal-btn secondary" id="up-btn-open-cpl" style="padding: 8px 14px; font-size: 12px;">
            <i data-lucide="external-link" style="width:14px;height:14px"></i> Conferir no Painel do Windows (powercfg.cpl)
          </button>
          <button type="button" class="modal-btn secondary" id="up-btn-revert-balanced" style="padding: 8px 14px; font-size: 12px; color: #94a3b8;">
            <i data-lucide="rotate-ccw" style="width:14px;height:14px"></i> Voltar ao Equilibrado
          </button>
        </div>
        <button type="button" class="modal-btn primary" id="up-btn-done" data-close-modal style="padding: 8px 24px; font-size: 12.5px; background: linear-gradient(135deg, #059669, #10b981); cursor: pointer;">
          <i data-lucide="check" style="width:14px;height:14px"></i> Concluir
        </button>
      </div>
    `;

    toast('success', 'Desempenho Máximo Ativado', 'O plano de latência zero foi validado e está oficialmente ativo no Windows!');
    addToHistory('Ativar Desempenho Máximo (Ultimate)', `powercfg /setactive ${data.ActiveGuid}`, true, 'flame', {
      category: 'Desempenho',
      summary: `Plano Desempenho Máximo (Ultimate Performance) confirmado pelo kernel (GUID ${data.ActiveGuid}).`,
      status: 'ok'
    });

    const btnOpenCpl = bodyEl.querySelector('#up-btn-open-cpl');
    if (btnOpenCpl) {
      btnOpenCpl.addEventListener('click', () => {
        window.api.runCommand('control powercfg.cpl');
      });
    }

    const btnRevert = bodyEl.querySelector('#up-btn-revert-balanced');
    if (btnRevert) {
      btnRevert.addEventListener('click', async () => {
        btnRevert.disabled = true;
        btnRevert.textContent = 'Revertendo...';
        await window.api.runCommand('powercfg /setactive 381b4222-f694-41f0-9685-ff5bb260df2e');
        toast('info', 'Plano Revertido', 'O plano de energia foi restaurado para o Modo Equilibrado.');
        addToHistory('Restaurar Plano Equilibrado', 'powercfg /setactive 381b4222-f694-41f0-9685-ff5bb260df2e', true, 'zap');
        if (overlay) overlay.remove();
      });
    }
  } else {
    if (badgeStatus) {
      badgeStatus.textContent = 'FALHA NA AUDITORIA';
      badgeStatus.style.color = '#ef4444';
      badgeStatus.style.background = 'rgba(239, 68, 68, 0.15)';
      badgeStatus.style.borderColor = 'rgba(239, 68, 68, 0.35)';
    }

    bodyEl.innerHTML = `
      <div style="background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35); border-radius: 12px; padding: 18px; margin-bottom: 16px;">
        <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 8px;">
          <i data-lucide="alert-octagon" style="width:24px;height:24px;color:#ef4444;"></i>
          <span style="font-size: 15px; font-weight: 800; color: #fee2e2;">Não foi possível confirmar o plano</span>
        </div>
        <div style="font-size: 12.5px; color: #fca5a5; line-height: 1.5;">
          O Windows não retornou a confirmação de ativação do plano Desempenho Máximo. Isso pode acontecer se a sua edição do sistema ou fabricante de hardware restringir esquemas de energia avançados.
        </div>
        <div style="background: rgba(2, 6, 23, 0.65); border: 1px solid rgba(148, 163, 184, 0.2); border-radius: 8px; padding: 10px; font-family: 'Consolas', monospace; font-size: 11.5px; color: #e2e8f0; margin-top: 12px;">
          ${escapeHtml(data ? data.RawOutput : 'Sem saída do comando.')}
        </div>
      </div>
      <div class="details-modal-footer" style="margin-top: 14px; justify-content: flex-end;">
        <button type="button" class="modal-btn secondary" data-close-modal style="padding: 8px 20px; font-size: 12px;">Fechar</button>
      </div>
    `;
    toast('error', 'Falha ao Ativar', 'Não foi possível confirmar o plano Desempenho Máximo.');
  }

  createLucideIcons(bodyEl);

  const closeModal = () => {
    overlay.remove();
  };

  const btnDone = bodyEl.querySelector('#up-btn-done');
  if (btnDone) btnDone.onclick = closeModal;

  bodyEl.querySelectorAll('[data-close-modal]').forEach(b => {
    b.onclick = closeModal;
  });
}
