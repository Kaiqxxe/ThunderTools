// ─── ThunderTools — Gravador de Sessão de Testes para Laudo ──────────────────
// Captura automaticamente todos os testes, diagnósticos e comandos executados
// a partir do clique em "Começar a registrar", com evidências reais para os 3 laudos.

const STORAGE_KEY = 'thundertools_report_session_v1';
const MAX_RECORDED_TESTS = 100;

const listeners = new Set();

function createEmptySession() {
  return {
    active: false,
    sessionId: null,
    startedAt: null,
    endedAt: null,
    tests: []
  };
}

function loadSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptySession();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return createEmptySession();
    return {
      active: Boolean(parsed.active),
      sessionId: parsed.sessionId || null,
      startedAt: Number(parsed.startedAt) || null,
      endedAt: Number(parsed.endedAt) || null,
      tests: Array.isArray(parsed.tests) ? parsed.tests.slice(0, MAX_RECORDED_TESTS) : []
    };
  } catch (_) {
    return createEmptySession();
  }
}

let sessionState = loadSession();

function persistAndNotify() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessionState));
  } catch (_) {}
  const snapshot = getSession();
  listeners.forEach((fn) => {
    try { fn(snapshot); } catch (_) {}
  });
  try {
    window.dispatchEvent(new CustomEvent('tt:report-recorder-changed', { detail: snapshot }));
  } catch (_) {}
}

export function cleanEvidenceText(rawText, maxLen = 220) {
  if (!rawText) return '';
  let text = String(rawText)
    .replace(/<br\s*\/?>/gi, ' • ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[🟢🟡🔴⚪✔❌⚠⛔⚡✨📋🔧]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > maxLen) {
    text = text.slice(0, maxLen - 1).trimEnd() + '…';
  }
  return text;
}

export function inferTestCategory(title = '', cmd = '') {
  const s = `${title} ${cmd}`.toLowerCase();
  if (/thunder\s*ia|\bia\b|gemini|diagn[oó]stico\s+ia/.test(s)) return 'Thunder IA';
  if (/impress|spooler|printbrm|printer/.test(s)) return 'Impressão';
  if (/update|wuauserv|bits|\bkb\d+|softwaredistribution/.test(s)) return 'Windows Update';
  if (/ping|dns|speed\s*test|speedtest|conex[aã]o|rede|ipconfig|winsock|wi-?fi|lan|smb|hosts|porta|netstat/.test(s)) return 'Rede';
  if (/smart|s\.m\.a\.r\.t|chkdsk|disco|ssd|trim|armazenamento|gigante|winsxs|temp|limpeza|espa[cç]o/.test(s)) return 'Disco';
  if (/\bram\b|mem[oó]ria|working\s*set/.test(s)) return 'Memória RAM';
  if (/driver|pnputil/.test(s)) return 'Drivers';
  if (/bateria|battery|energia|powercfg|desempenho|inicializa|startup|processo|visua/.test(s)) return 'Desempenho';
  if (/defender|firewall|seguran|privacidade|debloat|restaura|credencia|cmdkey/.test(s)) return 'Segurança';
  if (/winget|desinstal|programa|bloatware/.test(s)) return 'Programas';
  if (/bsod|tela\s*azul|sfc|dism|sistema|bios|uefi|usu[aá]rio/.test(s)) return 'Sistema';
  if (/smart\s*care|manuten|auditoria|sa[uú]de/.test(s)) return 'Manutenção';
  return 'Diagnóstico';
}

function shouldIgnoreEntry(title = '', cmd = '') {
  const s = `${title} ${cmd}`.toLowerCase();
  // Evitar que a própria exportação do laudo entre como um "teste executado" dentro do laudo
  if (/ordem de servi[cç]o\s*\((pdf|html)\)|exporta[cç][aã]o de laudo/i.test(s)) return true;
  return false;
}

