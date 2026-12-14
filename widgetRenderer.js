// @ts-check
/**
 * ThunderTools — Controlador do Widget Único de Desktop Multi-Aba ([Impressão] / [Sistema])
 * Arquitetura acessível (WAI-ARIA Tabs), semântica fiel de hardware/telemetria e zero dependências externas.
 */

(function initThunderWidget() {
  /** @type {import('./src/types/printerMaintenance').WidgetBridgeApi | undefined} */
  // @ts-ignore
  const api = window.widgetApi;
  if (!api) return;

  const BOLT_SVG = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>';

  const shellEl = document.getElementById('widget-shell');
  const engineLedEl = document.getElementById('engine-led');
  const engineLabelEl = document.getElementById('engine-label');
  const btnSettingsEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-btn-settings'));
  const btnHideEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-btn-hide'));

  const tabBtns = /** @type {HTMLButtonElement[]} */ (Array.from(document.querySelectorAll('.w-tab-btn')));
  const panePrint = document.getElementById('pane-print');
  const paneAgent = document.getElementById('pane-agent');
  const paneSystem = document.getElementById('pane-system');

  // Elementos Aba Impressão
  const printerTriggerEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-printer-trigger'));
  const printerNameEl = document.getElementById('w-printer-name');
  const autoBadgeEl = document.getElementById('w-auto-badge');
  const hwPillEl = document.getElementById('w-hw-pill');
  const hwTextEl = document.getElementById('w-hw-text');
  const btnHwRefreshEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-btn-hw-refresh'));
  const cycleHeadlineEl = document.getElementById('w-cycle-headline');
  const cycleSubtextEl = document.getElementById('w-cycle-subtext');
  const cycleFillEl = document.getElementById('w-cycle-fill');
  const cyclePctEl = document.getElementById('w-cycle-pct');
  const btnLinkEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-btn-link'));
  const btnResumeEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-btn-resume'));
  const btnPrintEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-btn-print'));
  const btnPrintIconEl = document.getElementById('w-btn-print-icon');
  const btnPrintLabelEl = document.getElementById('w-btn-print-label');
  const agentTabDotEl = document.getElementById('w-agent-tab-dot');
  const agentConfigLinkEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-agent-config-link'));
  const agentAlertIconEl = document.getElementById('w-agent-alert-icon');
  const agentConfigTextEl = document.getElementById('w-agent-config-text');
  const agentSwitchBtnEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-agent-switch-btn'));
  const agentStatusPillEl = document.getElementById('w-agent-status-pill');
  const agentStatusTextEl = document.getElementById('w-agent-status-text');
  const agentHeadlineEl = document.getElementById('w-agent-headline');
  const agentMessageEl = document.getElementById('w-agent-message');
  const agentCheckBtnEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-agent-check'));
  const agentIaBtnEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-agent-ia-btn'));
  const agentViewToggleEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-agent-view-toggle'));
  const agentActionBtnEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-agent-action'));
  const agentActionIdleEl = document.getElementById('w-agent-action-idle');
  const iaScanCardEl = document.getElementById('w-ia-scan-card');
  const iaScanStatusEl = document.getElementById('w-ia-scan-status');

  // Gavetas inline (Trocar impressora + Diagnóstico ThunderIA)
  const printerDrawerEl = document.getElementById('w-printer-drawer');
  const printerDrawerListEl = document.getElementById('w-printer-drawer-list');
  const drawerRefreshPrintersEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-drawer-refresh-printers'));
  const drawerClosePrintersEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-drawer-close-printers'));

  const iaDrawerEl = document.getElementById('w-ia-drawer');
  const iaDrawerTitleEl = document.getElementById('w-ia-drawer-title');
  const iaDrawerBodyEl = document.getElementById('w-ia-drawer-body');
  const iaDrawerCloseEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-ia-drawer-close'));
  const iaDrawerOkEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-ia-drawer-ok'));
  const iaDrawerFixEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-ia-drawer-fix'));

  // Elementos Aba Sistema
  const cpuValEl = document.getElementById('w-cpu-val');
  const cpuBarEl = document.getElementById('w-cpu-bar');
  const ramValEl = document.getElementById('w-ram-val');
  const ramBarEl = document.getElementById('w-ram-bar');
  const diskCardEl = document.getElementById('w-card-disk');
  const diskValEl = document.getElementById('w-disk-val');
  const diskBarEl = document.getElementById('w-disk-bar');
  const uptimeEl = document.getElementById('w-uptime');
  const spoolerPillEl = /** @type {HTMLButtonElement | null} */ (document.getElementById('w-spooler-pill'));
  const spoolerTextEl = document.getElementById('w-spooler-text');

  function syncWidgetTheme(explicitTheme) {
    let theme = explicitTheme;
    if (!theme) {
      try {
        theme = localStorage.getItem('thundertools_theme') || 'dark';
      } catch (_) {
        theme = 'dark';
      }
    }
    const safeTheme = theme === 'light' ? 'light' : 'dark';
    document.body.setAttribute('data-theme', safeTheme);
  }
  syncWidgetTheme();
  window.addEventListener('storage', (ev) => {
    if (ev.key === 'thundertools_theme') syncWidgetTheme(ev.newValue || 'dark');
  });

  let localSending = false;
  let hwRefreshBusy = false;
  let resumeBusy = false;
  let spoolerPillBusy = false;
  /** @type {'overdue' | 'healthy'} */
  let currentPrintBtnMode = 'healthy';
  /** @type {{ text: string; cls: string; expiresAt: number } | null} */
  let transientBanner = null;
  let agentState = { status: 'normal' };
  /** @type {import('./src/types/printerMaintenance').PrinterMaintenanceBroadcastPayload | null} */
  let lastPayload = null;
  let currentBaseShellStatus = 'idle';
  let currentAgentShellStatus = 'normal';
  let errorAlertsEnabled = true;
  let wasAgentAlert = false;
  let showDetailedAgentText = false;
  let agentCheckBusy = false;
  let agentIaBusy = false;
  let agentActionBusy = false;
  /** @type {any} */
  let iaPlan = null;
  /** @type {any} */
  let iaOutcome = null;
  /** @type {{ text: string; tone: 'ok' | 'warn' | 'err'; expiresAt: number } | null} */
  let iaFixFeedback = null;

  function setIaScanAnimation(active, statusText = 'Consultando Spooler, fila e portas…') {
    if (!iaScanCardEl) return;
    iaScanCardEl.hidden = !active;
    if (iaScanStatusEl && statusText) {
      iaScanStatusEl.textContent = statusText;
    }
  }

  function syncShellStatus() {
    if (!shellEl) return;
    shellEl.setAttribute('data-print-status', currentBaseShellStatus);
    shellEl.setAttribute('data-agent-status', currentAgentShellStatus);
    if (errorAlertsEnabled && currentAgentShellStatus === 'error') {
      shellEl.setAttribute('data-status', 'offline');
    } else if (errorAlertsEnabled && currentAgentShellStatus === 'warn') {
      shellEl.setAttribute('data-status', 'overdue');
    } else if (!errorAlertsEnabled && currentBaseShellStatus === 'offline') {
      shellEl.setAttribute('data-status', 'idle');
    } else {
      shellEl.setAttribute('data-status', currentBaseShellStatus);
    }
  }

  function closeDrawers() {
    if (printerDrawerEl) printerDrawerEl.hidden = true;
    if (iaDrawerEl) iaDrawerEl.hidden = true;
    if (shellEl) shellEl.classList.remove('has-drawer');
  }

  function escapeW(str) {
    return String(str || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  }

  function friendlyWidgetError(err, fallback) {
    if (typeof globalThis.ttFormatFriendlyError === 'function') {
      return globalThis.ttFormatFriendlyError(err, fallback);
    }
    const raw = String(err && err.message ? err.message : err || '').trim();
    return raw.replace(/^Error invoking remote method '[^']+':\s*/i, '').replace(/^Error:\s*/i, '') || fallback || 'Falha ao consultar impressão.';
  }

  async function loadAndRenderPrinterDrawer() {
    if (!printerDrawerListEl) return;
    if (drawerRefreshPrintersEl) drawerRefreshPrintersEl.disabled = true;
    printerDrawerListEl.innerHTML = '<div class="w-drawer-empty">Verificando disponibilidade real…</div>';
    try {
      const res = typeof api.listPrinters === 'function' ? await api.listPrinters() : { success: false, printers: [] };
      const printers = Array.isArray(res && res.printers) ? res.printers : [];
      const activePrinter = (lastPayload && lastPayload.settings && lastPayload.settings.selectedPrinter) || '';
      if (!printers.length) {
        printerDrawerListEl.innerHTML = '<div class="w-drawer-empty">Nenhuma impressora localizada no Windows.</div>';
        return;
      }
      printerDrawerListEl.innerHTML = printers.map((p) => {
        const isCurrent = activePrinter && p.name === activePrinter;
        const stCls = p.online ? '' : ' offline';
        const offlineRaw = String(p.statusLabel || 'Offline').replace(' • Pronta', '');
        const stTxt = p.online ? 'Online' : offlineRaw;
        const badgeTxt = isCurrent
          ? (p.online ? '✓ Ativa' : `✓ Ativa • ${offlineRaw}`)
          : stTxt;
        const tip = p.reason ? `${p.name} — ${p.reason}` : `${p.name} (${stTxt})`;
        return `
          <button type="button" class="w-printer-item${isCurrent ? ' active' : ''}" data-select-printer="${escapeW(p.name)}" title="${escapeW(tip)}">
            <span class="w-printer-item-name">${escapeW(p.name)}</span>
            <span class="w-printer-item-state${stCls}">${escapeW(badgeTxt)}</span>
          </button>
        `;
      }).join('');
    } catch (_) {
      printerDrawerListEl.innerHTML = '<div class="w-drawer-empty">Falha ao consultar impressoras.</div>';
    } finally {
      if (drawerRefreshPrintersEl) drawerRefreshPrintersEl.disabled = false;
    }
  }

  function openPrinterDrawer() {
    if (!printerDrawerEl) return;
    if (iaDrawerEl) iaDrawerEl.hidden = true;
    printerDrawerEl.hidden = false;
    if (shellEl) shellEl.classList.add('has-drawer');
    loadAndRenderPrinterDrawer().catch(() => {});
  }

  function buildFallbackDetailsFromState(state) {
    const diag = (state && state.diagnostic) || {};
    const conn = diag.connectionHealth || null;
    const jobs = Array.isArray(diag.jobs) ? diag.jobs : [];
    const reason = (state && state.reason) || null;
    const hwErr = lastPayload && lastPayload.printerHealth && lastPayload.printerHealth.found !== false && lastPayload.printerHealth.online === false
      ? lastPayload.printerHealth
      : null;
    let rootCause = (reason && reason.short) || 'Diagnóstico de Impressão';
    let causeDetails = (reason && reason.text) || state.detailed || state.simple || 'Diagnóstico técnico da fila e do hardware.';
    let needsTech = Boolean(state && state.status === 'alert' && !state.action);
    const steps = [];

    if (diag.spoolerRunning === false || (lastPayload && lastPayload.metrics && lastPayload.metrics.spoolerHealthy === false)) {
      rootCause = 'Serviço Spooler parado';
      causeDetails = 'O serviço spoolsv.exe do Windows foi interrompido por falha de driver, atualização ou travamento de fila anterior, impedindo o envio de qualquer impressão.';
      needsTech = false;
    } else if (diag.winprintHealthy === false) {
      rootCause = 'Erro Spooler 0x8007070D';
      causeDetails = 'A chave Windows x64\\Print Processors\\winprint está ausente ou corrompida no Registro do Windows (Erro 0x8007070D).';
      needsTech = false;
    } else if (conn && conn.success && !conn.reachable) {
      needsTech = true;
      causeDetails = conn.summary || causeDetails;
    } else if (hwErr && (!state || state.status !== 'alert')) {
      rootCause = hwErr.statusLabel || 'Impressora indisponível';
      causeDetails = hwErr.reason || 'A impressora selecionada não respondeu às verificações físicas e de rede.';
      needsTech = !/Pausad/i.test(rootCause);
    }
    if (hwErr && (!state || state.status !== 'alert')) {
      steps.push(hwErr.reason || `${hwErr.statusLabel || 'Offline'} detectado na verificação de hardware.`);
    } else if (state && state.detailed) {
      steps.push(state.detailed);
    } else if (jobs.length > 0) {
      steps.push(`${jobs.length} documento(s) listado(s) no spooler do Windows.`);
    } else {
      steps.push(causeDetails);
    }
    return {
      rootCause,
      causeDetails,
      needsTechnicalIntervention: needsTech,
      resolvedAuto: false,
      steps,
      recentEvents: [],
      canAutoFix: Boolean(state && state.action),
      fixAction: state && state.action ? state.action : null,
      fixLabel: 'Corrigir Agora via IA'
    };
  }

  function openIaDetailsDrawer(planOrOutcome) {
    if (!iaDrawerEl || !iaDrawerBodyEl || !iaDrawerTitleEl) return;
    const p = planOrOutcome || iaOutcome || iaPlan || buildFallbackDetailsFromState(agentState);
    if (!p) return;
    if (printerDrawerEl) printerDrawerEl.hidden = true;
    if (shellEl) shellEl.classList.add('has-drawer');
    iaDrawerTitleEl.textContent = p.rootCause ? `Saber mais · ${p.rootCause}` : 'Detalhes ThunderIA';

    const causeText = p.causeDetails || p.summary || (agentState && agentState.reason && agentState.reason.text) || '';
    const htmlCause = causeText
      ? `<div class="w-ia-cause-box"><span class="w-ia-cause-title">O que ocasiona este erro</span>${escapeW(causeText)}</div>`
      : '';
    const verdictIsTech = Boolean(p.needsTechnicalIntervention);
    const htmlVerdict = (p.resolvedAuto || p.needsTechnicalIntervention !== undefined)
      ? `<div class="w-ia-verdict-pill ${verdictIsTech ? 'tech' : 'ok'}">${verdictIsTech ? '⚠ Requer intervenção técnica / verificação física' : '✓ Sem necessidade de intervenção técnica'}</div>`
      : '';

    const steps = Array.isArray(p.steps) && p.steps.length ? p.steps : [];
    const evs = Array.isArray(p.recentEvents) ? p.recentEvents.slice(0, 2) : [];
    const htmlSteps = steps.map((s) => `<div class="w-ia-step">• ${escapeW(s)}</div>`).join('');
    const htmlEvents = evs.map((ev) => `<div class="w-ia-step">Event ID ${escapeW(ev.id)}: ${escapeW(String(ev.msg || '').slice(0, 90))}</div>`).join('');
    iaDrawerBodyEl.innerHTML = htmlCause + htmlVerdict + htmlSteps + htmlEvents;

    if (iaDrawerFixEl) {
      const showDrawerFix = Boolean(!p.resolvedAuto && p.canAutoFix && p.fixAction);
      iaDrawerFixEl.hidden = !showDrawerFix;
      iaDrawerFixEl.disabled = agentActionBusy;
      if (p.fixLabel) iaDrawerFixEl.textContent = p.fixLabel;
    }
    iaDrawerEl.hidden = false;
  }

  function syncPrintPaneSubtext(payload) {
    if (!cycleSubtextEl) return;
    const settings = (payload && payload.settings) || {};
    const cycle = (payload && payload.cycle) || null;
    const printerHealth = (payload && payload.printerHealth) || null;
    const lastAlert = (payload && payload.lastAlert) || null;
    const selectedPrinter = settings.selectedPrinter || '';
    const stats = selectedPrinter && settings.printerStats ? settings.printerStats[selectedPrinter] : null;
    const printCount = stats ? Number(stats.printCount || 0) : 0;
    const hwOffline = Boolean(printerHealth && !printerHealth.online);
    const warningsHidden = Boolean(settings.hideWarnings);
    const now = Date.now();
    const diag = (agentState && agentState.diagnostic) || {};
    const jobsList = Array.isArray(diag.jobs) ? diag.jobs : [];
    const activeJobs = jobsList.filter((j) => !j.isRetainedCompleted);

    if (transientBanner && transientBanner.expiresAt > now && (!warningsHidden || transientBanner.cls === 'alert-ok')) {
      cycleSubtextEl.className = `cycle-subtext ${transientBanner.cls}`;
      cycleSubtextEl.textContent = transientBanner.text;
      cycleSubtextEl.title = transientBanner.text;
    } else if (!warningsHidden && lastAlert && (now - lastAlert.timestamp) < 20000 && (lastAlert.type === 'warning' || lastAlert.type === 'error')) {
      cycleSubtextEl.className = `cycle-subtext ${lastAlert.type === 'warning' ? 'alert-warn' : 'alert-err'}`;
      cycleSubtextEl.textContent = lastAlert.message;
      cycleSubtextEl.title = lastAlert.message;
    } else if (lastAlert && (now - lastAlert.timestamp) < 25000 && lastAlert.type === 'info' && /Economia/i.test(lastAlert.message || '')) {
      cycleSubtextEl.className = 'cycle-subtext alert-ok';
      cycleSubtextEl.textContent = lastAlert.message;
      cycleSubtextEl.title = lastAlert.message;
    } else if (!warningsHidden && agentState && agentState.status === 'alert' && agentState.simple) {
      cycleSubtextEl.className = `cycle-subtext ${agentState.severity === 'error' ? 'alert-err' : 'alert-warn'}`;
      cycleSubtextEl.textContent = agentState.simple;
      cycleSubtextEl.title = agentState.detailed || agentState.simple;
    } else if (activeJobs.length > 0) {
      const firstJob = activeJobs[0];
      const qPrn = diag.otherQueuePrinter || (firstJob.printerName && firstJob.printerName !== selectedPrinter ? firstJob.printerName : '');
      const qTag = qPrn ? ` (${qPrn})` : '';
      const jobBits = Number(firstJob.jobStatus || firstJob.statusMask) || 0;
      const stTxt = (jobBits & 16) ? 'Imprimindo' : (firstJob.jobStatusText || 'Na fila');
      const liveTxt = `Fila${qTag}: "${firstJob.document}" • ${stTxt}`;
      cycleSubtextEl.className = 'cycle-subtext alert-printing';
      cycleSubtextEl.textContent = liveTxt;
      cycleSubtextEl.title = liveTxt;
    } else if (!selectedPrinter || !cycle) {
      return;
    } else if (!warningsHidden && hwOffline && printerHealth && printerHealth.reason) {
      cycleSubtextEl.className = 'cycle-subtext alert-warn';
      cycleSubtextEl.textContent = printerHealth.reason;
      cycleSubtextEl.title = printerHealth.reason;
    } else {
      cycleSubtextEl.className = 'cycle-subtext';
      const countTxt = printCount > 0 ? ` • ${printCount} purga(s)` : '';
      const lastText = cycle.neverPurged
        ? `Ciclo de ${cycle.cycleIntervalDays} dias • Pronto para iniciar`
        : `Última: ${formatShortDate(cycle.lastPurgeTimestamp)}${countTxt}`;
      cycleSubtextEl.textContent = lastText;
      cycleSubtextEl.title = cycle.nextPurgeTimestamp
        ? `${lastText} • Próxima: ${formatShortDate(cycle.nextPurgeTimestamp)}`
        : lastText;
    }
  }

  function renderAgentState(state) {
    if (!state) return;
    const diag = state.diagnostic || {};
    const jobsList = Array.isArray(diag.jobs) ? diag.jobs : [];
    const activeJobs = jobsList.filter((j) => !j.isRetainedCompleted);
    const activeJobsCount = Number.isFinite(Number(diag.activeJobsCount))
      ? Number(diag.activeJobsCount)
      : activeJobs.length;
    const hasPrintingJob = activeJobs.some((j) => ((Number(j.jobStatus || j.statusMask) || 0) & 16) !== 0);
    const hasPrinter = Boolean(diag.printerName);
    const spoolerStopped = diag.spoolerRunning === false;
    const winprintMissing = diag.winprintHealthy === false;
    const now = Date.now();
    const activeFixNotice = iaFixFeedback && iaFixFeedback.expiresAt > now ? iaFixFeedback : null;

    const spoolerStoppedByMaint = Boolean(
      lastPayload && lastPayload.settings && lastPayload.settings.verificationEnabled !== false &&
      lastPayload.metrics && lastPayload.metrics.spoolerHealthy === false
    );
    const printHwError = (lastPayload && lastPayload.settings && lastPayload.settings.verificationEnabled !== false)
      ? (spoolerStoppedByMaint
          ? { statusLabel: 'Spooler Parado', reason: 'O serviço Spooler de Impressão do Windows está parado.' }
          : (lastPayload.printerHealth && lastPayload.printerHealth.found !== false && lastPayload.printerHealth.online === false
              ? lastPayload.printerHealth
              : null))
      : null;
    const recentPurgeError = Boolean(
      lastPayload && lastPayload.lastAlert && lastPayload.lastAlert.type === 'error' && (now - lastPayload.lastAlert.timestamp) < 120000
    );
    const hasPrintHardwareError = Boolean(printHwError || recentPurgeError);

    let activeIaOutcome = iaOutcome && (!iaOutcome.expiresAt || iaOutcome.expiresAt > now) ? iaOutcome : null;
    const isAlert = state.status === 'alert';
    const isWarn = isAlert && state.severity === 'warning';
    const iaOutcomeProblem = Boolean(activeIaOutcome && activeIaOutcome.needsTechnicalIntervention && !activeIaOutcome.resolvedAuto);
    const hasSpoolerError = Boolean(
      isAlert ||
      spoolerStopped ||
      winprintMissing ||
      (diag.intervention && diag.intervention !== 'waiting' && diag.intervention !== 'printing') ||
      (Array.isArray(diag.erroredJobs) && diag.erroredJobs.length > 0) ||
      (Array.isArray(diag.stuckJobs) && diag.stuckJobs.length > 0) ||
      (Array.isArray(diag.stalledJobs) && diag.stalledJobs.length > 0) ||
      iaOutcomeProblem
    );
    const hasAnyError = Boolean(hasSpoolerError || hasPrintHardwareError);

    // Se o erro físico/Spooler foi resolvido externamente ou surgiu novo erro após correção IA, sincroniza outcome
    if (iaOutcome && ((iaOutcome.resolvedAuto && hasAnyError) || (!iaOutcome.resolvedAuto && !hasAnyError && iaOutcome.needsTechnicalIntervention))) {
      iaOutcome = null;
      activeIaOutcome = null;
    }

    const iaHasProblem = Boolean((iaPlan && !iaPlan.healthy) || (activeIaOutcome && activeIaOutcome.needsTechnicalIntervention && !activeIaOutcome.resolvedAuto));
    const iaIsError = Boolean((iaPlan && !iaPlan.healthy && iaPlan.severity === 'error'));

    currentAgentShellStatus = (isAlert && !isWarn) || iaIsError || spoolerStoppedByMaint
      ? 'error'
      : (isWarn || iaHasProblem || hasPrintHardwareError ? 'warn' : 'normal');

    const showSaberMais = Boolean(hasAnyError || activeIaOutcome || (iaPlan && iaPlan.steps && iaPlan.steps.length > 0));
    const showDetailsBtn = Boolean(showSaberMais || activeJobsCount > 0);
    const showThunderIaBtn = Boolean(agentIaBusy || hasAnyError);

    if (isAlert && !wasAgentAlert) {
      showDetailedAgentText = false;
    }

    if (paneAgent) {
      paneAgent.classList.toggle('is-error-screen', currentAgentShellStatus === 'error');
      paneAgent.classList.toggle('is-warn-screen', currentAgentShellStatus === 'warn');
    }

    if (agentAlertIconEl) {
      agentAlertIconEl.toggleAttribute('hidden', currentAgentShellStatus === 'normal');
    }
    if (agentConfigTextEl) {
      agentConfigTextEl.textContent = currentAgentShellStatus === 'error'
        ? 'Falha · Impressão'
        : (currentAgentShellStatus === 'warn'
            ? 'Atenção · Impressão'
            : (activeIaOutcome && activeIaOutcome.resolvedAuto
                ? 'ThunderIA · Concluído'
                : (diag.otherQueuePrinter ? `Fila: ${diag.otherQueuePrinter}` : 'Agente de Spooler')));
    }

    if (agentTabDotEl) {
      if (errorAlertsEnabled && currentAgentShellStatus !== 'normal') {
        agentTabDotEl.hidden = false;
        agentTabDotEl.className = 'tab-alert-dot ' + (currentAgentShellStatus === 'error' ? 'err' : 'warn');
      } else if (activeJobsCount > 0) {
        agentTabDotEl.hidden = false;
        agentTabDotEl.className = 'tab-alert-dot printing';
      } else {
        agentTabDotEl.hidden = true;
        agentTabDotEl.className = 'tab-alert-dot';
      }
    }

    if (agentStatusPillEl) {
      const conn = diag.connectionHealth || null;
      const tone = currentAgentShellStatus === 'error' ? 'offline'
        : (currentAgentShellStatus === 'warn'
            ? 'warn'
            : (activeIaOutcome && activeIaOutcome.resolvedAuto
                ? 'online'
                : (activeJobsCount > 0 ? 'printing' : (hasPrinter ? 'online' : 'neutral'))));
      agentStatusPillEl.className = 'hw-pill ' + tone;
      const countForSuffix = activeJobsCount > 0 ? activeJobsCount : jobsList.length;
      const jobsSuffix = countForSuffix > 0 ? ` · ${countForSuffix} fila` : '';
      const pillLabel = activeIaOutcome && activeIaOutcome.resolvedAuto
        ? 'IA · Resolvido'
        : (spoolerStopped || spoolerStoppedByMaint ? 'Spooler parado'
          : winprintMissing ? 'Erro Spooler'
            : (conn && conn.ipChanged) ? 'Troca IP DHCP'
              : (conn && conn.possibleDhcpChange && isAlert) ? 'IP sem resp.'
                : isAlert ? (isWarn ? `Ação física${jobsSuffix}` : `Falha${jobsSuffix}`)
                  : (iaHasProblem ? 'Interv. Técnica'
                      : (!isAlert && hasPrintHardwareError && printHwError
                          ? String(printHwError.statusLabel || 'Erro impressão').replace(' • Pronta', '').slice(0, 16)
                          : (activeJobsCount > 0
                              ? (hasPrintingJob ? `Imprimindo · ${activeJobsCount}` : `Na fila · ${activeJobsCount}`)
                              : (jobsList.length > 0 ? `Retido · ${jobsList.length}` : (hasPrinter ? 'Monitorando' : 'Sem vínculo'))))));
      if (agentStatusTextEl) agentStatusTextEl.textContent = pillLabel;
      else agentStatusPillEl.textContent = pillLabel;
    }

    if (agentHeadlineEl) {
      const conn = diag.connectionHealth || null;
      const hlCls = currentAgentShellStatus === 'error' ? 'offline-title'
        : (currentAgentShellStatus === 'warn' ? 'overdue' : 'healthy');
      agentHeadlineEl.className = 'cycle-headline ' + hlCls;
      if (activeFixNotice) {
        agentHeadlineEl.textContent = activeFixNotice.tone === 'err' ? 'Falha na correção IA' : 'Correção ThunderIA';
      } else if (activeIaOutcome) {
        agentHeadlineEl.textContent = activeIaOutcome.headline || activeIaOutcome.rootCause || 'Resultado ThunderIA';
      } else if (iaPlan && !iaPlan.healthy) {
        agentHeadlineEl.textContent = iaPlan.rootCause || 'Diagnóstico ThunderIA';
      } else if (conn && conn.ipChanged) {
        agentHeadlineEl.textContent = 'Troca de IP DHCP';
      } else if (conn && conn.possibleDhcpChange && isAlert) {
        agentHeadlineEl.textContent = 'Porta IP sem resposta';
      } else if (!isAlert && hasPrintHardwareError) {
        agentHeadlineEl.textContent = (printHwError && printHwError.statusLabel) || 'Erro na Impressão';
      } else {
        agentHeadlineEl.textContent = isAlert
          ? 'A impressão não foi concluída'
          : (diag.spoolerRestarted
              ? 'Impressão normalizada'
              : (activeJobsCount > 0
                  ? (hasPrintingJob
                      ? (activeJobsCount === 1 ? 'Imprimindo agora' : `Imprimindo (${activeJobsCount})`)
                      : `${activeJobsCount} trabalho(s) na fila`)
                  : (jobsList.length > 0
                      ? `${jobsList.length} trabalho(s) na fila`
                      : (hasPrinter ? 'Monitoramento da fila' : 'Agente de Spooler'))));
      }
    }

    if (agentMessageEl) {
      let msgText = '';
      if (activeFixNotice) {
        msgText = activeFixNotice.text;
      } else if (activeIaOutcome) {
        msgText = activeIaOutcome.verdictText || '';
      } else if (iaPlan && (iaPlan.shortAnswer || iaPlan.summary)) {
        msgText = iaPlan.shortAnswer || iaPlan.summary;
      } else if (!isAlert && hasPrintHardwareError) {
        msgText = (printHwError && printHwError.reason)
          || (lastPayload && lastPayload.lastAlert && lastPayload.lastAlert.message)
          || 'Impressora desconectada ou erro de impressão detectado.';
      } else if (showDetailedAgentText && state.detailed) {
        msgText = state.detailed;
      } else {
        msgText = state.simple || 'Selecione uma impressora para monitorar.';
      }
      agentMessageEl.textContent = msgText;
      agentMessageEl.title = (activeIaOutcome && (activeIaOutcome.causeDetails || activeIaOutcome.verdictText)) || (iaPlan && iaPlan.summary) || msgText || state.detailed || state.simple || '';
      const msgToneCls = activeFixNotice
        ? (activeFixNotice.tone === 'ok' ? ' alert-ok' : (activeFixNotice.tone === 'warn' ? ' alert-warn' : ' alert-err-copy'))
        : (activeIaOutcome && activeIaOutcome.resolvedAuto)
          ? ' alert-ok'
          : (currentAgentShellStatus === 'warn' ? ' alert-warn' : (currentAgentShellStatus === 'error' ? ' alert-err-copy' : ''));
      agentMessageEl.className = 'cycle-subtext' + msgToneCls;
      agentMessageEl.classList.toggle('agent-detailed', showDetailedAgentText);
    }

    if (agentViewToggleEl) {
      agentViewToggleEl.hidden = !showDetailsBtn;
      agentViewToggleEl.textContent = showSaberMais ? 'Saber mais' : 'Detalhes';
      agentViewToggleEl.title = showSaberMais
        ? 'Ver detalhes do que ocasiona o erro'
        : 'Ver trabalhos ativos na fila';
    }

    if (agentCheckBtnEl) {
      agentCheckBtnEl.disabled = agentCheckBusy || agentIaBusy || agentActionBusy;
      agentCheckBtnEl.classList.toggle('is-busy', agentCheckBusy);
    }

    if (agentIaBtnEl) {
      agentIaBtnEl.hidden = !showThunderIaBtn;
      agentIaBtnEl.disabled = agentIaBusy || agentCheckBusy || agentActionBusy;
      agentIaBtnEl.classList.toggle('is-busy', agentIaBusy);
    }

    if (agentActionBtnEl) {
      const iaAction = iaPlan && iaPlan.canAutoFix && iaPlan.fixAction ? iaPlan.fixAction : null;
      const canFix = Boolean(iaAction || state.action);
      const canConfigure = !canFix && !hasPrinter && !isAlert;
      agentActionBtnEl.hidden = !canFix && !canConfigure;
      agentActionBtnEl.disabled = agentActionBusy || agentCheckBusy || agentIaBusy;
      agentActionBtnEl.classList.toggle('is-busy', agentActionBusy);
      agentActionBtnEl.classList.toggle('fix-danger', currentAgentShellStatus === 'error' && canFix);
      agentActionBtnEl.classList.toggle('amber', currentAgentShellStatus === 'warn' && canFix);
      agentActionBtnEl.classList.toggle('primary', canConfigure || (iaAction && currentAgentShellStatus !== 'error' && currentAgentShellStatus !== 'warn'));
      if (agentActionIdleEl) {
        agentActionIdleEl.textContent = canConfigure
          ? 'Trocar'
          : (iaAction && iaPlan.fixLabel ? iaPlan.fixLabel : 'Corrigir');
      }
      agentActionBtnEl.title = iaAction
        ? (iaPlan.summary || 'Aplicar correção automática recomendada pela ThunderIA')
        : state.action === 'clear-queue'
          ? 'Remover trabalho(s) com erro da fila e reiniciar o Spooler'
          : state.action === 'repair-env'
            ? 'Reconstruir chave winprint do Spooler e reiniciar serviço'
            : state.action === 'unlock'
              ? 'Reiniciar o serviço Spooler do Windows'
              : 'Trocar ou vincular impressora do agente';
    }

    syncShellStatus();
    if (isAlert && !wasAgentAlert && errorAlertsEnabled) {
      selectWidgetTab('agent', false);
    }
    wasAgentAlert = isAlert;
    if (lastPayload) syncPrintPaneSubtext(lastPayload);
  }

  async function runIaApplyFixAction() {
    const fixAction = (iaPlan && iaPlan.canAutoFix && iaPlan.fixAction) || agentState.action;
    if (!fixAction || agentActionBusy) return;
    const isIa = Boolean(iaPlan && iaPlan.canAutoFix && iaPlan.fixAction);
    const targetPrinter = (lastPayload && lastPayload.settings && lastPayload.settings.selectedPrinter) || (agentState.diagnostic && agentState.diagnostic.printerName) || '';
    agentActionBusy = true;
    renderAgentState(agentState);
    if (iaDrawerFixEl) iaDrawerFixEl.disabled = true;
    try {
      const result = isIa && typeof api.thunderIaApplyFix === 'function'
        ? await api.thunderIaApplyFix(fixAction, targetPrinter)
        : await api.repairSpoolerQueue(fixAction);
      if (result && result.state) {
        agentState = result.state;
      } else if (result && result.success) {
        agentState = await api.getSpoolerAgentState();
      }
      iaPlan = null;
      closeDrawers();
      iaFixFeedback = {
        text: (result && result.message) || (result && result.success ? 'ThunderIA: correção aplicada com sucesso!' : 'Não foi possível aplicar correção.'),
        tone: result && result.success ? 'ok' : (result && result.needsAdmin ? 'warn' : 'err'),
        expiresAt: Date.now() + 8000
      };
      if (result && !result.success && !isIa) {
        agentState = {
          ...agentState,
          status: 'alert',
          severity: 'error',
          simple: friendlyWidgetError(result.message || result.error, 'Não foi possível reparar o Spooler ou a fila.')
        };
      }
    } catch (err) {
      iaFixFeedback = {
        text: friendlyWidgetError(err, 'Falha ao executar correção IA.'),
        tone: 'err',
        expiresAt: Date.now() + 7000
      };
    } finally {
      agentActionBusy = false;
      if (iaDrawerFixEl) iaDrawerFixEl.disabled = false;
      renderAgentState(agentState);
      api.getState().then(renderState).catch(() => {});
    }
  }

  if (agentConfigLinkEl) {
    agentConfigLinkEl.addEventListener('click', () => {
      if (typeof api.openSpoolerAgentSettings === 'function') {
        api.openSpoolerAgentSettings().catch(() => {});
      } else {
        api.openMainPrinterTab().catch(() => {});
      }
    });
  }

  if (agentSwitchBtnEl) {
    agentSwitchBtnEl.addEventListener('click', openPrinterDrawer);
  }

  if (drawerClosePrintersEl) drawerClosePrintersEl.addEventListener('click', closeDrawers);
  if (drawerRefreshPrintersEl) drawerRefreshPrintersEl.addEventListener('click', () => loadAndRenderPrinterDrawer().catch(() => {}));
  if (printerDrawerListEl) {
    printerDrawerListEl.addEventListener('click', async (ev) => {
      const btn = ev.target && /** @type {HTMLElement} */ (ev.target).closest('[data-select-printer]');
      if (!btn) return;
      const chosen = btn.getAttribute('data-select-printer');
      if (!chosen) return;
      btn.setAttribute('disabled', 'disabled');
      try {
        if (typeof api.selectPrinter === 'function') {
          const res = await api.selectPrinter(chosen);
          iaPlan = null;
          iaOutcome = null;
          iaFixFeedback = null;
          if (res && res.state) renderState(res.state);
          if (res && res.agentState) {
            agentState = res.agentState;
            renderAgentState(agentState);
          }
          transientBanner = {
            text: `Impressora ativa: ${chosen}`,
            cls: 'alert-ok',
            expiresAt: Date.now() + 4500
          };
          renderState(lastPayload);
        }
      } finally {
        closeDrawers();
      }
    });
  }

  if (iaDrawerCloseEl) iaDrawerCloseEl.addEventListener('click', closeDrawers);
  if (iaDrawerOkEl) iaDrawerOkEl.addEventListener('click', closeDrawers);
  if (iaDrawerFixEl) iaDrawerFixEl.addEventListener('click', runIaApplyFixAction);

  if (agentCheckBtnEl) {
    agentCheckBtnEl.addEventListener('click', async () => {
      if (agentCheckBusy || agentIaBusy || agentActionBusy) return;
      agentCheckBusy = true;
      iaPlan = null;
      iaOutcome = null;
      iaFixFeedback = null;
      renderAgentState(agentState);
      try {
        const res = typeof api.checkSpoolerAgent === 'function'
          ? await api.checkSpoolerAgent()
          : { success: true, state: await api.getSpoolerAgentState() };
        if (res && res.state) {
          agentState = res.state;
        } else if (res && !res.success) {
          agentState = { ...agentState, status: 'alert', severity: 'error', simple: friendlyWidgetError(res.error, 'Falha ao consultar Spooler.') };
        }
      } catch (err) {
        agentState = { ...agentState, status: 'alert', severity: 'error', simple: friendlyWidgetError(err, 'Falha ao consultar o Spooler.') };
      } finally {
        agentCheckBusy = false;
        renderAgentState(agentState);
      }
    });
  }

  if (agentIaBtnEl) {
    agentIaBtnEl.addEventListener('click', async () => {
      if (agentIaBusy || agentCheckBusy || agentActionBusy || typeof api.thunderIaDiagnose !== 'function') return;
      agentIaBusy = true;
      iaPlan = null;
      iaOutcome = null;
      iaFixFeedback = null;
      closeDrawers();
      setIaScanAnimation(true, 'Consultando Spooler, fila e conectividade…');
      renderAgentState(agentState);

      const scanStartedAt = Date.now();
      const targetPrinter = (lastPayload && lastPayload.settings && lastPayload.settings.selectedPrinter) || (agentState.diagnostic && agentState.diagnostic.printerName) || '';
      try {
        const plan = await api.thunderIaDiagnose(targetPrinter);
        const elapsed = Date.now() - scanStartedAt;
        if (elapsed < 650) {
          await new Promise((r) => setTimeout(r, 650 - elapsed));
        }

        if (!plan || plan.ok === false) {
          const failMsg = friendlyWidgetError(plan && plan.summary, 'Falha ao diagnosticar via ThunderIA.');
          iaOutcome = {
            ok: false,
            resolvedAuto: false,
            needsTechnicalIntervention: true,
            rootCause: 'Falha no diagnóstico',
            headline: 'Erro no diagnóstico',
            verdictText: `${failMsg} É necessária verificação técnica.`,
            causeDetails: failMsg,
            steps: [failMsg],
            recentEvents: [],
            canAutoFix: false,
            fixAction: null
          };
          return;
        }

        iaPlan = plan;

        // Tenta resolver automaticamente quando a causa for corrigível por software
        if (plan.canAutoFix && plan.fixAction && typeof api.thunderIaApplyFix === 'function') {
          setIaScanAnimation(true, `Falha detectada (${plan.rootCause}) — resolvendo automaticamente…`);
          await new Promise((r) => setTimeout(r, 380));
          const fixRes = await api.thunderIaApplyFix(plan.fixAction, targetPrinter);
          if (fixRes && fixRes.state) {
            agentState = fixRes.state;
          } else {
            agentState = await api.getSpoolerAgentState().catch(() => agentState);
          }

          if (fixRes && fixRes.success) {
            iaPlan = null;
            iaOutcome = {
              ok: true,
              resolvedAuto: true,
              needsTechnicalIntervention: false,
              expiresAt: Date.now() + 25000,
              rootCause: plan.rootCause || 'Falha corrigida',
              headline: 'Resolvido pela ThunderIA',
              verdictText: plan.resolvedSummary || `${fixRes.message || 'Problema corrigido.'} Não é necessária intervenção técnica.`,
              causeDetails: plan.causeDetails || plan.summary || '',
              steps: plan.steps || [],
              recentEvents: plan.recentEvents || [],
              canAutoFix: false,
              fixAction: null
            };
          } else {
            const failTxt = friendlyWidgetError(fixRes && (fixRes.message || fixRes.error), 'Não foi possível concluir a correção automática.');
            const needAdmin = Boolean(fixRes && fixRes.needsAdmin);
            iaOutcome = {
              ok: true,
              resolvedAuto: false,
              needsTechnicalIntervention: true,
              rootCause: needAdmin ? 'Permissão de Administrador' : (plan.rootCause || 'Falha na correção'),
              headline: needAdmin ? 'Requer Admin' : 'Correção bloqueada',
              verdictText: `${failTxt} É necessária intervenção técnica.`,
              causeDetails: `${plan.causeDetails || plan.summary || ''} ${needAdmin ? 'O Windows bloqueou o reparo automático porque o app não está elevado como Administrador.' : ''}`.trim(),
              steps: plan.steps || [],
              recentEvents: plan.recentEvents || [],
              canAutoFix: !needAdmin && Boolean(plan.canAutoFix),
              fixAction: needAdmin ? null : plan.fixAction
            };
          }
        } else {
          // Saudável ou problema físico/de rede que exige intervenção técnica
          const needsTech = Boolean(plan.needsTechnicalIntervention || !plan.healthy);
          iaOutcome = {
            ok: true,
            resolvedAuto: false,
            needsTechnicalIntervention: needsTech,
            rootCause: plan.rootCause || (plan.healthy ? 'Sem falhas detectadas' : 'Intervenção necessária'),
            headline: plan.healthy ? 'Impressão saudável' : (plan.rootCause || 'Intervenção necessária'),
            verdictText: plan.shortAnswer || plan.summary || (needsTech ? 'Requer intervenção técnica no equipamento.' : 'Subsistema operacional. Não é necessária intervenção técnica.'),
            causeDetails: plan.causeDetails || plan.summary || '',
            steps: plan.steps || [],
            recentEvents: plan.recentEvents || [],
            canAutoFix: false,
            fixAction: null
          };
        }
      } catch (err) {
        const errTxt = friendlyWidgetError(err, 'Erro ao consultar a ThunderIA.');
        iaOutcome = {
          ok: false,
          resolvedAuto: false,
          needsTechnicalIntervention: true,
          rootCause: 'Erro na ThunderIA',
          headline: 'Erro na análise',
          verdictText: `${errTxt} É necessária verificação técnica.`,
          causeDetails: errTxt,
          steps: [errTxt],
          recentEvents: [],
          canAutoFix: false,
          fixAction: null
        };
      } finally {
        agentIaBusy = false;
        setIaScanAnimation(false);
        renderAgentState(agentState);
        api.getState().then(renderState).catch(() => {});
      }
    });
  }

  if (agentViewToggleEl) {
    agentViewToggleEl.addEventListener('click', () => {
      openIaDetailsDrawer(iaOutcome || iaPlan);
    });
  }

  if (agentActionBtnEl) {
    agentActionBtnEl.addEventListener('click', async () => {
      const diag = agentState.diagnostic || {};
      const hasFix = Boolean((iaPlan && iaPlan.canAutoFix && iaPlan.fixAction) || agentState.action);
      if (!hasFix && !diag.printerName) {
        openPrinterDrawer();
        return;
      }
      await runIaApplyFixAction();
    });
  }

  /**
   * Alterna abas com suporte completo a teclado (Setas, Home, End) e atributos ARIA.
   * @param {'print' | 'agent' | 'system'} targetTab
   * @param {boolean} [focusTab=false]
   */
  function selectWidgetTab(targetTab, focusTab = false) {
    closeDrawers();
    tabBtns.forEach((btn) => {
      const isMatch = btn.dataset.wtab === targetTab;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
      btn.tabIndex = isMatch ? 0 : -1;
      if (isMatch && focusTab) {
        btn.focus();
      }
    });

    if (panePrint) panePrint.hidden = targetTab !== 'print';
    if (paneAgent) paneAgent.hidden = targetTab !== 'agent';
    if (paneSystem) paneSystem.hidden = targetTab !== 'system';
  }

  tabBtns.forEach((btn, index) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.wtab === 'system' ? 'system' : (btn.dataset.wtab === 'agent' ? 'agent' : 'print');
      selectWidgetTab(target, false);
    });

    btn.addEventListener('keydown', (ev) => {
      let nextIdx = -1;
      if (ev.key === 'ArrowRight') nextIdx = (index + 1) % tabBtns.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (index - 1 + tabBtns.length) % tabBtns.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = tabBtns.length - 1;

      if (nextIdx >= 0) {
        ev.preventDefault();
        const nextKey = tabBtns[nextIdx].dataset.wtab;
        const nextTab = nextKey === 'system' ? 'system' : (nextKey === 'agent' ? 'agent' : 'print');
        selectWidgetTab(nextTab, true);
      }
    });
  });

  // Escape fecha gavetas inline; Ctrl+1 / Ctrl+2 / Ctrl+3 alterna abas
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      closeDrawers();
      return;
    }
    if (!(ev.ctrlKey || ev.metaKey)) return;
    if (ev.key === '1') { ev.preventDefault(); closeDrawers(); selectWidgetTab('print', true); }
    else if (ev.key === '2') { ev.preventDefault(); closeDrawers(); selectWidgetTab('system', true); }
    else if (ev.key === '3') { ev.preventDefault(); closeDrawers(); selectWidgetTab('agent', true); }
  });

  // Controles de janela, troca rápida de impressora e navegação para o painel completo
  const openFullSettings = () => {
    if (paneAgent && !paneAgent.hidden && typeof api.openSpoolerAgentSettings === 'function') {
      api.openSpoolerAgentSettings().catch(() => {});
      return;
    }
    api.openMainPrinterTab().catch(() => {});
  };

  if (btnSettingsEl) btnSettingsEl.addEventListener('click', openFullSettings);
  if (btnLinkEl) btnLinkEl.addEventListener('click', openPrinterDrawer);
  if (printerTriggerEl) printerTriggerEl.addEventListener('click', openPrinterDrawer);
  if (hwPillEl) {
    hwPillEl.addEventListener('click', () => {
      if (hwPillEl.classList.contains('offline')) {
        selectWidgetTab('agent', false);
      }
    });
  }

  if (btnHideEl) {
    btnHideEl.addEventListener('click', () => {
      if (typeof api.hideWidget === 'function') {
        api.hideWidget().catch(() => {});
      }
    });
  }

  if (btnHwRefreshEl) {
    btnHwRefreshEl.addEventListener('click', async () => {
      if (hwRefreshBusy || typeof api.refreshPrinterHealth !== 'function') return;
      const targetPrinter = (lastPayload && lastPayload.settings && lastPayload.settings.selectedPrinter) || '';
      if (!targetPrinter) return;
      hwRefreshBusy = true;
      btnHwRefreshEl.disabled = true;
      btnHwRefreshEl.classList.add('is-busy');
      try {
        const res = await api.refreshPrinterHealth(targetPrinter);
        transientBanner = {
          text: res && res.online
            ? `${targetPrinter}: Online e acessível`
            : ((res && res.details && res.details.reason) || 'Impressora desconectada ou sem resposta'),
          cls: res && res.online ? 'alert-ok' : 'alert-warn',
          expiresAt: Date.now() + 6500
        };
      } catch (_) {
        transientBanner = {
          text: 'Não foi possível verificar a conectividade da impressora agora',
          cls: 'alert-warn',
          expiresAt: Date.now() + 5000
        };
      } finally {
        hwRefreshBusy = false;
        btnHwRefreshEl.disabled = false;
        btnHwRefreshEl.classList.remove('is-busy');
        api.getState().then(renderState).catch(() => {});
      }
    });
  }

  if (btnResumeEl) {
    btnResumeEl.addEventListener('click', async () => {
      if (resumeBusy || typeof api.resumeVerification !== 'function') return;
      resumeBusy = true;
      btnResumeEl.disabled = true;
      try {
        const res = await api.resumeVerification();
        if (res && res.state) renderState(res.state);
      } catch (_) {
        api.openMainPrinterTab().catch(() => {});
      } finally {
        resumeBusy = false;
        btnResumeEl.disabled = false;
      }
    });
  }

  if (spoolerPillEl) {
    spoolerPillEl.addEventListener('click', async () => {
      if (spoolerPillBusy) return;
      const metricsOk = lastPayload && lastPayload.metrics ? lastPayload.metrics.spoolerHealthy !== false : true;
      if (!metricsOk && typeof api.repairSpoolerQueue === 'function') {
        spoolerPillBusy = true;
        spoolerPillEl.disabled = true;
        if (spoolerTextEl) spoolerTextEl.textContent = 'Religando…';
        try {
          await api.repairSpoolerQueue('unlock');
        } catch (_) {
        } finally {
          spoolerPillBusy = false;
          spoolerPillEl.disabled = false;
          api.getState().then(renderState).catch(() => {});
        }
        return;
      }
      selectWidgetTab('agent', false);
    });
  }

  if (btnPrintEl) {
    btnPrintEl.addEventListener('click', async () => {
      if (localSending) return;
      localSending = true;
      setPrintButtonState(true, currentPrintBtnMode);

      try {
        const res = await api.executeSilentPurge();
        if (res && res.success) {
          transientBanner = {
            text: 'Purga enviada silenciosamente com sucesso',
            cls: 'alert-ok',
            expiresAt: Date.now() + 8000
          };
        } else {
          transientBanner = {
            text: (res && res.error) ? res.error : 'Impressora Offline — envio abortado',
            cls: (res && res.abortedOffline) ? 'alert-warn' : 'alert-err',
            expiresAt: Date.now() + 12000
          };
        }
      } catch (_) {
        transientBanner = {
          text: 'Falha ao acionar serviço de purga silenciosa',
          cls: 'alert-err',
          expiresAt: Date.now() + 9000
        };
      } finally {
        localSending = false;
        setPrintButtonState(false, currentPrintBtnMode);
        api.getState().then(renderState).catch(() => {});
      }
    });
  }

  /**
   * @param {boolean} loading
   * @param {'overdue' | 'healthy'} mode
   */
  function setPrintButtonState(loading, mode) {
    if (!btnPrintEl || !btnPrintIconEl || !btnPrintLabelEl) return;
    btnPrintEl.disabled = loading;
    btnPrintEl.classList.toggle('amber', mode === 'overdue');

    if (loading) {
      btnPrintIconEl.innerHTML = '<span class="btn-spinner"></span>';
      btnPrintLabelEl.textContent = 'Enviando';
    } else {
      btnPrintIconEl.innerHTML = BOLT_SVG;
      btnPrintLabelEl.textContent = mode === 'overdue' ? 'Imprimir' : 'Purgar';
    }
  }

  /**
   * Aplica porcentagem e cores semânticas às barras de telemetria.
   * @param {HTMLElement | null} barEl
   * @param {number} pct
   * @param {'load' | 'freeCapacity'} mode
   */
  function applyMeterLevel(barEl, pct, mode) {
    if (!barEl) return;
    const clamped = Math.max(4, Math.min(100, Math.round(pct)));
    barEl.style.transform = `scaleX(${(clamped / 100).toFixed(3)})`;
    barEl.classList.remove('warn', 'crit', 'emerald');

    if (mode === 'load') {
      if (pct >= 88) barEl.classList.add('crit');
      else if (pct >= 74) barEl.classList.add('warn');
    } else {
      if (pct <= 10) barEl.classList.add('crit');
      else if (pct <= 22) barEl.classList.add('warn');
      else barEl.classList.add('emerald');
    }
  }

  /**
   * @param {number} ts
   * @returns {string}
   */
  function formatShortDate(ts) {
    if (!ts || ts <= 0) return 'Sem registro';
    const d = new Date(ts);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) +
      ' às ' +
      d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  /**
   * @param {number} freeGb
   * @returns {string}
   */
  function formatCompactGb(freeGb) {
    if (!Number.isFinite(freeGb) || freeGb <= 0) return '--G';
    return freeGb >= 100 ? `${Math.round(freeGb)}G` : `${freeGb.toFixed(1)}G`;
  }

  /**
   * Renderiza estado consolidado de manutenção e telemetria no Widget.
   * @param {import('./src/types/printerMaintenance').PrinterMaintenanceBroadcastPayload} payload
   */
  function renderState(payload) {
    if (!payload || !payload.settings || !payload.cycle) return;
    lastPayload = payload;
    if (cycleSubtextEl) cycleSubtextEl.style.cssText = '';

    const { settings, cycle, printerHealth, metrics, isPurging, lastAlert } = payload;
    const hasPrinter = Boolean(settings.selectedPrinter);
    const isBusy = Boolean(isPurging || localSending);
    const spoolerOk = metrics ? metrics.spoolerHealthy !== false : true;
    const hwOffline = Boolean(hasPrinter && (!spoolerOk || (printerHealth && !printerHealth.online)));
    const isOverdue = Boolean(hasPrinter && cycle.isOverdue);

    const verificationActive = settings.verificationEnabled !== false;
    errorAlertsEnabled = settings.errorAlertsEnabled !== false;

    // Tema semântico global do container
    let shellStatus = 'idle';
    if (!verificationActive) {
      shellStatus = 'idle';
    } else if (hasPrinter) {
      if (!spoolerOk || (printerHealth && !printerHealth.online)) {
        shellStatus = isOverdue ? 'overdue' : 'offline';
      } else if (isOverdue) {
        shellStatus = 'overdue';
      } else {
        shellStatus = 'healthy';
      }
    }
    currentBaseShellStatus = shellStatus;
    syncShellStatus();

    // Indicador de status do motor no cabeçalho (LED compacto + tooltip dinâmico)
    if (engineLedEl && engineLabelEl) {
      engineLedEl.className = 'engine-led';
      if (!verificationActive) {
        engineLedEl.classList.add('paused');
        engineLabelEl.textContent = 'Pausado';
      } else if (isBusy) {
        engineLedEl.classList.add('indigo');
        engineLabelEl.textContent = 'Enviando';
      } else if (!spoolerOk) {
        engineLedEl.classList.add('red');
        engineLabelEl.textContent = 'Spooler parado';
      } else if (hwOffline) {
        engineLedEl.classList.add('red');
        engineLabelEl.textContent = 'Offline';
      } else if (isOverdue) {
        engineLedEl.classList.add('amber');
        engineLabelEl.textContent = 'Purga pendente';
      } else {
        engineLabelEl.textContent = 'Ativo';
      }
      if (enginePillEl) {
        enginePillEl.title = `Motor Preventivo TT-CORE: ${engineLabelEl.textContent}`;
      }
    }

    if (shellEl) {
      shellEl.setAttribute('data-has-printer', hasPrinter ? 'true' : 'false');
    }

    // Badge AUTO
    if (autoBadgeEl) {
      autoBadgeEl.hidden = !settings.autoPrintEnabled;
    }

    // Aba 1: Impressão
    if (!hasPrinter) {
      if (printerNameEl) {
        printerNameEl.textContent = 'Sem impressora vinculada';
        printerNameEl.classList.add('muted');
      }
      if (printerTriggerEl) {
        printerTriggerEl.title = 'Clique para selecionar uma impressora no ThunderTools';
      }
      if (hwPillEl && hwTextEl) {
        hwPillEl.className = 'hw-pill neutral';
        hwTextEl.textContent = 'Inativo';
      }
      if (btnHwRefreshEl) btnHwRefreshEl.hidden = true;
      if (btnLinkEl) btnLinkEl.hidden = false;
      if (btnResumeEl) btnResumeEl.hidden = true;
      if (btnPrintEl) btnPrintEl.hidden = true;

      if (cycleHeadlineEl) {
        cycleHeadlineEl.className = 'cycle-headline';
        cycleHeadlineEl.textContent = 'Configuração Pendente';
      }
      if (cycleSubtextEl) {
        cycleSubtextEl.className = 'cycle-subtext';
        cycleSubtextEl.textContent = 'Vincule uma impressora no painel';
      }
      if (cycleFillEl) {
        cycleFillEl.className = 'cycle-fill';
        cycleFillEl.style.transform = 'scaleX(0)';
      }
      if (cyclePctEl) {
        cyclePctEl.textContent = '—';
      }
    } else {
      const selectedPrinterName = settings.selectedPrinter || '';
      const pStats = settings.printerStats && selectedPrinterName ? settings.printerStats[selectedPrinterName] : null;
      const printCount = pStats ? Number(pStats.printCount || 0) : 0;
      if (printerNameEl) {
        printerNameEl.textContent = selectedPrinterName;
        printerNameEl.classList.remove('muted');
      }
      if (printerTriggerEl) {
        const countNote = printCount > 0 ? ` • ${printCount} purga(s) registrada(s)` : '';
        printerTriggerEl.title = `${selectedPrinterName}${countNote} — clique para abrir configurações`;
      }
      if (btnHwRefreshEl) btnHwRefreshEl.hidden = !verificationActive;
      if (btnLinkEl) btnLinkEl.hidden = true;
      if (!verificationActive) {
        if (btnResumeEl) btnResumeEl.hidden = false;
        if (btnPrintEl) btnPrintEl.hidden = true;
      } else {
        if (btnResumeEl) btnResumeEl.hidden = true;
        if (btnPrintEl) btnPrintEl.hidden = false;
      }

      // Pílula de disponibilidade física da impressora / Spooler
      if (hwPillEl && hwTextEl) {
        if (!verificationActive) {
          hwPillEl.className = 'hw-pill neutral';
          hwTextEl.textContent = 'Parada';
          hwPillEl.title = 'Verificação preventiva parada';
        } else if (!spoolerOk) {
          hwPillEl.className = 'hw-pill offline';
          hwTextEl.textContent = 'Spooler Parado';
          hwPillEl.title = 'Erro no Spooler — clique para abrir o Agente e diagnosticar via ThunderIA';
        } else if (!printerHealth) {
          hwPillEl.className = 'hw-pill neutral';
          hwTextEl.textContent = 'Verificando';
          hwPillEl.title = 'Consultando disponibilidade da impressora';
        } else if (printerHealth.online) {
          hwPillEl.className = 'hw-pill online';
          hwTextEl.textContent = 'Online';
          hwPillEl.title = 'Impressora online e acessível';
        } else {
          const rawLabel = printerHealth.statusLabel || 'Offline';
          const shortLabel = rawLabel.includes('winprint') ? 'Erro Spooler' : rawLabel.replace(' • Pronta', '');
          hwPillEl.className = 'hw-pill offline';
          hwTextEl.textContent = shortLabel.slice(0, 16);
          hwPillEl.title = 'Erro de impressão detectado — clique para abrir o Agente e acionar a ThunderIA';
        }
      }

      // Título principal + botão contextual + barra determinística
      currentPrintBtnMode = (verificationActive && cycle.isOverdue) ? 'overdue' : 'healthy';
      setPrintButtonState(isBusy, currentPrintBtnMode);

      if (!verificationActive) {
        if (cycleHeadlineEl) {
          cycleHeadlineEl.className = 'cycle-headline';
          cycleHeadlineEl.textContent = 'Verificação Parada';
        }
      } else if (!spoolerOk) {
        if (cycleHeadlineEl) {
          cycleHeadlineEl.className = 'cycle-headline offline-title';
          cycleHeadlineEl.textContent = 'Serviço Spooler Parado';
        }
      } else if (cycle.isOverdue) {
        if (cycleHeadlineEl) {
          cycleHeadlineEl.className = 'cycle-headline overdue';
          cycleHeadlineEl.textContent = cycle.neverPurged ? '1ª Purga Pendente' : 'Manutenção Vencida';
        }
      } else {
        if (cycleHeadlineEl) {
          const d = cycle.daysRemaining;
          cycleHeadlineEl.className = 'cycle-headline healthy';
          cycleHeadlineEl.textContent = d === 1
            ? `Próxima purga em ${cycle.hoursRemaining}h`
            : `Próxima purga em ${d} dias`;
        }
      }

      if (cycleFillEl && cyclePctEl) {
        if (cycle.isOverdue) {
          cycleFillEl.className = `cycle-fill ${hwOffline ? 'offline' : 'overdue'}`;
          cycleFillEl.style.transform = 'scaleX(1)';
          cyclePctEl.textContent = cycle.neverPurged ? '1ª' : '100%';
        } else {
          const pct = Math.max(6, Math.min(100, Number(cycle.progressPercent) || 0));
          cycleFillEl.className = `cycle-fill ${hwOffline ? 'offline' : ''}`;
          cycleFillEl.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
          cyclePctEl.textContent = `${cycle.daysRemaining}d`;
        }
      }

      syncPrintPaneSubtext(payload);
    }

    // Aba 2: Sistema (Telemetria com escala confiável)
    if (metrics) {
      const cpu = Math.max(0, Math.min(100, Number(metrics.cpu || 0)));
      const ram = Math.max(0, Math.min(100, Number(metrics.ram || 0)));
      const freeGb = Number(metrics.freeDisk || 0);
      const totalGb = Number(metrics.totalDisk || 0);

      if (cpuValEl) cpuValEl.textContent = `${cpu}%`;
      applyMeterLevel(cpuBarEl, cpu, 'load');

      if (ramValEl) ramValEl.textContent = `${ram}%`;
      applyMeterLevel(ramBarEl, ram, 'load');

      if (diskValEl) diskValEl.textContent = formatCompactGb(freeGb);

      // Porcentagem real de espaço livre no volume C: (sem denominador arbitrário)
      let freePct = 55;
      if (typeof metrics.freeDiskPercent === 'number' && Number.isFinite(metrics.freeDiskPercent)) {
        freePct = metrics.freeDiskPercent;
      } else if (totalGb > 0) {
        freePct = Math.round((freeGb / totalGb) * 100);
      } else if (freeGb > 0) {
        // Fallback conservador caso o processo principal antigo ainda não exponha totalDisk
        freePct = Math.min(92, Math.max(8, Math.round((freeGb / 240) * 100)));
      }
      applyMeterLevel(diskBarEl, freePct, 'freeCapacity');

      if (diskCardEl) {
        diskCardEl.title = totalGb > 0
          ? `Volume C: ${freeGb.toFixed(1)} GB livres de ${totalGb.toFixed(1)} GB (${freePct}% livre)`
          : `Volume C: ${freeGb.toFixed(1)} GB livres`;
      }

      if (uptimeEl) {
        uptimeEl.textContent = `Uptime ${Number(metrics.uptimeHours || 0).toFixed(1)}h`;
      }

      if (spoolerPillEl && spoolerTextEl && !spoolerPillBusy) {
        spoolerPillEl.className = `spooler-pill ${spoolerOk ? 'ok' : 'err'}`;
        spoolerTextEl.textContent = spoolerOk ? 'Spooler Ativo' : 'Spooler Parado · Religar';
        spoolerPillEl.title = spoolerOk
          ? 'Spooler do Windows ativo — clique para ver fila na aba Agente'
          : 'Spooler do Windows parado — clique para religar o serviço agora';
      }
    }
    renderAgentState(agentState);
  }

  api.onSpoolerAgentUpdate((state) => {
    const next = state || { status: 'normal' };
    if (next.status === 'alert' && iaOutcome && iaOutcome.resolvedAuto) {
      iaOutcome = null;
    }
    agentState = next;
    renderAgentState(agentState);
  });
  api.getSpoolerAgentState().then((state) => {
    agentState = state || { status: 'normal' };
    renderAgentState(agentState);
  }).catch(() => {});

  api.onStateUpdate((payload) => {
    renderState(payload);
  });

  api.getState().then(renderState).catch(() => {});
})();
