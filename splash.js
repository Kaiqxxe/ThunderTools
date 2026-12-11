(function initThunderSplash() {
  function setSplashStatus(text, pct) {
    const statusEl = document.getElementById('splash-status');
    const pctEl = document.getElementById('splash-pct');
    const barEl = document.getElementById('splash-bar');
    if (statusEl && typeof text === 'string' && text.trim()) {
      statusEl.textContent = text;
    }
    if (typeof pct === 'number' && Number.isFinite(pct)) {
      const clamped = Math.max(5, Math.min(100, Math.round(pct)));
      if (pctEl) pctEl.textContent = clamped + '%';
      if (barEl) {
        barEl.dataset.pct = String(clamped);
        barEl.style.transform = `scaleX(${(clamped / 100).toFixed(3)})`;
      }
    }
  }

  function setSplashVersion(ver) {
    const el = document.getElementById('splash-version');
    if (el && ver) el.textContent = 'v' + String(ver).replace(/^v/i, '');
  }

  window.setSplashStatus = setSplashStatus;
  window.setSplashVersion = setSplashVersion;

  const autoSteps = [
    { delay: 420, text: 'Carregando módulos de diagnóstico...', pct: 52 },
    { delay: 980, text: 'Preparando telemetria e interface...', pct: 78 }
  ];
  autoSteps.forEach((step) => {
    setTimeout(() => {
      const barEl = document.getElementById('splash-bar');
      const current = barEl ? parseInt(barEl.dataset.pct || '24', 10) : 24;
      if (current < step.pct) {
        setSplashStatus(step.text, step.pct);
      }
    }, step.delay);
  });
})();
