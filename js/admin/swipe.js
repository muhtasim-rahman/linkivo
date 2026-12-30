/**
 * Linkivo — js/admin/swipe.js  (v2.7.7, owner)
 * Purpose: a sideways swipe on a phone moves on, like in a mobile app: between the sub-pages of a section (the page) and between records (the body of the details column).
 *          The content follows the finger, leaves to one side and the next one arrives from the other; at either end it only gives a little and springs back.
 *          It never takes over an up / down scroll, a pinch, a press, or anything that itself scrolls or drags sideways.
 * API: swipeOutcome(dx, ms, width, can) -> -1 | 0 | 1   (pure, tested: -1 = previous, 1 = next)
 *      swipeNav(host, { pane() -> Element, can(dir) -> boolean, go(dir), signal }) -> void      slideIn(element, dir) -> void
 */
const PHONE = '(max-width: 899px)';
const SKIP = 'input, textarea, select, video, audio, iframe, .adm-seg, .adm-tabs, .adm-stage-t, [data-noswipe]';
const still = () => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) || document.documentElement.dataset.motion === 'reduce';

/** A long drag or a quick flick moves on; anything else (or past the last one) stays. */
export function swipeOutcome(dx, ms, width, can = () => true) {
  const dir = dx < 0 ? 1 : -1, far = Math.abs(dx);
  const enough = far > width * 0.24 || (far > 44 && far / Math.max(1, ms) > 0.45);
  return enough && can(dir) ? dir : 0;
}

/** Something between the finger and the host scrolls sideways itself: leave the gesture to it. */
function scrollsSideways(from, host) {
  for (let el = from; el && el !== host; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

export function slideIn(el, dir) {
  if (!el || still()) return;
  const name = dir > 0 ? 'adm-from-right' : 'adm-from-left';
  el.classList.remove('adm-from-right', 'adm-from-left'); void el.offsetWidth; el.classList.add(name);
  el.addEventListener('animationend', () => el.classList.remove(name), { once: true });
}

export function swipeNav(host, { pane, can, go, signal }) {
  let at = null, eat = false;
  const rest = (el, ms = 200) => { el.style.transition = `transform ${ms}ms var(--ease), opacity ${ms}ms var(--ease)`; el.style.transform = ''; el.style.opacity = ''; setTimeout(() => { el.style.transition = ''; }, ms + 20); };
  host.addEventListener('pointerdown', (e) => {
    eat = false; at = null;
    if (e.pointerType === 'mouse' || !matchMedia(PHONE).matches || !e.isPrimary || e.target.closest(SKIP) || scrollsSideways(e.target, host)) return;
    const el = pane(); if (!el) return;
    at = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), dx: 0, on: false, el };
  }, { signal });
  host.addEventListener('pointermove', (e) => {
    if (!at || e.pointerId !== at.id) return;
    const dx = e.clientX - at.x, dy = e.clientY - at.y;
    if (!at.on) {
      if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) { at = null; return; }   // it is a scroll
      if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
      at.on = true; eat = true; host.setPointerCapture?.(e.pointerId); at.el.style.transition = 'none';
    }
    at.dx = dx;
    const free = can(dx < 0 ? 1 : -1), shown = free ? dx : dx * 0.18;
    at.el.style.transform = `translateX(${shown}px)`;
    at.el.style.opacity = String(1 - Math.min(0.4, Math.abs(shown) / (host.clientWidth || 1) * 0.6));
  }, { signal });
  const end = (e) => {
    if (!at || e.pointerId !== at.id) return;
    const { on, dx, t, el } = at; at = null;
    if (!on) return;
    const dir = e.type === 'pointercancel' ? 0 : swipeOutcome(dx, performance.now() - t, host.clientWidth, can);
    if (!dir) { rest(el); return; }
    if (still()) { el.style.transform = ''; el.style.opacity = ''; go(dir); return; }
    el.style.transition = 'transform 140ms var(--ease), opacity 140ms var(--ease)';
    el.style.transform = `translateX(${-dir * 40}%)`; el.style.opacity = '0';
    setTimeout(() => { el.style.transition = ''; el.style.transform = ''; el.style.opacity = ''; go(dir); }, 140);
  };
  host.addEventListener('pointerup', end, { signal }); host.addEventListener('pointercancel', end, { signal });
  // the press that ended a swipe is not a tap on the row under the finger
  host.addEventListener('click', (e) => { if (eat) { eat = false; e.preventDefault(); e.stopPropagation(); } }, { capture: true, signal });
}
