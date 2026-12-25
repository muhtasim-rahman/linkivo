/**
 * Linkivo — js/features/lock/lock-controller.js  (v2.5.0)
 * Purpose: runs the app lock around the app.
 *          ensureUnlocked(session): called by boot BEFORE the data layer starts. Reads the lock state (account: the Worker-written `lockState`; guest: this device), and when the lock
 *            is on shows the lock screen and waits for the PIN. Every page load starts locked. Resolves true when the app may start, false when the person left instead (log out).
 *          startLockWatch({ router, reinit }): while the app runs: lock now / auto lock after the app was away for the chosen time (one setting, v2.5.1) /
 *            the keep-alive that extends the server session / another device locking the account. When it locks it removes the page from the DOM (router.suspend), stops the data
 *            layer (teardownData: nothing of the library stays in memory) and shows the lock screen; after the PIN it starts everything again (reinit).
 *          installSensitiveGate(): requireSensitive() asks for the PIN, then remembers it for 5 minutes (the Worker's session stays the real protection).
 * API: ensureUnlocked(session) -> Promise<boolean>   startLockWatch({ router, reinit }) -> stop()   installSensitiveGate()   lockApp()   markVerified()
 */
import { subscribeSession, getSession } from '../../core/session.js';
import { createAwayWatch } from './away-watch.js';
import { needsConfirm, confirmAccount, CONFIRM_KEY } from './account-confirm.js';
import { reloadLockSettings, onRemoteLockOff, loadLock, getLock, subscribeLock, isLocked, lockNow, extendSession, verifyPin, resetLock, tryResume, touchSeen, openServerSession, serverSessionAlive } from '../../core/lock.js';   // v2.5.5: tryResume, touchSeen, openServerSession, serverSessionAlive
import { log } from '../../core/logger.js';
import { setSensitiveVerifier } from '../../core/sensitive.js';
import { teardownData, getEngine } from '../../core/app-data.js';
import { loadFirebase } from '../../core/firebase-loader.js';
import { createSupabaseAdapter } from '../../engine/supabase-adapter.js';
import { toast } from '../../ui/toast.js';
import { closeAllOverlays } from '../../core/overlay-registry.js';
import { closeVault, closeStaleVaultSession } from '../../core/vault.js';
import { resetSecurityGate } from '../../core/security-gate.js';
import { endSplash } from '../splash/splash.js';
import { showLockScreen } from './lock-screen.js';
import { askPin } from './pin-sheet.js';
import { prefs } from '../../core/local-prefs.js';   // v2.6.9

/** v2.6.9 (owner): right after a sign-in the PIN screen waits one minute; without the PIN the account is signed out again. Pure: `loginAt` is when the person signed in on this device (core: device.login). */
export const SIGNIN_PIN_MS = 60 * 1000;
export const isFreshSignIn = (loginAt, now = Date.now(), window = 2 * 60 * 1000) => Number(loginAt) > 0 && now - Number(loginAt) >= 0 && now - Number(loginAt) <= window;

const WINDOW_MS = 5 * 60 * 1000, TICK_MS = 15000, KEEP_ALIVE_MS = 60000;
let screen = null, loadedKey = '', verifiedAt = 0, reinitFn = null;
/** Starts the data layer and the page again (after the lock was turned on or off, or the PIN changed): used by Settings > Security. */
export const reinitApp = async () => { if (reinitFn) await reinitFn(); };
const keyOf = (s) => `${s.mode}:${s.user ? s.user.uid : ''}`;
export const markVerified = () => { verifiedAt = Date.now(); };

export async function ensureUnlocked(session) {
  if (session.mode !== 'account' && session.mode !== 'guest') { if (loadedKey) { loadedKey = ''; resetLock(); } return true; }
  const key = keyOf(session);
  if (loadedKey !== key) {
    let adapter = null;
    if (session.mode === 'account') { try { adapter = createSupabaseAdapter({ firebase: await loadFirebase() }); } catch { adapter = null; } }
    await loadLock(session, adapter); loadedKey = key;
    if (adapter && getLock().enabled) reloadLockSettings(adapter).catch(() => { /* the copy on this device stays */ });   // v2.7.4: see loadLock
  }
  if (!isLocked()) return true;
  if (await tryResume()) { markVerified(); return true; }   // v2.5.5: "Ask for the PIN on every reload" is OFF and the Auto lock time has not passed
  endSplash();   // the lock screen is the first thing seen
  return new Promise((resolve) => {
    let settled = false, off = () => {}, offLock = () => {}, gate = 0;
    const done = (v) => { if (settled) return; settled = true; clearTimeout(gate); off(); offLock(); resolve(v); };
    offLock = subscribeLock((s) => { if (!s.enabled && s.open) { screen && screen.dispose(); screen = null; done(true); } });   // v2.7.4: the lock was turned off elsewhere while this pad was up
    // v2.6.9 (owner): signed in a moment ago and the PIN screen is not opened within a minute = signed out. Only for an account that was just signed in (not a reload, not a lock).
    if (session.mode === 'account' && isFreshSignIn(prefs.get('device.login', 0))) {
      gate = setTimeout(async () => {
        if (settled) return;
        log.info('lock', 'no PIN within a minute of sign-in: signed out');
        try { const [a, s] = await Promise.all([import('../auth/auth-service.js'), import('../search/search-store.js')]); s.clearSearchHistory(); await a.signOutUser(); toast('You were signed out: the PIN was not entered within a minute.'); } catch (e) { log.warn('lock', 'sign-out after the PIN time failed', String(e && e.message || e)); }
      }, SIGNIN_PIN_MS);
      if (gate && typeof gate === 'object' && gate.unref) gate.unref();
    }
    off = subscribeSession((s) => { if (keyOf(s) !== key) { screen && screen.dispose(); screen = null; loadedKey = ''; done(false); } });   // logged out from the lock screen
    showLockScreen({ session, router: null, onUnlocked: () => { markVerified(); screen = null; done(true); } }).then((s) => { screen = s; });
  });
}

