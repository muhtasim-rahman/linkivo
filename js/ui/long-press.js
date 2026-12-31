/**
 * Linkivo — js/ui/long-press.js  (v2.6.4)
 * Purpose: owner request (v2.6.4): on a phone, pressing and holding a folder card opens its menu, and holding a link row starts selecting it. One delegated listener on a
 *          container (the cards and rows are rebuilt often). Touch and pen only: a mouse never long-presses. Moving more than 10 px (scrolling) cancels it, and the tap that
 *          ends a long press is swallowed so the card or row does not also open.
 * API: attachLongPress(root, { selector, onPress(el, event), ms = 480 }) -> detach()
 */
const MOVE_PX = 10;
export function attachLongPress(root, { selector, onPress, ms = 480 }) {
  let press = null, swallow = false, swallowT = 0;
  const down = (e) => {
    if (e.pointerType === 'mouse' || (e.button != null && e.button > 0)) return;
    const el = e.target && e.target.closest ? e.target.closest(selector) : null;
    if (!el || !root.contains(el) || e.target.closest('input, textarea, select')) return;
    press = { el, x: e.clientX, y: e.clientY, timer: setTimeout(() => { if (!press) return; const p = press; press = null; try { onPress(p.el, e); } catch { /* a handler error never breaks scrolling */ } swallow = true; clearTimeout(swallowT); swallowT = setTimeout(() => { swallow = false; }, 900); }, ms) };   // v2.7.8: swallow only AFTER the handler, so a click the handler makes (a menu button) goes through
  };
  const move = (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_PX) { clearTimeout(press.timer); press = null; } };
  const end = () => { if (press) { clearTimeout(press.timer); press = null; } };
  const click = (e) => { if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; } };
  const menu = (e) => { if (press || swallow) e.preventDefault(); };   // the phone's own long-press menu must not open on top
  // v2.6.5 (owner: folder long-press did nothing): on a phone a long press on a LINK (a folder card is one) starts the browser's link drag, which cancels the pointer before our timer ends.
  const drag = (e) => { if (press || swallow) e.preventDefault(); };
  root.addEventListener('pointerdown', down, { passive: true });
  root.addEventListener('pointermove', move, { passive: true });
  root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
  root.addEventListener('click', click, true); root.addEventListener('contextmenu', menu); root.addEventListener('dragstart', drag);
  // v2.7.8: what the long press opened (a menu) lies OUTSIDE `root` and often under the finger: the release must not press an item there. A new touch ends the guard.
  const fresh = () => { swallow = false; };
  window.addEventListener('click', click, true); window.addEventListener('pointerdown', fresh, true);
  return () => { end(); window.removeEventListener('click', click, true); window.removeEventListener('pointerdown', fresh, true); root.removeEventListener('pointerdown', down); root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', end); root.removeEventListener('pointercancel', end); root.removeEventListener('click', click, true); root.removeEventListener('dragstart', drag); root.removeEventListener('contextmenu', menu); };
}
