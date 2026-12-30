/**
 * Linkivo — js/admin/session.js  (v2.7.4)
 * Purpose: (1) the panel locks after 10 minutes WITHOUT activity and never while the admin is working (the old fixed 30 minutes are gone); the Worker keeps the same rule: only /admin/touch,
 *              sent when there really was activity, pushes the end of the session forward. A quiet auto refresh is not activity, so it can never keep the panel open.
 *          (2) every 3 minutes (v2.7.6) the open view is read again while the tab is visible and there was activity in the last 5 minutes, and at once on returning. (3) the Refresh button: it turns while reading, finishes the full turn, and says how old
 *              the data is ("2m ago").
 * API: decide({ now, active, touched }) -> 'lock' | 'touch' | ''   ago(ms) -> string   watchActivity({ onLock, onTouch, onAuto, signal })   refreshButton(read, signal) -> { el, run(), stamp(at) }   (v2.7.7: run() returns the read in progress)
 */
import { h } from '../core/dom.js';
import { ic } from './icons.js';

// v2.7.6 (owner: the refreshes were tiring): every 3 minutes, and coming back to the tab reads again only when the data is that old.
export const IDLE_MS = 10 * 60000, TOUCH_MS = 60000, AUTO_MS = 3 * 60000, HERE_MS = 5 * 60000, BACK_MS = AUTO_MS;

export function decide({ now, active, touched }) {
  if (now - active >= IDLE_MS) return 'lock';
  return active > touched && now - touched >= TOUCH_MS ? 'touch' : '';
}
export const ago = (ms) => (ms < 10000 ? 'just now' : ms < 60000 ? `${Math.floor(ms / 1000)}s ago` : ms < 3600000 ? `${Math.floor(ms / 60000)}m ago` : `${Math.floor(ms / 3600000)}h ago`);

const EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];
export function watchActivity({ onLock, onTouch, onAuto, signal }) {
  let active = Date.now(), touched = Date.now(), auto = Date.now(), locked = false;
  const tick = () => {
    if (locked) return;
    const now = Date.now(), what = decide({ now, active, touched });
    if (what === 'lock') { locked = true; onLock(); return; }
    if (what === 'touch') { touched = now; onTouch(); }
    // v2.7.5 (owner: "auto refresh does not work well"): it used to need a mouse move inside that very minute, and a hidden tab used up its turn.
    //   Now a visible panel is read again every minute for as long as somebody has been there in the last 5 minutes, and at once on coming back to the tab.
    if (!document.hidden && now - auto >= AUTO_MS && now - active < HERE_MS) { auto = now; onAuto(); }
  };
  const seen = () => { if (Date.now() - active >= IDLE_MS) { tick(); return; } active = Date.now(); };   // a laptop that slept: lock first, do not count the wake-up as work
  for (const e of EVENTS) document.addEventListener(e, seen, { capture: true, passive: true, signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    tick();
    const now = Date.now(); if (!locked && now - auto >= BACK_MS) { auto = now; onAuto(); }
  }, { signal });
  const t = setInterval(tick, 5000);
  signal.addEventListener('abort', () => clearInterval(t));
}

export function refreshButton(read, signal) {
  const icon = ic('refresh', 18), age = h('span', { class: 'adm-age', 'aria-live': 'off' });
  let at = Date.now(), busy = false, angle = 0, frame = 0, reading = null;
  const still = () => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) || document.documentElement.dataset.motion === 'reduce';
  const paint = () => { age.textContent = ago(Date.now() - at); };
  const spin = () => {
    if (frame || still()) return;
    let last = performance.now(), end = 0;
    const step = (now) => {
      const dt = Math.min(64, now - last); last = now;
      if (busy) angle += dt * 0.45;
      else { if (!end) end = Math.max(360, Math.ceil(angle / 360) * 360); angle = Math.min(end, angle + dt * 1.2); }   // the answer is here: finish the turn, a little faster
      icon.firstElementChild.style.transform = `rotate(${angle}deg)`;
      if (busy || angle < end) frame = requestAnimationFrame(step); else { frame = 0; angle = 0; icon.firstElementChild.style.transform = ''; }
    };
    frame = requestAnimationFrame(step);
  };
  const el = h('button', { type: 'button', class: 'adm-fresh', title: 'Refresh now', 'aria-label': 'Refresh now' }, age, icon);
  /** v2.7.7: a second call while reading gets the same promise, so pull-to-refresh and this button stay in step. */
  function run() {
    if (reading) return reading;
    busy = true; spin();
    reading = (async () => { try { await read(); at = Date.now(); } finally { busy = false; reading = null; paint(); } })();
    return reading;
  }
  el.addEventListener('click', run);
  const t = setInterval(paint, 5000); signal.addEventListener('abort', () => clearInterval(t));
  paint();
  return { el, run, stamp: (when) => { at = when; paint(); } };
}
