/**
 * Linkivo — js/engine/supabase-adapter.js  (v2.7.0, v2.7.1)
 * Purpose: the only door from the app to the account data (Supabase, plain fetch, no library). It keeps the path based interface the engine already uses:
 *          a path such as "links/<uid>/<id>" is understood by the database functions lv_write / lv_read / lv_changes / lv_ids (sql/v2.7.0.sql). One update() is one transaction.
 *          Sync has no push channel: changes are FETCHED on start, on focus, when the network comes back, shortly after a write and every 30 s while the app is on screen.
 *          Sign-in stays on Firebase: the ID token is the database token. It needs the claim role=authenticated, which the Worker sets (POST /auth/sync, once per start).
 * API: createSupabaseAdapter({ firebase }) -> { now, update, sync (-> { unsubscribe, resync }), watchTick, get, recent, watchValue, watchRecent, shallowKeys }
 *      publicGet(path) -> the shared lists anyone may read      metaLookup(keys) -> { key: record } (v2.7.9)      dbError(status, body) -> Error with .code and .permanent
 */
import { SUPABASE_URL, SUPABASE_KEY, WORKER_URL } from '../core/config.js';
import { log } from '../core/logger.js';

const PULL_MS = 30000, AFTER_WRITE_MS = 1500, SYNC_RETRY_MS = 60000;
const synced = new Map();   // uid -> promise of the /auth/sync of this start

/** An answer that is not OK, in the words the engine understands. `permanent` = sending the same data again can never work (bad value), so it must not block the queue. */
export function dbError(status, body = {}) {
  const e = new Error(body.message || `database request failed (${status})`);
  e.status = status;
  // v2.7.5: the database refuses writes during maintenance; the app then looks at the notice at once instead of waiting for its next check
  if (body.message === 'maintenance') { try { window.dispatchEvent(new Event('lk:closed')); } catch { /* no window (tests, Worker) */ } }
  e.code = status === 401 || status === 403 || body.code === '42501' ? 'PERMISSION_DENIED' : body.code || `HTTP_${status}`;
  e.permanent = /^(22|23|42(?!501)|P0|PGRST[12])/.test(String(body.code || '')) || status === 413;   // v2.7.2: a request the database can never accept (PGRST1xx/2xx, unknown column 42703, ...) must not block the queue; 42501 (no permission) is retried
  return e;
}

/** The lists every visitor may read (also guests). The answers have the same shape the old database gave. */
export async function publicGet(path, fetchFn = fetch) {
  const q = path === 'sensitiveSafe' ? 'sensitive?safe=is.true&select=key' : path === 'sensitiveReports' ? 'sensitive?n=gt.0&select=key,n' : `app_config?key=eq.${encodeURIComponent(path)}&select=value`;
  const read = async (url) => { const res = await fetchFn(`${SUPABASE_URL}/rest/v1/${url}`, { cache: 'no-store', headers: { apikey: SUPABASE_KEY } }); if (!res.ok) throw new Error(`read failed (${res.status})`); return res.json(); };
  let rows;
  if (path === 'sensitiveSafe') {   // v2.7.7: one answer holds at most 1,000 rows, so the shared "not sensitive" list is read page by page
    rows = [];
    for (let i = 0; i < 20; i++) { const page = await read(`${q}&order=key.asc&limit=1000&offset=${i * 1000}`); if (!Array.isArray(page)) return page; rows.push(...page); if (page.length < 1000) break; }
  } else rows = await read(q);
  if (!Array.isArray(rows)) return rows;
  if (path === 'sensitiveSafe') return Object.fromEntries(rows.map((r) => [r.key, true]));
  if (path === 'sensitiveReports') return Object.fromEntries(rows.map((r) => [r.key, { n: r.n }]));
  return rows[0] ? rows[0].value : null;
}

/** v2.7.9: the shared page list answers only for keys the caller already knows (sql/v2.7/v2.7.9.sql), so one public call serves accounts AND guests:
 *  no token, no Worker. At most 500 keys a call. Gives up after 8 s so an import never waits on it. -> { key: record } */
export async function metaLookup(keys, fetchFn = (...a) => fetch(...a)) {
  const stop = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(8000) } : {};
  const res = await fetchFn(`${SUPABASE_URL}/rest/v1/rpc/meta_lookup`, { method: 'POST', cache: 'no-store', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_keys: keys }), ...stop });
  if (!res.ok) throw new Error(`lookup failed (${res.status})`);
  return (await res.json()) || {};
}

