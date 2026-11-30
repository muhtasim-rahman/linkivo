/**
 * Linkivo — js/ui/auto-motion.js  (v2.6.3)
 * Purpose: "no hard cuts" for the whole app (owner: a collapse, an expand, a panel that appears after a click had no transition). Two document-wide rules
 *          that need no change in any page:
 *            1) An element whose `hidden` attribute is removed fades in (opacity only: some elements are positioned with transform or translate and
 *               must not be moved by an animation). Opt out with `data-no-motion` on the element or an ancestor (toasts, popups and the splash animate themselves).
 *            2) <details> opens and closes with a height animation (the browser opens it instantly otherwise): Import "Supported file types", Options,
 *               the export sections, the documentation index.
 *          Both honour the Motion setting and the system's reduced-motion choice, and do nothing where the Web Animations API is missing.
 *          Hiding is still instant (an element that is `display: none` can not be animated); the content that replaces it fades in, so a change never cuts.
 * API: startAutoMotion() -> stop()     detailsTimes({ from, to }) -> { duration } (pure, tested)
 */
import { motionOk } from './motion.js';

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** Duration grows a little with the distance moved, between 160 and 300 ms. */
export function detailsTimes({ from, to }) { return { duration: Math.round(Math.min(300, Math.max(160, 140 + Math.abs(to - from) * 0.35))) }; }

const skip = (el) => !!(el.closest && el.closest('[data-no-motion], .toast, .sheet, .pop, .splash, .tip, .fsb-layer'));

function fadeIn(el) {
  if (!el.isConnected || skip(el) || el.getClientRects().length === 0) return;
  try { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 190, easing: EASE }); } catch { /* an element that can not animate simply appears */ }
}

function toggleDetails(d) {
  const sum = d.querySelector(':scope > summary');
  if (!sum) return false;
  d.__fx?.cancel();
  const opening = !d.open, from = d.offsetHeight;
  let to;
  if (opening) { d.open = true; to = d.offsetHeight; }
  else { d.open = false; to = d.offsetHeight; d.open = true; }   // measure the closed height, then stay open until the animation ends
  const prevOverflow = d.style.overflow; d.style.overflow = 'hidden';
  const a = d.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: detailsTimes({ from, to }).duration, easing: EASE });
  d.__fx = a;
  const done = () => { d.__fx = null; d.style.overflow = prevOverflow; if (!opening) d.open = false; };
  a.addEventListener('finish', done); a.addEventListener('cancel', () => { d.style.overflow = prevOverflow; });
  return true;
}

export function startAutoMotion() {
  if (typeof document === 'undefined' || typeof MutationObserver !== 'function') return () => {};
  const mo = new MutationObserver((list) => {
    if (!motionOk() || document.hidden) return;
    for (const m of list) { if (m.type === 'attributes' && m.attributeName === 'hidden' && m.oldValue !== null && !m.target.hasAttribute('hidden')) fadeIn(m.target); }
  });
  mo.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });
  const onClick = (e) => {
    const s = e.target.closest && e.target.closest('summary'); if (!s || e.defaultPrevented) return;
    const d = s.parentElement;
    if (!d || d.tagName !== 'DETAILS' || !motionOk() || typeof d.animate !== 'function' || skip(d)) return;
    if (toggleDetails(d)) e.preventDefault();
  };
  document.addEventListener('click', onClick);
  return () => { mo.disconnect(); document.removeEventListener('click', onClick); };
}
