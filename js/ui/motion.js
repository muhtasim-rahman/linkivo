/**
 * Linkivo — js/ui/motion.js  (v2.3.1)
 * Purpose: the few reusable "smooth change" helpers (owner: v2.3.0 felt like hard cuts). Each one honours the Motion setting and the system's
 *          reduced-motion choice, and falls back to an instant change where the Web Animations API is missing (old browsers, jsdom).
 * API: motionOk() -> boolean
 *      swapContent(host, render, { dir = 1, out = 110, grow = 240 }) -> Promise<void>   the old content slides out, `render()` fills the host, the host's height
 *          grows or shrinks to the new content while the new content slides in from the side `dir` points to (1 = forward, -1 = back)
 *      staggerIn(nodes, { step = 24, max = 12 })   a short rise-and-fade, one after another (search results, lists that just arrived)
 *      flashRow(el, { ms = 2600 })   a calm outline pulse that marks "this is the row you were sent to"
 *      softIn(el, { from = .35, ms = 240 })   v2.6.9: a list that was just refreshed, switched or filtered fades from half visible to full (no hard cut)
 *      flip(host, change, { ms = 260 })   v2.6.10: runs `change()` (adds, moves or removes children) and glides every child that moved from its old place to the new one
 *      setDetails(details, open, { ms = 240 })   v2.6.10: opens / closes a <details> with a height + fade animation (the browser snaps it); Reduced motion or no animation API: it just toggles
 *      fadeRemove(nodes, { ms = 190 }) -> Promise   v2.6.10: the nodes fade and shrink a little ALL AT ONCE, then they are removed in one flip so the rest glides into the gap
 */
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
export function motionOk() {
  if (typeof document === 'undefined') return false;
  if (document.documentElement.dataset.motion === 'reduce') return false;
  return !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}
const canAnimate = (el) => motionOk() && el && typeof el.animate === 'function';

export async function swapContent(host, render, { dir = 1, out = 110, grow = 240 } = {}) {
  if (!canAnimate(host) || !host.firstElementChild) { render(); return; }
  const from = host.offsetHeight;
  host.style.overflow = 'hidden'; host.style.height = from + 'px';
  try { await host.animate([{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0, transform: `translateX(${-dir * 14}px)` }], { duration: out, easing: 'ease-in', fill: 'forwards' }).finished; } catch { /* cancelled: carry on */ }
  render();
  host.style.height = 'auto'; const to = host.offsetHeight; host.style.height = from + 'px';
  host.getAnimations().forEach((a) => a.cancel());
  void host.offsetHeight;
  const a1 = host.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: grow, easing: EASE });
  const a2 = host.animate([{ opacity: 0, transform: `translateX(${dir * 18}px)` }, { opacity: 1, transform: 'translateX(0)' }], { duration: grow, easing: EASE });
  host.style.height = to + 'px';
  try { await Promise.all([a1.finished, a2.finished]); } catch { /* cancelled */ }
  host.style.height = ''; host.style.overflow = '';
}

export function staggerIn(nodes, { step = 24, max = 12 } = {}) {
  let i = 0;
  for (const n of nodes) {
    if (!canAnimate(n)) return;
    if (i >= max) break;
    n.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: i * step, easing: EASE, fill: 'backwards' });
    i++;
  }
}

export function softIn(el, { from = 0.35, ms = 240 } = {}) {
  if (!canAnimate(el)) return;
  try { for (const a of el.getAnimations()) if (a.__soft) a.cancel(); const a = el.animate([{ opacity: from }, { opacity: 1 }], { duration: ms, easing: EASE }); a.__soft = true; } catch { /* appears at once */ }
}

export function flashRow(el, { ms = 2600 } = {}) {   // v2.6.3: `ms` also sets the length of the animation itself (Show in folder keeps the mark for 5 seconds)
  if (!el) return;
  el.classList.remove('is-flash'); el.style.setProperty('--flash-ms', `${ms}ms`); void el.offsetWidth;
  el.classList.add('is-flash');
  setTimeout(() => { el.classList.remove('is-flash'); el.style.removeProperty('--flash-ms'); }, ms);
}

/** v2.6.10 (owner): FLIP. Reads where each child is, runs `change()`, then plays a short slide from the old place to the new one. Children that are fading out (`__leaving`) are left alone.
 *  Without the Web Animations API (or with reduced motion) `change()` just runs. */
export function flip(host, change, { ms = 260 } = {}) {
  if (!canAnimate(host)) { change(); return; }
  const first = new Map(); for (const k of host.children) if (!k.__leaving) first.set(k, k.getBoundingClientRect());
  change();
  for (const k of host.children) {
    const f = first.get(k); if (!f || k.__leaving) continue;
    const l = k.getBoundingClientRect(), dx = f.left - l.left, dy = f.top - l.top;
    if (!dx && !dy) continue;
    try { k.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: ms, easing: EASE }); } catch { /* moves at once */ }
  }
}

/** v2.6.10 (owner: "show everything going away with an animation first"): all given nodes fade out together, then ONE flip removes them and the others glide up. Resolves when they are gone. */
export async function fadeRemove(nodes, { ms = 190 } = {}) {
  const list = (nodes || []).filter((n) => n && n.parentNode);
  if (!list.length) return;
  const host = list[0].parentNode;
  for (const n of list) { n.__leaving = true; n.style.pointerEvents = 'none'; }
  if (canAnimate(host)) {
    try { await Promise.all(list.map((n) => n.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.96)' }], { duration: ms, easing: 'ease-in', fill: 'forwards' }).finished)); } catch { /* cancelled: remove anyway */ }
  }
  flip(host, () => { for (const n of list) n.remove(); });
}

/** v2.6.10 (owner: "the export sections open and close without any transition"): animates the body of a <details> (every child except the <summary>). Opening sets `open` first and grows the body from 0;
 *  closing shrinks it and only then clears `open`. A second call while one is running cancels the first and starts from where the body is now. */
export function setDetails(d, open, { ms = 240 } = {}) {
  const body = [...d.children].find((c) => c.tagName !== 'SUMMARY');
  if (d.__anim) { try { d.__anim.cancel(); } catch { /* ignore */ } d.__anim = null; delete d.dataset.closing; }
  if (!body || open === d.open || !canAnimate(d)) { d.open = open; return; }
  body.style.overflow = 'hidden';
  const full = () => { body.style.overflow = ''; };
  if (open) {
    d.open = true;
    const h = body.offsetHeight;
    const a = d.__anim = body.animate([{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }], { duration: ms, easing: EASE });
    a.onfinish = () => { if (d.__anim === a) d.__anim = null; full(); }; a.oncancel = full;
  } else {
    const h = body.offsetHeight;
    d.dataset.closing = '1';   // css turns the chevron back right away
    const a = d.__anim = body.animate([{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: ms, easing: EASE });
    a.onfinish = () => { d.open = false; delete d.dataset.closing; if (d.__anim === a) d.__anim = null; full(); }; a.oncancel = () => { delete d.dataset.closing; full(); };
  }
}
