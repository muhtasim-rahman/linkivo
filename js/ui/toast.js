/**
 * Linkivo — js/ui/toast.js  (v2.1.0, reworked v2.3.2)
 * Purpose: minimal toasts (DESIGN section 4): one line, never more than two on screen, optional action (Undo).
 * API: toast(message, { type: 'info'|'error', action: { label, onClick }, duration, points, many, lead, sticky }) -> dismiss()
 *      v2.6.9: `lead` is an element shown at the start of the toast (the unlock padlock plays inside it, ui/unlock-burst.js); it is only used by a toast that is created, never by a counted repeat.
 *      v2.3.1: `points` (a number) adds a small diamond icon and the new points value after the text.
 *      v2.3.2 (owner): the SAME message shown again while its toast is still on screen does not add a second toast: the first one gets a count in brackets
 *      ("Points up. (3)"), shows the newest points and starts its timer again; when the toast is gone the count starts over. Every toast has a small close
 *      button and can be swiped away (left, right or down). The time on screen comes from the setting `toast.duration` (default 2 s); v2.6.5: a caller can only ask for LESS, and `many: true` (an Undo about several items) keeps it at least 5 s.
 */
import { h } from '../core/dom.js';
import { prefs } from '../core/local-prefs.js';
import { icon } from './icons.js';

const MAX = 2;
// v2.6.1 (owner): on a phone one toast at a time (two would cover too much of the screen)
const maxNow = () => (typeof matchMedia === 'function' && matchMedia('(max-width: 899px)').matches ? 1 : MAX);
const MIN_UNDO_MS = 2000;   // v2.6.7
export const TOAST_DEFAULT_MS = 2000;   // v2.5.1 (owner): default 2 s (was 2.5 s)
const SWIPE_X = 70, SWIPE_Y = 36;
export const toastMs = () => { const v = Number(prefs.get('toast.duration', TOAST_DEFAULT_MS)); return v >= 500 && v <= 30000 ? v : TOAST_DEFAULT_MS; };

