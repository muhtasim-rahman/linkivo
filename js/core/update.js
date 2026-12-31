/**
 * Linkivo — js/core/update.js  (v2.1.2)
 * Purpose: the app must never run stale code (ARCHITECTURE section 8).
 *  - Registers the service worker and asks it to look for a new version on launch, on tab focus and every 30 minutes.
 *  - Version beacon (v2.1.2): /app.json is fetched with no-store (Firebase Hosting serves it with no-cache headers, so it is always the
 *    deployed version) and compared with the version of the code that is running. This catches a stale copy that the service worker
 *    alone would not report (slow network fallback to cache, a page restored from the back-forward cache, an old installed app).
 *  - At LAUNCH a newer version is applied automatically (nothing is on screen worth protecting yet). While the app is in use, a newer
 *    version raises onAvailable() so the UI can offer an "Update now" popup; a running background job defers the reload.
 *  - applyUpdate(): ask the worker to update; if the page is still old after a few seconds, clear the app caches and hard reload.
 * v2.3.1 (owner): the automatic update tracker is OFF. It reloaded the app a second time after an update had already been applied, so it is parked until a
 *      better logic is designed (AUTO_UPDATE below). The service worker is still registered (it is network-first and skips waiting, so the next normal load gets
 *      the new files), but nothing here reloads the page, applies an update or opens the popup by itself. Manual helpers (clearCachesAndReload) still work.
 * v2.7.8 (owner): finding a new version is back ON (nothing reloads by itself): see findNewer and watchVersions; the card is features/shell/update-card.js.
 * API: initUpdates({ isBusy, onReady, onAvailable }) -> void     checkForUpdates() -> Promise<'available'|'current'|'unsupported'>     findNewer(current?, fetchFn?) -> Promise<string|null>
 *      applyUpdate() -> Promise<boolean> (false = offline, nothing touched)     clearCachesAndReload() -> Promise<void>     compareVersions(a, b) -> -1|0|1     updateState (store: { ready, checking, lastCheck, available })
 */
import { createStore } from './events.js';
import { prefs } from './local-prefs.js';
import { log } from './logger.js';
import app from './app-info.js';

/** ! v2.3.1: set to true to bring the automatic update tracker back (launch apply, popup, controllerchange reload, periodic checks). Off on purpose. */
export const AUTO_UPDATE = false;

export const updateState = createStore({ ready: false, checking: false, lastCheck: prefs.get('update.lastCheck', 0), available: null });
let registration = null;
let hadController = false;
let busyFn = () => false;
let readyFn = () => {};
let availableFn = () => {};
let waiting = null;

/** Numeric compare of "x.y.z" strings: 1 when a is newer, -1 when older, 0 when equal or unreadable. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10)), pb = String(b).split('.').map((n) => parseInt(n, 10));
  if (pa.some(Number.isNaN) || pb.some(Number.isNaN)) return 0;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

/** The deployed version according to the server (never from a cache). null when offline or unreadable. */
async function fetchLatestVersion() {
  try {
    const res = await fetch('/app.json', { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const j = await res.json();
    return typeof j.version === 'string' ? j.version : null;
  } catch { return null; }
}

function reloadNow() { log.info('update', 'new version active, reloading'); location.reload(); }

function onNewVersion() {
  if (!AUTO_UPDATE) return;   // v2.3.1: no automatic reload
  if (!busyFn()) { reloadNow(); return; }
  if (waiting) return;
  updateState.set({ ready: true });
  readyFn();
  waiting = setInterval(() => { if (!busyFn()) { clearInterval(waiting); reloadNow(); } }, 2000);
}

/** v2.7.8: is a newer version deployed than the code that is running? Asked in two independent ways, past every cache: app.json and the service worker file.
 *  -> the newest version number, or null. Pure apart from `fetchFn`. */
export async function findNewer(current = app.version, fetchFn = (...a) => fetch(...a)) {
  const ask = async (url, pick) => { try { const res = await fetchFn(url, { cache: 'no-store' }); return res.ok ? pick(await res.text()) : null; } catch { return null; } };
  const found = await Promise.all([ask('/app.json', (t) => { try { return JSON.parse(t).version; } catch { return null; } }), ask('/sw.js', (t) => (t.match(/const VERSION = '([0-9.]+)'/) || [])[1] || null)]);
  return found.filter((v) => typeof v === 'string' && compareVersions(v, current) > 0).sort(compareVersions).pop() || null;
}

/** Make this page run the newest code: a hard reload with the app's own caches and worker removed first. Never offline (the offline copy would be lost). */
export async function applyUpdate() {
  if (!(await fetchLatestVersion())) return false;
  await clearCachesAndReload();
  return true;
}

/** Delete the cached app files, drop the worker and reload: the next load fetches everything fresh (Settings > Advanced uses it too). */
export async function clearCachesAndReload() {
  try {
    for (const k of await caches.keys()) if (k.startsWith('linkivo-shell-')) await caches.delete(k);
    const reg = await navigator.serviceWorker?.getRegistration?.();
    if (reg) await reg.unregister();
  } catch (e) { log.warn('update', 'cache clear failed', e); }
  location.reload();
}

/* v2.7.8 (owner): look on launch, when the tab comes back, when the network returns, when a new worker takes over and every 10 minutes. A newer version
 * never reloads by itself: the app shows a card that stays until the person presses it, and everything else (running jobs too) goes on. */
let watching = false, askedAt = 0;
async function look(force = false) {
  if (!force && Date.now() - askedAt < 60000) return updateState.get().available;
  askedAt = Date.now();
  const latest = await findNewer();
  prefs.set('update.lastCheck', askedAt); updateState.set({ lastCheck: askedAt });
  if (latest) { updateState.set({ available: latest }); availableFn(latest); }
  return latest;
}
function watchVersions() {
  if (watching || typeof window === 'undefined' || typeof document === 'undefined') return;
  watching = true;
  setTimeout(() => look(true), 3000);
  setInterval(() => look(), 10 * 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
  window.addEventListener('online', () => look());
  window.addEventListener('pageshow', (e) => { if (e.persisted) look(true); });
}

/** "Check now": -> 'available' | 'current' | 'unsupported'. */
export async function checkForUpdates() {
  if (typeof fetch !== 'function') return 'unsupported';
  updateState.set({ checking: true });
  try { return (await look(true)) ? 'available' : 'current'; } finally { updateState.set({ checking: false }); }
}

export function initUpdates({ isBusy = () => false, onReady = () => {}, onAvailable = () => {} } = {}) {
  busyFn = isBusy; readyFn = onReady; availableFn = onAvailable;
  watchVersions();
  if (!('serviceWorker' in navigator)) return;
  hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; } // very first install: nothing to replace
    look(true); onNewVersion();
  });
  // The version beacon runs even when the worker could not register (private mode, blocked storage): the app can still tell the user.
  navigator.serviceWorker.register('/sw.js').then((reg) => { registration = reg; })
    .catch((e) => log.warn('update', 'service worker registration failed', e))
    .finally(() => { if (AUTO_UPDATE) checkForUpdates({ launch: true }); });
  if (!AUTO_UPDATE) return;   // ! v2.3.1: the listeners below belong to the parked tracker
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdates(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) checkForUpdates({ launch: true }); }); // restored from the back-forward cache
  setInterval(checkForUpdates, 30 * 60 * 1000);
}
