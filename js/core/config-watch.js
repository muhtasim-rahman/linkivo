/**
 * Linkivo — js/core/config-watch.js  (v2.7.4)
 * Purpose: owner: "keep data that rarely changes, and fetch it by itself when it changes". The shared settings (sensitive lists, default settings and locks, statistics IDs) stay on this
 *          device and work offline. Here only the CHANGE TIMES are read (a few bytes) at start, when the app comes back to the front and every 15 minutes; a changed row is then fetched.
 * API: changedKeys(before, rows) -> string[] (pure)      checkConfig(deps) -> Promise<string[]>      startConfigWatch(refreshers) -> stop()
 *      refreshers: { appConfigKey: () => Promise }  (several keys may share one function; it runs once)
 */
import { prefs } from './local-prefs.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const STAMPS = 'cfg.stamps', EVERY = 15 * 60000, AT_LEAST = 5 * 60000;
export const changedKeys = (before, rows) => (rows || []).filter((r) => r && r.key && r.updated_at && (before || {})[r.key] !== r.updated_at).map((r) => r.key);

export async function checkConfig(refreshers, { fetchFn = typeof fetch === 'function' ? fetch : null, store = prefs } = {}) {
  if (!fetchFn || (typeof navigator !== 'undefined' && navigator.onLine === false)) return [];
  const keys = Object.keys(refreshers);
  const res = await fetchFn(`${SUPABASE_URL}/rest/v1/app_config?key=in.(${keys.join(',')})&select=key,updated_at`, { cache: 'no-store', headers: { apikey: SUPABASE_KEY } });
  if (!res.ok) return [];   // e.g. the column is not there yet (sql/v2.7/v2.7.4.sql not run): the old timed refresh still works
  const rows = await res.json(), before = store.get(STAMPS, {}) || {}, changed = changedKeys(before, rows), done = new Map(), next = { ...before };
  for (const key of changed) {
    const fn = refreshers[key];
    if (!done.has(fn)) done.set(fn, Promise.resolve().then(fn).then((r) => !(r && r.ok === false), () => false));
    if (await done.get(fn)) next[key] = rows.find((r) => r.key === key).updated_at;   // remembered only once the new copy is really here
  }
  store.set(STAMPS, next);
  return changed;
}

export function startConfigWatch(refreshers) {
  let at = 0;
  const run = () => { if (document.visibilityState === 'hidden' || Date.now() - at < AT_LEAST) return; at = Date.now(); checkConfig(refreshers).catch(() => { at = 0; }); };
  const timer = setInterval(run, EVERY);
  timer?.unref?.();   // in tests (Node) a quiet timer must not keep the process alive; a browser gives a number here
  document.addEventListener('visibilitychange', run); window.addEventListener('online', run);
  run();
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', run); window.removeEventListener('online', run); };
}
