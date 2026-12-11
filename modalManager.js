// @ts-check
/**
 * ThunderTools — Gerenciador Acessível Unificado de Modais (A11y + Contrato tt-dialog)
 *
 * Recursos garantidos automaticamente para todo `.modal-overlay`:
 * - Marca `role="dialog"`, `aria-modal="true"`, `.tt-dialog` e vincula `aria-labelledby`.
 * - Registra o elemento que tinha foco antes da abertura e restaura-o ao fechar.
 * - Implementa Focus Trap (`Tab` / `Shift+Tab`) restrito ao modal ativo no topo da pilha.
 * - Fecha o modal no topo via `Escape` (se não houver botão principal bloqueado).
 */

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

/** @type {Array<{ overlay: HTMLElement; previousFocus: HTMLElement | null }>} */
const modalStack = [];
let initialized = false;
let titleSeq = 0;

function isElementVisible(el) {
  if (!el || !el.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return el.getClientRects().length > 0;
}

function getFocusableElements(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(el => isElementVisible(el));
}

function getTopEntry() {
  for (let i = modalStack.length - 1; i >= 0; i--) {
    const entry = modalStack[i];
    if (entry.overlay && entry.overlay.isConnected && isElementVisible(entry.overlay)) {
      return entry;
    }
  }
  return null;
}

function getDialogContainer(overlay) {
  return overlay.querySelector('.modal, [role="dialog"]') || overlay;
}

function enhanceDialogSemantics(overlay) {
  if (!overlay) return;
  const dialog = getDialogContainer(overlay);
  if (!dialog) return;
  if (!dialog.classList.contains('tt-dialog')) {
    dialog.classList.add('tt-dialog');
  }
  if (!dialog.getAttribute('role')) {
    dialog.setAttribute('role', 'dialog');
  }
  dialog.setAttribute('aria-modal', 'true');
  if (!dialog.hasAttribute('tabindex')) {
    dialog.setAttribute('tabindex', '-1');
  }

  if (!dialog.getAttribute('aria-labelledby')) {
    const titleEl = dialog.querySelector(
      '.dlg-title, .modal-title, .details-modal-title, .bsod-glass-title, .ai-diag-modal-title, h1, h2'
    );
    if (titleEl) {
      if (!titleEl.id) {
        titleSeq += 1;
        titleEl.id = `tt-dialog-title-${titleSeq}`;
      }
      dialog.setAttribute('aria-labelledby', titleEl.id);
    }
  }
}

export function registerAccessibleDialog(overlay) {
  if (!(overlay instanceof HTMLElement)) return;
  enhanceDialogSemantics(overlay);

  const existing = modalStack.find(item => item.overlay === overlay);
  if (!existing) {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modalStack.push({ overlay, previousFocus: active });
  }

  document.body.classList.add('tt-modal-open');

  requestAnimationFrame(() => {
    if (!overlay.isConnected || !isElementVisible(overlay)) return;
    const dialog = getDialogContainer(overlay);
    if (!dialog) return;
    if (!dialog.contains(document.activeElement)) {
      const focusables = getFocusableElements(dialog);
      const preferred = focusables.find(el => !el.matches('.modal-close-icon-btn, .dlg-close, .bsod-glass-close')) || focusables[0] || dialog;
      try {
        preferred.focus({ preventScroll: true });
      } catch (_) {}
    }
  });
}

export function unregisterAccessibleDialog(overlay) {
  const idx = modalStack.findIndex(item => item.overlay === overlay);
  if (idx < 0) return;
  const [removed] = modalStack.splice(idx, 1);

  if (!getTopEntry()) {
    document.body.classList.remove('tt-modal-open');
    const prev = removed.previousFocus;
    if (prev && prev.isConnected && !prev.disabled) {
      requestAnimationFrame(() => {
        try {
          prev.focus({ preventScroll: true });
        } catch (_) {}
      });
    }
  } else {
    const nextTop = getTopEntry();
    if (nextTop) {
      const dialog = getDialogContainer(nextTop.overlay);
      const focusables = getFocusableElements(dialog);
      const target = focusables[0] || dialog;
      requestAnimationFrame(() => {
        try {
          if (target && isElementVisible(target)) target.focus({ preventScroll: true });
        } catch (_) {}
      });
    }
  }
}

function handleDocumentKeydown(ev) {
  const top = getTopEntry();
  if (!top) return;
  const dialog = getDialogContainer(top.overlay);
  if (!dialog) return;

  if (ev.key === 'Tab') {
    const focusables = getFocusableElements(dialog);
    if (focusables.length === 0) {
      ev.preventDefault();
      try { dialog.focus({ preventScroll: true }); } catch (_) {}
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;

    if (!dialog.contains(active)) {
      ev.preventDefault();
      (ev.shiftKey ? last : first).focus({ preventScroll: true });
      return;
    }
    if (ev.shiftKey && active === first) {
      ev.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!ev.shiftKey && active === last) {
      ev.preventDefault();
      first.focus({ preventScroll: true });
    }
    return;
  }

  if (ev.key === 'Escape') {
    // Fallback para modais que não registraram listener Esc próprio
    setTimeout(() => {
      if (!top.overlay.isConnected || !isElementVisible(top.overlay)) return;
      const closeBtn = dialog.querySelector('[data-close-modal]:not([disabled]), .modal-close-icon-btn:not([disabled]), .dlg-close:not([disabled]), .bsod-glass-close:not([disabled])');
      if (closeBtn instanceof HTMLElement) {
        closeBtn.click();
      }
    }, 0);
  }
}

function handleDocumentFocusIn(ev) {
  const top = getTopEntry();
  if (!top) return;
  const dialog = getDialogContainer(top.overlay);
  if (!dialog) return;
  const target = ev.target;
  if (target instanceof Node && dialog.contains(target)) return;
  const focusables = getFocusableElements(dialog);
  const next = focusables[0] || dialog;
  if (next && isElementVisible(next)) {
    try { next.focus({ preventScroll: true }); } catch (_) {}
  }
}

export function initAccessibleModals() {
  if (initialized || !document.body) return;
  initialized = true;

  document.addEventListener('keydown', handleDocumentKeydown, true);
  document.addEventListener('focusin', handleDocumentFocusIn, true);

  document.querySelectorAll('.modal-overlay').forEach((el) => {
    if (el instanceof HTMLElement) registerAccessibleDialog(el);
  });

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        if (node.classList.contains('modal-overlay')) {
          registerAccessibleDialog(node);
        } else {
          node.querySelectorAll('.modal-overlay').forEach((sub) => {
            if (sub instanceof HTMLElement) registerAccessibleDialog(sub);
          });
        }
      });
      m.removedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        if (node.classList.contains('modal-overlay')) {
          unregisterAccessibleDialog(node);
        } else {
          node.querySelectorAll('.modal-overlay').forEach((sub) => {
            if (sub instanceof HTMLElement) unregisterAccessibleDialog(sub);
          });
        }
      });
    }
  });

  observer.observe(document.body, { childList: true });
}
