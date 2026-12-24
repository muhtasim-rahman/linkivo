/**
 * Linkivo — js/admin/session.js  (v2.7.4)
 * Purpose: (1) the panel locks after 10 minutes WITHOUT activity and never while the admin is working (the old fixed 30 minutes are gone); the Worker keeps the same rule: only /admin/touch,
 *              sent when there really was activity, pushes the end of the session forward. A quiet auto refresh is not activity, so it can never keep the panel open.
 *          (2) every minute the open view is read again, but only if there was activity in that minute. (3) the Refresh button: it turns while reading, finishes the full turn, and says how old
 *              the data is ("2m ago").
 * API: decide({ now, active, touched }) -> 'lock' | 'touch' | ''   ago(ms) -> string   watchActivity({ onLock, onTouch, onAuto, signal })   refreshButton(read, signal) -> { el, run(), stamp(at) }
 */
import { h } from '../core/dom.js';
import { ic } from './icons.js';

export const IDLE_MS = 10 * 60000, TOUCH_MS = 60000, AUTO_MS = 60000;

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
    if (now - auto >= AUTO_MS) { const worked = active > auto; auto = now; if (worked && !document.hidden) onAuto(); }
  };
  const seen = () => { if (Date.now() - active >= IDLE_MS) { tick(); return; } active = Date.now(); };   // a laptop that slept: lock first, do not count the wake-up as work
  for (const e of EVENTS) document.addEventListener(e, seen, { capture: true, passive: true, signal });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); }, { signal });
  const t = setInterval(tick, 5000);
  signal.addEventListener('abort', () => clearInterval(t));
}

export function refreshButton(read, signal) {
  const icon = ic('refresh', 18), age = h('span', { class: 'adm-age', 'aria-live': 'off' });
  let at = Date.now(), busy = false, angle = 0, frame = 0;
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
  async function run() {
    if (busy) return;
    busy = true; spin();
    try { await read(); at = Date.now(); } finally { busy = false; paint(); }
  }
  el.addEventListener('click', run);
  const t = setInterval(paint, 5000); signal.addEventListener('abort', () => clearInterval(t));
  paint();
  return { el, run, stamp: (when) => { at = when; paint(); } };
}
