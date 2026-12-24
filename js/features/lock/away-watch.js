/**
 * Linkivo — js/features/lock/away-watch.js  (v2.7.4)
 * Purpose: decides when being away from a tab should lock the app (owner: "after I open a link in a new tab the app locks when the timer ends; handle it smartly on phones and computers").
 *            1. Reading a link you opened from Linkivo gets its own, longer time (per device, 15 minutes unless changed). It never shortens Auto lock, and "Immediately" stays immediately.
 *            2. Any visible Linkivo tab or window counts as using the app, so a tab in the background never locks the one you are looking at.
 *            3. Computers with Chrome or Edge, if switched on and allowed: the time only runs while you are idle at the COMPUTER (IdleDetector); a screen lock locks at once.
 *               A tab the browser froze (no heartbeat) falls back to the plain time rule, so a sleeping machine can never stay open.
 * API: allowance({ away, grace, link }) -> seconds   shouldLock({ away, allow, gone, smart }) -> boolean   (pure, tested)
 *      createAwayWatch({ lockIt, extend, hold }) -> { present(), activity(), lastActivity(), leave(away), back(away) -> boolean, stop() }
 *      GRACE_CHOICES  getGrace() setGrace(seconds)  smartSupported()  getSmart()  setSmart(on) -> Promise<boolean>
 */
import { prefs } from '../../core/local-prefs.js';

export const GRACE_CHOICES = [{ value: '0', label: 'Same as Auto lock' }, { value: '300', label: '5 minutes' }, { value: '900', label: '15 minutes' }, { value: '1800', label: '30 minutes' }, { value: '3600', label: '1 hour' }];
const GRACE_KEY = 'lock.linkGrace', SMART_KEY = 'lock.smartIdle', SEEN_KEY = 'lock.visibleAt', ACT_KEY = 'lock.activeAt';
const LINK_WINDOW = 2 * 60000, FROZEN_MS = 3 * 60000, BEAT_MS = 30000, IDLE_STEP = 60000;