export function createSupabaseAdapter({ firebase, fetchFn = (...a) => fetch(...a) }) {
  const { auth } = firebase;
  let offset = 0, timer = 0, soonTimer = 0, running = false, again = false;
  const subs = new Set();

  /** Tells the Worker "this account is here": it creates the users row and sets the database claim when it is missing. */
  async function syncAccount(user) {
    const res = await fetchFn(`${WORKER_URL}/auth/sync`, { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' }, body: '{}' });
    if (!res.ok) throw new Error(`account sync failed (${res.status})`);
  }
  async function token() {
    const user = auth.currentUser;
    if (!user) throw dbError(401, { message: 'Not signed in' });
    // v2.7.1: a failed /auth/sync (old or unreachable Worker) is asked again after a minute, not before every read and write
    if (!synced.has(user.uid)) synced.set(user.uid, syncAccount(user).then(() => true, (e) => {
      const t = setTimeout(() => synced.delete(user.uid), SYNC_RETRY_MS); if (t && t.unref) t.unref();
      log.warn('db', 'account sync not possible now', { message: e.message }); return false;
    }));
    const connected = await synced.get(user.uid);
    if (!user.getIdTokenResult) return user.getIdToken();
    const got = await user.getIdTokenResult();
    if (got.claims && got.claims.role === 'authenticated') return got.token;
    // without the claim the database sees a visitor and refuses everything: do not send; the change waits in the outbox
    if (!connected) throw dbError(401, { message: 'The account is not connected to the database yet' });
    return (await user.getIdTokenResult(true)).token;   // the claim was just set: a fresh token carries it
  }
  async function rpc(name, args) {
    const res = await fetchFn(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', cache: 'no-store', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok) throw dbError(res.status, body || {});
    return body;
  }

  async function pull() {
    if (running) { again = true; return; }
    running = true;
    try {
      do {
        again = false;
        for (const sub of [...subs]) {
          try { await sub.run(); }
          catch (e) { if (e.code === 'PERMISSION_DENIED' && sub.onError) { drop(sub); sub.onError(e); } else log.debug?.('db', 'pull failed', { message: e.message }); }
        }
      } while (again);
    } finally { running = false; }
  }
  const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
  const wake = () => { if (visible()) pull(); };
  const events = (on) => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const f = on ? 'addEventListener' : 'removeEventListener';
    window[f]('focus', wake); window[f]('online', wake); document[f]('visibilitychange', wake);
  };
  const add = (sub) => {
    subs.add(sub);
    if (subs.size === 1) { events(true); timer = setInterval(wake, PULL_MS); if (timer && timer.unref) timer.unref(); }
  };
  function drop(sub) {
    subs.delete(sub);
    if (!subs.size) { events(false); clearInterval(timer); clearTimeout(soonTimer); }
  }
  /** Calls cb only when the value really changed. */
  const watch = (read, cb, onError) => {
    let last;
    const sub = { onError, run: async () => { const v = await read(); const k = JSON.stringify(v); if (k !== last) { last = k; cb(v); } } };
    add(sub);
    sub.run().catch((e) => { if (onError) { drop(sub); onError(e); } });
    return () => drop(sub);
  };
  const get = (path) => rpc('lv_read', { p_path: path });
  const recent = (path, child, n) => rpc('lv_read', { p_path: path, p_limit: n });

  return {
    now: () => Date.now() + offset,
    async update(updates) {
      if (!updates || !Object.keys(updates).length) return;   // v2.7.2: never post an empty write
      await rpc('lv_write', { p_updates: updates });
      if (subs.size) { clearTimeout(soonTimer); soonTimer = setTimeout(pull, AFTER_WRITE_MS); if (soonTimer && soonTimer.unref) soonTimer.unref(); }
    },
    /** Delta sync of one tree. `cursor` = the server time of the last pull (stored by the engine with its cache). */
    async sync(path, cursor, { onUpsert, onCursor }) {
      const tree = path.split('/')[0];
      let since = cursor || null;
      const sub = { run: async () => {
        const r = await rpc('lv_changes', { p_tree: tree, p_since: since });
        offset = Math.round(r.now - Date.now());
        for (const [id, val] of Object.entries(r.rows || {})) onUpsert(id, val);
        since = r.cursor;
        if (onCursor) onCursor(since);
      } };
      await sub.run();
      add(sub);
      // v2.7.3 (owner: Refresh and pull-to-refresh did nothing): resync() forgets the cursor and reads the WHOLE tree again, so a record this device missed (or ignored) comes back
      return { unsubscribe: () => drop(sub), resync: async () => { since = null; await sub.run(); } };
    },
    /** v2.7.3: runs `fn` on every wake-up (focus, online, the 30 s timer) but at most once per `minMs`. Used for the id check that finds records which left the normal tree. Returns the stop function. */
    watchTick(fn, minMs = 60000) {
      let last = Date.now();
      const sub = { run: async () => { if (Date.now() - last < minMs) return; last = Date.now(); await fn(); } };
      add(sub);
      return () => drop(sub);
    },
    get,
    recent,
    watchValue: (path, cb, onError) => watch(() => get(path), cb, onError),
    watchRecent: (path, child, n, cb, onError) => watch(() => recent(path, child, n), cb, onError),
    shallowKeys: (path) => rpc('lv_ids', { p_path: path })
  };
}
