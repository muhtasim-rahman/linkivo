/**
 * Linkivo — js/core/worker-client.js  (v2.1.3, v2.2.2)
 * Purpose: the only code that talks to the Cloudflare Worker. Adds the Firebase ID token for account users (guests send none and
 *          get stricter server limits), applies timeouts, splits big lists into small batches (6) and retries with backoff.
 *          v2.1.3: results that are weak (Worker failed, or only a title guessed from the URL) are rescued on this device by
 *          core/meta-fallback.js, so every link ends with at least a title and a favicon. The Worker is still asked first.
 * v2.2.2: whoami() -> { ip (hidden end), city, region, cc, tz } | null   (Worker route /whoami, used for the device list; null when the Worker is older or offline)
 * v2.6.0: fetchMeta(urls, { onBatch, patient }): `patient` is the slow second pass for links the first pass could not read (see import-job.js).
 * API: setTokenProvider(fn)   health() -> { ok, version, ms, data }   healthCheck() -> { ok, check } (v2.6.1, admins)   fetchMeta(urls, { onBatch, patient }) -> Map<url, result>   META_BATCH
 *      EXPECTED_WORKER  isWorkerOutdated(version) -> boolean   (the app knows which Worker version it was built for)
 *   A meta result: { url, ok, title, desc, kw, lang, author, site, canonical, favicon, image, video, type, frameable,
 *                    engine, log:[{engine, ok, ms, error?}], ms, error? }
 */
import { WORKER_URL } from './config.js';
import { createRateLimiter } from './rate-limiter.js';
import { chunk, runParallel } from '../engine/chunker.js';
import { sleep } from './utils.js';
import { log } from './logger.js';
import { rescueMeta, isWeak } from './meta-fallback.js';
import { prefs } from './local-prefs.js';
import { metaKey, masterAction, recordToResult, sharable } from './meta-key.js';   // v2.6.1: the shared master list

// 6 per call (v2.1.2): every Worker call has its own budget of 50 subrequests; 25 URLs in one call starved each other and many came back empty.
// v2.6.0: 3 per call. The Worker gives every URL a bigger share of its 36 subrequests (12 instead of 5), so the crawler ladder can run to its end, and a call needs less CPU (free plan: 10 ms).
export const META_BATCH = 3;
/** The Worker version this app build expects. A lower number means the owner has not pasted the newest worker.js yet. */
export const EXPECTED_WORKER = '2.7.9';   // v2.7.9: team add never overwrites, moderator limits, shared records keep the page address. v2.7.8: moderation rules rebuilt (subdomain vs domain, bulk add), verify mail, statistics keep the last numbers. v2.7.7: "Not sensitive" per address or per site, backup restore, cleared list. v2.7.6: people in lists, account actions, counts with locked items. v2.7.5: report reviews (undo), own reports, account details, the PIN before a backup. 2.7.4: admin idle session, paged lists, insights
// ! old: export const EXPECTED_WORKER = '2.6.9';   // v2.6.1: Apps Script engine, the shared master list, /meta/contribute. Before: '2.6.0'
// ! the older marker below is kept as history only:
// const OLD_EXPECTED_WORKER = '2.6.0';   // v2.6.0: crawler ladder, dead services left out of the chain, login-wall titles. Before: '2.5.4'   // v2.5.4: auto lock allows 120 s (default). Before: 2.5.2   // v2.5.1: one Auto lock setting (`away`) and the re-delete block arrived in Worker 2.5.1. v2.5.0: PIN, sessions, account and cron routes arrived in Worker 2.5.0 (2.3.0 added /check)
const vnum = (v) => String(v || '0').split('.').map((n) => parseInt(n, 10) || 0);
export function isWorkerOutdated(version) { const a = vnum(version), b = vnum(EXPECTED_WORKER); for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0); } return false; }
let tokenProvider = async () => null;
const limiter = createRateLimiter({ capacity: 120, perMs: 60000 });   // v2.6.0: 3 URLs per call means three times as many calls (the Worker's own per-account limit counts URLs: 400 a minute)
/** v2.2.2: where this device appears to be (approximate, from the Worker). Never throws: no answer is just null. */
export async function whoami() { try { const { data } = await call('/whoami', { method: 'GET', timeout: 5000 }); return data && data.ok ? data : null; } catch { return null; } }
/** v2.5.0: the secure routes of the Worker (PIN, lock, account, jobs). Resolves with the answer's JSON; errors carry `status`, `code` (wrong_pin, locked_out, locked, reauth_required ...), `retryAfter`, `attemptsLeft`. */
export const securePost = async (path, body = {}) => (await call(path, { body, timeout: 20000, skipLimit: true })).data;
export const setTokenProvider = (fn) => { tokenProvider = fn || (async () => null); };