export function toast(message, { type = 'info', action = null, duration = null, points = null, many = false, lead = null, sticky = false } = {}) {
  const host = document.getElementById('toast-host');
  if (!host) return () => {};
  // v2.6.5 (owner: a toast set to 1 s stayed much longer). Two causes: about 20 callers passed their own long duration, and every Undo toast stayed 5 s at least.
  //   Now the person's Toast time is the CEILING of every toast (a caller may ask for LESS, never more), and only an Undo toast about SEVERAL things (`many: true`) stays at least 5 s.
  const user = toastMs(), base = duration == null ? user : Math.min(duration, user), life = Math.max(action ? MIN_UNDO_MS : 0, action && many ? Math.max(user, 5000) : base),   // v2.6.7 (owner): a toast with an Undo button stays at least 2 s, even when Toast time is 1 s
    key = type + '|' + message;
  // the same toast is still there: count it instead of stacking a copy
  const same = [...host.children].find((c) => c._key === key && !c.classList.contains('is-leaving'));
  if (same) { same._bump(points, action, life); return same._dismiss; }
  while (host.children.length >= maxNow()) host.firstElementChild.remove();
  let timer = null, count = 1, startX = 0, startY = 0, dx = 0, dy = 0, drag = false;
  const text = h('span', { class: 'toast-text', text: message });
  const pts = h('span', { class: 'toast-pts', hidden: points == null }, icon('points', { size: 14 }), h('span', { text: points == null ? '' : String(points) }));
  const actionBtn = h('button', { class: 'toast-action', type: 'button', hidden: !action, text: action ? action.label : '' });
  let act = action;
  actionBtn.addEventListener('click', () => { dismiss(); act && act.onClick && act.onClick(); });
  // v2.6.4 (owner): the close button is always on the right (touch screens too) and a ring around it empties while the toast waits; when the ring is done the toast closes.
  const ringC = h('circle', { class: 'toast-ring-run', cx: '12', cy: '12', r: '10.5', pathLength: '1' });
  const ring = h('svg', { class: 'toast-ring', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, h('circle', { class: 'toast-ring-track', cx: '12', cy: '12', r: '10.5' }), ringC);
  const close = h('button', { class: 'toast-x', type: 'button', 'aria-label': 'Close', on: { click: () => dismiss() } }, ring, icon('close', { size: 13 }));
  const el = h('div', { class: ['toast', type === 'error' && 'is-error', lead && 'has-lead'], role: type === 'error' ? 'alert' : 'status' }, lead, text, pts, actionBtn, close);
  function dismiss(dir = 'down') {
    clearTimeout(timer);
    if (!el.isConnected || el.classList.contains('is-leaving')) return;
    el.style.setProperty('--out', dir === 'left' ? '-60px 0' : dir === 'right' ? '60px 0' : '0 14px');
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 180);
  }
  // v2.6.8 (owner): while the pointer is on a toast (or a button inside it has the keyboard focus) its timer AND its ring stand still; when it leaves, the time that was left runs on.
  let paused = 0, t0 = 0, left = 0;
  const arm = (ms) => {
    if (sticky) { ringC.style.animation = 'none'; return; }   // v2.7.2: a question that waits for an answer (no timer)
    clearTimeout(timer); left = ms; t0 = Date.now();
    el.style.setProperty('--life', `${ms}ms`); ringC.style.animation = 'none'; void ringC.getBoundingClientRect(); ringC.style.animation = '';   // restart the ring with the new time
    if (paused) { ringC.style.animationPlayState = 'paused'; return; }
    timer = setTimeout(dismiss, ms);
  };
  const hold = () => { if (sticky || paused++ > 0) return; clearTimeout(timer); left = Math.max(400, left - (Date.now() - t0)); ringC.style.animationPlayState = 'paused'; };
  const letGo = () => { if (sticky || paused === 0 || --paused > 0) return; t0 = Date.now(); ringC.style.animationPlayState = 'running'; clearTimeout(timer); timer = setTimeout(dismiss, left); };
  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { el._hov = true; hold(); } });
  el.addEventListener('pointerleave', () => { if (el._hov) { el._hov = false; letGo(); } });
  el.addEventListener('focusin', () => { if (!el._foc) { el._foc = true; hold(); } });
  el.addEventListener('focusout', () => { if (el._foc) { el._foc = false; letGo(); } });
  el._key = key; el._dismiss = dismiss;
  el._bump = (p, a, ms) => {
    count++; text.textContent = `${message} (${count})`;
    if (p != null) { pts.hidden = false; pts.lastChild.textContent = String(p); }
    if (a) { act = a; actionBtn.hidden = false; actionBtn.textContent = a.label; }
    el.classList.remove('is-bump'); void el.offsetWidth; el.classList.add('is-bump');
    arm(ms);
  };
  // swipe away: sideways or down; a short drag springs back
  el.addEventListener('pointerdown', (e) => { if (e.target.closest('button') || e.pointerType === 'mouse') return; startX = e.clientX; startY = e.clientY; dx = dy = 0; drag = true; clearTimeout(timer); el.classList.add('is-drag'); try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ } });
  el.addEventListener('pointermove', (e) => { if (!drag) return; dx = e.clientX - startX; dy = Math.max(0, e.clientY - startY); el.style.transform = `translate(${dx}px, ${dy}px)`; el.style.opacity = String(Math.max(0.35, 1 - Math.max(Math.abs(dx) / 220, dy / 120))); });
  const end = () => {
    if (!drag) return; drag = false; el.classList.remove('is-drag');
    if (Math.abs(dx) > SWIPE_X) { dismiss(dx < 0 ? 'left' : 'right'); return; }
    if (dy > SWIPE_Y) { dismiss('down'); return; }
    el.style.transform = ''; el.style.opacity = ''; arm(life);
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  host.appendChild(el);
  arm(life);
  return dismiss;
}
