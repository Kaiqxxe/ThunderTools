/**
 * ThunderTools - Controlador da Aba Thunder IA
 * Desenvolvido por Thunder (ThunderTools)
 */

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function createLucideIcons(target) {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons({ root: target || document });
  }
}

const DEFAULT_FREE_MODELS = [
  {
    id: 'gemini-3-flash-preview',
    rank: 1,
    name: 'Gemini 3 Flash',
    shortName: 'Gemini 3 Flash',
    tierLabel: 'Mais Forte • Gen 3',
    speedLabel: 'Raciocínio Rápido (~3s)',
    description: 'IA gratuita mais forte e estável do Google. Possui raciocínio estruturado nativo para diagnósticos precisos de BSOD, logs críticos e scripts seguros.'
  },
  {
    id: 'gemini-3.5-flash-lite',
    rank: 2,
    name: 'Gemini 3.5 Flash-Lite',
    shortName: '3.5 Flash-Lite',
    tierLabel: 'Ultra-Rápido • Gen 3.5',
    speedLabel: 'Instantâneo (~1s)',
    description: 'Altíssima velocidade (~1s) e excelente folga de cota gratuita. Assume automaticamente se o Gemini 3 Flash atingir o limite de tokens.'
  },
  {
    id: 'gemini-3.1-flash-lite-preview',
    rank: 3,
    name: 'Gemini 3.1 Flash-Lite',
    shortName: '3.1 Flash-Lite',
    tierLabel: 'Equilibrado • Gen 3.1',
    speedLabel: 'Rápido (~1,5s)',
    description: 'Motor leve de alta confiabilidade na camada gratuita para manter respostas consistentes mesmo sob alta demanda.'
  },
  {
    id: 'gemini-flash-lite-latest',
    rank: 4,
    name: 'Gemini Flash-Lite (Oficial)',
    shortName: 'Flash-Lite Oficial',
    tierLabel: 'Reserva Oficial',
    speedLabel: 'Instantâneo (~1s)',
    description: 'Alias oficial de reserva do Google que acompanha automaticamente a revisão gratuita mais estável disponível.'
  }
];

