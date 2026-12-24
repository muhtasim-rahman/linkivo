/**
 * Linkivo — js/core/lock.js  (v2.5.0)
 * Purpose: the app lock, without any screen. Two kinds, one API:
 *          ACCOUNT  the PIN is checked by the Worker (/pin/*): it never leaves the phone in the clear, never sits in the database, and a correct PIN opens a server session that the
 *                   database rules check on every read and write. The Worker also counts wrong PINs and locks out. The device additionally derives a key from the PIN (crypto-box.js)
 *                   to keep its stored copy of the library encrypted.
 *          GUEST    there is no server: the PIN is checked on the device (a derived verifier) and the device copy is encrypted with the same kind of key. A guest who forgets the PIN
 *                   loses the local data (the screen offers a backup first).
 *          Every page load starts LOCKED while the lock is on (the server session is shared by all devices of an account, so it alone can not tell that THIS tab has the PIN).
 *          v2.5.5: unless "Ask for the PIN on every reload" is OFF (device setting, default OFF since the owner asked so). Then a reload (or reopening the app) within the Auto lock time resumes
 *          without the PIN, from the key kept by lock-resume.js; after that time the PIN is asked. Accounts also keep a PIN VERIFIER on the device after every online unlock, so the PIN
 *          can be checked OFFLINE (the Worker is not reachable): the app then runs on the stored copy only (`offline: true` = no server session yet) and asks for the PIN again once
 *          the connection is back, to open the server session and sync.
 *          The key lives in memory only. State: { scope, ready, enabled, hasPin, vaultSep, hideVault, away, open }.
 * v2.7.3: turning the lock off DELETES the PIN (the Worker does it for accounts), so `hasPin` is false afterwards and the next turn-on starts with a new PIN.
 * v2.7.3: reloadLockSettings also adopts a lock turned on/off on another device (onRemoteLockOff(fn) tells the data layer to restart); unlock() accepts "no PIN" (turned off elsewhere).
 * API: loadLock(session, adapter) -> state   getLock() subscribeLock(fn)   isLocked() getBox()
 *      unlock(pin)   verifyPin(pin)   lockNow()   extendSession()   enableLock(pin)   disableLock(pin) -> oldBox   changePin(current, next) -> { oldBox, newBox }   resetPin(next)   setAutoLock(min)
 *      resetLock()   eraseGuestLock()   (errors from the Worker carry code / retryAfter / attemptsLeft; a wrong guest PIN throws the same shape)
 */
import { createStore } from './events.js';
import { prefs } from './local-prefs.js';
import { securePost } from './worker-client.js';
import { deriveBox, newSalt, makeBox } from './crypto-box.js';
import { lockoutMs } from './lockout.js';
import { log } from './logger.js';
import { withTimeout } from './utils.js';   // v2.5.4
import { saveResume, readResume, touchResume, clearResume, resumeAllowed } from './lock-resume.js';   // v2.5.5

