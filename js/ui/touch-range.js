/**
 * Linkivo — js/ui/touch-range.js  (v2.7.0)
 * Purpose: owner request: on a touch screen, hold a row and drag up or down to select everything the finger passes (like a phone gallery), with auto-scroll near the edges so a long list can be selected in one move.
 *          The long press itself stays in ui/long-press.js; its handler calls begin(). Before begin() this module does nothing, so a normal swipe still scrolls.
 *          Touch events are bound to the TOUCHED NODE: a virtual list removes rows that scroll away, and a removed node still receives its own touch events (they just stop bubbling).
 * API: attachTouchRange(root, { selector, scroller, indexOfId(id) -> number, onRange(from, to) }) -> { begin(el), detach(), active() }
 */
const EDGE_PX = 80, MAX_STEP = 16;
/** Pixels to scroll in one frame for a finger at height y between top and bottom (negative = up). Pure, tested. */
export function edgeStep(y, top, bottom, edge = EDGE_PX, max = MAX_STEP) {
  if (y < top + edge) return -Math.ceil(max * Math.min(1, (top + edge - y) / edge));
  if (y > bottom - edge) return Math.ceil(max * Math.min(1, (y - (bottom - edge)) / edge));
  return 0;
}

export function attachTouchRange(root, { selector, scroller, indexOfId, onRange }) {
  let node = null, point = null, anchor = -1, last = -1, raf = 0;
  const box = () => { const r = scroller && scroller.getBoundingClientRect ? scroller.getBoundingClientRect() : null; return r && r.height ? { top: Math.max(0, r.top), bottom: Math.min(window.innerHeight, r.bottom), left: r.left, right: r.right } : { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth }; };
  const apply = () => {
    if (anchor < 0 || !point) return;
    const b = box(), x = Math.min(Math.max(point.x, b.left + 24), b.right - 24), y = Math.min(Math.max(point.y, b.top + 8), b.bottom - 8);
    const el = document.elementFromPoint(x, y)?.closest(selector); if (!el) return;
    const i = indexOfId(el.dataset.id); if (i < 0 || i === last) return;
    last = i; onRange(anchor, i);
  };
  const loop = () => {
    raf = 0; if (anchor < 0 || !point) return;
    const b = box(), step = edgeStep(point.y, b.top, b.bottom - 72);   // 72: the selection bar sits at the bottom
    if (step) { (scroller || document.scrollingElement).scrollTop += step; apply(); }
    raf = requestAnimationFrame(loop);
  };
  const move = (e) => { const t = e.touches[0]; if (!t) return; point = { x: t.clientX, y: t.clientY }; if (anchor < 0) return; e.preventDefault(); apply(); };
  const end = () => {
    anchor = -1; last = -1; point = null; cancelAnimationFrame(raf); raf = 0;
    if (node) { node.removeEventListener('touchmove', move); node.removeEventListener('touchend', end); node.removeEventListener('touchcancel', end); node = null; }
  };
  const start = (e) => {
    end(); if (e.touches.length !== 1) return;
    node = e.target; point = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    node.addEventListener('touchmove', move, { passive: false }); node.addEventListener('touchend', end); node.addEventListener('touchcancel', end);
  };
  root.addEventListener('touchstart', start, { passive: true });
  return {
    begin(el) { if (!node || !el) return; anchor = indexOfId(el.dataset.id); last = anchor; if (anchor >= 0 && !raf) raf = requestAnimationFrame(loop); },
    active: () => anchor >= 0,
    detach() { end(); root.removeEventListener('touchstart', start); }
  };
}
