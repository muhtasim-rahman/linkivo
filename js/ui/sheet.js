/**
 * Linkivo — js/ui/sheet.js  (v2.1.0)
 * Purpose: the one overlay component. A bottom sheet on phones, a centred dialog on wide screens. Focus is trapped and
 *          restored, Escape and the scrim close it, and it registers a back layer so the Back button closes it first.
 *          v2.2.1: on phones the sheet follows the finger when its top bar (grab handle or title row) is dragged down and closes when released low
 *          enough or flicked; a shorter drag springs back. It is never full height (CSS caps it at 82% of the screen; the body scrolls).
 *          `beforeClose` (async, returns false to keep it open) guards Escape, the scrim, the close button, the drag and Back: used when typed input would be lost.
 *          v2.7.8: on a phone the whole sheet can be pulled down (dragAnywhere) when nothing under the finger can scroll up.
 *          v2.3.1: `scrimClose: false` keeps the close button, Escape and Back but ignores a click on the dark area outside (risky popups such as Delete account).
 * API: openSheet({ title, body, actions, wide, dismissible, scrimClose, beforeClose, onClose, role }) -> { el, close(result), requestClose(), setBusy(bool), body }
 *      dragOutcome(dy, dt, height) -> 'close'|'back' (pure, tested)   scrimOpacity(dy, height)  pullUp(up)  (v2.6.2, pure)
 *   v2.6.2 (owner): the scrim fades while the sheet is dragged down; a pull up stretches the sheet a little and it springs back; a touch outside the sheet closes it at once (pointerdown).
 *   body: Node | string | (api) => Node          actions: [{ label, variant:'primary'|'danger'|'quiet', onClick(api), closes=true }]
 *   While any sheet is open the page behind it is inert (not focusable, hidden from screen readers).
 */
import { h } from '../core/dom.js';
import { pushLayer } from '../core/nav-stack.js';
import { icon } from './icons.js';
import { trackOverlay } from '../core/overlay-registry.js';

let openCount = 0;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Release rule of the drag: far enough down (a quarter of the sheet, at least 80px) or a quick flick closes it. */
export const dragOutcome = (dy, dt, height) => (dy > Math.max(80, height * 0.25) || (dy > 24 && dy / Math.max(1, dt) > 0.6) ? 'close' : 'back');

/** v2.6.2: how dark the scrim stays while the sheet is dragged down dy px (1 at rest, 0 when the sheet is gone). Pure, tested. */
export const scrimOpacity = (dy, height) => Math.max(0, Math.min(1, 1 - dy / Math.max(1, height * 0.9)));
/** v2.6.2: rubber band for a pull UP: moves less than the finger and never more than 44px. Pure, tested. */
export const pullUp = (up) => Math.min(44, up * 0.45);

/** v2.7.8 (owner): on a phone the WHOLE sheet can be pulled down, not only its top bar, as long as nothing under the finger can still scroll up.
 *  Touch events, because the browser keeps a vertical touch for scrolling: the first movement decides who gets it. `close` animates and closes. */
export function dragAnywhere(sheet, { close, isPhone, onDrag, onRest }) {
  let s = null;
  const blocked = (t) => {
    for (let n = t; n; n = n.parentElement) {
      if (/^(INPUT|TEXTAREA|SELECT|VIDEO|AUDIO|IFRAME|CANVAS)$/.test(n.tagName) || n.hasAttribute('data-nodrag')) return true;
      if (n.scrollTop > 0) return true;                                   // something under the finger can still scroll up
      if (getComputedStyle(n).touchAction === 'none') return true;        // it has a gesture of its own (slider, reorder handle)
      if (n === sheet) break;
    }
    return false;
  };
  sheet.addEventListener('touchstart', (e) => {
    s = e.touches.length === 1 && isPhone() && !blocked(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now(), dy: 0, on: false } : null;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (!s) return;
    const dx = e.touches[0].clientX - s.x, dy = e.touches[0].clientY - s.y;
    if (!s.on) {
      if (!dx && !dy) return;
      if (dy <= 0 || Math.abs(dx) > dy || e.touches.length !== 1 || !e.cancelable || blocked(e.target)) { s = null; return; }
      s.on = true; sheet.style.transition = 'none';
    }
    e.preventDefault(); s.dy = Math.max(0, dy); sheet.style.transform = `translateY(${s.dy}px)`; onDrag?.(s.dy);
  }, { passive: false });
  const end = () => {
    if (!s?.on) { s = null; return; }
    const out = dragOutcome(s.dy, performance.now() - s.t, sheet.offsetHeight); s = null;
    sheet.style.transition = 'transform 200ms var(--ease)';
    if (out === 'close') close(); else { sheet.style.transform = ''; onRest?.(); }
  };
  sheet.addEventListener('touchend', end); sheet.addEventListener('touchcancel', end);
}

