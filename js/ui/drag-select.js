/**
 * Linkivo — js/ui/drag-select.js  (v2.6.6, owner item 7)
 * Purpose: PC only. Press the mouse on EMPTY space of a list page (not on a row, a link, a button or a field), drag, and a rectangle selects every row it touches.
 *          Ctrl or Shift keeps what was already selected. The page scrolls by itself when the pointer nears its top or bottom edge. A drag shorter than 6px is just a click.
 *          Touch and pen never start it (a finger drag scrolls). Used by the folder page, History and the Recycle Bin.
 * API: enableDragSelect({ root, rowSelector, idOf(row), getSelected() -> Set, onBegin(), onPick(Set<id>), scroller? }) -> destroy()
 *      pickIds(rects, box) -> number[] (pure: indexes of the rects the box touches, tested)
 */
import { h } from '../core/dom.js';

const IGNORE = 'a, button, input, textarea, select, label, summary, [role="button"], .selbar, .pop, .sheet, [data-no-drag]';
const MIN_MOVE = 6, EDGE = 56, STEP = 18;

/** Which of `rects` (DOMRect-like {left,top,right,bottom}) touch `box`. Pure. */
export function pickIds(rects, box) {
  const out = [];
  rects.forEach((r, i) => { if (r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top) out.push(i); });
  return out;
}

export function enableDragSelect({ root, rowSelector, idOf, getSelected, onBegin, onPick, scroller = null }) {
  if (!root || typeof window === 'undefined') return () => {};
  let s = null, box = null, raf = 0, last = { x: 0, y: 0 };
  const scrollEl = () => scroller || document.scrollingElement || document.documentElement;
  const paint = () => {
    if (!s) return;
    const x1 = Math.min(s.x, last.x), y1 = Math.min(s.y, last.y), x2 = Math.max(s.x, last.x), y2 = Math.max(s.y, last.y);
    if (!box) { box = h('div', { class: 'dsel', 'aria-hidden': 'true' }); document.body.appendChild(box); }
    Object.assign(box.style, { left: `${x1}px`, top: `${y1}px`, width: `${x2 - x1}px`, height: `${y2 - y1}px` });
    const rows = [...root.querySelectorAll(rowSelector)], hit = pickIds(rows.map((r) => r.getBoundingClientRect()), { left: x1, top: y1, right: x2, bottom: y2 });
    const ids = new Set(s.keep ? s.base : []);
    for (const i of hit) { const id = idOf(rows[i]); if (id != null && id !== '') ids.add(id); }
    onPick(ids);
  };
  const loop = () => {
    raf = 0; if (!s || !s.on) return;
    const y = last.y, el = scrollEl(), h2 = window.innerHeight;
    if (y < EDGE) el.scrollTop -= STEP; else if (y > h2 - EDGE) el.scrollTop += STEP; else return;
    paint(); raf = requestAnimationFrame(loop);
  };
  const move = (e) => {
    if (!s) return; last = { x: e.clientX, y: e.clientY };
    if (!s.on) { if (Math.hypot(e.clientX - s.x, e.clientY - s.y) < MIN_MOVE) return; s.on = true; document.documentElement.classList.add('is-dragsel'); onBegin(); s.base = new Set(getSelected()); }
    e.preventDefault(); paint(); if (!raf) raf = requestAnimationFrame(loop);
  };
  const end = () => {
    window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', end, true); window.removeEventListener('pointercancel', end, true);
    if (raf) cancelAnimationFrame(raf); raf = 0;
    if (box) { box.remove(); box = null; }
    document.documentElement.classList.remove('is-dragsel');
    if (s && s.on) { const swallow = (e) => { e.stopPropagation(); e.preventDefault(); }; window.addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', swallow, true), 0); }   // the click that ends a drag must not open anything
    s = null;
  };
  const down = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || s) return;
    const t = e.target; if (!t || typeof t.closest !== 'function' || t.closest(IGNORE) || t.closest(rowSelector)) return;
    s = { x: e.clientX, y: e.clientY, on: false, keep: e.ctrlKey || e.shiftKey || e.metaKey, base: new Set() };
    last = { x: e.clientX, y: e.clientY };
    window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', end, true); window.addEventListener('pointercancel', end, true);
  };
  root.addEventListener('pointerdown', down);
  return () => { root.removeEventListener('pointerdown', down); end(); };
}
