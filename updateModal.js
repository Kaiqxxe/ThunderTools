// @ts-check
/**
 * ThunderTools — Controlador da Janela Central de Atualização
 */

(function initStandaloneUpdateWindow() {
  const api = window.updateModalApi;
  if (!api) return;

  const els = {
    closeX: document.getElementById('upd-close-x'),
    closeBtn: document.getElementById('upd-close-btn'),
    recheckBtn: document.getElementById('upd-btn-recheck'),
    cancelBtn: document.getElementById('upd-btn-cancel'),
    primaryBtn: document.getElementById('upd-btn-primary'),
    iconBox: document.getElementById('upd-icon-box'),
    title: document.getElementById('upd-title'),
    badge: document.getElementById('upd-badge'),
    subtitle: document.getElementById('upd-subtitle'),
    hint: document.getElementById('upd-hint'),
    notesBox: document.getElementById('upd-notes-box'),
    notesHeading: document.getElementById('upd-notes-heading'),
    notesList: document.getElementById('upd-notes-list'),
    progBox: document.getElementById('upd-progress-box'),
    progMsg: document.getElementById('upd-progress-msg'),
    progPct: document.getElementById('upd-progress-pct'),
    progFill: document.getElementById('upd-progress-fill'),
    errBox: document.getElementById('upd-error-box')
  };

  let currentInfo = null;
  let isBusy = false;
  let unsubProgress = null;

  function applyTheme(theme) {
    document.body.setAttribute('data-theme', theme === 'light' ? 'light' : 'dark');
  }

  function refreshIcons() {
    try {
      if (window.lucide && typeof window.lucide.createIcons === 'function') {
        window.lucide.createIcons();
      }
    } catch (_) {}
  }

  function formatNoteElement(line) {
    const li = document.createElement('li');
    const text = String(line || '').trim();
    const colonIdx = text.indexOf(':');
    if (colonIdx > 2 && colonIdx < 68) {
      const strong = document.createElement('strong');
      strong.textContent = text.slice(0, colonIdx + 1);
      li.appendChild(strong);
      li.appendChild(document.createTextNode(' ' + text.slice(colonIdx + 1).trim()));
    } else {
      li.textContent = text;
    }
    return li;
  }

  function resolveStrategyUi(info) {
    const latVer = String(info?.latestVersion || info?.currentVersion || '').trim();
    if (info.canApplyPatch) {
      return {
        action: 'apply-patch',
        badge: `Patch leve • ${info.patchSizeLabel || '~1 MB'}`,
        hint: 'Atualização incremental segura (SHA-256 + backup automático). Confira abaixo o que mudou antes de permitir a atualização.',
        btnIcon: 'download',
        btnLabel: 'Permitir e Atualizar Agora'
      };
    }
    if (info.needsAdminForPatch) {
      return {
        action: 'relaunch-admin',
        badge: 'Patch leve • Requer Admin',
        hint: 'Para aplicar a atualização na pasta de instalação, confira as novidades abaixo e reinicie o ThunderTools como Administrador.',
        btnIcon: 'shield',
        btnLabel: 'Permitir como Admin'
      };
    }
    if (info.strategy === 'portable') {
      return {
        action: 'download-portable',
        badge: 'Versão Portátil',
        hint: 'Você está usando o executável portátil. Confira o que mudou e clique abaixo para baixar a nova versão pronta.',
        btnIcon: 'external-link',
        btnLabel: `Baixar Portátil v${latVer}`
      };
    }
    if (info.strategy === 'dev-only') {
      return {
        action: 'none',
        badge: 'Modo Desenvolvimento',
        hint: 'Nova versão detectada no servidor. Em modo desenvolvimento (npm start), patches automáticos ficam desativados.',
        btnIcon: '',
        btnLabel: ''
      };
    }
    return {
      action: 'download-setup',
      badge: 'Instalador Completo',
      hint: 'Esta versão inclui atualizações no motor nativo e requer o instalador oficial (suas configurações são preservadas).',
      btnIcon: 'external-link',
      btnLabel: `Baixar Instalador v${latVer}`
    };
  }

  function setControlsDisabled(disabled) {
    if (els.closeX) els.closeX.disabled = disabled;
    if (els.closeBtn) els.closeBtn.disabled = disabled;
    if (els.recheckBtn) els.recheckBtn.disabled = disabled;
    if (els.primaryBtn) els.primaryBtn.disabled = disabled;
  }

  function renderInfo(info) {
    currentInfo = info || {};
    const hasUpdate = Boolean(currentInfo.success && currentInfo.hasUpdate);
    const hasError = Boolean(currentInfo.success === false);
    const curVer = String(currentInfo.currentVersion || '2.2.8').trim();
    const latVer = String(currentInfo.latestVersion || curVer).trim();
    const relDate = String(currentInfo.releaseDate || '').trim();
    const notes = Array.isArray(currentInfo.notes) && currentInfo.notes.length
      ? currentInfo.notes
      : ['Melhorias gerais de estabilidade, desempenho e segurança.'];

    if (els.iconBox) {
      els.iconBox.classList.remove('is-neutral', 'is-error', 'is-ok');
      const iconName = hasUpdate ? 'download' : (hasError ? 'wifi-off' : 'check-circle-2');
      if (hasUpdate) els.iconBox.classList.add('is-neutral');
      else if (hasError) els.iconBox.classList.add('is-error');
      else els.iconBox.classList.add('is-ok');
      els.iconBox.innerHTML = `<i data-lucide="${iconName}" style="width:20px;height:20px"></i>`;
    }

    if (els.title) {
      els.title.textContent = hasUpdate
        ? `Nova Atualização v${latVer}`
        : (hasError ? 'Não foi possível verificar' : 'ThunderTools Atualizado');
    }

    if (els.subtitle) {
      if (hasUpdate) {
        const dateSuffix = relDate ? ` • Lançada em ${relDate}` : '';
        els.subtitle.textContent = `Versão instalada: v${curVer} → Disponível: v${latVer}${dateSuffix}`;
      } else if (hasError) {
        els.subtitle.textContent = String(currentInfo.error || 'Sem conexão com o servidor.');
      } else {
        els.subtitle.textContent = `Você já está na versão mais recente (v${curVer}).`;
      }
    }

    if (els.errBox && !isBusy) {
      els.errBox.classList.add('is-hidden');
      els.errBox.textContent = '';
    }

    if (hasUpdate) {
      const ui = resolveStrategyUi(currentInfo);
      if (els.badge) els.badge.textContent = ui.badge;
      if (els.hint) {
        els.hint.textContent = ui.hint;
        els.hint.classList.remove('is-hidden');
      }
      if (els.notesHeading) {
        els.notesHeading.textContent = `O que foi modificado nesta versão (${notes.length} ${notes.length === 1 ? 'item' : 'itens'})`;
      }
      if (els.notesList) {
        els.notesList.innerHTML = '';
        for (const n of notes) {
          els.notesList.appendChild(formatNoteElement(n));
        }
      }
      if (els.notesBox) els.notesBox.classList.remove('is-hidden');

      if (els.primaryBtn) {
        if (ui.btnLabel) {
          els.primaryBtn.dataset.action = ui.action;
          els.primaryBtn.innerHTML = '';
          const iconEl = document.createElement('i');
          iconEl.setAttribute('data-lucide', ui.btnIcon);
          iconEl.style.width = '15px';
          iconEl.style.height = '15px';
          const spanEl = document.createElement('span');
          spanEl.textContent = ui.btnLabel;
          els.primaryBtn.appendChild(iconEl);
          els.primaryBtn.appendChild(spanEl);
          els.primaryBtn.classList.remove('is-hidden');
        } else {
          els.primaryBtn.dataset.action = '';
          els.primaryBtn.classList.add('is-hidden');
        }
      }
      if (els.closeBtn) els.closeBtn.textContent = 'Agora não';
    } else {
      if (els.badge) els.badge.textContent = hasError ? 'Offline' : 'Atualizado';
      if (els.hint) els.hint.classList.add('is-hidden');
      if (els.notesBox) els.notesBox.classList.add('is-hidden');
      if (els.primaryBtn) {
        els.primaryBtn.dataset.action = '';
        els.primaryBtn.classList.add('is-hidden');
      }
      if (els.closeBtn) els.closeBtn.textContent = 'Fechar';
    }

    refreshIcons();
  }

  async function handlePrimaryAction() {
    const action = els.primaryBtn?.dataset.action || '';
    if (!action || isBusy) return;

    if (action === 'relaunch-admin') {
      await api.relaunchAsAdmin();
      return;
    }
    if (action === 'download-portable' && currentInfo?.portableUrl) {
      await api.openUpdateDownload(currentInfo.portableUrl);
      return;
    }
    if (action === 'download-setup' && currentInfo?.fullSetupUrl) {
      await api.openUpdateDownload(currentInfo.fullSetupUrl);
      return;
    }
    if (action !== 'apply-patch') return;

    isBusy = true;
    setControlsDisabled(true);
    if (els.cancelBtn) els.cancelBtn.classList.remove('is-hidden');
    if (els.progBox) els.progBox.classList.remove('is-hidden');
    if (els.errBox) els.errBox.classList.add('is-hidden');

    if (typeof unsubProgress === 'function') unsubProgress();
    unsubProgress = api.onProgress((p) => {
      const pct = Math.min(100, Math.max(0, Number(p?.percent || 0)));
      if (els.progMsg && p?.message) els.progMsg.textContent = p.message;
      if (els.progPct) els.progPct.textContent = `${pct}%`;
      if (els.progFill) els.progFill.style.width = `${pct}%`;
      if (p?.stage === 'applying' && els.cancelBtn) {
        els.cancelBtn.classList.add('is-hidden');
      }
    });

    try {
      const res = await api.installAppUpdate();
      if (res && res.success) {
        if (els.progMsg) {
          els.progMsg.textContent = `Aplicando v${res.targetVersion || currentInfo?.latestVersion || ''}... O ThunderTools vai reiniciar automaticamente.`;
        }
        if (els.progPct) els.progPct.textContent = '100%';
        if (els.progFill) els.progFill.style.width = '100%';
        return;
      }
      isBusy = false;
      setControlsDisabled(false);
      if (els.cancelBtn) els.cancelBtn.classList.add('is-hidden');
      if (els.errBox) {
        els.errBox.classList.remove('is-hidden');
        els.errBox.textContent = res?.error || 'Não foi possível concluir a atualização.';
      }
    } catch (err) {
      isBusy = false;
      setControlsDisabled(false);
      if (els.cancelBtn) els.cancelBtn.classList.add('is-hidden');
      if (els.errBox) {
        els.errBox.classList.remove('is-hidden');
        els.errBox.textContent = err?.message || 'Erro inesperado durante a atualização.';
      }
    }
  }

  async function handleRecheck() {
    if (isBusy || !els.recheckBtn) return;
    els.recheckBtn.disabled = true;
    els.recheckBtn.innerHTML = '<div class="upd-spinner"></div><span>Verificando...</span>';
    try {
      const fresh = await api.checkAppUpdate(true);
      renderInfo(fresh);
    } catch (err) {
      renderInfo({
        success: false,
        currentVersion: currentInfo?.currentVersion || '2.2.8',
        error: err?.message || 'Erro ao verificar atualizações.'
      });
    } finally {
      if (els.recheckBtn) {
        els.recheckBtn.disabled = false;
        els.recheckBtn.innerHTML = '<i data-lucide="refresh-cw" style="width:14px;height:14px"></i><span>Verificar Novamente</span>';
        refreshIcons();
      }
    }
  }

  function tryClose() {
    if (isBusy) return;
    if (typeof unsubProgress === 'function') {
      unsubProgress();
      unsubProgress = null;
    }
    api.closeWindow();
  }

  els.closeX?.addEventListener('click', tryClose);
  els.closeBtn?.addEventListener('click', tryClose);
  els.recheckBtn?.addEventListener('click', handleRecheck);
  els.primaryBtn?.addEventListener('click', handlePrimaryAction);
  els.cancelBtn?.addEventListener('click', async () => {
    await api.cancelAppUpdate();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !isBusy) tryClose();
  });

  api.onData((payload) => {
    if (!payload) return;
    if (payload.theme) applyTheme(payload.theme);
    if (payload.info) renderInfo(payload.info);
  });
  api.onThemeChange((theme) => applyTheme(theme));

  api.getInitData().then((payload) => {
    if (!payload) return;
    if (payload.theme) applyTheme(payload.theme);
    if (payload.info) {
      renderInfo(payload.info);
    } else {
      handleRecheck();
    }
  }).catch(() => {});
})();