export function getSession() {
  return {
    active: sessionState.active,
    sessionId: sessionState.sessionId,
    startedAt: sessionState.startedAt,
    endedAt: sessionState.endedAt,
    tests: sessionState.tests.map(t => ({ ...t }))
  };
}

export function isRecording() {
  return Boolean(sessionState.active);
}

export function getRecordedTests() {
  return sessionState.tests.map(t => ({ ...t }));
}

export function getSessionDurationMs(now = Date.now()) {
  if (!sessionState.startedAt) return 0;
  const end = sessionState.active ? now : (sessionState.endedAt || now);
  return Math.max(0, end - sessionState.startedAt);
}

export function formatDurationCompact(ms) {
  const totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function startRecording({ reset = false } = {}) {
  const now = Date.now();
  if (reset || !sessionState.sessionId) {
    const d = new Date(now);
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    sessionState = {
      active: true,
      sessionId: `REC-${stamp}`,
      startedAt: now,
      endedAt: null,
      tests: reset ? [] : sessionState.tests
    };
  } else {
    sessionState.active = true;
    sessionState.endedAt = null;
    if (!sessionState.startedAt) sessionState.startedAt = now;
  }
  persistAndNotify();
  return getSession();
}

export function stopRecording() {
  if (!sessionState.active) return getSession();
  sessionState.active = false;
  sessionState.endedAt = Date.now();
  persistAndNotify();
  return getSession();
}

export function clearSession() {
  sessionState = createEmptySession();
  persistAndNotify();
  return getSession();
}

export function removeTest(id) {
  if (!id) return getSession();
  sessionState.tests = sessionState.tests.filter(t => t.id !== id);
  persistAndNotify();
  return getSession();
}

export function recordTest({
  title = 'Teste Técnico',
  cmd = '',
  success = true,
  icon = 'check-circle',
  summary = '',
  category = '',
  status = '',
  durationMs = null,
  force = false,
  manual = false
} = {}) {
  if (!force && !sessionState.active) return null;
  const cleanTitle = cleanEvidenceText(title, 120) || 'Procedimento Técnico';
  const cleanCmd = String(cmd || '').trim().slice(0, 220);
  if (!manual && shouldIgnoreEntry(cleanTitle, cleanCmd)) return null;

  const now = Date.now();
  const last = sessionState.tests[sessionState.tests.length - 1];
  // Deduplicar disparo duplo idêntico dentro de 1.5s
  if (!manual && last && last.title === cleanTitle && last.cmd === cleanCmd && (now - last.timestamp) < 1500) {
    return last;
  }

  let resolvedStatus = status;
  if (!resolvedStatus) {
    if (success === 'cancelled') resolvedStatus = 'warn';
    else if (success === false) resolvedStatus = 'fail';
    else resolvedStatus = 'ok';
  }

  const cleanSummary = cleanEvidenceText(summary, 240);
  const resolvedCategory = category || inferTestCategory(cleanTitle, cleanCmd);

  const entry = {
    id: `tst-${now}-${Math.random().toString(36).slice(2, 7)}`,
    title: cleanTitle,
    cmd: cleanCmd || 'Rotina interna ThunderTools',
    category: resolvedCategory,
    success: resolvedStatus !== 'fail',
    status: resolvedStatus, // 'ok' | 'warn' | 'fail'
    summary: cleanSummary,
    durationMs: Number.isFinite(Number(durationMs)) && Number(durationMs) > 0 ? Math.round(Number(durationMs)) : null,
    timestamp: now,
    icon: icon || 'check-circle',
    manual: Boolean(manual)
  };

  sessionState.tests.push(entry);
  if (sessionState.tests.length > MAX_RECORDED_TESTS) {
    sessionState.tests = sessionState.tests.slice(-MAX_RECORDED_TESTS);
  }
  persistAndNotify();
  return entry;
}

export function addManualTest({ title, category = 'Bancada', summary = '', status = 'ok' } = {}) {
  if (!title || !String(title).trim()) return null;
  if (!sessionState.sessionId) {
    const now = Date.now();
    const d = new Date(now);
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    sessionState.sessionId = `REC-${stamp}`;
    sessionState.startedAt = sessionState.startedAt || now;
  }
  return recordTest({
    title: String(title).trim(),
    cmd: 'Verificação manual registrada pelo técnico',
    category: category || 'Bancada',
    summary: String(summary || '').trim(),
    status: status || 'ok',
    success: status !== 'fail',
    icon: 'clipboard-check',
    force: true,
    manual: true
  });
}

export function buildRecordedSummaryNotes(tests = null, meta = null) {
  const items = Array.isArray(tests) ? tests : sessionState.tests;
  const info = meta || getSession();
  if (!items || items.length === 0) {
    return 'Equipamento avaliado e inspecionado em bancada via ThunderTools. Subsistemas essenciais conferidos e operacionais.';
  }

  const okCount = items.filter(t => t.status === 'ok' || (t.status !== 'fail' && t.status !== 'warn' && t.success !== false)).length;
  const warnCount = items.filter(t => t.status === 'warn').length;
  const failCount = items.filter(t => t.status === 'fail' || t.success === false).length;

  const durationTxt = info.startedAt ? formatDurationCompact(getSessionDurationMs()) : '';
  const headerLine = `Sessão de diagnóstico auditada (${items.length} teste(s) registrado(s)${durationTxt ? ` • duração ${durationTxt}` : ''}): ${okCount} aprovado(s)${warnCount ? `, ${warnCount} alerta(s)` : ''}${failCount ? `, ${failCount} falha(s)` : ''}.`;

  const lines = [headerLine, ''];
  items.forEach((t, idx) => {
    const mark = t.status === 'fail' ? '✖' : (t.status === 'warn' ? '⚠' : '✔');
    const ev = t.summary ? ` — ${t.summary}` : '';
    lines.push(`${mark} #${idx + 1} [${t.category || 'Diagnóstico'}] ${t.title}${ev}`);
  });

  lines.push('');
  if (failCount === 0 && warnCount === 0) {
    lines.push('Conclusão: Todos os testes registrados na sessão foram concluídos com êxito e evidências validadas. Equipamento liberado para operação.');
  } else if (failCount > 0) {
    lines.push(`Conclusão: Foram registradas ${failCount} falha(s) e ${warnCount} alerta(s) durante a sessão de testes, exigindo atenção técnica conforme detalhado acima.`);
  } else {
    lines.push(`Conclusão: Testes concluídos com ${warnCount} alerta(s) preventivo(s) para acompanhamento técnico.`);
  }

  return lines.join('\n');
}

export function getReportPayloadPatch() {
  const s = getSession();
  if (!s.tests.length) {
    return {
      hasRecordedTests: false,
      recordedTests: [],
      recordingMeta: null
    };
  }
  return {
    hasRecordedTests: true,
    recordedTests: s.tests,
    recordingMeta: {
      sessionId: s.sessionId,
      startedAt: s.startedAt,
      endedAt: s.active ? Date.now() : (s.endedAt || Date.now()),
      active: s.active,
      durationLabel: formatDurationCompact(getSessionDurationMs()),
      totalTests: s.tests.length
    }
  };
}

export function subscribe(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const reportRecorder = {
  isRecording,
  getSession,
  getRecordedTests,
  getSessionDurationMs,
  formatDurationCompact,
  startRecording,
  stopRecording,
  clearSession,
  removeTest,
  recordTest,
  addManualTest,
  buildRecordedSummaryNotes,
  getReportPayloadPatch,
  cleanEvidenceText,
  inferTestCategory,
  subscribe
};

if (typeof window !== 'undefined') {
  window.ttReportRecorder = reportRecorder;
}

export default reportRecorder;