/** Locks the app right now (the Lock button, the idle timer, leaving the app, another device). Idempotent. */
// v2.6.3 (owner: "it locks by itself after a while although I set 5 minutes"): every lock now says WHY on the lock screen and in the log. A lock on another device ends the one server session of the
// account, so every device locks at its next keep-alive: that is shown as "Locked from another device or the session ended".
// v2.7.3 (owner: that message kept showing although nothing was opened elsewhere, and "every device has its own timer and session"): sessions are per device now, the message is gone (`session` says nothing).
const when = (s) => (s >= 60 ? `${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? '' : 's'}` : `${s} seconds`);
export const lockReasonText = (r, away = 0) => ({ left: 'Locked because you left the app.', away: `Locked because the app was away for ${when(away)}.`, idle: `Locked after ${when(away)} without activity.`, session: '', manual: 'Locked.' }[r] || '');
export async function lockApp(router, reinit, reason = 'manual') {
  const st = getLock(); if (!st.enabled || screen || shut) return;
  log.info('lock', 'locked', { reason, away: st.away });
  if (st.open) await lockNow();   // (Settings > Lock now already did this; the page and data still have to go)
  resetSecurityGate();   // v2.5.3: the Security popups ask for the PIN again after a lock
  // v2.6.3: the vault is closed on the SERVER as well, not only in memory and not only through lockNow() (which can fail offline): a vault session must never outlive the app lock
  closeVault({ remote: true });   // (closes the memory at once; the server call is not waited for)
  closeAllOverlays();   // v2.5.2 (owner 4): no popup, sheet or menu may stay open, or be reachable behind the lock screen
  router.suspend(); await teardownData();
  const session = getSession();
  screen = await showLockScreen({ session, router, reason: lockReasonText(reason, st.away), onUnlocked: async () => { markVerified(); screen = null; closeStaleVaultSession(); await reinit(); } });   // v2.6.3: a vault session left open on the server is ended before the library starts again
}

/** v2.7.5 (owner): maintenance mode closes the app: popups, vault, page and data go, and the app lock is engaged, so the PIN is asked when the app starts again. */
let shut = false;
export async function closeForMaintenance(router) {
  shut = true; resetSecurityGate(); closeVault({ remote: true }); closeAllOverlays();
  if (screen) { screen.dispose(); screen = null; }
  router?.suspend();
  await teardownData();
  if (getLock().enabled && getLock().open) await lockNow().catch(() => {});
}

