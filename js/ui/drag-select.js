/**
 * Linkivo — js/ui/drag-select.js  (v2.6.9, v2.6.10)
 * Purpose: owner item 7: on a PC, press the mouse on a list and drag a rectangle to select every row it touches (Folder page, History, Recycle Bin). Like a file manager:
 *          - starts only with the mouse (touch keeps its long-press), the left button, and not on a button, a link icon or a tick box;
 *          - a plain drag replaces the selection, Ctrl / Shift / Cmd keeps the rows that were already selected and adds;
 *          - the rectangle is drawn over the list (accent outline, soft fill); near the top or bottom edge the page scrolls by itself and the rectangle follows;
 *          - Esc while dragging puts the selection back; releasing over a row does not open it (the click that ends a drag is swallowed);
 *          - a press that moves less than 5 px is an ordinary click.
 * v2.6.10 (owner): (1) the rectangle can also START in the empty space left and right of the content (the gutters of a wide window): pass `outer` (the scroller); a press counts when it lands on the list
 *          (`area`), on the empty page background itself, or on the `.page` column's own blank space (never on a header, a toolbar or a control); (2) Alt + drag UNSELECTS the rows it touches
 *          (`remove: true` in onUpdate); Ctrl / Shift / Cmd still add.
 * API: attachDragSelect({ area, outer?, host(), scroller, hitTest(clientRect) -> id[], canStart?(event), onStart?({ remove }), onUpdate(ids, { additive, remove }), onEnd?({ moved, cancelled }) }) -> detach()
 *      Pure, tested: normRect(a, b) -> { left, top, right, bottom }      rectsTouch(a, b) -> boolean      edgeSpeed(y, top, bottom, zone = 48, max = 22) -> px per frame (negative = up)
 */
export const normRect = (a, b) => ({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) });
export const rectsTouch = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
export function edgeSpeed(y, top, bottom, zone = 48, max = 22) {
  if (y < top + zone) return -Math.min(max, Math.round(((top + zone - y) / zone) * max));
  if (y > bottom - zone) return Math.min(max, Math.round(((y - (bottom - zone)) / zone) * max));
  return 0;
}

const SKIP = 'button, input, textarea, select, summary, label, .lcheck, .lopen, .lmore, .icon-btn, .btn, .chip, .pager, [role="checkbox"], [role="menuitem"], [data-nodrag]';

export function attachDragSelect({ area, outer = null, host, scroller, hitTest, canStart = () => true, onStart = () => {}, onUpdate, onEnd = () => {} }) {
  const fine = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
  const root = outer || area;   // v2.6.10: the presses are listened for on the wider element
  let down = null, active = false, box = null, raf = 0, last = { x: 0, y: 0 }, anchor = null, additive = false, remove = false, hostEl = null;

  const toLocal = (cx, cy) => { const r = hostEl.getBoundingClientRect(); return { x: cx - r.left, y: cy - r.top }; };
  function paint() {
    raf = 0; if (!active) return;
    const sr = scroller.getBoundingClientRect(), sp = edgeSpeed(last.y, sr.top, sr.bottom);
    if (sp) scroller.scrollTop += sp;
    const hr = hostEl.getBoundingClientRect(), a = { x: hr.left + anchor.x, y: hr.top + anchor.y };   // the anchor stays on the same row while the page scrolls
    const r = normRect(a, last);
    box.style.cssText = `left:${r.left - hr.left}px;top:${r.top - hr.top}px;width:${r.right - r.left}px;height:${r.bottom - r.top}px`;
    onUpdate(hitTest({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }), { additive, remove });
    if (sp) raf = requestAnimationFrame(paint);
  }
  const queue = () => { if (!raf) raf = requestAnimationFrame(paint); };

  function begin(e) {
    hostEl = host(); if (!hostEl) { down = null; return; }
    active = true; anchor = toLocal(down.x, down.y); additive = !!(down.ctrl || down.shift || down.meta); remove = !!down.alt;   // v2.6.10: Alt = unselect
    box = document.createElement('div'); box.className = 'dsel'; box.setAttribute('aria-hidden', 'true'); hostEl.appendChild(box);
    document.documentElement.classList.add('is-dragsel');
    try { root.setPointerCapture(down.id); } catch { /* the pointer may already be gone */ }
    onStart({ remove });
  }
  function finish(cancelled) {
    const moved = active;
    cancelAnimationFrame(raf); raf = 0;
    if (box) { box.classList.add('is-out'); const b = box; setTimeout(() => b.remove(), 140); }
    box = null; active = false; down = null;
    document.documentElement.classList.remove('is-dragsel');
    if (moved) { const swallow = (ev) => { ev.preventDefault(); ev.stopPropagation(); }; window.addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', swallow, true), 60); }
    onEnd({ moved, cancelled });
  }

  const onDown = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !fine() || !canStart(e)) return;
    const t = e.target;
    // v2.6.10: on the list, or on EMPTY space beside it (the page background, or the blank part of the page column); never on a header, a toolbar or a control
    const empty = t === root || (t.classList && (t.classList.contains('page') || t.classList.contains('vlist-host')));
    if (!(area.contains(t) || empty)) return;
    if (t.closest && t.closest(SKIP)) return;
    down = { id: e.pointerId, x: e.clientX, y: e.clientY, ctrl: e.ctrlKey, shift: e.shiftKey, meta: e.metaKey, alt: e.altKey };
  };
  const onMove = (e) => {
    if (!down || e.pointerId !== down.id) return;
    last = { x: e.clientX, y: e.clientY };
    if (!active) { if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) return; begin(e); if (!active) return; }
    e.preventDefault(); queue();
  };
  const onUp = (e) => { if (down && e.pointerId === down.id) { if (active) finish(false); else down = null; } };
  const onCancel = () => { if (active) finish(true); else down = null; };
  const onKey = (e) => { if (e.key === 'Escape' && active) { e.stopPropagation(); finish(true); } };
  const onScroll = () => { if (active) queue(); };
  root.addEventListener('pointerdown', onDown); root.addEventListener('pointermove', onMove); root.addEventListener('pointerup', onUp); root.addEventListener('pointercancel', onCancel);
  document.addEventListener('keydown', onKey, true); scroller.addEventListener('scroll', onScroll, { passive: true });
  return () => { root.removeEventListener('pointerdown', onDown); root.removeEventListener('pointermove', onMove); root.removeEventListener('pointerup', onUp); root.removeEventListener('pointercancel', onCancel); document.removeEventListener('keydown', onKey, true); scroller.removeEventListener('scroll', onScroll); if (active) finish(true); };
}