export function openSheet({ title = '', body = null, actions = [], wide = false, dismissible = true, scrimClose = true, beforeClose = null, onClose = null, role = 'dialog' } = {}) {
  const returnTo = document.activeElement;
  const app = document.getElementById('app');
  let closed = false;
  let layer = null;
  let untrack = () => {};
  const titleId = 'sheet-title-' + Math.random().toString(36).slice(2, 8);

  const api = {
    el: null, body: null,
    close(result) {
      if (closed) return;
      closed = true;
      untrack();
      layer?.remove();
      overlay.classList.add('is-leaving');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => {
        overlay.remove();
        if (--openCount === 0 && app) app.inert = false;
        if (returnTo && returnTo.isConnected && returnTo.focus) returnTo.focus({ preventScroll: true });
        onClose?.(result);
      }, 160);
    },
    async requestClose() { if (closed) return; if (beforeClose && (await beforeClose()) === false) return; api.close(); },
    setBusy(busy) { for (const b of overlay.querySelectorAll('.sheet-foot button')) b.disabled = !!busy; }
  };

  const content = typeof body === 'function' ? body(api) : body;
  const bodyEl = h('div', { class: 'sheet-body' }, typeof content === 'string' ? h('p', { text: content }) : content);
  // v2.6.9 (owner item 14, re-checked): on a phone the keyboard can cover the field that was just tapped (iOS does not shrink the page for it; Android does, a moment later). Once the keyboard has had
  // time to open, the field is scrolled to the middle of the sheet's own scroll area. Nothing happens for buttons or on a screen with a physical keyboard.
  bodyEl.addEventListener('focusin', (e) => { const t = e.target; if (!t || !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || (typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches)) return; setTimeout(() => { try { if (t.isConnected) t.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { /* no scroll */ } }, 320); });
  const foot = actions.length ? h('div', { class: 'sheet-foot' }, actions.map((a) => h('button', {
    type: 'button', class: ['btn', a.variant === 'primary' && 'btn-primary', a.variant === 'danger' && 'btn-danger', a.variant === 'danger' && a.primary !== false && 'btn-primary', a.variant === 'quiet' && 'btn-quiet'],
    text: a.label, on: { click: async () => { const r = a.onClick ? await a.onClick(api) : undefined; if (a.closes !== false && r !== false) api.close(a.value ?? r); } }
  }))) : null;

  const sheet = h('div', { class: ['sheet', wide && 'is-wide'], role, 'aria-modal': 'true', 'aria-labelledby': title ? titleId : null, tabindex: '-1' },
    h('div', { class: 'sheet-grab', 'aria-hidden': 'true' }),
    (title || dismissible) && h('div', { class: 'sheet-head' },
      h('h2', { class: 'sheet-title', id: titleId, text: title }),
      dismissible && h('button', { type: 'button', class: 'btn btn-icon', 'aria-label': 'Close', on: { click: () => api.requestClose() } }, icon('close'))),
    bodyEl, foot);
  const overlay = h('div', { class: 'overlay', on: { pointerdown: (e) => { if (e.target === overlay && dismissible && scrimClose) api.requestClose(); } } }, sheet);   // v2.6.2 (owner): pointerdown, not mousedown/click: a touch that starts outside and slides (like a scroll) closes it too
  api.el = sheet; api.body = bodyEl;

  function onKey(e) {
    if (e.key === 'Escape' && dismissible) { e.stopPropagation(); api.requestClose(); return; }
    if (e.key !== 'Tab') return;
    const items = [...sheet.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null || n === document.activeElement);
    if (!items.length) { e.preventDefault(); sheet.focus(); return; }
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /** Drag the top bar down (phones). Pointer events cover touch and pen; the mouse can do it too, harmlessly. */
  function attachDrag() {
    const handles = [sheet.querySelector('.sheet-grab'), sheet.querySelector('.sheet-head')].filter(Boolean);
    let startY = 0, t0 = 0, dy = 0, active = false;
    const wideScreen = () => typeof matchMedia === 'function' && matchMedia('(min-width: 720px)').matches;
    const down = (e) => { if (e.pointerType === 'touch' || wideScreen() || e.target.closest('button')) return; active = true; startY = e.clientY; t0 = performance.now(); dy = 0; sheet.style.transition = 'none'; overlay.classList.add('is-dragging'); e.currentTarget.setPointerCapture?.(e.pointerId); };
    const move = (e) => {
      if (!active) return;
      const raw = e.clientY - startY; dy = Math.max(0, raw);
      // v2.6.2 (owner): pulled UP past the top the sheet stretches a little (rubber band, at most 44px) and springs back on release
      if (raw < 0) { sheet.style.transform = `translateY(${-pullUp(-raw)}px)`; overlay.style.setProperty('--scrim-o', '1'); return; }
      sheet.style.transform = `translateY(${dy}px)`; overlay.style.setProperty('--scrim-o', String(scrimOpacity(dy, sheet.offsetHeight)));   // v2.6.2 (owner): the dark area fades while the sheet goes down
    };
    const rest = () => { sheet.style.transform = ''; overlay.style.removeProperty('--scrim-o'); };
    const slideAway = () => { sheet.style.transform = 'translateY(100%)'; overlay.style.setProperty('--scrim-o', '0'); setTimeout(async () => { if (beforeClose && (await beforeClose()) === false) return rest(); api.close(); }, 180); };
    const up = () => {
      if (!active) return; active = false;
      const out = dragOutcome(dy, performance.now() - t0, sheet.offsetHeight);
      sheet.style.transition = 'transform 200ms var(--ease)'; overlay.classList.remove('is-dragging');
      if (out === 'close' && dismissible) slideAway(); else rest();
    };
    if (dismissible) dragAnywhere(sheet, { close: () => { overlay.classList.remove('is-dragging'); slideAway(); }, isPhone: () => !wideScreen(), onDrag: (d) => { overlay.classList.add('is-dragging'); overlay.style.setProperty('--scrim-o', String(scrimOpacity(d, sheet.offsetHeight))); }, onRest: () => { overlay.classList.remove('is-dragging'); overlay.style.removeProperty('--scrim-o'); } });
    for (const hd of handles) { hd.classList.add('is-draggable'); hd.addEventListener('pointerdown', down); hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up); }
  }

  document.body.appendChild(overlay);
  if (openCount++ === 0 && app) app.inert = true;
  document.addEventListener('keydown', onKey, true);
  // Back button: closes the sheet; with a beforeClose guard the layer is put back first, so a refused close keeps Back working
  const onBack = () => {
    layer = null;
    if (!dismissible) { layer = pushLayer(onBack); return; }
    if (!beforeClose) { api.close(); return; }
    layer = pushLayer(onBack); api.requestClose();
  };
  layer = pushLayer(onBack);
  untrack = trackOverlay(() => api.close(), async () => dismissible && (!beforeClose || (await beforeClose()) !== false));   // v2.5.2: the app lock closes every sheet at once, without asking "discard changes?"
  attachDrag();
  queueMicrotask(() => (sheet.querySelector('[autofocus], input, select, textarea') || sheet.querySelector('.sheet-foot .btn-primary') || sheet).focus({ preventScroll: true }));
  return api;
}