const ASK_KEY = 'lock.askOnReload', GUEST = 'guest.lock', verKey = (uid) => `lock.ver.${uid}`, offKey = (uid) => `lock.off.${uid}`, cacheKey = (uid) => `lock.cache.${uid}`, saltKey = (uid) => `lock.salt.${uid}`;
/** Auto-lock choices in seconds (the Worker accepts the same list). 0 = right after the app is left, -1 = never. Default 1 minute. */
export const AWAY_CHOICES = [0, 30, 60, 120, 300, 600, 900, 1800, -1];   // v2.5.4: 120 added
export const DEFAULT_AWAY = 120;   // v2.5.4 (owner): the default auto lock is 2 minutes (was 1)
const normAway = (v) => (v !== undefined && v !== null && AWAY_CHOICES.includes(Number(v)) ? Number(v) : DEFAULT_AWAY);
const store = createStore({ scope: 'none', uid: '', ready: false, enabled: false, hasPin: false, vaultSep: false, hideVault: false, vaultPrefix: '%', away: DEFAULT_AWAY, open: true, offline: false });   // v2.5.4: default symbol %; v2.5.5: offline = unlocked without the server
let box = null;
export const getLock = () => store.get();
export const subscribeLock = (fn) => store.subscribe(fn);
export const isLocked = () => { const s = store.get(); return s.enabled && !s.open; };
export const getBox = () => box;
const scopeKey = (s) => (s.scope === 'guest' ? 'guest' : s.uid);
/** v2.5.5: does a reload ask for the PIN? Device setting, default NO (owner). */
export const askOnReload = () => prefs.get(ASK_KEY, false) === true;   // v2.5.5 (owner): the default is NO: a reload within the Auto lock time goes straight in
/** v2.5.5: ONE place that changes the key. A new key is kept for a later reload only when the person chose not to be asked on every reload; no key = nothing kept. */
function setBox(b) {
  box = b;
  const s = store.get();
  if (b && s.scope !== 'none' && !askOnReload()) saveResume(scopeKey(s), b); else if (!b) clearResume();
}
export function setAskOnReload(on) {
  prefs.set(ASK_KEY, on === true);
  if (on === true) clearResume(); else { const s = store.get(); if (box && s.enabled && s.open && s.scope !== 'none') saveResume(scopeKey(s), box); }
}
/** The app is on screen (or was just left): remembers the time for a resume after a reload. Cheap, never throws. */
export function touchSeen(hold = 0) { const s = store.get(); if (s.enabled && s.open && !askOnReload() && s.scope !== 'none') touchResume(scopeKey(s), hold); }
const isNetworkError = (e) => !!e && !e.code && (e.status === undefined || e.status === 0 || e.name === 'TypeError');
/** v2.5.2: the Worker answers every vault call with the lock view; this copies the vault fields (code exists, hidden entry, prefix) into the store and the device copy. */
export function applyServerLock(l) {
  if (!l) return; const s = store.get(); if (s.scope !== 'account') return;
  const next = { vaultSep: l.vaultSep === true, hideVault: l.hideVault === true, vaultPrefix: ['@', '#', '%', '$', '!'].includes(l.vaultPrefix) ? l.vaultPrefix : '%' };
  store.set(next); const c = prefs.get(cacheKey(s.uid), null); if (c) prefs.set(cacheKey(s.uid), { ...c, vaultSep: next.vaultSep, hideVault: next.hideVault, vaultPrefix: next.vaultPrefix });
}
/** v2.5.2 (owner 7): the PIN gate can check by itself as soon as the PIN length is reached. The length is learned from every correct PIN, PIN set or PIN change and kept on THIS device only
 *  (local prefs, not on the server); until it is known the gate waits for the Submit key. */
const lenKey = (s) => `lock.len.${s.scope === 'guest' ? 'guest' : s.uid}`;
export const rememberPinLen = (pin) => { const s = store.get(), n = String(pin || '').length; if (s.scope !== 'none' && n >= 4 && n <= 8 && prefs.get(lenKey(s), 0) !== n) prefs.set(lenKey(s), n); };
/** v2.5.4: a wrong PIN on a pad limited to the remembered length may mean the PIN was changed elsewhere: forget the length so the pad accepts 4 to 8 digits again. */
export const forgetPinLen = () => { const s = store.get(); if (s.scope !== 'none') prefs.set(lenKey(s), 0); };
export const getPinLen = () => { const s = store.get(); const n = Number(prefs.get(lenKey(s), 0)); return n >= 4 && n <= 8 ? n : 0; };
const fail = (code, extra = {}) => Object.assign(new Error(code), { code }, extra);
const guestRec = () => prefs.get(GUEST, null);
const accountSalt = (uid) => { let s = prefs.get(saltKey(uid), ''); if (!s) { s = newSalt(); prefs.set(saltKey(uid), s); } return s; };