async function call(path, { method = 'POST', body, timeout = 15000, skipLimit = false } = {}) {
  const wait = skipLimit ? 0 : limiter.take();   // v2.5.0: PIN and account calls never queue behind the metadata limiter
  if (wait > 0) await sleep(Math.min(wait, 8000));
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  try { const token = await tokenProvider(); if (token) headers.Authorization = `Bearer ${token}`; } catch { /* guests and signed-out calls have no token */ }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const t0 = performance.now();
  try {
    const res = await fetch(WORKER_URL + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON error page */ }
    const ms = Math.round(performance.now() - t0);
    log.info('worker', `${method} ${path} ${res.status} in ${ms} ms`);   // v2.6.4 (owner): the Debug log was nearly empty; the path and timing are safe to log (no body, no token)
    if (!res.ok) { const err = new Error((data && data.error) || `HTTP ${res.status}`); err.status = res.status; err.retryAfter = Number(res.headers.get('Retry-After')) || (data && data.retryAfter) || 0; err.code = (data && data.error) || ''; err.attemptsLeft = data && data.attemptsLeft; err.until = Number(data && data.until) || 0; throw err; }
    return { data, ms };
  } catch (e) {
    if (e.name === 'AbortError') { const t = new Error('timeout'); t.status = 0; throw t; }
    throw e;
  } finally { clearTimeout(timer); }
}

export async function health() {
  try { const { data, ms } = await call('/health', { method: 'GET', timeout: 8000 }); return { ok: true, version: data.version, ms, data }; }
  catch (e) { return { ok: false, error: e.message, status: e.status }; }
}

/** v2.6.1: the Worker's setup check (admins only; the sign-in token is added by call()). -> { ok, check } | { ok: false, error: 'admin_only' | 'rate_limited' | ... }. Words and states only, no secret value. */
export async function healthCheck() {
  try { const { data } = await call('/health?check=1', { method: 'GET', timeout: 25000, skipLimit: true }); return data && data.check ? { ok: true, check: data.check } : { ok: false, error: 'no_check' }; }
  catch (e) { return { ok: false, error: e.code || e.message, status: e.status }; }
}

/** Rescues the weak results of one batch on this device, two links at a time (the free services have per-minute limits). */
async function rescueBatch(results, { patient = false, vault = false } = {}) {
  const weak = results.filter(isWeak);
  if (!weak.length) return results;
  const byUrl = new Map(results.map((r) => [r.url, r]));
  // v2.6.0: `patient` (the second pass of a title fetch) waits for a free service's minute window instead of skipping it
  await runParallel(weak, async (r) => { byUrl.set(r.url, await rescueMeta(r, { ...(patient ? { patientMs: 25000, deadlineMs: 40000 } : {}), ...(vault ? { enabled: () => false } : {}) })); }, { concurrency: patient ? 1 : 2, min: 1, max: 2, retries: 0 });
  return results.map((r) => byUrl.get(r.url) || r);
}

/* ---- v2.6.1, v2.7.9: the shared master list --------------------------------------------------------------------------------------------------
 * The app asks the database which of its addresses are already known (set by app-data.js through setMasterReader): a page somebody looked up
 * before costs no Worker call at all, for accounts and guests. Only one-way keys are sent, never the address. The Worker alone writes the list. */
