/**
 * Navegação espacial universal por controle de videogame para modais, menus,
 * inventário, ficha de personagem, combate e lobby.
 * Permite controlar 100% da interface sem precisar tocar no mouse.
 */

export type NavDirection = 'up' | 'down' | 'left' | 'right';

const FOCUSABLE_SELECTOR = [
  'button:not(:disabled)',
  'a[href]',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[role="button"]:not([aria-disabled="true"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

let currentFocusedEl: HTMLElement | null = null;

function isElementVisible(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width >= 6 && rect.height >= 6;
}

/**
 * Detecta se existe algum modal/overlay/diálogo aberto acima do canvas 3D
 * (ou se estamos no Lobby / Combate com barra de ações).
 */
export function findActiveGamepadUiRoot(inLobby: boolean): HTMLElement | null {
  if (typeof document === 'undefined') return null;

  // 1) Modais de tela inteira (Inventário, Ficha, Customizador, Catálogo, IA, etc.)
  const overlays = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="dialog"], [aria-modal="true"], .fixed.inset-0, [data-gp-modal="true"]'
    )
  ).filter((el) => {
    if (!isElementVisible(el)) return false;
    // Ignora overlays meramente decorativos sem botões clicáveis
    return Boolean(el.querySelector(FOCUSABLE_SELECTOR));
  });

  if (overlays.length > 0) {
    // Escolhe o modal mais ao topo pelo z-index (ou último no DOM em caso de empate)
    overlays.sort((a, b) => {
      const za = Number.parseInt(window.getComputedStyle(a).zIndex || '0', 10) || 0;
      const zb = Number.parseInt(window.getComputedStyle(b).zIndex || '0', 10) || 0;
      return za - zb;
    });
    return overlays[overlays.length - 1];
  }

  // 2) Lobby de entrada
  if (inLobby) {
    return document.body;
  }

  return null;
}

let _blockingCacheVal = false;
let _blockingCacheAt = 0;
let _blockingCacheLobby = false;

export function hasBlockingGamepadUi(inLobby: boolean): boolean {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (inLobby === _blockingCacheLobby && now - _blockingCacheAt < 120) {
    return _blockingCacheVal;
  }
  _blockingCacheLobby = inLobby;
  _blockingCacheAt = now;
  _blockingCacheVal = findActiveGamepadUiRoot(inLobby) !== null;
  return _blockingCacheVal;
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => isElementVisible(el) && !el.closest('[aria-hidden="true"]')
  );
}

export function clearGamepadFocus(): void {
  if (currentFocusedEl) {
    currentFocusedEl.removeAttribute('data-gp-focus');
    currentFocusedEl = null;
  }
  if (typeof document !== 'undefined') {
    document.querySelectorAll<HTMLElement>('[data-gp-focus="true"]').forEach((el) => {
      el.removeAttribute('data-gp-focus');
    });
  }
}

function applyGamepadFocus(el: HTMLElement | null): HTMLElement | null {
  if (currentFocusedEl && currentFocusedEl !== el) {
    currentFocusedEl.removeAttribute('data-gp-focus');
  }
  currentFocusedEl = el;
  if (!el) return null;
  el.setAttribute('data-gp-focus', 'true');
  try {
    el.focus({ preventScroll: true });
  } catch {
    // alguns elementos podem rejeitar focus
  }
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  return el;
}

/**
 * Move o foco espacialmente na direção desejada (D-Pad ou analógico esquerdo em menus).
 */
export function moveGamepadFocus(dir: NavDirection, inLobby: boolean): boolean {
  const root = findActiveGamepadUiRoot(inLobby);
  if (!root) {
    clearGamepadFocus();
    return false;
  }
  const items = getFocusableElements(root);
  if (items.length === 0) return false;

  if (!currentFocusedEl || !root.contains(currentFocusedEl) || !isElementVisible(currentFocusedEl)) {
    applyGamepadFocus(items[0]);
    return true;
  }

  const curRect = currentFocusedEl.getBoundingClientRect();
  const curCx = curRect.left + curRect.width / 2;
  const curCy = curRect.top + curRect.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of items) {
    if (el === currentFocusedEl) continue;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = cx - curCx;
    const dy = cy - curCy;

    let primary = 0;
    let secondary = 0;
    if (dir === 'up') {
      if (dy >= -4) continue;
      primary = -dy;
      secondary = Math.abs(dx);
    } else if (dir === 'down') {
      if (dy <= 4) continue;
      primary = dy;
      secondary = Math.abs(dx);
    } else if (dir === 'left') {
      if (dx >= -4) continue;
      primary = -dx;
      secondary = Math.abs(dy);
    } else {
      if (dx <= 4) continue;
      primary = dx;
      secondary = Math.abs(dy);
    }

    // Penaliza desalinhamento perpendicular para navegação previsível em grades/listas
    const score = primary + secondary * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  // Wrap-around linear caso chegue na borda da lista/grade
  if (!best) {
    const idx = items.indexOf(currentFocusedEl);
    const delta = dir === 'down' || dir === 'right' ? 1 : -1;
    best = items[(idx + delta + items.length) % items.length];
  }

  applyGamepadFocus(best);
  return true;
}

/**
 * Avança ou recua o foco linearmente (LB / RB em modais e abas).
 */
export function stepGamepadFocus(delta: 1 | -1, inLobby: boolean): boolean {
  const root = findActiveGamepadUiRoot(inLobby);
  if (!root) return false;
  const items = getFocusableElements(root);
  if (items.length === 0) return false;
  const idx = currentFocusedEl ? items.indexOf(currentFocusedEl) : -1;
  const nextIdx = idx < 0 ? 0 : (idx + delta + items.length) % items.length;
  applyGamepadFocus(items[nextIdx]);
  return true;
}

/**
 * Ativa (clica) o elemento atualmente focado pelo controle.
 */
export function activateGamepadFocus(inLobby: boolean): boolean {
  const root = findActiveGamepadUiRoot(inLobby);
  if (!root) return false;
  const items = getFocusableElements(root);
  if (items.length === 0) return false;

  if (!currentFocusedEl || !root.contains(currentFocusedEl) || !isElementVisible(currentFocusedEl)) {
    applyGamepadFocus(items[0]);
    return true;
  }

  const target = currentFocusedEl;
  if (
    target instanceof HTMLInputElement &&
    target.type !== 'checkbox' &&
    target.type !== 'radio' &&
    target.type !== 'button' &&
    target.type !== 'submit'
  ) {
    target.focus();
    return true;
  }
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    target.focus();
    return true;
  }
  target.click();
  return true;
}