/** Reads the lock settings of the signed-in person (the account's `lockState`, or the guest's own record) and starts LOCKED when the lock is on. Offline: the last known state. */
export async function loadLock(session, adapter = null) {
  box = null;
  if (session.mode === 'guest') {
    const g = guestRec(); store.set({ scope: 'guest', uid: '', ready: true, enabled: !!(g && g.verifier), hasPin: !!(g && g.verifier), vaultSep: false, hideVault: false, away: normAway(g && g.away), open: !(g && g.verifier) });
    return store.get();
  }
  if (session.mode !== 'account') { store.set({ scope: 'none', uid: '', ready: true, enabled: false, hasPin: false, open: true }); return store.get(); }
  const uid = session.user.uid; let v = null;
  // v2.5.4 (owner: the installed app did not open offline and sat on the splash): the read of the lock state was awaited without a limit, and a Firebase read made while offline can wait for ever.
  // Offline (or slower than 4 s) the copy kept on this device is used, which is also what the next line does after any failure.
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  // v2.7.4 (owner: the PIN pad must appear at once): when this device already knows the lock is ON, the pad is shown from that copy and the account is read again behind it (reloadLockSettings).
  // An unknown or OFF lock is still read first, so a lock that was turned on elsewhere is never skipped.
  const known = prefs.get(cacheKey(uid), null);
  if (known && known.app === true) v = known;
  else try { if (offline && adapter) throw new Error('offline'); v = adapter ? await withTimeout(adapter.get(`users/${uid}/lockState`), 4000, 'lock state') : null; if (v) prefs.set(cacheKey(uid), v); else if (adapter) prefs.remove(cacheKey(uid)); }
  catch (e) { log.warn('lock', 'lock state not read, using the copy on this device', e); v = prefs.get(cacheKey(uid), null); }
  const L = v || {};
  store.set({ scope: 'account', uid, ready: true, enabled: L.app === true, hasPin: L.pin === true, vaultSep: L.vaultSep === true, hideVault: L.hideVault === true, vaultPrefix: ['@', '#', '%', '$', '!'].includes(L.vaultPrefix) ? L.vaultPrefix : '%', away: normAway(L.away), open: L.app !== true });
  return store.get();
}

/**
 * v2.6.12 (owner: "some settings do not sync, find out why"): the auto-lock time, the vault code symbol and the hidden-vault choice are saved WITH THE ACCOUNT (so they follow every device), but they were read only once, when
 * the app started, so a change made on another device was not seen here until a full reload. This reads them again (pull-to-refresh, and when the tab comes back to the front) and updates ONLY these fields; the lock
 * itself (locked or open) is never touched. Offline or slow: nothing changes. Returns true when a field changed.
 */
let remoteOff = null;
/** v2.7.3: lock-controller registers what to do when the lock was turned OFF on another device (restart the data layer: this device's copy was sealed with a PIN that no longer exists). */
export const onRemoteLockOff = (fn) => { remoteOff = fn; };
export async function reloadLockSettings(adapter) {
  const s = store.get();
  if (s.scope !== 'account' || !s.uid || !adapter || (typeof navigator !== 'undefined' && navigator.onLine === false)) return false;
  try {
    const v = await withTimeout(adapter.get(`users/${s.uid}/lockState`), 4000, 'lock state');
    if (!v) return false;
    prefs.set(cacheKey(s.uid), v);
    const next = { away: normAway(v.away), hideVault: v.hideVault === true, vaultSep: v.vaultSep === true, vaultPrefix: ['@', '#', '%', '$', '!'].includes(v.vaultPrefix) ? v.vaultPrefix : '%' };
    // v2.7.3 (owner: "many things do not sync"): the lock itself follows the account too. Turned ON elsewhere: this device locks (the lock watch shows the PIN screen); turned OFF elsewhere (the PIN
    // is deleted there): this device forgets its key and starts the data layer again (it opens the plain copy; a copy sealed with the old PIN is thrown away and downloaded again).
    const nowOn = v.app === true;
    if (nowOn !== s.enabled) {
      if (nowOn) { setBox(null); store.set({ ...next, enabled: true, hasPin: v.pin === true, open: false, offline: false }); }
      else { prefs.remove(verKey(s.uid)); prefs.remove(offKey(s.uid)); setBox(null); store.set({ ...next, enabled: false, hasPin: v.pin === true, open: true, offline: false }); if (remoteOff && s.open) Promise.resolve(remoteOff()).catch((e) => log.warn('lock', 'restart after the lock went off failed', e)); }
      return true;
    }
    const withPin = { ...next, hasPin: v.pin === true };
    if (Object.keys(withPin).every((k) => s[k] === withPin[k])) return false;
    store.set(withPin); return true;
  } catch (e) { log.warn('lock', 'lock settings not re-read', e); return false; }
}