function formatDurationPt(ms) {
  if (!ms || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1).replace('.', ',')}s`;
}

export function initAiDiagnosticsTab(ctx = {}) {
  const tabEl = document.getElementById('tab-ia-diagnostico');
  if (!tabEl || tabEl.dataset.initialized === 'true') return;
  tabEl.dataset.initialized = 'true';

  const toast = ctx.toast || ((type, title, msg) => console.log(`[${type}] ${title}: ${msg}`));
  const addToHistory = ctx.addToHistory || (() => {});
  const showServiceOrderModal = ctx.showServiceOrderModal || (() => {});

  // Elementos da Interface
  const netBadge = document.getElementById('ai-net-status');
  const keyConfigPanel = document.getElementById('ai-key-config-panel');
  const toggleKeyBtn = document.getElementById('btn-toggle-key-panel');
  const apiKeyInput = document.getElementById('ai-api-key-input');
  const saveKeyBtn = document.getElementById('btn-save-gemini-key');
  const testKeyBtn = document.getElementById('btn-test-gemini-key');
  const toggleKeyVisBtn = document.getElementById('btn-toggle-key-vis');
  const keyStatusPill = document.getElementById('ai-key-status-pill');

  // Elementos do Card de Motor de IA & Seletor Premium (Barra Compacta + Gaveta Expansível)
  const engineCard = document.getElementById('ai-engine-card');
  const compactBar = document.getElementById('ai-cc-compact-bar');
  const btnToggleDrawer = document.getElementById('btn-ai-toggle-drawer');
  const toggleDrawerLabel = document.getElementById('ai-cc-toggle-label');
  const engineBarDot = document.getElementById('ai-engine-bar-dot');
  const engineBarPrefix = document.getElementById('ai-engine-bar-prefix');
  const engineBarName = document.getElementById('ai-engine-bar-name');
  const engineBarTier = document.getElementById('ai-engine-bar-tier');
  const engineBarMode = document.getElementById('ai-engine-bar-mode');
  const engineBarLatency = document.getElementById('ai-engine-bar-latency');
  const engineStateDot = document.getElementById('ai-engine-state-dot');
  const engineStateLabel = document.getElementById('ai-engine-state-label');
  const engineActiveName = document.getElementById('ai-engine-active-name');
  const engineModelIdEl = document.getElementById('ai-engine-model-id');
  const engineLatencyLabel = document.getElementById('ai-engine-latency-label');
  const engineLatencyVal = document.getElementById('ai-engine-latency-val');
  const engineQuotaVal = document.getElementById('ai-engine-quota-val');
  const engineTierPill = document.getElementById('ai-engine-tier-pill');
  const engineSpeedPill = document.getElementById('ai-engine-speed-pill');
  const engineActiveDesc = document.getElementById('ai-engine-active-desc');
  const engineFallbackBanner = document.getElementById('ai-engine-fallback-banner');
  const engineFallbackText = document.getElementById('ai-engine-fallback-text');
  const pipelineStepsEl = document.getElementById('ai-pipeline-steps');
  const pipelineModeLabel = document.getElementById('ai-cc-pipeline-mode-label');

  // Segmented Control + Painéis Laterais (Perfis vs Cotas)
  const btnModeAuto = document.getElementById('btn-ai-mode-auto');
  const btnModeManual = document.getElementById('btn-ai-mode-manual');
  const btnModeQuotas = document.getElementById('btn-ai-mode-quotas');
  const profileListView = document.getElementById('ai-profile-list-view');
  const quotasPanelView = document.getElementById('ai-quotas-panel-view');
  const profileOptionsList = document.getElementById('ai-profile-options-list');
  const btnResetPolicy = document.getElementById('btn-ai-reset-policy');
  const btnRefreshQuotas = document.getElementById('btn-ai-refresh-quotas');
  const btnBackProfiles = document.getElementById('btn-ai-back-profiles');
  const qRequestsEl = document.getElementById('ai-q-requests');
  const qTokensEl = document.getElementById('ai-q-tokens');
  const qLastMsEl = document.getElementById('ai-q-last-ms');
  const qModelsStatusEl = document.getElementById('ai-q-models-status');

  const btnAutoScan = document.getElementById('btn-ai-auto-scan');
  const customLogInput = document.getElementById('ai-custom-log-text');
  const btnAnalyzeCustom = document.getElementById('btn-ai-analyze-custom');

  const loadingCard = document.getElementById('ai-loading-card');
  const loadingStatusText = document.getElementById('ai-loading-status-text');
  const loadingModelBadge = document.getElementById('ai-loading-model-badge');
  const loadingFallbackNote = document.getElementById('ai-loading-fallback-note');
  const emptyStateCard = document.getElementById('ai-empty-state-card');
  const dashboardContainer = document.getElementById('ai-dashboard-results');

  let modelsList = [...DEFAULT_FREE_MODELS];
  let lastRunParams = null;
  let isGeneratingNow = false;
  let activeRightView = 'profiles'; // 'profiles' | 'quotas'
  const sessionStats = { requests: 0, totalTokens: 0, lastMs: 0 };

  const MODEL_TYPICAL_LATENCY = {
    'gemini-3-flash-preview': '~2,5s',
    'gemini-3.5-flash-lite': '< 1,0s',
    'gemini-3.1-flash-lite-preview': '~1,5s',
    'gemini-flash-lite-latest': '~1,0s'
  };

  const getPreferredModel = () => {
    const saved = (localStorage.getItem('thundertools_gemini_preferred_model') || 'auto').trim();
    if (saved === 'auto') return 'auto';
    return modelsList.some(m => m.id === saved) ? saved : 'auto';
  };

  const findModelMeta = (id) => modelsList.find(m => m.id === id) || DEFAULT_FREE_MODELS[0];

  const syncSegmentedTabs = (pref = getPreferredModel()) => {
    const isQuotas = activeRightView === 'quotas';
    const isAuto = !isQuotas && pref === 'auto';
    const isManual = !isQuotas && pref !== 'auto';

    if (btnModeAuto) btnModeAuto.classList.toggle('active', isAuto);
    if (btnModeManual) btnModeManual.classList.toggle('active', isManual);
    if (btnModeQuotas) btnModeQuotas.classList.toggle('active', isQuotas);

    if (profileListView) profileListView.style.display = isQuotas ? 'none' : 'flex';
    if (quotasPanelView) quotasPanelView.style.display = isQuotas ? 'flex' : 'none';
    if (btnResetPolicy) {
      btnResetPolicy.style.visibility = pref === 'auto' ? 'hidden' : 'visible';
    }
  };

  const renderQuotasPanel = () => {
    if (qRequestsEl) qRequestsEl.textContent = String(sessionStats.requests);
    if (qTokensEl) qTokensEl.textContent = sessionStats.totalTokens.toLocaleString('pt-BR');
    if (qLastMsEl) qLastMsEl.textContent = sessionStats.lastMs ? formatDurationPt(sessionStats.lastMs) : '—';

    if (qModelsStatusEl) {
      qModelsStatusEl.innerHTML = modelsList.map(m => {
        const isCd = m.status === 'cooldown';
        return `
          <div class="ai-cc-qmodel-row">
            <div class="ai-cc-qmodel-left">
              <span class="ai-cc-qdot ${isCd ? 'cooldown' : 'ready'}"></span>
              <span class="ai-cc-qmodel-name">${escapeHtml(m.name)}</span>
            </div>
            <span class="ai-cc-qmodel-state ${isCd ? 'cooldown' : 'ready'}">
              ${isCd ? `Resfriamento (${m.cooldownRemainingSec || 30}s)` : 'Disponível • Gratuita'}
            </span>
          </div>
        `;
      }).join('');
    }
  };

  const syncSelectorVisuals = (selectedChoice, activeOrGeneratingId = null) => {
    // 1. Atualiza opções do card direito (Perfil de IA Ativo)
    if (profileOptionsList) {
      profileOptionsList.querySelectorAll('.ai-prof-opt').forEach(opt => {
        const choice = opt.dataset.modelChoice;
        const isSel = choice === selectedChoice;
        opt.classList.toggle('active', isSel);

        if (choice !== 'auto') {
          const m = modelsList.find(item => item.id === choice);
          const isCd = m && m.status === 'cooldown';
          opt.classList.toggle('in-cooldown', !!isCd);
          opt.classList.toggle('is-generating', !!activeOrGeneratingId && choice === activeOrGeneratingId && isGeneratingNow);
          if (m) {
            opt.title = isCd
              ? `${m.name} (${m.tierLabel}) — Em resfriamento (~${m.cooldownRemainingSec}s): ${m.cooldownReason || 'limite temporário'}`
              : `${m.name} (${m.tierLabel}) — ${m.description}`;
          }
        }
      });
    }

    // 2. Atualiza os 4 passos conectados do Pipeline Dinâmico
    if (pipelineStepsEl) {
      const resolvedPrimaryId = activeOrGeneratingId
        || (selectedChoice === 'auto'
          ? (modelsList.find(m => m.status !== 'cooldown') || modelsList[0]).id
          : selectedChoice);

      pipelineStepsEl.querySelectorAll('.ai-pipe-step').forEach(step => {
        const stepId = step.dataset.modelChoice;
        const m = modelsList.find(item => item.id === stepId);
        const isCd = m && m.status === 'cooldown';
        const isCurrent = stepId === resolvedPrimaryId;

        step.classList.toggle('active', isCurrent);
        step.classList.toggle('generating', isCurrent && isGeneratingNow);
        step.classList.toggle('cooldown', !!isCd && !isCurrent);

        if (m) {
          step.title = isCd
            ? `${m.name} — Em resfriamento (~${m.cooldownRemainingSec}s): ${m.cooldownReason || 'limite temporário'}`
            : `Clique para fixar ${m.name} (${m.tierLabel})`;
        }
      });
    }

    syncSegmentedTabs(selectedChoice);
    renderQuotasPanel();
  };

  const setPreferredModel = (choice, notify = false) => {
    const valid = choice === 'auto' || modelsList.some(m => m.id === choice) ? choice : 'auto';
    localStorage.setItem('thundertools_gemini_preferred_model', valid);
    activeRightView = 'profiles';
    if (!isGeneratingNow) {
      updateEngineCardIdle();
    } else {
      syncSelectorVisuals(valid, null);
    }
    if (notify) {
      const label = valid === 'auto' ? 'Automático (Mais Forte → Fallback)' : findModelMeta(valid).name;
      toast('info', 'Motor de IA Atualizado', `Perfil ativo: ${label} (100% gratuito).`);
    }
  };

  const updateEngineCardIdle = () => {
    const pref = getPreferredModel();
    if (engineCard) {
      engineCard.classList.remove('is-generating', 'is-fallback');
    }
    if (engineStateDot) engineStateDot.className = 'ai-engine-state-dot ready';

    if (pref === 'auto') {
      const nextReady = modelsList.find(m => m.status !== 'cooldown') || modelsList[0];
      const topModel = modelsList[0];
      const isTopCooling = nextReady.id !== topModel.id;

      if (engineStateLabel) engineStateLabel.textContent = isTopCooling ? 'Fallback Preventivo Ativo' : 'IA Pronta em Primeiro Nível';
      if (engineActiveName) engineActiveName.textContent = nextReady.name;
      if (engineModelIdEl) engineModelIdEl.textContent = nextReady.id;
      if (engineLatencyLabel) engineLatencyLabel.textContent = 'Latência Típica';
      if (engineLatencyVal) engineLatencyVal.textContent = MODEL_TYPICAL_LATENCY[nextReady.id] || '~2,0s';
      if (engineQuotaVal) {
        engineQuotaVal.textContent = isTopCooling ? `Resfriando #1 (${topModel.cooldownRemainingSec || 45}s)` : '100% Online';
        engineQuotaVal.className = `ai-cc-tel-quota ${isTopCooling ? 'warn' : ''}`;
      }
      if (engineTierPill) engineTierPill.textContent = nextReady.tierLabel;
      if (engineSpeedPill) engineSpeedPill.textContent = isTopCooling ? 'Alternância Inteligente' : 'Prioridade no Pipeline';
      if (pipelineModeLabel) pipelineModeLabel.textContent = 'Modo Tolerante a Falhas';
      if (engineActiveDesc) {
        engineActiveDesc.textContent = isTopCooling
          ? `${topModel.name} está em resfriamento temporário (${topModel.cooldownReason || 'limite/demanda'}). A próxima análise começará direto em ${nextReady.name} para máxima rapidez.`
          : `O motor neural começa sempre pela IA gratuita de maior precisão (${topModel.name}) e muda de forma transparente para motores ultra-rápidos em caso de limite de tokens ou alta demanda.`;
      }
      if (engineFallbackBanner && engineFallbackText) {
        if (isTopCooling) {
          engineFallbackBanner.style.display = 'flex';
          engineFallbackText.textContent = `${topModel.name} atingiu ${topModel.cooldownReason || 'limite temporário'} (retoma automaticamente em ~${topModel.cooldownRemainingSec || 45}s). Próxima IA: ${nextReady.name}.`;
        } else {
          engineFallbackBanner.style.display = 'none';
        }
      }
      syncSelectorVisuals(pref, nextReady.id);
      syncCompactBar({
        dotCls: 'ready',
        prefix: 'Modelo de IA:',
        name: nextReady.name,
        tier: nextReady.tierLabel,
        mode: isTopCooling ? 'Fallback' : 'Auto',
        latency: MODEL_TYPICAL_LATENCY[nextReady.id] || '~2,0s'
      });
    } else {
      const chosen = findModelMeta(pref);
      const isCd = chosen.status === 'cooldown';
      if (engineStateLabel) engineStateLabel.textContent = 'IA Fixada Manualmente';
      if (engineActiveName) engineActiveName.textContent = chosen.name;
      if (engineModelIdEl) engineModelIdEl.textContent = chosen.id;
      if (engineLatencyLabel) engineLatencyLabel.textContent = 'Latência Típica';
      if (engineLatencyVal) engineLatencyVal.textContent = MODEL_TYPICAL_LATENCY[chosen.id] || '~1,5s';
      if (engineQuotaVal) {
        engineQuotaVal.textContent = isCd ? `Resfriamento (${chosen.cooldownRemainingSec}s)` : '100% Online';
        engineQuotaVal.className = `ai-cc-tel-quota ${isCd ? 'warn' : ''}`;
      }
      if (engineTierPill) engineTierPill.textContent = chosen.tierLabel;
      if (engineSpeedPill) engineSpeedPill.textContent = 'Seleção Manual';
      if (pipelineModeLabel) pipelineModeLabel.textContent = 'Fallback Inferior Ativo';
      if (engineActiveDesc) {
        engineActiveDesc.textContent = `${chosen.description} Caso atinja o limite gratuito de tokens, alterna automaticamente para a IA inferior do pipeline.`;
      }
      if (engineFallbackBanner) engineFallbackBanner.style.display = 'none';
      syncSelectorVisuals(pref, chosen.id);
      syncCompactBar({
        dotCls: isCd ? 'fallback' : 'ready',
        prefix: 'Modelo de IA:',
        name: chosen.name,
        tier: chosen.tierLabel,
        mode: 'Manual',
        latency: MODEL_TYPICAL_LATENCY[chosen.id] || '~1,5s'
      });
    }
  };

  const syncCompactBar = ({ dotCls, prefix, name, tier, mode, latency }) => {
    if (engineBarDot && dotCls) engineBarDot.className = `ai-engine-state-dot ${dotCls}`;
    if (engineBarPrefix && prefix) engineBarPrefix.textContent = prefix;
    if (engineBarName && name) engineBarName.textContent = name;
    if (engineBarTier && tier) engineBarTier.textContent = tier;
    if (engineBarMode && mode) engineBarMode.textContent = mode;
    if (engineBarLatency && latency) engineBarLatency.textContent = latency;
  };

  const setDrawerExpanded = (expanded) => {
    if (!engineCard) return;
    engineCard.classList.toggle('is-collapsed', !expanded);
    if (compactBar) {
      compactBar.classList.toggle('is-open', expanded);
      compactBar.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }
    if (toggleDrawerLabel) toggleDrawerLabel.textContent = expanded ? 'Recolher Painel' : 'Trocar Modelo / Fallback';
  };

  if (compactBar) {
    compactBar.addEventListener('click', () => {
      const isCollapsed = engineCard ? engineCard.classList.contains('is-collapsed') : true;
      setDrawerExpanded(isCollapsed);
    });
  }

  const updateEngineCardLive = (progress) => {
    if (!progress) return;
    const isFallback = progress.phase === 'fallback' || !!progress.wasFallback;
    const isDone = progress.phase === 'done';

    if (engineCard) {
      engineCard.classList.toggle('is-generating', !isDone);
      engineCard.classList.toggle('is-fallback', isFallback);
    }
    if (engineStateDot) {
      engineStateDot.className = `ai-engine-state-dot ${isDone ? 'ready' : (isFallback ? 'fallback' : 'generating')}`;
    }
    if (engineStateLabel) {
      engineStateLabel.textContent = isDone
        ? (isFallback ? 'Gerado com Fallback Automático' : 'Último Diagnóstico Gerado')
        : (isFallback ? 'Alternando no Pipeline...' : 'IA Gerando Diagnóstico Agora');
    }
    if (engineActiveName) engineActiveName.textContent = progress.modelName || 'Thunder IA';
    if (engineModelIdEl && progress.modelId) engineModelIdEl.textContent = progress.modelId;
    if (engineTierPill) engineTierPill.textContent = progress.tierLabel || 'Gratuita';
    if (engineSpeedPill) {
      engineSpeedPill.textContent = isDone && progress.complexity
        ? progress.complexity
        : (progress.complexity || progress.speedLabel || 'Processando...');
    }
    if (engineLatencyLabel) engineLatencyLabel.textContent = isDone ? 'Tempo Real' : 'Status';
    if (engineLatencyVal) {
      engineLatencyVal.textContent = isDone && progress.elapsedMs
        ? formatDurationPt(progress.elapsedMs)
        : 'Gerando...';
    }
    if (engineQuotaVal) {
      engineQuotaVal.textContent = isDone ? 'Concluído OK' : (isFallback ? 'Fallback Ativo' : 'Processando');
      engineQuotaVal.className = `ai-cc-tel-quota ${isFallback && !isDone ? 'warn' : ''}`;
    }
    if (engineActiveDesc && progress.description) {
      engineActiveDesc.textContent = progress.description;
    }

    if (engineFallbackBanner && engineFallbackText) {
      if (isFallback && progress.fallbackFromName) {
        engineFallbackBanner.style.display = 'flex';
        engineFallbackText.textContent = `${progress.fallbackFromName} (${progress.fallbackReason || 'limite de tokens/demanda'}) → ${isDone ? 'resposta gerada por' : 'alternando automaticamente para'} ${progress.modelName}.`;
      } else {
        engineFallbackBanner.style.display = 'none';
      }
    }

    // Atualiza também o card de carregamento em tempo real
    if (!isDone) {
      if (loadingModelBadge) {
        loadingModelBadge.textContent = `${progress.modelName} • ${progress.tierLabel || 'Gratuita'}`;
      }
      if (loadingStatusText) {
        loadingStatusText.textContent = isFallback
          ? `Limite/demanda em ${progress.fallbackFromName} — gerando diagnóstico com ${progress.modelName}...`
          : `Gerando diagnóstico com ${progress.modelName} (${progress.complexity || 'otimizado'})...`;
      }
      if (loadingFallbackNote) {
        if (isFallback && progress.fallbackFromName) {
          loadingFallbackNote.style.display = 'flex';
          loadingFallbackNote.innerHTML = `<i data-lucide="arrow-down-right" style="width:13px;height:13px;flex-shrink:0"></i><span>${escapeHtml(progress.fallbackFromName)}: ${escapeHtml(progress.fallbackReason || 'limite atingido')} → alternado para <strong>${escapeHtml(progress.modelName)}</strong></span>`;
          createLucideIcons(loadingFallbackNote);
        } else {
          loadingFallbackNote.style.display = 'none';
        }
      }
    }

    syncSelectorVisuals(getPreferredModel(), progress.modelId || null);
    syncCompactBar({
      dotCls: isDone ? 'ready' : (isFallback ? 'fallback' : 'generating'),
      prefix: isDone ? 'Gerado por:' : (isFallback ? 'Fallback IA:' : 'Gerando com:'),
      name: progress.modelName || 'Thunder IA',
      tier: progress.tierLabel || 'Gratuita',
      mode: isDone ? (getPreferredModel() === 'auto' ? 'Auto' : 'Manual') : (isFallback ? 'Fallback' : 'Gerando...'),
      latency: isDone && progress.elapsedMs ? formatDurationPt(progress.elapsedMs) : 'Ativo'
    });
  };

  const refreshModelsFromBackend = async () => {
    if (!window.api || !window.api.getGeminiModels) {
      updateEngineCardIdle();
      return;
    }
    try {
      const list = await window.api.getGeminiModels();
      if (Array.isArray(list) && list.length) {
        modelsList = list;
      }
    } catch (_) {}
    if (!isGeneratingNow) {
      updateEngineCardIdle();
    } else {
      renderQuotasPanel();
    }
  };

  // Eventos do Segmented Control (Automático | Escolha Manual | Cotas & Tokens)
  if (btnModeAuto) {
    btnModeAuto.addEventListener('click', () => {
      activeRightView = 'profiles';
      setPreferredModel('auto', true);
    });
  }
  if (btnModeManual) {
    btnModeManual.addEventListener('click', () => {
      activeRightView = 'profiles';
      if (getPreferredModel() === 'auto') {
        setPreferredModel(modelsList[0].id, true);
      } else {
        syncSegmentedTabs();
      }
    });
  }
  if (btnModeQuotas) {
    btnModeQuotas.addEventListener('click', () => {
      activeRightView = 'quotas';
      refreshModelsFromBackend();
      syncSegmentedTabs();
      renderQuotasPanel();
    });
  }
  if (btnResetPolicy) {
    btnResetPolicy.addEventListener('click', () => setPreferredModel('auto', true));
  }
  if (btnRefreshQuotas) {
    btnRefreshQuotas.addEventListener('click', async () => {
      await refreshModelsFromBackend();
      renderQuotasPanel();
      toast('info', 'Cotas Atualizadas', 'Status dos motores gratuitos sincronizado.');
    });
  }
  if (btnBackProfiles) {
    btnBackProfiles.addEventListener('click', () => {
      activeRightView = 'profiles';
      syncSegmentedTabs();
    });
  }

  // Cliques na lista de perfis (Card Direito) e nos 4 passos do Pipeline (Card Esquerdo)
  if (profileOptionsList) {
    profileOptionsList.querySelectorAll('.ai-prof-opt').forEach(opt => {
      opt.addEventListener('click', () => {
        const choice = opt.dataset.modelChoice || 'auto';
        setPreferredModel(choice, true);
      });
    });
  }
  if (pipelineStepsEl) {
    pipelineStepsEl.querySelectorAll('.ai-pipe-step').forEach(step => {
      step.addEventListener('click', () => {
        const choice = step.dataset.modelChoice;
        if (choice) setPreferredModel(choice, true);
      });
    });
  }

  // Ouve eventos de progresso/fallback em tempo real do processo principal
  if (window.api && window.api.onAiProgress) {
    window.api.onAiProgress((progress) => {
      updateEngineCardLive(progress);
    });
  }

  refreshModelsFromBackend();

  // 1. Chave Salva via Cofre Seguro do Windows (DPAPI no processo principal) + Migração automática de localStorage legado
  let keyStatusState = { hasCustomKey: false, maskedCustomKey: '', hasBundledKey: true };

  const migrateLegacyLocalStorageKey = async () => {
    try {
      const legacyKey = (localStorage.getItem('thundertools_gemini_api_key') || '').trim();
      if (legacyKey && window.api && typeof window.api.saveAiUserKey === 'function') {
        const res = await window.api.saveAiUserKey(legacyKey);
        if (res && res.success) {
          localStorage.removeItem('thundertools_gemini_api_key');
        }
      } else if (localStorage.getItem('thundertools_gemini_api_key') !== null) {
        localStorage.removeItem('thundertools_gemini_api_key');
      }
    } catch (_) {}
  };

  const applyKeyStatusUi = (st) => {
    keyStatusState = { ...keyStatusState, ...(st || {}) };
    if (apiKeyInput) {
      apiKeyInput.placeholder = keyStatusState.hasCustomKey
        ? `Chave própria protegida (${keyStatusState.maskedCustomKey || 'DPAPI'}) — cole nova para trocar ou deixe vazio e clique Salvar para voltar à integrada`
        : (keyStatusState.hasBundledKey
          ? 'Chave oficial integrada ativa (deixe em branco para usar a padrão)'
          : 'Cole sua chave gratuita do Google AI Studio aqui');
    }
    if (keyStatusPill) {
      if (keyStatusState.hasCustomKey) {
        keyStatusPill.className = 'ai-key-pill custom';
        keyStatusPill.title = `Chave própria cifrada via Windows DPAPI (${keyStatusState.maskedCustomKey || 'ativa'})`;
        keyStatusPill.innerHTML = '<i data-lucide="shield-check" style="width:11px;height:11px"></i> Própria';
      } else if (keyStatusState.hasBundledKey) {
        keyStatusPill.className = 'ai-key-pill integrated';
        keyStatusPill.title = 'Cofre local selado (AES-256-GCM) da Thunder IA ativo';
        keyStatusPill.innerHTML = '<i data-lucide="sparkles" style="width:11px;height:11px"></i> Integrada';
      } else {
        keyStatusPill.className = 'ai-key-pill custom';
        keyStatusPill.title = 'Nenhuma chave configurada';
        keyStatusPill.innerHTML = '<i data-lucide="key-round" style="width:11px;height:11px"></i> Configurar';
      }
      createLucideIcons(keyStatusPill);
    }
  };

  const updateKeyStatus = async () => {
    try {
      if (window.api && typeof window.api.getAiKeyStatus === 'function') {
        const st = await window.api.getAiKeyStatus();
        applyKeyStatusUi(st);
        return;
      }
    } catch (_) {}
    applyKeyStatusUi({ hasCustomKey: false, maskedCustomKey: '', hasBundledKey: true });
  };

  migrateLegacyLocalStorageKey().finally(() => {
    updateKeyStatus();
  });

  // 2. Monitorar Conectividade com a Internet
  const checkNet = async () => {
    if (!window.api || !window.api.checkInternetConnection) return;
    try {
      const res = await window.api.checkInternetConnection();
      if (netBadge) {
        if (res.online) {
          netBadge.className = 'ai-status-pill online';
          netBadge.title = 'Internet Conectada — Thunder IA disponível';
          netBadge.innerHTML = '<span class="status-dot"></span> <span class="status-text">Online</span>';
        } else {
          netBadge.className = 'ai-status-pill offline';
          netBadge.title = 'Sem conexão ativa com a internet';
          netBadge.innerHTML = '<span class="status-dot"></span> <span class="status-text">Offline</span>';
        }
      }
    } catch (_) {
      if (netBadge) {
        netBadge.className = 'ai-status-pill offline';
        netBadge.title = 'Sem conexão ativa com a internet';
        netBadge.innerHTML = '<span class="status-dot"></span> <span class="status-text">Offline</span>';
      }
    }
  };
  checkNet();

  // Atualiza status de rede e modelos sempre que a aba for clicada
  const iaTabBtn = document.getElementById('nav-btn-ia');
  if (iaTabBtn) {
    iaTabBtn.addEventListener('click', () => {
      checkNet();
      updateKeyStatus();
      refreshModelsFromBackend();
    });
  }

  // 3. Ações do Painel de Chave de API
  const aiStudioLink = document.getElementById('btn-ai-studio-link');
  if (aiStudioLink && aiStudioLink.dataset.wired !== 'true') {
    aiStudioLink.dataset.wired = 'true';
    aiStudioLink.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (window.api && typeof window.api.openExternalUrl === 'function') {
        window.api.openExternalUrl('https://aistudio.google.com/app/apikey');
      }
    });
  }

  if (toggleKeyBtn && keyConfigPanel) {
    toggleKeyBtn.addEventListener('click', () => {
      const isHidden = keyConfigPanel.style.display === 'none';
      keyConfigPanel.style.display = isHidden ? 'block' : 'none';
      toggleKeyBtn.classList.toggle('active', isHidden);
      createLucideIcons(keyConfigPanel);
    });
  }

  if (toggleKeyVisBtn && apiKeyInput) {
    toggleKeyVisBtn.addEventListener('click', () => {
      const isPass = apiKeyInput.type === 'password';
      apiKeyInput.type = isPass ? 'text' : 'password';
      toggleKeyVisBtn.innerHTML = isPass ? '<i data-lucide="eye-off" style="width:14px;height:14px"></i>' : '<i data-lucide="eye" style="width:14px;height:14px"></i>';
      createLucideIcons(toggleKeyVisBtn);
    });
  }

  if (saveKeyBtn && apiKeyInput) {
    saveKeyBtn.addEventListener('click', async () => {
      const key = apiKeyInput.value.trim();
      try {
        if (!window.api || typeof window.api.saveAiUserKey !== 'function') {
          toast('error', 'Cofre Indisponível', 'Reinicie o ThunderTools para ativar o cofre criptografado.');
          return;
        }
        const res = await window.api.saveAiUserKey(key);
        if (!res || !res.success) {
          toast('error', 'Erro ao Salvar Chave', res?.error || 'Não foi possível proteger a chave via Windows DPAPI.');
          return;
        }
        apiKeyInput.value = '';
        applyKeyStatusUi(res);
        toast('success', 'Chave Atualizada', key
          ? 'Chave personalizada cifrada com segurança no Windows (DPAPI)!'
          : 'Chave personalizada removida. O ThunderTools voltou para a chave oficial integrada.');
      } catch (err) {
        toast('error', 'Erro ao Salvar Chave', err.message || 'Falha ao acessar o cofre seguro.');
      }
    });
  }

  if (testKeyBtn) {
    testKeyBtn.addEventListener('click', async () => {
      const typedKey = apiKeyInput ? apiKeyInput.value.trim() : '';
      testKeyBtn.disabled = true;
      const orig = testKeyBtn.innerHTML;
      testKeyBtn.innerHTML = '<i data-lucide="loader" style="width:13px;height:13px;animation:spin 1s linear infinite"></i> Testando...';
      createLucideIcons(testKeyBtn);

      try {
        const testRes = await window.api.geminiAnalyze({
          apiKey: typedKey,
          logType: 'custom',
          preferredModel: getPreferredModel(),
          customSnippet: 'Teste rápido de conectividade do ThunderTools com a Thunder IA.'
        });

        testKeyBtn.disabled = false;
        testKeyBtn.innerHTML = orig;
        createLucideIcons(testKeyBtn);

        if (testRes.success) {
          if (typedKey && window.api && typeof window.api.saveAiUserKey === 'function') {
            const saved = await window.api.saveAiUserKey(typedKey);
            if (saved && saved.success) {
              if (apiKeyInput) apiKeyInput.value = '';
              applyKeyStatusUi(saved);
            }
          } else {
            await updateKeyStatus();
          }
          if (testRes.aiMeta?.modelsSnapshot) modelsList = testRes.aiMeta.modelsSnapshot;
          const usedName = testRes.aiMeta?.usedModelName || 'Thunder IA';
          const dt = formatDurationPt(testRes.aiMeta?.elapsedMs);
          const usingCustom = Boolean(typedKey || keyStatusState.hasCustomKey);
          toast('success', 'Thunder IA Online', `${usingCustom ? 'Chave própria (DPAPI)' : 'Chave integrada'} validada em ${dt} via ${usedName}!`);
        } else {
          toast('error', 'Falha no Teste', testRes.error || 'Não foi possível validar a chave.');
        }
      } catch (err) {
        testKeyBtn.disabled = false;
        testKeyBtn.innerHTML = orig;
        createLucideIcons(testKeyBtn);
        toast('error', 'Erro no Teste', err.message);
      }
    });
  }

  // Navega para uma aba e destaca/abre o serviço nativo recomendado do ThunderTools
  function openThunderToolsService(service) {
    if (!service || !service.aba) return;
    const targetTabBtn = document.querySelector(`.tab-btn[data-tab="${service.aba}"]`);
    if (targetTabBtn) {
      targetTabBtn.click();
    }

    setTimeout(() => {
      const tabPanel = document.getElementById(`tab-${service.aba}`);
      if (!tabPanel) return;

      let targetBtn = null;
      if (service.acaoId === 'SMART_CARE') {
        targetBtn = document.getElementById('btn-smart-care');
      } else if (service.acaoId === 'SERVICE_ORDER') {
        targetBtn = document.getElementById('btn-open-service-order');
      } else if (service.acaoId === 'RAM_INFO_MODAL') {
        targetBtn = tabPanel.querySelector('.tool-btn[data-special="ram-info"]');
      } else if (service.acaoId !== 'OPEN_PROGRAMAS_TAB') {
        const escapedCmd = (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(service.acaoId) : service.acaoId.replace(/"/g, '\\"');
        targetBtn = tabPanel.querySelector(`.tool-btn[data-cmd="${escapedCmd}"]`);
      }

      if (targetBtn) {
        targetBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetBtn.classList.remove('tt-ai-spotlight');
        void targetBtn.offsetWidth;
        targetBtn.classList.add('tt-ai-spotlight');
        setTimeout(() => targetBtn.classList.remove('tt-ai-spotlight'), 3000);

        if (service.autoOpen) {
          setTimeout(() => targetBtn.click(), 220);
          toast('info', 'Abrindo Serviço ThunderTools', `${service.nomeFerramenta} iniciado na aba ${service.abaLabel}.`);
        } else {
          toast('info', 'Ferramenta Destacada', `${service.nomeFerramenta} destacada na aba ${service.abaLabel}. Clique para executar.`);
        }
      } else {
        toast('info', `Aba ${service.abaLabel}`, `Aba ${service.abaLabel} aberta com a ferramenta recomendada.`);
      }
    }, 120);
  }

  // 4. Execução de Diagnóstico (Dispatcher Central)
  const runDiagnostic = async (logType, customSnippet = '', overrideModel = null) => {
    const preferredModel = overrideModel || getPreferredModel();
    lastRunParams = { logType, customSnippet };
    isGeneratingNow = true;

    // Exibe loading
    if (emptyStateCard) emptyStateCard.style.display = 'none';
    if (dashboardContainer) dashboardContainer.style.display = 'none';
    if (loadingCard) loadingCard.style.display = 'flex';
    if (loadingFallbackNote) loadingFallbackNote.style.display = 'none';
    if (loadingStatusText) loadingStatusText.textContent = 'Coletando e higienizando registros de diagnóstico...';
    if (loadingModelBadge) {
      const label = preferredModel === 'auto'
        ? 'Automático • Mais Forte Primeiro'
        : `${findModelMeta(preferredModel).name} • Gratuita`;
      loadingModelBadge.textContent = label;
    }
    createLucideIcons(loadingCard);

    try {
      const res = await window.api.geminiAnalyze({
        logType,
        customSnippet,
        preferredModel
      });

      isGeneratingNow = false;
      if (loadingCard) loadingCard.style.display = 'none';

      if (res.aiMeta?.modelsSnapshot) {
        modelsList = res.aiMeta.modelsSnapshot;
      } else if (res.modelsSnapshot) {
        modelsList = res.modelsSnapshot;
      }

      if (!res.success) {
        updateEngineCardIdle();
        if (emptyStateCard) emptyStateCard.style.display = 'block';
        toast('error', 'Falha no Diagnóstico IA', res.error || 'Erro desconhecido ao processar com a IA.');
        return;
      }

      const resIsOutOfScope = res.diagnosis && (
        res.diagnosis.statusGeral === 'FORA_ESCOPO'
        || res.diagnosis.categoriaProblema === 'fora_escopo'
        || res.diagnosis.tipoResposta === 'fora_escopo'
      );

      if (resIsOutOfScope) {
        updateEngineCardIdle();
        renderAiDashboard(res);
        return;
      }

      if (res.aiMeta) {
        sessionStats.requests += 1;
        sessionStats.totalTokens += Number(res.aiMeta.tokenUsage?.totalTokens || 0);
        sessionStats.lastMs = Number(res.aiMeta.elapsedMs || 0);
        updateEngineCardLive({
          phase: 'done',
          modelId: res.aiMeta.usedModelId,
          modelName: res.aiMeta.usedModelName,
          tierLabel: res.aiMeta.usedTierLabel,
          speedLabel: res.aiMeta.usedSpeedLabel,
          description: res.aiMeta.usedDescription,
          complexity: res.aiMeta.complexity?.label,
          wasFallback: res.aiMeta.wasFallback,
          fallbackFromName: res.aiMeta.fallbackFromName,
          fallbackReason: res.aiMeta.fallbackReason,
          elapsedMs: res.aiMeta.elapsedMs
        });
      }

      renderAiDashboard(res);
      const usedLabel = res.aiMeta ? `${res.aiMeta.usedModelName} (${formatDurationPt(res.aiMeta.elapsedMs)})` : 'Thunder IA';
      toast('success', 'Diagnóstico Concluído', `Gerado por ${usedLabel}.`);
      const diagSummaryParts = [
        res.diagnosis?.severidade ? `Severidade: ${res.diagnosis.severidade}` : null,
        res.diagnosis?.causaRaiz || res.diagnosis?.resumo || res.diagnosis?.explicacao || ''
      ].filter(Boolean).join(' • ');
      const diagSev = String(res.diagnosis?.severidade || '').toLowerCase();
      const diagStatus = /cr[ií]t|alta|grave|erro/.test(diagSev) ? 'warn' : 'ok';
      addToHistory(`Thunder IA (${res.aiMeta?.usedModelName || 'Gemini'}): ${res.diagnosis.titulo || 'Auditoria de Logs'}`, 'Diagnóstico Neural Thunder IA', true, 'sparkles', {
        category: 'Thunder IA',
        summary: diagSummaryParts || `Auditoria concluída por ${usedLabel}.`,
        status: diagStatus,
        durationMs: Number(res.aiMeta?.elapsedMs || 0) || null
      });
    } catch (err) {
      isGeneratingNow = false;
      updateEngineCardIdle();
      if (loadingCard) loadingCard.style.display = 'none';
      if (emptyStateCard) emptyStateCard.style.display = 'block';
      toast('error', 'Erro Inesperado', err.message);
    }
  };

  const scrollToResultArea = () => {
    const anchor = loadingCard && loadingCard.style.display !== 'none' ? loadingCard : dashboardContainer;
    if (anchor) {
      anchor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  // Botão: Varredura Automática do Sistema
  if (btnAutoScan) {
    btnAutoScan.addEventListener('click', () => {
      runDiagnostic('system-auto');
      scrollToResultArea();
    });
  }

  // Botões de Logs Rápidos
  tabEl.querySelectorAll('.btn-quick-log').forEach(btn => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.logType;
      if (type) {
        runDiagnostic(type);
        scrollToResultArea();
      }
    });
  });

  // Auto-expansão suave do textarea + botão de limpar rápido
  const btnClearInput = document.getElementById('btn-ai-clear-input');
  const syncComposerInputUi = () => {
    if (!customLogInput) return;
    customLogInput.style.height = 'auto';
    const nextH = Math.min(180, Math.max(46, customLogInput.scrollHeight));
    customLogInput.style.height = `${nextH}px`;
    if (btnClearInput) {
      btnClearInput.style.display = customLogInput.value.length > 0 ? 'inline-flex' : 'none';
    }
  };

  if (customLogInput) {
    customLogInput.addEventListener('input', syncComposerInputUi);
    syncComposerInputUi();
  }
  if (btnClearInput && customLogInput) {
    btnClearInput.addEventListener('click', () => {
      customLogInput.value = '';
      syncComposerInputUi();
      customLogInput.focus();
    });
  }

  // Botão e Atalhos do Composer Principal ("Converse com a Thunder IA")
  const submitCustomPrompt = () => {
    if (!customLogInput) return;
    const val = customLogInput.value.trim();
    if (!val) {
      toast('warning', 'Campo Vazio', 'Digite sua pergunta sobre o PC, descreva o problema ou cole um log/código de erro.');
      customLogInput.focus();
      return;
    }
    runDiagnostic('custom', val);
  };

  if (btnAnalyzeCustom && customLogInput) {
    btnAnalyzeCustom.addEventListener('click', submitCustomPrompt);
    customLogInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        submitCustomPrompt();
      }
    });
  }

  // Chips de Sugestões Rápidas para a IA
  const promptSuggestionsEl = document.getElementById('ai-prompt-suggestions');
  if (promptSuggestionsEl && customLogInput) {
    promptSuggestionsEl.querySelectorAll('.ai-sugg-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const promptText = chip.dataset.prompt;
        if (!promptText) return;
        customLogInput.value = promptText;
        syncComposerInputUi();
        customLogInput.focus();
        runDiagnostic('custom', promptText);
      });
    });
  }

  // 5. Renderização do Dashboard Rico de Resultados
  function renderAiDashboard(result) {
    if (!dashboardContainer) return;
    const diag = result.diagnosis || {};
    const aiMeta = result.aiMeta || null;

    const statusMap = {
      'CONSULTA': { cls: 'sev-consulta', icon: 'check-circle-2', label: 'RESPOSTA DIRETA' },
      'CRÍTICO': { cls: 'sev-critical', icon: 'alert-triangle', label: 'CRÍTICO' },
      'ALERTA': { cls: 'sev-alert', icon: 'alert-circle', label: 'ALERTA TÉCNICO' },
      'MODERADO': { cls: 'sev-moderate', icon: 'info', label: 'MODERADO' },
      'SAUDÁVEL': { cls: 'sev-healthy', icon: 'check-circle-2', label: 'SAUDÁVEL' },
      'FORA_ESCOPO': { cls: 'sev-scope', icon: 'compass', label: 'FORA DE ESCOPO' }
    };
    const isOutOfScope = diag.statusGeral === 'FORA_ESCOPO' || diag.categoriaProblema === 'fora_escopo' || diag.tipoResposta === 'fora_escopo';
    if (isOutOfScope) {
      dashboardContainer.innerHTML = `
        <div class="ai-out-of-scope-card" role="status" aria-live="polite">
          <div class="ai-oos-icon-wrap">
            <i data-lucide="shield-ban" style="width:22px;height:22px"></i>
          </div>
          <div class="ai-oos-content">
            <div class="ai-oos-title">Não posso responder sobre este assunto</div>
            <p class="ai-oos-text">
              A <strong>Thunder IA</strong> foi treinada exclusivamente para responder perguntas sobre o sistema Windows, hardware e manutenções do computador no ThunderTools.
            </p>
          </div>
          <button type="button" class="ai-meta-btn" id="btn-ai-clear-and-new" title="Limpar e fazer outra pergunta">
            <i data-lucide="x" style="width:13px;height:13px"></i>
            <span>Limpar</span>
          </button>
        </div>
      `;
      createLucideIcons(dashboardContainer);
      const clearOosBtn = dashboardContainer.querySelector('#btn-ai-clear-and-new');
      if (clearOosBtn) {
        clearOosBtn.addEventListener('click', () => {
          dashboardContainer.style.display = 'none';
          dashboardContainer.innerHTML = '';
          if (emptyStateCard) emptyStateCard.style.display = 'block';
          if (customLogInput) {
            customLogInput.value = '';
            customLogInput.focus();
          }
          lastRunParams = null;
        });
      }
      return;
    }

    const isDirectQuery = diag.tipoResposta === 'consulta_direta' || diag.statusGeral === 'CONSULTA';
    const currentSev = statusMap[isDirectQuery ? 'CONSULTA' : diag.statusGeral] || statusMap['MODERADO'];

    const comandos = Array.isArray(diag.comandosSugeridos) ? diag.comandosSugeridos : [];
    const servicos = Array.isArray(diag.servicosThunderTools) ? diag.servicosThunderTools : [];
    const orientacoes = Array.isArray(diag.orientacoesManuais) ? diag.orientacoesManuais : [];
    const dicasUsuario = Array.isArray(diag.dicasUsuario) ? diag.dicasUsuario : [];
    const dadosConcretos = Array.isArray(diag.dadosConcretos)
      ? diag.dadosConcretos.filter(d => d && d.rotulo && d.valor).slice(0, 6)
      : [];
    const respostaDireta = String(diag.respostaDireta || '').trim();
    const alertaEsp = diag.alertaEspecializado && typeof diag.alertaEspecializado === 'object' ? diag.alertaEspecializado : null;
    const showAdvisoryCard = !!(
      (alertaEsp && (alertaEsp.procurarAssistencia || !isDirectQuery || (alertaEsp.mensagem && alertaEsp.mensagem.trim())))
      || dicasUsuario.length
    );

    // Classificação defensiva no cliente (espelha o backend e cobre diagnósticos em cache)
    function resolveCommandSafety(cmdObj) {
      if (cmdObj && ['safe', 'caution', 'blocked'].includes(cmdObj.safetyLevel)) {
        return { level: cmdObj.safetyLevel, reason: cmdObj.safetyReason || '' };
      }
      const text = String(cmdObj?.comando || '').trim();
      const blockedChecks = [
        /\bformat(?:\.com)?\s+[a-zA-Z]:/i,
        /\bdiskpart\b/i,
        /\bbcdedit\b[\s\S]*(\/delete|\/set\b)/i,
        /\b(Clear-Disk|Format-Volume|Remove-Partition|Initialize-Disk)\b/i,
        /\bvssadmin\s+delete\s+shadows\b/i,
        /\breg\s+(delete|add)\s+["']?(HKLM|HKEY_LOCAL_MACHINE)\\(SYSTEM|SAM|SECURITY|BCD00000000)\b/i,
        /\b(shutdown(?:\.exe)?|Restart-Computer|Stop-Computer)\b/i,
        /\bdism(?:\.exe)?\b[\s\S]*\/ResetBase\b/i,
        /(?:^|\s)-(e|ec|enc|encodedcommand)\b/i,
        /\b(iex|Invoke-Expression)\b/i,
        /\b(Set-MpPreference\b[\s\S]*-Disable|netsh\b[\s\S]*advfirewall\s+set[\s\S]*state\s+off)/i
      ];
      if (blockedChecks.some(r => r.test(text))) {
        return { level: 'blocked', reason: 'Comando bloqueado pela política de segurança do ThunderTools.' };
      }
      const safeChecks = [
        /^sfc(?:\.exe)?\s+\/(scannow|verifyonly)$/i,
        /^DISM(?:\.exe)?\s+\/Online\s+\/Cleanup-Image\s+\/(CheckHealth|ScanHealth|RestoreHealth|StartComponentCleanup)$/i,
        /^chkdsk(?:\.exe)?\s+[a-zA-Z]:\s+\/scan$/i,
        /^ipconfig(?:\.exe)?\s+\/(flushdns|displaydns|all|registerdns)$/i,
        /^Clear-DnsClientCache$/i,
        /^try\s*\{\s*Stop-Service\s+-Name\s+(Spooler|wuauserv,bits)\s+-ErrorAction\s+SilentlyContinue;/i
      ];
      if (safeChecks.some(r => r.test(text))) {
        return { level: 'safe', reason: 'Comando diagnóstico/reparo padrão verificado.' };
      }
      return { level: 'caution', reason: 'Comando personalizado gerado por IA: revise e confirme antes de executar.' };
    }

    function confirmAiExecutionModal({ title, subtitle, items, warningText, confirmLabel }) {
      return new Promise((resolve) => {
        const existing = document.getElementById('ai-exec-confirm-overlay');
        if (existing) existing.remove();
        const ov = document.createElement('div');
        ov.id = 'ai-exec-confirm-overlay';
        ov.className = 'modal-overlay';
        ov.innerHTML = `
          <div class="modal" role="dialog" aria-modal="true" style="max-width:600px;width:92vw;padding:22px 24px;">
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
              <div style="width:40px;height:40px;border-radius:10px;background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);display:flex;align-items:center;justify-content:center;color:#fbbf24;flex-shrink:0;">
                <i data-lucide="shield-alert" style="width:20px;height:20px"></i>
              </div>
              <div>
                <div style="font-size:15px;font-weight:800;color:#f8fafc;">${escapeHtml(title)}</div>
                <div style="font-size:11.5px;color:#94a3b8;">${escapeHtml(subtitle)}</div>
              </div>
            </div>
            <div style="max-height:240px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;margin-bottom:12px;">
              ${items.map((it, idx) => `
                <div style="background:rgba(15,23,42,0.75);border:1px solid ${it.level === 'caution' ? 'rgba(245,158,11,0.35)' : 'rgba(56,189,248,0.25)'};border-radius:8px;padding:9px 11px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                    <span style="font-size:11.5px;font-weight:700;color:#e2e8f0;">#${idx + 1} • ${escapeHtml(it.desc || 'Comando')}</span>
                    <span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:999px;${it.level === 'safe' ? 'background:rgba(16,185,129,0.16);color:#34d399;border:1px solid rgba(16,185,129,0.35);' : 'background:rgba(245,158,11,0.16);color:#fbbf24;border:1px solid rgba(245,158,11,0.35);'}">${it.level === 'safe' ? 'Seguro' : 'Revisar'}</span>
                  </div>
                  <code style="display:block;font-size:11px;color:#7dd3fc;word-break:break-all;font-family:Consolas,monospace;">${escapeHtml(it.cmd)}</code>
                </div>
              `).join('')}
            </div>
            ${warningText ? `
              <div style="background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.28);border-radius:8px;padding:9px 12px;font-size:11.5px;color:#fde68a;line-height:1.45;margin-bottom:16px;">
                ${escapeHtml(warningText)}
              </div>
            ` : ''}
            <div style="display:flex;justify-content:flex-end;gap:8px;">
              <button type="button" class="modal-btn secondary" id="ai-confirm-cancel">Cancelar</button>
              <button type="button" class="modal-btn primary" id="ai-confirm-ok">${escapeHtml(confirmLabel || 'Confirmar Execução')}</button>
            </div>
          </div>
        `;
        document.body.appendChild(ov);
        createLucideIcons(ov);
        const close = (val) => { ov.remove(); resolve(val); };
        ov.querySelector('#ai-confirm-cancel').addEventListener('click', () => close(false));
        ov.querySelector('#ai-confirm-ok').addEventListener('click', () => close(true));
        ov.addEventListener('click', (e) => { if (e.target === ov) close(false); });
      });
    }

    const enrichedCommands = comandos.map((cmdObj) => {
      const safety = resolveCommandSafety(cmdObj);
      return { ...cmdObj, safetyLevel: safety.level, safetyReason: safety.reason };
    });
    const runnableCommandsCount = enrichedCommands.filter(c => c.safetyLevel !== 'blocked').length;

    const alertLevelCls = alertaEsp?.procurarAssistencia
      ? 'level-critical'
      : (alertaEsp?.nivel === 'critico' ? 'level-critical' : (alertaEsp?.nivel === 'atencao' ? 'level-warn' : 'level-info'));

    const alertIconName = alertaEsp?.procurarAssistencia
      ? 'wrench'
      : (alertaEsp?.nivel === 'critico' ? 'alert-octagon' : (alertaEsp?.nivel === 'atencao' ? 'lightbulb' : 'info'));

    const fallbackTrailHtml = aiMeta && aiMeta.wasFallback
      ? `
        <div class="ai-used-fallback-note">
          <i data-lucide="arrow-down-right" style="width:13px;height:13px;flex-shrink:0;"></i>
          <span>
            <strong>Fallback automático:</strong>
            ${escapeHtml(aiMeta.fallbackFromName || 'Modelo superior')} (${escapeHtml(aiMeta.fallbackReason || 'limite de tokens/demanda')})
            → gerado por <strong>${escapeHtml(aiMeta.usedModelName)}</strong>.
          </span>
        </div>
      `
      : '';

    const technicalDeepDiveHtml = !isOutOfScope ? `
      <!-- DETALHAMENTO TÉCNICO + IMPACTO -->
      ${(!isDirectQuery || (diag.explicacaoTecnica && diag.explicacaoTecnica.length > 25)) ? `
      <div class="ai-details-grid">
        <div class="ai-info-card">
          <div class="ai-card-title">
            <i data-lucide="cpu" style="width:15px;height:15px;color:#818cf8"></i>
            ${isDirectQuery ? 'Detalhes Técnicos do Hardware / Sistema' : 'Detalhamento Técnico do Subsistema'}
          </div>
          <div class="ai-card-body">
            ${escapeHtml(diag.explicacaoTecnica || 'Subsistema operando com integridade nominal.')}
          </div>
        </div>

        <div class="ai-info-card">
          <div class="ai-card-title">
            <i data-lucide="activity" style="width:15px;height:15px;color:#f59e0b"></i>
            ${isDirectQuery ? 'O Que Isso Significa na Prática' : 'Impacto no Desempenho e Estabilidade'}
          </div>
          <div class="ai-card-body">
            ${escapeHtml(diag.impactoSistema || 'Nenhum impacto adverso observado.')}
          </div>
        </div>
      </div>
      ` : ''}

      <!-- ORIENTAÇÕES MANUAIS (SE HOUVER) -->
      ${orientacoes.length ? `
        <div class="ai-guidelines-card">
          <div class="ai-guidelines-header">
            <div class="ai-guidelines-icon-box">
              <i data-lucide="shield-check" style="width:15px;height:15px"></i>
            </div>
            <div class="ai-guidelines-title">Orientações Práticas de Acompanhamento</div>
          </div>
          <div class="ai-guidelines-list">
            ${orientacoes.map(o => `
              <div class="ai-guide-item">
                <i data-lucide="chevron-right" style="width:13px;height:13px;color:#38bdf8;flex-shrink:0;margin-top:2px;"></i>
                <span>${escapeHtml(o)}</span>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <!-- SÍNTESE PARA ORDEM DE SERVIÇO / LAUDO TÉCNICO -->
      ${(!isDirectQuery || (diag.textoParaLaudo && diag.textoParaLaudo.trim().length > 15)) ? `
      <div class="ai-laudo-card">
        <div class="ai-laudo-header">
          <div>
            <div class="ai-laudo-title">
              <i data-lucide="file-text" style="width:15px;height:15px;color:#c084fc"></i>
              Síntese Formatada para a Ordem de Serviço
            </div>
            <div class="ai-laudo-sub">Texto técnico pronto para copiar ou anexar ao Laudo Oficial</div>
          </div>
          <div class="ai-laudo-actions" style="display:flex; gap:8px;">
            <button type="button" class="ai-btn-laudo secondary" id="btn-copy-laudo-text">
              <i data-lucide="copy" style="width:13px;height:13px"></i> Copiar Texto
            </button>
            <button type="button" class="ai-btn-laudo primary" id="btn-send-to-so">
              <i data-lucide="clipboard-check" style="width:13px;height:13px"></i> Inserir no Laudo
            </button>
          </div>
        </div>
        <div class="ai-laudo-content" id="ai-laudo-text-content">
          ${escapeHtml(diag.textoParaLaudo || 'Equipamento auditado via Thunder IA no ThunderTools. Não foram encontradas corrupções nos arquivos de sistema.')}
        </div>
      </div>
      ` : ''}
    ` : '';

    const hasDeepDive = technicalDeepDiveHtml.trim().length > 0;
    const modelSignature = aiMeta
      ? `${aiMeta.usedModelName || 'Thunder IA'}${aiMeta.elapsedMs ? ` · ${formatDurationPt(aiMeta.elapsedMs)}` : ''}`
      : 'Thunder IA';

    dashboardContainer.innerHTML = `
      <!-- 1. CARD PRINCIPAL UNIFICADO: RESPOSTA DIRETA, KPIs REAIS & AÇÕES SEM DUPLICAÇÃO -->
      <div class="ai-result-banner ${currentSev.cls}">
        <div class="ai-result-meta-bar">
          <div class="ai-result-meta-left">
            <div class="ai-sev-badge">
              <i data-lucide="${currentSev.icon}" style="width:14px;height:14px"></i>
              <span>${currentSev.label}</span>
            </div>
            <span class="ai-result-model-sig" title="${escapeHtml(aiMeta?.usedDescription || 'Motor gratuito Google Gemini')}">
              <i data-lucide="sparkles" style="width:11px;height:11px"></i>
              <span>${escapeHtml(modelSignature)}</span>
            </span>
          </div>
          <div class="ai-result-meta-actions">
            ${respostaDireta ? `
              <button type="button" class="ai-meta-btn" id="btn-ai-copy-answer" title="Copiar resposta direta e dados medidos">
                <i data-lucide="copy" style="width:12px;height:12px"></i>
                <span>Copiar</span>
              </button>
            ` : ''}
            ${lastRunParams ? `
              <button type="button" class="ai-meta-btn" id="btn-ai-rerun-selected" title="Reanalisar com o modelo de IA selecionado no topo">
                <i data-lucide="refresh-cw" style="width:12px;height:12px"></i>
                <span>Reanalisar</span>
              </button>
            ` : ''}
            <button type="button" class="ai-meta-btn danger" id="btn-ai-clear-and-new" title="Limpar resposta atual">
              <i data-lucide="x" style="width:12px;height:12px"></i>
              <span>Limpar</span>
            </button>
          </div>
        </div>

        ${fallbackTrailHtml}

        <div class="ai-result-body-split">
          <div class="ai-banner-left" style="width:100%;">
            <div class="ai-diag-title">${escapeHtml(diag.titulo || 'Resposta da Thunder IA')}</div>
            ${respostaDireta ? `
              <div class="ai-direct-answer-box">
                ${escapeHtml(respostaDireta)}
              </div>
            ` : ''}
            ${dadosConcretos.length ? `
              <div class="ai-concrete-facts-grid">
                ${dadosConcretos.map(d => `
                  <div class="ai-fact-chip">
                    <span class="ai-fact-label">${escapeHtml(d.rotulo)}</span>
                    <strong class="ai-fact-value">${escapeHtml(d.valor)}</strong>
                  </div>
                `).join('')}
              </div>
            ` : ''}
            ${(!isDirectQuery && diag.causaRaiz) ? `
              <div class="ai-diag-rootcause" style="${respostaDireta ? 'margin-top:8px;' : ''}">
                <strong>${isOutOfScope ? 'Aviso:' : 'Causa Raiz:'}</strong> ${escapeHtml(diag.causaRaiz)}
              </div>
            ` : ''}
          </div>
          ${(!isOutOfScope && !isDirectQuery) ? `
            <div class="ai-banner-right">
              <div class="ai-kpi-chip">
                <span class="kpi-tag">Código / ID:</span>
                <span class="kpi-val mono">${escapeHtml(diag.codigoErro || 'N/A')}</span>
              </div>
              <div class="ai-kpi-chip">
                <span class="kpi-tag">Reinicialização:</span>
                <span class="kpi-val">${diag.requerReinicializacao ? 'Recomendada' : 'Não necessária'}</span>
              </div>
              <div class="ai-kpi-chip">
                <span class="kpi-tag">Fonte Auditada:</span>
                <span class="kpi-val">${escapeHtml(result.logTitle || result.logType)}</span>
              </div>
            </div>
          ` : ''}
        </div>
      </div>

      <!-- 2. PLANO DE AÇÃO IMEDIATO: SERVIÇOS THUNDERTOOLS & COMANDOS TERMINAL -->
      ${(!isOutOfScope && servicos.length) ? `
        <div class="ai-services-card">
          <div class="ai-services-header">
            <div class="ai-services-title">
              <i data-lucide="layers" style="width:15px;height:15px;color:#a78bfa"></i>
              Ações Recomendadas no ThunderTools
            </div>
            <div class="ai-services-sub">Abra diretamente a ferramenta integrada certa para este caso</div>
          </div>
          <div class="ai-services-grid">
            ${servicos.map((svc, idx) => `
              <div class="ai-service-item">
                <div class="ai-service-item-top">
                  <span class="ai-service-tab-pill">${escapeHtml(svc.abaLabel || svc.aba)}</span>
                  <strong class="ai-service-name">${escapeHtml(svc.nomeFerramenta)}</strong>
                </div>
                <div class="ai-service-motivo">${escapeHtml(svc.motivo)}</div>
                <button type="button" class="ai-service-open-btn" data-svc-index="${idx}">
                  <i data-lucide="arrow-up-right" style="width:13px;height:13px"></i>
                  <span>${svc.autoOpen ? 'Abrir Ferramenta' : 'Ir para a Aba'}</span>
                </button>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${(!isOutOfScope && (!isDirectQuery || enrichedCommands.length > 0)) ? `
      <div class="ai-action-plan-card">
        <div class="ai-plan-header">
          <div>
            <div class="ai-plan-title">
              <i data-lucide="terminal" style="width:16px;height:16px;color:#34d399"></i>
              Comandos de Reparo (Terminal Windows)
            </div>
            <div class="ai-plan-sub">Auditados pelo filtro de segurança antes da execução como Administrador</div>
          </div>
          ${runnableCommandsCount > 1 ? `
            <button type="button" class="ai-btn-batch-exec" id="btn-ai-exec-all">
              <i data-lucide="zap" style="width:13px;height:13px"></i> Executar Todos (com Revisão)
            </button>
          ` : ''}
        </div>

        <div class="ai-commands-list">
          ${enrichedCommands.length ? enrichedCommands.map((cmdObj, i) => {
            const rawCmd = (cmdObj.comando || '').trim();
            const isPs = /^try\s*\{/i.test(rawCmd) || /^[a-zA-Z]+-[a-zA-Z]+\b/.test(rawCmd) || cmdObj.tipo === 'powershell';
            const safeType = (!/^try\s*\{/i.test(rawCmd) && (/\s(&&|\|\|)\s/.test(rawCmd) || /^(sfc|dism|chkdsk|ipconfig|ping|tracert|net|reg|cleanmgr|del|rd|ren|md|copy|xcopy|robocopy|taskkill|sc|netsh|w32tm|gpupdate)\b/i.test(rawCmd))) ? 'cmd' : (isPs ? 'powershell' : (cmdObj.tipo || 'cmd'));
            const lvl = cmdObj.safetyLevel;
            const badgeHtml = lvl === 'safe'
              ? '<span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(16,185,129,0.15);color:#34d399;border:1px solid rgba(16,185,129,0.35);">Seguro</span>'
              : (lvl === 'blocked'
                ? '<span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(239,68,68,0.16);color:#f87171;border:1px solid rgba(239,68,68,0.4);">Bloqueado</span>'
                : '<span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(245,158,11,0.16);color:#fbbf24;border:1px solid rgba(245,158,11,0.38);">Confirmar</span>');
            return `
            <div class="ai-cmd-row" data-cmd="${escapeHtml(rawCmd)}" data-cmd-type="${safeType}" data-cmd-index="${i}" data-safety="${lvl}" data-safety-reason="${escapeHtml(cmdObj.safetyReason || '')}" data-cmd-desc="${escapeHtml(cmdObj.descricao || 'Comando de Reparo')}">
              <div class="ai-cmd-meta">
                <span class="ai-cmd-num">#${i + 1}</span>
                <span class="ai-cmd-type-tag ${safeType === 'powershell' ? 'ps' : 'cmd'}">${safeType.toUpperCase()}</span>
                ${badgeHtml}
                <span class="ai-cmd-desc">${escapeHtml(cmdObj.descricao || 'Comando de Reparo')}</span>
              </div>
              <div class="ai-cmd-code-box">
                <code>${escapeHtml(rawCmd)}</code>
                <div class="ai-cmd-actions">
                  <button type="button" class="ai-cmd-btn btn-copy" title="Copiar Comando">
                    <i data-lucide="copy" style="width:13px;height:13px"></i> Copiar
                  </button>
                  <button type="button" class="ai-cmd-btn btn-exec" ${lvl === 'blocked' ? 'disabled style="opacity:0.45;cursor:not-allowed;" title="Bloqueado pela política de segurança"' : (lvl === 'caution' ? 'title="Revisar e confirmar antes de executar"' : 'title="Executar este comando no ThunderTools"')}>
                    <i data-lucide="${lvl === 'blocked' ? 'shield-off' : 'play'}" style="width:13px;height:13px"></i> ${lvl === 'blocked' ? 'Bloqueado' : 'Executar'}
                  </button>
                </div>
              </div>
              ${lvl === 'blocked' ? `
                <div style="margin-top:6px;padding:7px 10px;border-radius:7px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.3);color:#fca5a5;font-size:11px;">
                  <strong>Proteção ativa:</strong> ${escapeHtml(cmdObj.safetyReason || 'Este comando apresenta risco elevado ao sistema operacional e foi bloqueado.')}
                </div>
              ` : ''}

              <!-- BARRA DE STATUS / PROGRESSO LOGO ABAIXO DO COMANDO -->
              <div class="ai-cmd-status-bar-container" id="ai-cmd-status-${i}">
                <div class="ai-cmd-status-header">
                  <div class="ai-cmd-status-lead">
                    <span class="ai-cmd-status-dot ${lvl === 'blocked' ? 'error' : 'idle'}"></span>
                    <span class="ai-cmd-status-label">${lvl === 'blocked' ? 'Bloqueado por segurança' : (lvl === 'caution' ? 'Requer confirmação manual' : 'Pronto para execução')}</span>
                  </div>
                  <span class="ai-cmd-status-percentage ${lvl === 'blocked' ? 'error' : 'idle'}"><span class="status-micro-dot"></span> <span class="pct-val">${lvl === 'blocked' ? 'Bloq.' : '0%'}</span></span>
                </div>
                <div class="ai-cmd-progress-track">
                  <div class="ai-cmd-progress-fill" style="width: 0%;"></div>
                </div>
                <div class="ai-cmd-status-log" style="display: none;"></div>
              </div>
            </div>
          `;}).join('') : `
            <div style="font-size:12.5px;color:#94a3b8;padding:10px;text-align:center;">
              Nenhuma intervenção por linha de comando necessária. Os subsistemas inspecionados estão operacionais.
            </div>
          `}
        </div>
      </div>
      ` : ''}

      <!-- 3. ORIENTAÇÃO CONTEXTUAL & DICAS PRÁTICAS -->
      ${showAdvisoryCard ? `
        <div class="ai-advisory-card ${alertLevelCls}">
          ${(alertaEsp && alertaEsp.mensagem && alertaEsp.mensagem.trim()) ? `
            <div class="ai-advisory-header">
              <div class="ai-advisory-icon-box">
                <i data-lucide="${alertIconName}" style="width:17px;height:17px"></i>
              </div>
              <div class="ai-advisory-head-text">
                <div class="ai-advisory-title-row">
                  <span class="ai-advisory-title">${escapeHtml(alertaEsp.titulo || 'Nota Técnica para Este Caso')}</span>
                  ${alertaEsp.procurarAssistencia ? `
                    <span class="ai-specialist-pill">
                      <i data-lucide="shield-alert" style="width:11px;height:11px"></i>
                      Recomendação: Assistência Técnica Especializada
                    </span>
                  ` : ''}
                </div>
                <div class="ai-advisory-msg">${escapeHtml(alertaEsp.mensagem || '')}</div>
              </div>
            </div>
          ` : ''}
          ${dicasUsuario.length ? `
            <div class="ai-user-tips-block" style="${!(alertaEsp && alertaEsp.mensagem && alertaEsp.mensagem.trim()) ? 'padding-top:0;border-top:none;' : ''}">
              <div class="ai-user-tips-label">
                <i data-lucide="lightbulb" style="width:13px;height:13px"></i>
                <span>Dicas práticas para o seu caso</span>
              </div>
              <div class="ai-user-tips-grid">
                ${dicasUsuario.map(tip => `
                  <div class="ai-user-tip-item">
                    <i data-lucide="check-circle-2" style="width:13px;height:13px;flex-shrink:0;margin-top:2px;"></i>
                    <span>${escapeHtml(tip)}</span>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      ` : ''}

      <!-- 4. DETALHES TÉCNICOS & LAUDO (RECOLHÍVEL EM CONSULTA DIRETA PARA MANTER FOCO LIMPO) -->
      ${hasDeepDive ? (isDirectQuery ? `
        <details class="ai-deep-details">
          <summary class="ai-deep-details-summary">
            <span class="ai-deep-details-left">
              <i data-lucide="file-text" style="width:14px;height:14px"></i>
              <span>Ver detalhes técnicos, orientações e texto para Ordem de Serviço</span>
            </span>
            <i data-lucide="chevron-down" class="ai-deep-chevron" style="width:15px;height:15px"></i>
          </summary>
          <div class="ai-deep-details-body">
            ${technicalDeepDiveHtml}
          </div>
        </details>
      ` : technicalDeepDiveHtml) : ''}
    `;

    dashboardContainer.style.display = 'flex';
    createLucideIcons(dashboardContainer);

    // Botão: Copiar Resposta Direta + Dados Concretos
    const btnCopyAnswer = dashboardContainer.querySelector('#btn-ai-copy-answer');
    if (btnCopyAnswer) {
      btnCopyAnswer.addEventListener('click', () => {
        const factsText = dadosConcretos.length
          ? '\n\n' + dadosConcretos.map(d => `• ${d.rotulo}: ${d.valor}`).join('\n')
          : '';
        const payload = `${diag.titulo ? diag.titulo + '\n' : ''}${respostaDireta}${factsText}`.trim();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(payload).then(() => {
            toast('success', 'Resposta Copiada', 'Resumo direto e dados de hardware copiados.');
          }).catch(() => {});
        }
      });
    }

    // Botão: Reanalisar usando a IA atualmente selecionada no topo
    const btnRerun = dashboardContainer.querySelector('#btn-ai-rerun-selected');
    if (btnRerun && lastRunParams) {
      btnRerun.addEventListener('click', () => {
        runDiagnostic(lastRunParams.logType, lastRunParams.customSnippet);
      });
    }

    // Botões dos Serviços Nativos do ThunderTools
    dashboardContainer.querySelectorAll('.ai-service-open-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.svcIndex);
        const svc = servicos[idx];
        if (svc) openThunderToolsService(svc);
      });
    });

    // Botão de Limpar Resposta Atual
    const btnClearNew = dashboardContainer.querySelector('#btn-ai-clear-and-new');
    if (btnClearNew) {
      btnClearNew.addEventListener('click', () => {
        dashboardContainer.style.display = 'none';
        if (emptyStateCard) emptyStateCard.style.display = 'block';
        if (customLogInput) {
          customLogInput.value = '';
          syncComposerInputUi();
          customLogInput.focus();
        }
        localStorage.removeItem('thundertools_pending_ai_notes');
        updateEngineCardIdle();
        toast('info', 'Tela Limpa', 'Pronto para uma nova pergunta ou diagnóstico.');
      });
    }

    // Função para Executar Comando e Atualizar a Status Bar em Tempo Real
    async function executeSingleCommand(row, cmd, opts = {}) {
      if (!row) return { success: false };
      const safetyLevel = row.dataset.safety || 'caution';
      const safetyReason = row.dataset.safetyReason || '';
      if (safetyLevel === 'blocked') {
        toast('error', 'Comando Bloqueado', safetyReason || 'Este comando foi bloqueado pela política de segurança do ThunderTools.');
        return { success: false, blocked: true };
      }

      const rawType = row.dataset.cmdType || 'cmd';
      const cleanCmd = (cmd || row.dataset.cmd || '').trim();
      const isPs = /^try\s*\{/i.test(cleanCmd) || /^[a-zA-Z]+-[a-zA-Z]+\b/.test(cleanCmd) || rawType === 'powershell';
      const cmdType = (!/^try\s*\{/i.test(cleanCmd) && (/\s(&&|\|\|)\s/.test(cleanCmd) || /^(sfc|dism|chkdsk|ipconfig|ping|tracert|net|reg|cleanmgr|del|rd|ren|md|copy|xcopy|robocopy|taskkill|sc|netsh|w32tm|gpupdate)\b/i.test(cleanCmd))) ? 'cmd' : (isPs ? 'powershell' : rawType);
      const execBtn = row.querySelector('.btn-exec');
      const statusContainer = row.querySelector('.ai-cmd-status-bar-container');
      const dot = statusContainer?.querySelector('.ai-cmd-status-dot');
      const label = statusContainer?.querySelector('.ai-cmd-status-label');
      const percentage = statusContainer?.querySelector('.ai-cmd-status-percentage');
      const fill = statusContainer?.querySelector('.ai-cmd-progress-fill');
      const logEl = statusContainer?.querySelector('.ai-cmd-status-log');

      // Se já estiver rodando e o usuário clicar no botão de cancelar
      if (row.dataset.running === 'true') {
        if (window.api && window.api.cancelCommand) {
          window.api.cancelCommand();
        }
        if (label) label.textContent = 'Cancelando execução...';
        if (execBtn) {
          execBtn.disabled = true;
          execBtn.innerHTML = '<i data-lucide="loader" style="width:12px;height:12px;animation:spin 1s linear infinite"></i> Cancelando...';
          createLucideIcons(execBtn);
        }
        return { success: false, cancelled: true };
      }

      // Exigir confirmação explícita para comandos "caution" quando executados individualmente
      if (safetyLevel === 'caution' && !opts.skipConfirm) {
        const ok = await confirmAiExecutionModal({
          title: 'Confirmar Comando Sugerido pela IA',
          subtitle: 'Este comando será executado com privilégios de Administrador.',
          items: [{ cmd: cleanCmd, desc: row.dataset.cmdDesc || 'Comando personalizado', level: 'caution' }],
          warningText: safetyReason || 'Revise cuidadosamente o comando acima antes de autorizar a execução.',
          confirmLabel: 'Autorizar e Executar'
        });
        if (!ok) {
          return { success: false, cancelled: true };
        }
      }

      row.dataset.running = 'true';

      if (execBtn) {
        execBtn.disabled = false;
        execBtn.className = 'ai-cmd-btn btn-exec btn-cancel-exec';
        execBtn.title = 'Clique para cancelar este comando';
        execBtn.innerHTML = '<i data-lucide="square" style="width:12px;height:12px"></i> Cancelar';
        createLucideIcons(execBtn);
      }

      const updatePercentageBadge = (text, iconName = null, stateClass = 'running', isSpin = false) => {
        if (!percentage) return;
        percentage.className = `ai-cmd-status-percentage ${stateClass}`;
        if (iconName) {
          percentage.innerHTML = `<i data-lucide="${iconName}" style="width:11px;height:11px;${isSpin ? 'animation:spin 1s linear infinite' : ''}"></i> <span class="pct-val">${escapeHtml(text)}</span>`;
          createLucideIcons(percentage);
        } else {
          percentage.innerHTML = `<span class="status-micro-dot"></span> <span class="pct-val">${escapeHtml(text)}</span>`;
        }
      };

      if (statusContainer) {
        statusContainer.className = 'ai-cmd-status-bar-container running';
        if (dot) dot.className = 'ai-cmd-status-dot running';
        if (label) label.textContent = cmdType === 'powershell' ? 'Executando cmdlet no PowerShell...' : 'Executando comando no CMD...';
        updatePercentageBadge('Iniciando...', 'loader', 'running', true);
        if (fill) fill.style.width = '12%';
        if (logEl) {
          logEl.style.display = 'none';
          logEl.className = 'ai-cmd-status-log';
          logEl.textContent = '';
        }
      }

      const trackingId = 'ai-cmd-' + Date.now() + '-' + Math.random().toString(36).substr(2, 5);
      let simulatedProgress = 12;
      let realProgressReceived = false;

      // Animação suave caso o comando não emita porcentagens explicitamente
      const simInterval = setInterval(() => {
        if (!realProgressReceived && simulatedProgress < 85) {
          simulatedProgress += Math.max(1, Math.round((85 - simulatedProgress) * 0.12));
          if (fill) fill.style.width = `${simulatedProgress}%`;
          updatePercentageBadge(`${simulatedProgress}%`, 'loader', 'running', true);
        }
      }, 350);

      // Ouvinte de progresso e saída de terminal em tempo real
      const removeProgressListener = (window.api && window.api.onCommandProgress) ? window.api.onCommandProgress((data) => {
        if (data.id !== trackingId) return;

        if (data.percent !== null && data.percent !== undefined) {
          realProgressReceived = true;
          const p = Math.min(100, Math.max(0, Math.round(data.percent)));
          if (fill) fill.style.width = `${p}%`;
          updatePercentageBadge(`${p}%`, 'loader', 'running', true);
        }

        if (data.message && label) {
          const cleanMsg = data.message.replace(/[\r\n]+/g, ' ').trim();
          if (cleanMsg) {
            label.textContent = cleanMsg.length > 55 ? cleanMsg.substring(0, 52) + '...' : cleanMsg;
          }
        }

        if (data.chunk && logEl) {
          logEl.style.display = 'block';
          const lines = data.chunk.trim().split(/[\r\n]+/).filter(Boolean);
          if (lines.length) {
            logEl.textContent = lines.slice(-4).join('\n');
            logEl.scrollTop = logEl.scrollHeight;
          }
        }
      }) : null;

      try {
        const runRes = (window.api && window.api.runTrackedCommand)
          ? await window.api.runTrackedCommand(cleanCmd, trackingId, { type: cmdType, source: 'ai' })
          : await window.api.runCommand(cleanCmd, { type: cmdType, source: 'ai' });

        clearInterval(simInterval);
        if (removeProgressListener) removeProgressListener();

        row.dataset.running = 'false';
        if (execBtn) {
          execBtn.disabled = false;
          execBtn.className = 'ai-cmd-btn btn-exec';
          execBtn.title = 'Executar este comando no ThunderTools';
        }

        if (runRes && runRes.blocked) {
          if (statusContainer) {
            statusContainer.className = 'ai-cmd-status-bar-container error';
            if (dot) dot.className = 'ai-cmd-status-dot error';
            if (label) label.textContent = 'Bloqueado pela proteção do sistema';
            updatePercentageBadge('Bloqueado', 'shield-off', 'error');
            if (fill) fill.style.width = '100%';
            if (logEl) {
              logEl.style.display = 'block';
              logEl.className = 'ai-cmd-status-log error';
              logEl.textContent = (runRes.output || 'Comando bloqueado por política de segurança.').trim();
            }
          }
          if (execBtn) {
            execBtn.disabled = true;
            execBtn.innerHTML = '<i data-lucide="shield-off" style="width:13px;height:13px;color:#f87171"></i> Bloqueado';
            createLucideIcons(execBtn);
          }
          toast('error', 'Comando Bloqueado', runRes.output || 'Comando bloqueado por segurança.');
          return { success: false, blocked: true };
        }

        if (runRes && runRes.cancelled) {
          if (statusContainer) {
            statusContainer.className = 'ai-cmd-status-bar-container cancelled';
            if (dot) dot.className = 'ai-cmd-status-dot cancelled';
            if (label) label.textContent = 'Operação cancelada pelo usuário';
            updatePercentageBadge('Cancelado', 'slash', 'cancelled');
            if (fill) fill.style.width = '100%';
            if (logEl) {
              logEl.style.display = 'block';
              logEl.className = 'ai-cmd-status-log';
              logEl.textContent = 'Execução interrompida a pedido do usuário.';
            }
          }
          if (execBtn) {
            execBtn.innerHTML = '<i data-lucide="play" style="width:13px;height:13px"></i> Executar';
            createLucideIcons(execBtn);
          }
          toast('warning', 'Comando Cancelado', 'A execução do comando foi interrompida com segurança.');
          return { success: false, cancelled: true };
        }

        if (runRes && runRes.timedOut) {
          if (statusContainer) {
            statusContainer.className = 'ai-cmd-status-bar-container error';
            if (dot) dot.className = 'ai-cmd-status-dot error';
            if (label) label.textContent = 'Tempo limite excedido (timeout de segurança)';
            updatePercentageBadge('Timeout', 'clock', 'error');
            if (fill) fill.style.width = '100%';
            if (logEl) {
              logEl.style.display = 'block';
              logEl.className = 'ai-cmd-status-log error';
              logEl.textContent = (runRes.output || 'O comando excedeu o tempo limite seguro e foi interrompido para evitar travamentos.').trim();
            }
          }
          if (execBtn) {
            execBtn.innerHTML = '<i data-lucide="clock" style="width:13px;height:13px;color:#f87171"></i> Timeout';
            createLucideIcons(execBtn);
          }
          toast('error', 'Tempo Limite Excedido', 'O comando demorou mais que o esperado e foi finalizado por segurança.');
          return { success: false, timedOut: true };
        }

        if (runRes && runRes.success) {
          if (statusContainer) {
            statusContainer.className = 'ai-cmd-status-bar-container success';
            if (dot) dot.className = 'ai-cmd-status-dot success';
            if (label) label.textContent = 'Concluído com sucesso!';
            updatePercentageBadge('100%', 'check-circle-2', 'success');
            if (fill) fill.style.width = '100%';
            if (logEl) {
              const out = (runRes.output || '').trim();
              if (out) {
                logEl.style.display = 'block';
                logEl.className = 'ai-cmd-status-log success';
                logEl.textContent = out.split(/[\r\n]+/).slice(-4).join('\n');
              }
            }
          }

          if (execBtn) {
            execBtn.innerHTML = '<i data-lucide="check-circle-2" style="width:13px;height:13px;color:#34d399"></i> Concluído';
            createLucideIcons(execBtn);
          }

          toast('success', 'Comando Executado', `Executado com êxito: ${cmd}`);
          const lastOutLines = (runRes.output || '').trim().split(/[\r\n]+/).filter(Boolean).slice(-2).join(' | ');
          addToHistory(`Thunder IA: ${cmd.slice(0, 45)}`, cmd, true, 'terminal', {
            category: 'Thunder IA',
            summary: lastOutLines || 'Comando corretivo recomendado pela Thunder IA concluído com êxito.',
            status: 'ok'
          });
          return { success: true, runRes };
        } else {
          if (statusContainer) {
            statusContainer.className = 'ai-cmd-status-bar-container error';
            if (dot) dot.className = 'ai-cmd-status-dot error';
            if (label) label.textContent = 'Falha na execução do comando';
            updatePercentageBadge('Falha', 'alert-circle', 'error');
            if (fill) fill.style.width = '100%';
            if (logEl) {
              logEl.style.display = 'block';
              logEl.className = 'ai-cmd-status-log error';
              logEl.textContent = (runRes?.output || 'Erro na execução. Verifique privilégios ou parâmetros.').trim();
            }
          }

          if (execBtn) {
            execBtn.innerHTML = '<i data-lucide="alert-triangle" style="width:13px;height:13px;color:#f87171"></i> Falhou';
            createLucideIcons(execBtn);
          }

          toast('error', 'Falha no Comando', runRes?.output || 'Erro na execução.');
          const errSnippet = (runRes?.output || 'Falha na execução do comando recomendado pela IA.').trim().split(/[\r\n]+/).filter(Boolean).slice(-2).join(' | ');
          addToHistory(`Thunder IA (Falha): ${cmd.slice(0, 45)}`, cmd, false, 'terminal', {
            category: 'Thunder IA',
            summary: errSnippet,
            status: 'fail'
          });
          return { success: false, runRes };
        }
      } catch (err) {
        clearInterval(simInterval);
        if (removeProgressListener) removeProgressListener();

        row.dataset.running = 'false';
        if (execBtn) {
          execBtn.disabled = false;
          execBtn.className = 'ai-cmd-btn btn-exec';
          execBtn.innerHTML = '<i data-lucide="alert-triangle" style="width:13px;height:13px;color:#f87171"></i> Falhou';
          createLucideIcons(execBtn);
        }

        if (statusContainer) {
          statusContainer.className = 'ai-cmd-status-bar-container error';
          if (dot) dot.className = 'ai-cmd-status-dot error';
          if (label) label.textContent = 'Erro inesperado';
          updatePercentageBadge('Erro', 'alert-circle');
          if (fill) fill.style.width = '100%';
          if (logEl) {
            logEl.style.display = 'block';
            logEl.className = 'ai-cmd-status-log error';
            logEl.textContent = err.message || 'Erro durante a execução.';
          }
        }

        toast('error', 'Erro', err.message);
        return { success: false, error: err };
      }
    }

    // Eventos dos Comandos Individuais
    dashboardContainer.querySelectorAll('.ai-cmd-row').forEach(row => {
      const cmd = row.dataset.cmd;
      const copyBtn = row.querySelector('.btn-copy');
      const execBtn = row.querySelector('.btn-exec');

      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(cmd);
            const orig = copyBtn.innerHTML;
            copyBtn.innerHTML = '<i data-lucide="check" style="width:13px;height:13px;color:#34d399"></i> Copiado!';
            createLucideIcons(copyBtn);
            setTimeout(() => { copyBtn.innerHTML = orig; createLucideIcons(copyBtn); }, 2000);
          } catch (_) {}
        });
      }

      if (execBtn) {
        execBtn.addEventListener('click', async () => {
          await executeSingleCommand(row, cmd);
        });
      }
    });

    // Executar Todos os Comandos em Lote (sempre exige revisão e pula comandos bloqueados)
    const batchExecBtn = dashboardContainer.querySelector('#btn-ai-exec-all');
    if (batchExecBtn && enrichedCommands.length) {
      batchExecBtn.addEventListener('click', async () => {
        const rows = dashboardContainer.querySelectorAll('.ai-cmd-row');
        const runnableEntries = [];
        let skippedBlocked = 0;

        enrichedCommands.forEach((item, i) => {
          if (item.safetyLevel === 'blocked') {
            skippedBlocked++;
            return;
          }
          runnableEntries.push({ item, row: rows[i], index: i });
        });

        if (!runnableEntries.length) {
          toast('error', 'Nenhum Comando Permitido', 'Todos os comandos sugeridos foram bloqueados pela política de segurança.');
          return;
        }

        const hasCaution = runnableEntries.some(e => e.item.safetyLevel === 'caution');
        const confirmedBatch = await confirmAiExecutionModal({
          title: `Confirmar Execução em Sequência (${runnableEntries.length} comandos)`,
          subtitle: 'Revise cada comando abaixo antes de autorizar a execução como Administrador.',
          items: runnableEntries.map(e => ({
            cmd: e.item.comando,
            desc: e.item.descricao,
            level: e.item.safetyLevel
          })),
          warningText: (skippedBlocked > 0
            ? `${skippedBlocked} comando(s) de alto risco foram bloqueados e serão ignorados automaticamente. `
            : '') + (hasCaution
            ? 'Há comandos personalizados gerados por IA na lista — confira todos antes de prosseguir.'
            : 'Todos os comandos listados foram verificados pelo filtro de segurança.'),
          confirmLabel: `Executar ${runnableEntries.length} Comandos`
        });

        if (!confirmedBatch) return;

        batchExecBtn.disabled = true;
        let successCount = 0;
        let batchCancelled = false;

        for (let idx = 0; idx < runnableEntries.length; idx++) {
          if (batchCancelled) break;
          const { item, row } = runnableEntries[idx];
          batchExecBtn.innerHTML = `<i data-lucide="loader" style="width:14px;height:14px;animation:spin 1s linear infinite"></i> Executando [${idx + 1}/${runnableEntries.length}]...`;
          createLucideIcons(batchExecBtn);

          toast('info', `Executando [${idx + 1}/${runnableEntries.length}]`, item.descricao || item.comando);
          const res = await executeSingleCommand(row, item.comando, { skipConfirm: true });
          if (res && res.cancelled) {
            batchCancelled = true;
            break;
          }
          if (res && res.success) {
            successCount++;
          }
        }

        batchExecBtn.disabled = false;
        if (batchCancelled) {
          batchExecBtn.innerHTML = '<i data-lucide="pause-circle" style="width:14px;height:14px;color:#fbbf24"></i> Sequência Interrompida';
          createLucideIcons(batchExecBtn);
          toast('warning', 'Sequência Interrompida', 'A execução em lote foi pausada pelo usuário.');
        } else {
          batchExecBtn.innerHTML = '<i data-lucide="check-check" style="width:14px;height:14px;color:#34d399"></i> Todos Concluídos';
          createLucideIcons(batchExecBtn);
          toast('success', 'Plano Concluído', `${successCount} de ${runnableEntries.length} comando(s) executado(s) com sucesso.`);
        }
      });
    }

    // Copiar Texto para Laudo
    const copyLaudoBtn = dashboardContainer.querySelector('#btn-copy-laudo-text');
    const laudoContentEl = dashboardContainer.querySelector('#ai-laudo-text-content');
    if (copyLaudoBtn && laudoContentEl) {
      copyLaudoBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(laudoContentEl.textContent.trim());
          const orig = copyLaudoBtn.innerHTML;
          copyLaudoBtn.innerHTML = '<i data-lucide="check" style="width:13px;height:13px;color:#34d399"></i> Copiado!';
          createLucideIcons(copyLaudoBtn);
          setTimeout(() => { copyLaudoBtn.innerHTML = orig; createLucideIcons(copyLaudoBtn); }, 2000);
          toast('success', 'Texto Copiado', 'Parecer técnico copiado para a área de transferência.');
        } catch (_) {}
      });
    }

    // Enviar Diretamente para a Ordem de Serviço
    const sendToSoBtn = dashboardContainer.querySelector('#btn-send-to-so');
    if (sendToSoBtn && laudoContentEl) {
      sendToSoBtn.addEventListener('click', () => {
        const text = laudoContentEl.textContent.trim();
        localStorage.setItem('thundertools_pending_ai_notes', text);
        toast('success', 'Enviado para o Laudo', 'Parecer inserido! Abrindo gerador de Ordem de Serviço...');
        showServiceOrderModal({
          prefilledNotes: text
        });
      });
    }
  }

  // 6. Expor API Global para navegação e automação entre módulos (ex: Analisador de BSOD)
  window.thunderIa = {
    runDiagnostic,
    openWithSnippet: (snippet, autoExecute = true) => {
      // 1. Alterna visualmente para a aba da Thunder IA
      const tabBtn = document.querySelector('.tab-btn[data-tab="ia-diagnostico"]') || document.getElementById('nav-btn-ia');
      if (tabBtn) {
        tabBtn.click();
      } else {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
        tabEl.classList.add('active');
      }

      // 2. Preenche o campo de texto customizado
      if (customLogInput && snippet) {
        customLogInput.value = snippet;
        customLogInput.dispatchEvent(new Event('input', { bubbles: true }));

        const customCard = customLogInput.closest('.ai-mode-card') || customLogInput;
        if (customCard && typeof customCard.scrollIntoView === 'function') {
          customCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }

      // 3. Execução automática com a IA
      if (autoExecute && snippet) {
        setTimeout(() => {
          runDiagnostic('custom', snippet);
        }, 250);
      } else if (customLogInput) {
        customLogInput.focus();
      }
    }
  };
}
