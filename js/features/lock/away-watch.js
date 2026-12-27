/**
 * Linkivo — js/features/lock/away-watch.js  (v2.7.4)
 * Purpose: decides when being away from a tab should lock the app (owner: "after I open a link in a new tab the app locks when the timer ends; handle it smartly on phones and computers").
 *            1. Reading a link you opened from Linkivo gets its own, longer time (per device, 15 minutes unless changed). It never shortens Auto lock, and "Immediately" stays immediately.
 *            2. Any visible Linkivo tab or window counts as using the app, so a tab in the background never locks the one you are looking at.
 * v2.7.6 (owner): the computer-idle rule (IdleDetector) was removed, and the default for a link is now "Same as Auto lock".
 * API: allowance({ away, grace, link }) -> seconds   shouldLock({ away, allow, gone }) -> boolean   (pure, tested)
 *      createAwayWatch({ lockIt, extend, hold }) -> { present(), activity(), lastActivity(), leave(away), back(away) -> boolean, stop() }
 *      GRACE_CHOICES  getGrace() setGrace(seconds)
 */
import { prefs } from '../../core/local-prefs.js';

export const GRACE_CHOICES = [{ value: '0', label: 'Same as Auto lock' }, { value: '300', label: '5 minutes' }, { value: '900', label: '15 minutes' }, { value: '1800', label: '30 minutes' }, { value: '3600', label: '1 hour' }];
const GRACE_KEY = 'lock.linkGrace', SEEN_KEY = 'lock.visibleAt', ACT_KEY = 'lock.activeAt';
const LINK_WINDOW = 2 * 60000;

export const getGrace = () => { const n = Number(prefs.get(GRACE_KEY, 0)); return GRACE_CHOICES.some((c) => Number(c.value) === n) ? n : 0; };
export const setGrace = (seconds) => prefs.set(GRACE_KEY, Number(seconds));

export const allowance = ({ away, grace, link }) => (away > 0 && link && grace > away ? grace : away);
/** `gone`: ms since the app was last on screen anywhere. */
export function shouldLock({ away, allow, gone }) {
  if (!(away >= 0) || !(gone > 0)) return false;
  return gone >= allow * 1000;
}

export function createAwayWatch({ lockIt, hold = () => {} }) {
  let openedAt = 0, hiddenAt = 0, allow = 0, timer = null, wroteAct = 0;
  const hidden = () => document.visibilityState === 'hidden';
  const clear = () => { clearTimeout(timer); timer = null; };
  const elsewhere = () => Number(prefs.get(SEEN_KEY, 0)) || 0;
  const later = (ms) => { clear(); timer = setTimeout(fire, Math.max(1000, ms)); };
  function fire() {
    timer = null; if (!hidden()) return;
    const left = Math.max(hiddenAt, elsewhere()) + allow * 1000 - Date.now();
    if (left <= 0) lockIt('away'); else later(left);
  }

  /* ---- a link was opened from this page: the next departure is "reading it" */
  const noteLink = () => { openedAt = Date.now(); };
  const onPointer = (e) => { const a = e.target && e.target.closest ? e.target.closest('a[href]') : null; if (a && /^https?:/.test(a.href) && (a.target === '_blank' || e.type !== 'click' || e.ctrlKey || e.metaKey || e.shiftKey)) noteLink(); };
  for (const t of ['click', 'auxclick', 'contextmenu']) document.addEventListener(t, onPointer, true);
  window.addEventListener('lk:opened', noteLink);

  return {
    present() { if (!hidden()) prefs.set(SEEN_KEY, Date.now()); },
    activity() { const now = Date.now(); if (now - wroteAct > 5000) { wroteAct = now; prefs.set(ACT_KEY, now); } },
    lastActivity: () => Number(prefs.get(ACT_KEY, 0)) || 0,
    leave(seconds) {
      hiddenAt = Date.now();
      allow = allowance({ away: seconds, grace: getGrace(), link: hiddenAt - openedAt < LINK_WINDOW });
      if (allow > seconds) hold(allow);   // a reload after the tab was thrown away, and the server session, get the same time
      if (allow > 0) later(allow * 1000);
    },
    back(seconds) {
      clear(); if (!hiddenAt) return false;
      const gone = Date.now() - Math.max(hiddenAt, elsewhere());
      hiddenAt = 0; openedAt = 0;
      return shouldLock({ away: seconds, allow: Math.max(allow, seconds), gone });
    },
    stop() { clear(); for (const t of ['click', 'auxclick', 'contextmenu']) document.removeEventListener(t, onPointer, true); window.removeEventListener('lk:opened', noteLink); }
  };
}