export const getGrace = () => { const n = Number(prefs.get(GRACE_KEY, 900)); return GRACE_CHOICES.some((c) => Number(c.value) === n) ? n : 900; };
export const setGrace = (seconds) => prefs.set(GRACE_KEY, Number(seconds));
export const smartSupported = () => typeof window !== 'undefined' && 'IdleDetector' in window && !(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
export const getSmart = () => smartSupported() && prefs.get(SMART_KEY, false) === true;
/** Must be called straight from a tap: the browser only asks for the permission then. */
export async function setSmart(on) {
  if (on) { try { if ((await window.IdleDetector.requestPermission()) !== 'granted') return false; } catch { return false; } }
  prefs.set(SMART_KEY, on === true); return true;
}

export const allowance = ({ away, grace, link }) => (away > 0 && link && grace > away ? grace : away);
/** `gone`: ms since the app was last on screen anywhere. `smart`: null, or what the computer reported while we were away. */
export function shouldLock({ away, allow, gone, smart = null }) {
  if (!(away >= 0) || !(gone > 0)) return false;
  if (smart) return smart.screenLocked || smart.idleFor >= away * 1000;
  return gone >= allow * 1000;
}

export function createAwayWatch({ lockIt, extend = () => {}, hold = () => {} }) {
  let openedAt = 0, hiddenAt = 0, allow = 0, away = -1, timer = null, idleAt = 0, screenLocked = false, frozen = false, beatAt = Date.now(), extendedAt = 0, ctrl = null, running = false, wroteAct = 0;
  const hidden = () => document.visibilityState === 'hidden';
  const clear = () => { clearTimeout(timer); timer = null; };
  const elsewhere = () => Number(prefs.get(SEEN_KEY, 0)) || 0;
  const later = (ms) => { clear(); timer = setTimeout(fire, Math.max(1000, ms)); };
  function fire() {
    timer = null; if (!hidden()) return;
    const since = Math.max(hiddenAt, elsewhere()), left = since + (running ? away : allow) * 1000 - Date.now();
    if (running && !idleAt) return;   // still at the computer
    if (running ? Date.now() - Math.max(idleAt, since) >= away * 1000 : left <= 0) lockIt('away'); else later(running ? away * 1000 - (Date.now() - idleAt) : left);
  }

  /* ---- a link was opened from this page: the next departure is "reading it" */
  const noteLink = () => { openedAt = Date.now(); };
  const onPointer = (e) => { const a = e.target && e.target.closest ? e.target.closest('a[href]') : null; if (a && /^https?:/.test(a.href) && (a.target === '_blank' || e.type !== 'click' || e.ctrlKey || e.metaKey || e.shiftKey)) noteLink(); };
  for (const t of ['click', 'auxclick', 'contextmenu']) document.addEventListener(t, onPointer, true);
  window.addEventListener('lk:opened', noteLink);

  /* ---- the computer itself (only when switched on) */
  async function watchComputer() {
    if (running || !getSmart()) return;
    try {
      ctrl = new AbortController(); const d = new window.IdleDetector();
      d.addEventListener('change', () => {
        if (!getSmart()) return;
        if (d.screenState === 'locked') { screenLocked = true; lockIt('away'); return; }   // at once; the controller ignores it when Auto lock is Never
        if (d.userState === 'idle') { idleAt = idleAt || Date.now() - IDLE_STEP; if (hidden() && away > 0) later(away * 1000 - IDLE_STEP); } else { idleAt = 0; clear(); }
      });
      await d.start({ threshold: IDLE_STEP, signal: ctrl.signal }); running = true;
    } catch { running = false; }
  }
  const beat = setInterval(() => {
    const now = Date.now(); if (now - beatAt > FROZEN_MS) frozen = true; beatAt = now;
    if (running && hidden() && !idleAt && !screenLocked && away > 0 && now - extendedAt > 10 * 60000) { extendedAt = now; extend(3600); }
  }, BEAT_MS);
  if (beat && typeof beat === 'object' && beat.unref) beat.unref();

  return {
    present() { if (!hidden()) { prefs.set(SEEN_KEY, Date.now()); watchComputer(); } },
    activity() { const now = Date.now(); if (now - wroteAct > 5000) { wroteAct = now; prefs.set(ACT_KEY, now); } },
    lastActivity: () => Number(prefs.get(ACT_KEY, 0)) || 0,
    leave(seconds) {
      if (running && !getSmart()) { ctrl?.abort(); running = false; }   // switched off since it started: the plain time rule again
      away = seconds; hiddenAt = Date.now(); beatAt = hiddenAt; frozen = false; screenLocked = false; idleAt = 0;
      allow = allowance({ away, grace: getGrace(), link: hiddenAt - openedAt < LINK_WINDOW });
      if (running) { extendedAt = hiddenAt; extend(3600); hold(3600); return; }
      if (allow > away) hold(allow);   // a reload after the tab was thrown away, and the server session, get the same time
      if (allow > 0) later(allow * 1000);
    },
    back(seconds) {
      clear(); if (!hiddenAt) return false;
      const now = Date.now(), gone = now - Math.max(hiddenAt, elsewhere()); if (now - beatAt > FROZEN_MS) frozen = true;
      const smart = running && !frozen && getSmart() ? { screenLocked, idleFor: idleAt ? now - idleAt : 0 } : null;
      hiddenAt = 0; openedAt = 0;
      return shouldLock({ away: seconds, allow: Math.max(allow, seconds), gone, smart });
    },
    stop() { clear(); clearInterval(beat); ctrl?.abort(); running = false; for (const t of ['click', 'auxclick', 'contextmenu']) document.removeEventListener(t, onPointer, true); window.removeEventListener('lk:opened', noteLink); }
  };
}