export const LOOKUP_BATCH = 500;
let masterReader = null;   // (keys) -> Promise<{ key: record }>
export const setMasterReader = (fn) => { masterReader = typeof fn === 'function' ? fn : null; };
/** Setting "Share page details anonymously" (default on) and, for links of locked folders, its own switch (default on; the owner's decision, see the notice after the PIN is set). */
export const shareEnabled = ({ vault = false } = {}) => prefs.get('meta.share', true) !== false && (!vault || prefs.get('meta.shareVault', true) !== false);
/** v2.7.9 (owner): any record with real page text counts, however old it is ("Refresh details" is how a person asks for a newer one). */
const usable = (rec) => masterAction(rec) === 'hit' || (!!rec && !rec.w && !!(rec.t || rec.i));
/** What the shared list knows about these addresses: Map url -> result. Never throws: a group that could not be asked is simply not found. */
export async function masterLookup(urls) {
  const hits = new Map(), byKey = new Map();
  if (!masterReader || !urls.length) return hits;
  for (const u of new Set(urls)) {
    if (!sharable(u)) continue;   // a private-looking address is never in the list, so nothing is asked about it
    const key = await metaKey(u); if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(u);
  }
  if (!byKey.size) return hits;
  await runParallel(chunk([...byKey.keys()], LOOKUP_BATCH), async (keys) => {
    const rows = (await masterReader(keys)) || {};
    for (const [key, rec] of Object.entries(rows)) if (usable(rec)) for (const u of byKey.get(key) || []) hits.set(u, recordToResult(rec, u));
  }, { concurrency: 3, min: 1, max: 3, retries: 1, backoffMs: 300 });
  return hits;
}
/** v2.6.13: the screenshot address the shared list has for this URL, whatever the age of the record ('' when none). */
export async function masterShot(url) {
  try { if (!masterReader) return ''; const key = await metaKey(url); if (!key) return ''; const rec = ((await masterReader([key])) || {})[key]; return rec && /^https:\/\//.test(rec.sh || '') ? rec.sh : ''; } catch { return ''; }
}
/** What THIS browser found (Microlink picture or video, a screenshot address, a title) goes to the master list, in groups of 10. Accounts only (guests have no token), best effort, never throws. */
export async function contributeMeta(items, { vault = false, refresh = false } = {}) {
  try {
    if (!shareEnabled({ vault })) return 0;
    const token = await tokenProvider().catch(() => null); if (!token) return 0;
    const ok = (items || []).filter((i) => i && i.url && sharable(i.url) && (i.image || i.video || i.audio || i.shot || i.title || i.desc));
    let stored = 0;
    for (const part of chunk(ok, 10)) { const { data } = await call('/meta/contribute', { body: { items: part.map((i) => ({ url: i.url, image: i.image, video: i.video, audio: i.audio, shot: i.shot, title: i.title, desc: i.desc })), ...(refresh ? { refresh: true } : {}) }, timeout: 12000 }); stored += (data && data.stored) || 0; }
    return stored;
  } catch (e) { log.debug?.('worker', 'contribute skipped', { message: e && e.message }); return 0; }
}

/** options: onBatch(results) after every group; patient (second pass); refresh (the person asked for fresh details: skip the master list, write the newest back);
 *  vault (these are links of a locked folder: sharing follows its own switch); test ({ engine, noCache, store }: admin only, see the Metadata tester). */
export async function fetchMeta(urls, { onBatch, patient = false, refresh = false, vault = false, test = null } = {}) {
  const out = new Map();
  const unique = [...new Set(urls)];
  let todo = unique;
  if (!refresh && !(test && test.noCache)) {   // master list first (v2.6.1)
    const hits = await masterLookup(unique).catch(() => new Map());
    for (const [u, r] of hits) out.set(u, r);
    if (hits.size) { onBatch?.([...hits.values()]); todo = unique.filter((u) => !hits.has(u)); }
  }
  const share = shareEnabled({ vault });
  const batches = chunk(todo, META_BATCH);
  await runParallel(batches, async (batch) => {
    try {
      const { data } = await call('/meta', { body: { urls: batch, share, ...(vault ? { vault: true } : {}), ...(refresh ? { refresh: true } : {}), ...(test ? { test } : {}) } });
      for (const r of data.results || []) out.set(r.url, r);
      for (const u of batch) if (!out.has(u)) out.set(u, { url: u, ok: false, error: 'no result', log: [] });
      const before = batch.map((u) => out.get(u));
      const after = test && test.engine && test.engine !== 'full' ? before : await rescueBatch(before, { patient, vault });   // v2.6.13: locked-folder links are never sent to the device-side services;   // an engine-limited admin test shows what THAT engine found, not what the device-side services add
      const found = [];
      after.forEach((r, i) => { out.set(r.url, r); if (r !== before[i] && r && r.ok && !r.partial) found.push(r); });   // v2.6.1: what this device's own services found is shared too
      if (found.length) contributeMeta(found, { vault, refresh });
    } catch (e) {
      if (e.status === 429 && e.retryAfter) await sleep(Math.min(e.retryAfter, 10) * 1000);
      if (e.status && e.status < 500 && e.status !== 429) { for (const u of batch) out.set(u, { url: u, ok: false, error: e.message, log: [] }); log.warn('worker', 'meta rejected', { status: e.status }); for (const r of await rescueBatch(batch.map((u) => out.get(u)), { patient, vault })) out.set(r.url, r); onBatch?.(batch.map((u) => out.get(u))); return; }
      throw e; // transient: runParallel retries with backoff
    }
    onBatch?.(batch.map((u) => out.get(u)));
  }, { concurrency: 3, min: 1, max: 4, retries: 2, backoffMs: 800 }).then((res) => {
    // the Worker could not be reached at all for these batches: the device-side chain and the basic floor still give them a title and favicon
    return Promise.all(res.failed.map(async (f) => { for (const u of f.item) out.set(u, await rescueMeta({ url: u, ok: false, error: f.error?.message || 'failed', log: [] }, { ...(patient ? { patientMs: 25000, deadlineMs: 40000 } : {}), ...(vault ? { enabled: () => false } : {}) })); }));
  });
  return out;
}

/** v2.3.0: the dead-link checker. Ten links per Worker call, three calls at a time. Resolves to Map url -> { state: ok|dead|unsure|invalid, status, ms, finalUrl?, note? }.
 *  A call that fails after retries leaves its links "unsure" (never "dead"): a busy service must not mark good links. An old Worker without /check throws code 'old-worker'. */
export const CHECK_BATCH = 10;
export async function checkLinks(urls) {
  const out = new Map(), unique = [...new Set(urls)];
  const res = await runParallel(chunk(unique, CHECK_BATCH), async (batch) => {
    try { const { data } = await call('/check', { body: { urls: batch } }); for (const r of data.results || []) out.set(r.url, r); }
    catch (e) {
      if (e.status === 404 || e.status === 405) { const old = new Error('The Cloudflare Worker is out of date. Paste Worker 2.3.0 to check links (Settings, Advanced).'); old.code = 'old-worker'; throw old; }
      if (e.status === 429 && e.retryAfter) await sleep(Math.min(e.retryAfter, 10) * 1000);
      throw e;
    }
  }, { concurrency: 3, min: 1, max: 3, retries: 2, backoffMs: 800 });
  for (const f of res.failed) { if (f.error && f.error.code === 'old-worker') throw f.error; for (const u of f.item) out.set(u, { url: u, state: 'unsure', status: 0, ms: 0, note: 'the check service is busy' }); }
  for (const u of unique) if (!out.has(u)) out.set(u, { url: u, state: 'unsure', status: 0, ms: 0, note: 'no answer' });
  return out;
}