const wait = (n) => lockoutMs(n);
async function guestCheck(pin) {                         // a guest's PIN: lockout, then compare the derived verifier
  const g = guestRec(); if (!g) throw fail('no_pin');
  const now = Date.now(); if ((g.until || 0) > now) throw fail('locked_out', { retryAfter: Math.ceil((g.until - now) / 1000) });
  const b = await deriveBox(pin, g.salt);
  if (b.verifier === g.verifier) { if (g.att || g.until) prefs.set(GUEST, { ...g, att: 0, until: 0 }); return b; }
  const att = (g.att || 0) + 1, w = wait(att); prefs.set(GUEST, { ...g, att, until: w ? now + w : 0 });
  throw fail('wrong_pin', { attemptsLeft: att < 5 ? 5 - att : 0, retryAfter: Math.ceil(w / 1000) });
}

/** Checks a PIN without changing anything (the 5-minute window of sensitive actions, changing settings). Same errors as unlock(). */
export async function verifyPin(pin) {
  const s = store.get();
  if (s.scope === 'guest') await guestCheck(pin);
  else if (offlineNow()) await offlineCheck(pin);
  else { try { await securePost('/pin/verify', { pin, scope: 'app' }); if (s.offline) store.set({ offline: false }); } catch (e) { if (isNetworkError(e) && hasVerifier()) await offlineCheck(pin); else throw e; } }
  rememberPinLen(pin);
  return true;
}
const offlineNow = () => typeof navigator !== 'undefined' && navigator.onLine === false && hasVerifier();
const hasVerifier = () => { const s = store.get(); return s.scope === 'account' && !!prefs.get(verKey(s.uid), ''); };
/** v2.5.5: the PIN of an ACCOUNT checked on this device (no connection): same lockout idea as the guest lock, kept apart from the server's count. Resolves with the key. */
async function offlineCheck(pin) {
  const s = store.get(), ver = prefs.get(verKey(s.uid), ''); if (!ver) throw fail('offline_no_verifier');
  const rec = prefs.get(offKey(s.uid), {}) || {}, now = Date.now();
  if ((rec.until || 0) > now) throw fail('locked_out', { retryAfter: Math.ceil((rec.until - now) / 1000) });
  const b = await deriveBox(pin, accountSalt(s.uid));
  if (b.verifier === ver) { if (rec.att || rec.until) prefs.remove(offKey(s.uid)); return b; }
  const att = (rec.att || 0) + 1, w = wait(att); prefs.set(offKey(s.uid), { att, until: w ? now + w : 0 });
  throw fail('wrong_pin', { attemptsLeft: att < 5 ? 5 - att : 0, retryAfter: Math.ceil(w / 1000) });
}
/** v2.5.5: after a reload with "Ask for the PIN on every reload" OFF: true when the stored key may be used (within the Auto lock time, same PIN as now). Never throws. */
export async function tryResume() {
  const s = store.get();
  if (!s.enabled || s.open || s.scope === 'none' || askOnReload()) return false;
  try {
    const r = await readResume(scopeKey(s));
    if (!r) return false;
    if (!resumeAllowed({ away: s.away, seen: r.seen, hold: r.hold })) { clearResume(); return false; }
    const known = s.scope === 'guest' ? (guestRec() || {}).verifier : prefs.get(verKey(s.uid), '');
    if (known && known !== r.verifier) { clearResume(); return false; }   // the PIN was changed since: ask for it
    let offline = false;
    if (s.scope === 'account') {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) offline = true;
      else { try { await securePost('/lock/extend'); } catch (e) { if (e && e.code === 'locked') { clearResume(); return false; } offline = isNetworkError(e); } }
    }
    box = makeBox(r.key, r.verifier); store.set({ open: true, offline }); touchResume(scopeKey(s)); return true;
  } catch (e) { log.warn('lock', 'resume failed, the PIN is asked', e); return false; }
}
/** v2.5.5: back online after an offline unlock: opens the server session with the PIN (the Worker checks it). Throws like unlock(). */
export async function openServerSession(pin) {
  const s = store.get(); if (s.scope !== 'account') return true;
  await securePost('/pin/verify', { pin, scope: 'app' });
  store.set({ offline: false }); rememberPinLen(pin); return true;
}
/** v2.5.5: is the server session still alive? (back online after a resume that could not ask). Resolves true when open or unknown. */
export async function serverSessionAlive() { try { await securePost('/lock/extend'); store.set({ offline: false }); return true; } catch (e) { return !(e && e.code === 'locked'); } }
/** v2.5.1: the PIN of the GUEST lock, checked on this device only (used by the guest-to-account transfer while an account is signed in). Resolves with the key, throws wrong_pin / locked_out. */
export const guestBoxFor = (pin) => guestCheck(pin);
/** v2.5.1: is there a guest lock record on this device? (the guest copy is encrypted then) */
export const guestHasLock = () => !!(guestRec() && guestRec().verifier);
/** v2.5.1: forget the guest lock record (after the guest data was moved to an account). Does not touch the lock state of the signed-in session. */
export const dropGuestLockRecord = () => { prefs.remove(GUEST); };
export async function unlock(pin) {
  const s = store.get();
  let offline = false, b;
  if (s.scope === 'guest') b = await guestCheck(pin);
  else if (offlineNow()) { b = await offlineCheck(pin); offline = true; }   // v2.5.5: no connection: the device checks the PIN
  else {
    try { await securePost('/pin/verify', { pin, scope: 'app' }); b = await deriveBox(pin, accountSalt(s.uid)); prefs.set(verKey(s.uid), b.verifier); }
    catch (e) {
      if (e && e.code === 'no_pin') { prefs.remove(verKey(s.uid)); prefs.remove(offKey(s.uid)); setBox(null); store.set({ enabled: false, hasPin: false, open: true, offline: false }); return true; }   // v2.7.3: the lock was turned off on another device and its PIN deleted: there is nothing to unlock
      if (isNetworkError(e) && hasVerifier()) { b = await offlineCheck(pin); offline = true; } else throw e;
    }
  }
  rememberPinLen(pin); store.set({ open: true, offline }); setBox(b); return true;
}
/** Ends the session on the server (best effort) and forgets the key. The caller clears the screen and the data layer. */
export async function lockNow() {
  const s = store.get(); setBox(null); store.set({ open: false, offline: false });
  if (s.scope === 'account') { try { await securePost('/lock', { scope: 'all' }); } catch (e) { log.warn('lock', 'the server session could not be ended', e); } }
}
export async function extendSession(hold = 0) {
  const s = store.get(); if (s.scope !== 'account' || !s.enabled || !s.open) return true;
  try { await securePost('/lock/extend', hold ? { hold } : {}); return true; }
  catch (e) { if (e && e.code === 'locked') return false; return true; }   // a network error is not a lock
}
export async function enableLock(pin) {
  const s = store.get();
  if (s.scope === 'guest') { const salt = newSalt(); box = await deriveBox(pin, salt); prefs.set(GUEST, { salt, verifier: box.verifier, away: s.away, att: 0, until: 0 }); rememberPinLen(pin); store.set({ enabled: true, hasPin: true, open: true }); setBox(box); return; }
  if (!s.hasPin) await securePost('/pin/set', { pin, enable: true });
  else {
    // v2.7.2: the account says it has a PIN but the server holds none (the PIN that was lost by the migration bug): the PIN typed now becomes the PIN
    try { await securePost('/pin/verify', { pin, scope: 'app' }); await securePost('/lock/config', { app: true }); }
    catch (e) { if (!e || (e.code !== 'no_pin' && e.message !== 'no_pin')) throw e; await securePost('/pin/set', { pin, enable: true }); }
  }
  const nb = await deriveBox(pin, accountSalt(s.uid)); prefs.set(verKey(s.uid), nb.verifier); rememberPinLen(pin); store.set({ enabled: true, hasPin: true, open: true, offline: false }); setBox(nb);
}
export async function disableLock(pin) {
  const s = store.get(), old = box;
  if (s.scope === 'guest') { await guestCheck(pin); prefs.remove(GUEST); } else await securePost('/lock/config', { app: false, pin });
  if (s.scope === 'account') { prefs.remove(verKey(s.uid)); prefs.remove(offKey(s.uid)); }
  setBox(null); store.set({ enabled: false, open: true, offline: false, hasPin: false });   // v2.7.3: the Worker deletes the PIN when the lock goes off (accounts too), so no PIN is left
  return old;
}
export async function changePin(current, next) {
  const s = store.get(), oldBox = box;
  if (s.scope === 'guest') { await guestCheck(current); const salt = newSalt(); box = await deriveBox(next, salt); prefs.set(GUEST, { ...guestRec(), salt, verifier: box.verifier, att: 0, until: 0 }); rememberPinLen(next); setBox(box); return { oldBox, newBox: box }; }
  await securePost('/pin/change', { kind: 'main', current, pin: next });
  const salt = newSalt(); prefs.set(saltKey(s.uid), salt); const nb = await deriveBox(next, salt); prefs.set(verKey(s.uid), nb.verifier); rememberPinLen(next); setBox(nb); return { oldBox, newBox: nb };
}
/** Forgot PIN (accounts): the Worker needs a fresh sign-in. The stored copy was made with the old key, so the device discards it and downloads again. */
export async function resetPin(next) {
  const s = store.get(); if (s.scope !== 'account') throw fail('guest_cannot_reset');
  await securePost('/pin/reset', { pin: next });
  const salt = newSalt(); prefs.set(saltKey(s.uid), salt); const nb = await deriveBox(next, salt); prefs.set(verKey(s.uid), nb.verifier); rememberPinLen(next); store.set({ hasPin: true, open: true, offline: false }); setBox(nb);
}
/** v2.5.1 (owner): ONE auto-lock setting. `sec` = how long the app may be minimized or on another tab before it locks (0 = at once, -1 = never). Saved with the account (all devices) or this guest. */
export async function setAway(sec) {
  const s = store.get(); if (!AWAY_CHOICES.includes(sec)) throw fail('bad_request');
  if (s.scope === 'guest') { const g = guestRec(); if (g) prefs.set(GUEST, { ...g, away: sec }); } else await securePost('/lock/config', { away: sec });
  store.set({ away: sec });
}
/** Signed out: forget the key and the state, so the next sign-in starts from a clean lock. */
export function resetLock() { setBox(null); store.set({ scope: 'none', uid: '', ready: false, enabled: false, hasPin: false, vaultSep: false, hideVault: false, away: DEFAULT_AWAY, open: true, offline: false }); }
export function eraseGuestLock() { prefs.remove(GUEST); setBox(null); store.set({ enabled: false, hasPin: false, open: true }); }