export function startLockWatch({ router, reinit }) {
  reinitFn = reinit;
  onRemoteLockOff(async () => { closeAllOverlays(); await teardownData(); await reinit(); });   // v2.7.3: the lock was turned off on another device
  let lastKeep = Date.now(), busy = false;
  const lockIt = async (reason = 'manual') => { if (busy) return; busy = true; try { await lockApp(router, reinit, reason); } finally { busy = false; } };
  // v2.5.1 (owner): ONE auto-lock rule, `away` seconds (0 = right after the app is left, -1 = never, default 60). It counts only while Linkivo is minimized or another tab is in front.
  // While it is on screen the server session is simply kept alive every minute (its length is the away time plus 5 minutes, set by the Worker).
  const tick = async () => {
    const s = getLock(); if (!s.enabled || !s.open || busy || document.visibilityState === 'hidden') return;
    touchSeen();   // v2.5.5: the time a reload may resume from
    const now = Date.now();
    if (now - lastKeep >= KEEP_ALIVE_MS) {
      lastKeep = now;
      if (!(await extendSession())) {
        // the server session is gone: lock this tab too. v2.7.3: unless the reason is that the lock was turned OFF on another device (its PIN is deleted and every session ended with it):
        // look at the account's lock state first, then there is no PIN screen for a PIN that does not exist.
        let off = false;
        try { const e = getEngine(); if (e && e.adapter && (await reloadLockSettings(e.adapter)) && !getLock().enabled) off = true; } catch { /* lock it as before */ }
        if (!off) await lockIt('session');
      }
    }
  };
  const timer = setInterval(tick, TICK_MS);
  if (timer && typeof timer === 'object' && timer.unref) timer.unref();   // (tests in Node: this timer must not keep the process alive)
  // v2.7.4: how long this tab may be out of sight (links you opened, other visible tabs, the computer's own idle state): js/features/lock/away-watch.js
  const watch = createAwayWatch({
    lockIt: () => { const t = getLock(); if (t.enabled && t.open && t.away >= 0) lockIt('away'); },
    extend: (hold) => { extendSession(hold); }, hold: (seconds) => { touchSeen(seconds); if (seconds > 600) extendSession(seconds); }
  });
  // v2.7.0 (owner: "if the page stays open and nothing moves, the auto-lock time should still count"): the same `away` time also counts idle time while Linkivo is on screen. A playing video or sound counts as activity.
  let lastAct = Date.now();
  const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'];
  const onAct = () => { lastAct = Date.now(); watch.activity(); };
  ACTIVITY_EVENTS.forEach((t) => window.addEventListener(t, onAct, { capture: true, passive: true }));
  const idleTimer = setInterval(() => {
    const s = getLock();
    if (!s.enabled || !s.open || screen || document.visibilityState === 'hidden') return;
    watch.present(); if (!(s.away > 0)) return;
    if ([...document.querySelectorAll('video, audio')].some((m) => !m.paused && !m.ended)) { onAct(); return; }
    if (Date.now() - Math.max(lastAct, watch.lastActivity()) >= s.away * 1000) lockIt('idle');   // activity in any Linkivo tab counts
  }, 5000);
  if (idleTimer && typeof idleTimer === 'object' && idleTimer.unref) idleTimer.unref();
  const onVis = () => {
    const s = getLock();
    if (document.visibilityState === 'hidden') {
      if (!s.enabled || !s.open || screen) return;
      touchSeen();
      if (s.away === 0) lockIt('left');
      else if (s.away > 0) watch.leave(s.away);
      return;
    }
    const tooLong = watch.back(s.away);
    if (s.enabled && s.open && !screen && tooLong) { lockIt('away'); return; }
    watch.present(); touchSeen();
    lastKeep = 0; lastAct = Date.now(); tick(); backOnline();
  };
  document.addEventListener('visibilitychange', onVis);
  const onHide = () => touchSeen();   // v2.5.5: closing the tab or a reload also counts as "left the app"
  window.addEventListener('pagehide', onHide);
  // v2.5.5: unlocked OFFLINE (the device checked the PIN): once the connection is back the server session must be opened too, or nothing syncs. A resumed session is simply
  // checked; only when the server says it is gone is the PIN asked, once, with a short note. A dismissed sheet is asked again at most every 5 minutes.
  let askedAt = 0, asking = false;
  const backOnline = async () => {
    const s = getLock(); if (!s.enabled || !s.open || !s.offline || asking || screen || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    if (Date.now() - askedAt < 300000) return;
    asking = true;
    try {
      if (await serverSessionAlive()) { const e = getEngine(); if (e && e.syncNow) e.syncNow().catch(() => {}); return; }
      askedAt = Date.now();
      const pin = await askPin({ title: 'You are back online', text: 'Enter your PIN to sync your changes with your account.', verify: openServerSession, forgot: false });
      if (pin) { const e = getEngine(); if (e && e.syncNow) e.syncNow().catch(() => {}); }
    } finally { asking = false; }
  };
  window.addEventListener('online', backOnline);
  setTimeout(backOnline, 3000);
  const offLock = subscribeLock((s, prev) => { if (prev && prev.open && !s.open && s.enabled && !screen) lockIt('manual'); });   // lockNow() called from a Settings button
  return () => { clearInterval(timer); clearInterval(idleTimer); ACTIVITY_EVENTS.forEach((t) => window.removeEventListener(t, onAct, { capture: true })); watch.stop(); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onHide); window.removeEventListener('online', backOnline); offLock(); };
}

const REASONS = { logout: 'to log out', 'reset-settings': 'to reset your settings', 'clear-local': 'to clear data on this device', 'delete-account': 'to delete your account', 'password-change': 'to change your password', 'password-add': 'to add a password', 'email-change': 'to change your email', 'google-unlink': 'to unlink Google', 'password-reset': 'to reset your password', 'device-logout': 'to log out a device', 'delete-folder': 'to delete this folder', security: 'to change security settings' };
export function installSensitiveGate() {
  setSensitiveVerifier(async (reason) => {
    // v2.7.4 (owner): no app lock = the account itself confirms; with a PIN the PIN is enough (or the account, if App lock says so). See account-confirm.js.
    const how = needsConfirm(reason, { lockOn: getLock().enabled, account: getSession().mode === 'account', prefer: prefs.get(CONFIRM_KEY, 'pin') });
    if (!how) return true;
    if (Date.now() - verifiedAt < WINDOW_MS) return true;
    const why = REASONS[reason] || 'for this';
    const ok = how === 'account' ? await confirmAccount(why) : !!(await askPin({ title: 'Enter your PIN', text: `Your PIN is needed ${why}.`, verify: verifyPin }));
    if (!ok) return false;
    markVerified(); return true;
  });
}
