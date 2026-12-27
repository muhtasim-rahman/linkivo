/**
 * Linkivo — js/admin/media-timer.js  (v2.7.6.1)
 * Purpose: lets an admin or moderator temporarily unblur all sensitive media previews across the admin panel for a fixed time
 *          (1, 5, 10, 30 min or 1 hour), with a one-tap "Turn off" button to blur everything back immediately.
 *          Stored in sessionPrefs so it survives a refresh inside the same tab, never persists across browser restarts, and clears on panel lock.
 * API: MEDIA_DURATIONS   mediaUntil() -> ms   isMediaShown() -> boolean   mediaRemaining(now?) -> ms   formatRemaining(ms) -> string
 *      setMediaTimer(minutes)   clearMediaTimer()   onMediaTimerChange(fn) -> off   askMediaTimer() -> Promise<void>
 */
import { h } from '../core/dom.js';
import { sessionPrefs } from '../core/local-prefs.js';
import { btn, choice, flash, tag } from './kit.js';
import { openDialog } from './overlay.js';
import { ic } from './icons.js';

const KEY = 'admin.showMediaUntil';
export const MEDIA_DURATIONS = [
  [1, '1 min'],
  [5, '5 min'],
  [10, '10 min'],
  [30, '30 min'],
  [60, '1 hour']
];

const listeners = new Set();
let expiryTimer = 0;

function notify() {
  for (const fn of [...listeners]) {
    try { fn(isMediaShown()); } catch { /* ignore listener errors */ }
  }
}

function scheduleExpiry() {
  clearTimeout(expiryTimer);
  const left = mediaRemaining();
  if (left > 0) {
    expiryTimer = setTimeout(() => {
      sessionPrefs.remove(KEY);
      notify();
      flash('Sensitive media is blurred again.');
    }, left + 50);
  }
}

export function mediaUntil() {
  const raw = Number(sessionPrefs.get(KEY, 0)) || 0;
  if (!raw) return 0;
  if (raw <= Date.now()) { sessionPrefs.remove(KEY); return 0; }
  return raw;
}

export const isMediaShown = () => mediaUntil() > Date.now();
export const mediaRemaining = (now = Date.now()) => { const u = mediaUntil(); return u ? Math.max(0, u - now) : 0; };

export function formatRemaining(ms) {
  const total = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
  if (!total) return 'Off';
  const hrs = Math.floor(total / 3600), mins = Math.floor((total % 3600) / 60), secs = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

export function setMediaTimer(minutes) {
  const m = Number(minutes) || 0;
  if (m <= 0) return clearMediaTimer();
  sessionPrefs.set(KEY, Date.now() + m * 60000);
  scheduleExpiry();
  notify();
  return mediaUntil();
}

export function clearMediaTimer({ silent = false } = {}) {
  clearTimeout(expiryTimer);
  expiryTimer = 0;
  const had = !!sessionPrefs.get(KEY, 0);
  sessionPrefs.remove(KEY);
  notify();
  if (had && !silent) flash('Sensitive media is blurred again.');
}

export function onMediaTimerChange(fn) {
  listeners.add(fn);
  scheduleExpiry();
  return () => listeners.delete(fn);
}

/** Popup matching the panel's own dialog style: pick 1/5/10/30 min or 1 hour, or turn off immediately. */
export function askMediaTimer() {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'adm-dlg', 'aria-label': 'Show sensitive media' });
    const pick = choice(MEDIA_DURATIONS.map(([m, l]) => [String(m), l]), '5', 'Duration');
    const active = isMediaShown();
    const stateTag = active ? tag(`Active · ${formatRemaining(mediaRemaining())} left`, 'warn') : tag('Currently off');
    const statusRow = h('div', { class: 'adm-timer-st' }, stateTag);
    const go = btn(active ? 'Update timer' : 'Start timer', { kind: 'main' });
    const off = active ? btn('Turn off', { kind: 'danger' }) : null;
    const no = btn('Cancel', { kind: 'quiet' });
    let tick = 0;
    const stopTick = () => { clearInterval(tick); tick = 0; };
    const syncStatus = () => {
      const left = mediaRemaining();
      if (!left) { stateTag.textContent = 'Currently off'; stateTag.classList.remove('is-warn'); stopTick(); return; }
      stateTag.textContent = `Active · ${formatRemaining(left)} left`;
      stateTag.classList.add('is-warn');
    };
    if (active) tick = setInterval(syncStatus, 1000);
    go.addEventListener('click', () => {
      const mins = Number(pick.value) || 5;
      setMediaTimer(mins);
      flash(`Showing sensitive media for ${MEDIA_DURATIONS.find(([m]) => m === mins)?.[1] || `${mins} min`}.`);
      dlg.close();
    });
    off?.addEventListener('click', () => { clearMediaTimer(); dlg.close(); });
    no.addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => { stopTick(); dlg.remove(); resolve(); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.append(
      h('h2', { class: 'adm-dlg-t adm-timer-h' }, ic('eye', 18), h('span', { text: 'Show sensitive media' })),
      h('p', { class: 'adm-dlg-p', text: 'Keep flagged thumbnails and media previews unblurred in the admin panel for a set time. Turning it off blurs everything again immediately.' }),
      statusRow,
      pick.el,
      h('div', { class: 'adm-dlg-row' }, off, h('span', { class: 'adm-sp' }), no, go)
    );
    openDialog(dlg, { beside: false });
    go.focus({ preventScroll: true });
  });
}
