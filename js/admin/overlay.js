/**
 * Linkivo — js/admin/overlay.js  (v2.7.6)
 * Purpose: how every popup of the panel behaves (owner, v2.7.8): (1) a phone shows a bottom sheet; a wide screen centres it, only quick row questions open beside their button;
 *          (2) Back closes the top popup first, then works as before (core/nav-stack.js); (3) a phone's bottom sheet follows the finger on its top bar, like the app's sheets.
 * v2.7.7: `outside: false` = a press beside the window does nothing (it holds work that must be saved or cancelled on purpose).
 * API: openDialog(dlg, { beside, outside }) -> void      besidePosition(anchorRect, w, h, vw, vh, gap?) -> { left, top }  (pure, tested)      dragToClose(sheet, handleSelector, close)
 */
import { pushLayer } from '../core/nav-stack.js';
import { dragOutcome, pullUp, dragAnywhere } from '../ui/sheet.js';
import { h } from '../core/dom.js';

/* The control that was pressed last OUTSIDE a popup: a question opens next to it. */
let last = null, lastRect = null;
if (typeof document !== 'undefined') document.addEventListener('click', (e) => {
  const t = e.target && e.target.closest ? e.target : null;
  const el = t ? t.closest('.adm-sw') || t.closest('button, a, [role="button"], input') : null;   // a switch is its whole track, not the invisible box inside
  if (!el || el.closest('dialog, .pop, .adm-split-m')) return;
  last = el; lastRect = el.getBoundingClientRect();
}, true);

/** Under the control with the right edges lined up; above it when there is no room below; beside it when there is room for neither. Always inside the screen. */
export function besidePosition(a, w, h, vw, vh, gap = 8) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  const x = clamp(a.right - w, gap, vw - w - gap);
  if (a.bottom + gap + h <= vh - gap) return { left: x, top: a.bottom + gap };
  if (a.top - gap - h >= gap) return { left: x, top: a.top - gap - h };
  const top = clamp(a.top + a.height / 2 - h / 2, gap, vh - h - gap), leftSide = a.left - gap - w;
  return { left: leftSide >= gap ? leftSide : clamp(a.right + gap, gap, vw - w - gap), top };
}

const onPhone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 899px)').matches;

/** v2.7.8 (owner): a phone always gets a bottom sheet. On a wide screen a dialog is centred; only a quick question about the row in front of you
 *  (`beside: true`) opens next to its button. */
export function openDialog(dlg, { beside = false, outside = true } = {}) {
  const phone = onPhone(), at = beside && !phone && last ? { el: last, rect: lastRect } : null;
  if (phone && dlg.classList.contains('adm-dlg')) {
    dlg.classList.add('is-sheet'); dlg.prepend(h('div', { class: 'adm-grab', 'aria-hidden': 'true' }));
    dragAnywhere(dlg, { close: () => { dlg.style.transform = 'translateY(105%)'; setTimeout(() => dlg.close(), 180); }, isPhone: onPhone });
  }
  document.body.appendChild(dlg); dlg.showModal();
  const layer = pushLayer(() => dlg.close());
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  let place = null;
  if (at) {
    dlg.classList.add('is-beside'); at.el.classList.add('is-asking');
    place = () => {
      const r = at.el.isConnected && at.el.getClientRects().length ? at.el.getBoundingClientRect() : at.rect;
      const p = besidePosition(r, dlg.offsetWidth, dlg.offsetHeight, vv ? vv.width : window.innerWidth, vv ? vv.height : window.innerHeight);
      dlg.style.left = `${p.left}px`; dlg.style.top = `${p.top}px`;
    };
    place(); window.addEventListener('resize', place); vv?.addEventListener('resize', place);
  }
  // a press on the dark area is a "no" (never where long text is being typed)
  if (outside && !dlg.querySelector('textarea')) dlg.addEventListener('pointerdown', (e) => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
  });
  dlg.addEventListener('close', () => { layer.remove(); if (at) { at.el.classList.remove('is-asking'); window.removeEventListener('resize', place); vv?.removeEventListener('resize', place); } });
}

/** A phone's bottom sheet: drag its top bar down to close (a short drag springs back). The listeners live on the sheet, so its content may be replaced. */
export function dragToClose(sheet, handleSelector, close) {
  let start = null;
  const phone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 899px)').matches;
  // v2.7.8: a finger can pull from anywhere on the sheet; the top bar keeps serving a mouse or a pen
  dragAnywhere(sheet, { isPhone: phone, close: () => { sheet.style.transform = 'translateY(105%)'; setTimeout(() => { close(); sheet.style.transform = ''; sheet.style.transition = ''; }, 180); } });
  sheet.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || !phone() || !e.target.closest(handleSelector) || e.target.closest('button, a, input')) return;
    start = { y: e.clientY, t: performance.now(), dy: 0 }; sheet.style.transition = 'none'; sheet.setPointerCapture?.(e.pointerId);
  });
  sheet.addEventListener('pointermove', (e) => {
    if (!start) return;
    const raw = e.clientY - start.y; start.dy = Math.max(0, raw);
    sheet.style.transform = `translateY(${raw < 0 ? -pullUp(-raw) : start.dy}px)`;
  });
  const up = () => {
    if (!start) return;
    const out = dragOutcome(start.dy, performance.now() - start.t, sheet.offsetHeight); start = null;
    sheet.style.transition = 'transform 200ms var(--ease)';
    if (out === 'close') { sheet.style.transform = 'translateY(105%)'; setTimeout(() => { close(); sheet.style.transform = ''; sheet.style.transition = ''; }, 180); }
    else { sheet.style.transform = ''; setTimeout(() => { sheet.style.transition = ''; }, 220); }
  };
  sheet.addEventListener('pointerup', up); sheet.addEventListener('pointercancel', up);
}
