/**
 * Linkivo — js/core/sensitive-lists.js  (v2.6.2, owner request)
 * Purpose: decides which links are "sensitive" for the Settings switch "Blur sensitive content". Nothing is blocked: a sensitive link only gets its pictures blurred and a "See anyway" cover
 *          in the preview. The decision is made on this device from
 *            1. the DOMAIN lists, 2. the WORD lists (title, description, keywords, tags and the words of the address), 3. the flag the Worker may have put on the link (l.fl),
 *          minus the links the person (or the community) marked "Not a sensitive URL". v2.7.8: an admin's rules (one link, or a site) come first, see judgeLink; `links` of the row holds the link rules that say Sensitive.
 *          Lists: the database row `sensitiveLists` (table app_config, public read, edited in the admin panel; v2.7.3: nothing is built into the app any more). Refreshed at most every 12 hours,
 *          cached on the device for offline use. Pictures themselves can not be analysed here (no free way to do that on a phone), so a link is judged by its text and site.
 * Reports: "Not a sensitive URL" is applied at once for the person (saved on this device). For an account it is also counted in `sensitiveReports/<key>` (one vote per person, enforced by the
 *          database rules). When 5 different people reported the same address, any of them can add it to the shared whitelist `sensitiveSafe/<key>` (the rules check the count), and from then on
 *          nobody sees it blurred. A few reports alone change nothing for others.
 * v2.6.3 (owner): a PERSONAL choice per address comes first: "Blur for me" always blurs it (flag 'a'), "Do not blur" never does. It is kept by core/sensitive-reports.js (account, or the device
 *          for guests) in the same local key `sensitive.over`, which this file only reads.
 * API: parseEntries(raw) -> { a: string[], v: string[] }      buildMatcher({ domains, words, allow }) -> { site(host), allowed(host), hostFlags(host), textFlags(text) }      judgeLink(link, ctx) (v2.7.8)      sensKey(url) -> string (short hash of the cleaned address)
 *      flagsOf(link) -> '' | 'a' | 'v' | 'av'      listFlagsOf(link) (v2.6.5: without the person's own choice)      announceSensChange() (v2.6.5)      isSensitiveLink(link) -> boolean      markSafeLocal(link)      isSafeLocal(link)      refreshLists({ fetchFn?, force? }) -> Promise<{ ok, domains, words }>
 *      refreshSafe({ fetchFn?, force? }) -> Promise<{ ok, count }>      reportNotSensitive({ link, adapter?, uid? }) -> Promise<{ local: true, sent: boolean, shared: boolean }>
 *      LISTS_NODE  SAFE_NODE  REPORT_NODE  REPORT_THRESHOLD
 */
import { publicGet } from '../engine/supabase-adapter.js';
import { dedupeKey, hostOf } from './url-tools.js';
import { prefs } from './local-prefs.js';
import { log } from './logger.js';

export const LISTS_NODE = 'sensitiveLists', SAFE_NODE = 'sensitiveSafe', REPORT_NODE = 'sensitiveReports';
export const REPORT_THRESHOLD = 5;
const K_LISTS = 'sensitive.lists', K_SAFE_LOCAL = 'sensitive.safe', K_SAFE_GLOBAL = 'sensitive.safeShared', HALF_DAY = 12 * 3600000, MAX_ENTRIES = 5000, MAX_LOCAL_SAFE = 500;

/** Raw list (array, index-keyed object as the console stores arrays, or one comma/new-line separated string) -> clean entries split by kind. Pure. */
export function parseEntries(raw) {
  let items = [];
  if (Array.isArray(raw)) items = raw; else if (raw && typeof raw === 'object') items = Object.values(raw); else if (typeof raw === 'string') items = raw.split(/[\n,]+/);
  const out = { a: [], v: [] }, seen = new Set();
  for (const x of items) {
    if (typeof x !== 'string') continue;
    let s = x.trim().toLowerCase(), kind = 'a';
    if (s.startsWith('v:')) { kind = 'v'; s = s.slice(2).trim(); }
    if (!s || s.length > 80 || seen.has(kind + s)) continue;
    seen.add(kind + s); out[kind].push(s);
    if (seen.size >= MAX_ENTRIES) break;
  }
  return out;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
/** One matcher from domain and word lists. Words match as WHOLE words (letters, digits and combining marks around them end a word, so Bangla and Hindi work too). Pure. */
export function buildMatcher({ domains = [], words = [], allow = [] } = {}) {
  const D = parseEntries(domains), W = parseEntries(words), A = parseEntries(allow), open = new Set([...A.a, ...A.v].map((x) => x.replace(/^www\./, '')));
  const dom = { a: new Set(D.a.map((x) => x.replace(/^www\./, ''))), v: new Set(D.v.map((x) => x.replace(/^www\./, ''))) };
  const groups = { a: [...W.a], v: [...W.v] };
  const rx = (list) => (list.length ? new RegExp(`(?:^|[^\\p{L}\\p{N}\\p{M}])(?:${list.sort((x, y) => y.length - x.length).map(esc).join('|')})(?=$|[^\\p{L}\\p{N}\\p{M}])`, 'iu') : null);
  const re = { a: rx(groups.a), v: rx(groups.v) };
  /* v2.7.8: the MOST SPECIFIC site rule wins. Walking from the full host towards the domain, the first host that has a rule decides, so a rule for a
     subdomain never changes its parent domain (and the other way round a safe subdomain stays safe inside a sensitive domain). -> null | { rule, safe, flags } */
  const site = (host) => {
    let h = String(host || '').toLowerCase().replace(/^www\./, '');
    while (h.includes('.')) {
      if (open.has(h)) return { rule: h, safe: true, flags: '' };
      const flags = (dom.a.has(h) ? 'a' : '') + (dom.v.has(h) ? 'v' : '');
      if (flags) return { rule: h, safe: false, flags };
      h = h.slice(h.indexOf('.') + 1);
    }
    return null;
  };
  return {
    site,
    allowed: (host) => !!site(host)?.safe,
    hostFlags: (host) => site(host)?.flags || '',
    textFlags(text) { const t = String(text || '').toLowerCase(); return (re.a && re.a.test(t) ? 'a' : '') + (re.v && re.v.test(t) ? 'v' : ''); }
  };
}

/* ---- v2.7.8: ONE decision for every page (app and admin) ------------------------------------------------------------------------------------
   Order, the first that applies wins:  1. a "Sensitive" rule for this exact link   2. a "Safe" rule for this exact link
                                        3. the most specific site rule            4. automatic (listed words, the page's own rating)
   The person's own choice (flagsOf) sits above all of these and only changes what that person sees. Pure. */
export function judgeLink({ url = '', host = '', text = '', fl = '' } = {}, { matcher: m, blur = new Set(), safe = new Set() }) {
  const key = url ? sensKey(url) : '';
  if (key && blur.has(key)) return { flags: 'a', sensitive: true, by: 'link', rule: '' };
  if (key && safe.has(key)) return { flags: '', sensitive: false, by: 'link', rule: '' };
  const s = m.site(host || hostOf(url) || '');
  if (s) return { flags: s.flags, sensitive: !s.safe, by: 'site', rule: s.rule };
  const flags = [...new Set(`${String(fl).replace(/[^av]/g, '')}${m.textFlags(text)}`.split(''))].sort().join('');
  return { flags, sensitive: !!flags, by: flags ? 'auto' : '', rule: '' };
}

// ---- the live matcher: seed + cached database lists ------------------------------------------------------------------------------------------
// v2.7.3 (owner: "the sensitive list must not be in the code, always from Supabase"): there is NO built-in list any more. The lists are the row `sensitiveLists` of the database table app_config
// (public read, so guests get it too; edited in the admin panel under Moderate > Lists). This device keeps the last copy it downloaded (offline use). The very first start without a connection
// has no list yet, so nothing is blurred until the first download succeeds (a few seconds after the app opens).
let matcher = null, blurKeys = new Set();
function rebuild() {
  const c = prefs.get(K_LISTS, null) || {};
  blurKeys = new Set(Array.isArray(c.blur) ? c.blur : []);
  matcher = buildMatcher({ domains: Array.isArray(c.domains) ? c.domains : [], words: Array.isArray(c.words) ? c.words : [], allow: Array.isArray(c.allow) ? c.allow : [] });
}
const get = () => matcher || (rebuild(), matcher);

// ---- "Not a sensitive URL": this device + the shared whitelist -------------------------------------------------------------------------------
/** Short, stable, URL-safe key of a cleaned address (53-bit hash; the address can not be read back from it). Pure. */
export function sensKey(url) {
  const s = dedupeKey(url); if (!s) return '';
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36).padStart(8, '0');
}
const localSet = () => new Set((prefs.get(K_SAFE_LOCAL, []) || []).filter((x) => typeof x === 'string'));
const sharedSet = () => new Set((prefs.get(K_SAFE_GLOBAL, []) || []).filter((x) => typeof x === 'string'));
export const isSafeLocal = (link) => { const k = link && sensKey(link.url); return !!k && (localSet().has(k) || sharedSet().has(k)); };
export function markSafeLocal(link) {
  const k = link && sensKey(link.url); if (!k) return false;
  const s = [...localSet().add(k)]; prefs.set(K_SAFE_LOCAL, s.slice(-MAX_LOCAL_SAFE)); return true;
}

const urlWords = (url) => { try { const u = new URL(url); return decodeURIComponent(`${u.hostname} ${u.pathname}`).replace(/[-_./+=&?%]+/g, ' '); } catch { return ''; } };

/** The sensitive kinds of one link: 'a' (adult), 'v' (violence), both, or ''. Cheap (one hash, two regex tests). A link marked safe is always ''. */
const overrideOf = (link) => { const k = link && sensKey(link.url); const v = k && (prefs.get('sensitive.over', {}) || {})[k]; return v === 'b' || v === 's' ? v : ''; };
export function flagsOf(link) {
  if (!link || typeof link !== 'object') return '';
  const ov = overrideOf(link); if (ov === 's') return ''; if (ov === 'b') return 'a';   // v2.6.3: the person's own choice beats every list
  return listFlagsOf(link);
}
/** v2.6.5: what the lists and the whitelist say WITHOUT the person's own choice. The report buttons use it: a link the lists treat as sensitive can only be reported "not sensitive", any other only "sensitive". */
export function listFlagsOf(link) {
  if (!link || typeof link !== 'object') return '';
  const m = get();
  const safe = { has: (k) => localSet().has(k) || sharedSet().has(k) };
  const text = `${link.title || ''} ${link.desc || ''} ${link.kw || ''} ${link.tags || ''} ${urlWords(link.url || '')}`;
  return judgeLink({ url: link.url || '', host: link.host || '', text, fl: link.fl || '' }, { matcher: m, blur: blurKeys, safe }).flags;
}
export const isSensitiveLink = (link) => flagsOf(link) !== '';
/** v2.6.5 (owner: a Blur choice did not blur the picture): thumbnails are judged when they are built, so after a choice, a report or a whitelist change this event tells every open thumbnail and the preview cover to look again. */
export const announceSensChange = () => { try { if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Event === 'function') window.dispatchEvent(new Event('lk:sens')); } catch { /* ignore */ } };

// ---- refresh from the database (a plain public GET: guests get it too) ------------------------------------------------------------------------
export async function refreshLists({ fetchFn = typeof fetch === 'function' ? fetch : null, force = false } = {}) {
  if (!fetchFn || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { ok: false };
  const c = prefs.get(K_LISTS, null);
  if (!force && c && c.v === 3 && Date.now() - (c.t || 0) < HALF_DAY) return { ok: true, cached: true };   // v2.7.3: a copy saved by an older version (no `v`) is refreshed at once: it only held the few entries added in the database, the starter lists used to be in the code
  try {
    const raw = await publicGet(LISTS_NODE, fetchFn);
    const d = parseEntries(raw && raw.domains), w = parseEntries(raw && raw.words), al = parseEntries(raw && raw.allow);
    const pack = (p) => [...p.a, ...p.v.map((s) => `v:${s}`)];
    const blur = (Array.isArray(raw && raw.links) ? raw.links : []).filter((k) => /^[a-z0-9]{6,16}$/.test(k)).slice(0, MAX_ENTRIES);   // v2.7.8: links with a "Sensitive" rule (short hashes, no address)
    prefs.set(K_LISTS, { v: 3, t: Date.now(), domains: pack(d), words: pack(w), allow: [...al.a, ...al.v], blur }); rebuild();
    return { ok: true, domains: d.a.length + d.v.length, words: w.a.length + w.v.length };
  } catch (e) { log.debug?.('sensitive', 'lists not refreshed', { message: e && e.message }); return { ok: false }; }
}
export async function refreshSafe({ fetchFn = typeof fetch === 'function' ? fetch : null, force = false } = {}) {
  if (!fetchFn || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { ok: false };
  const t = prefs.get(`${K_SAFE_GLOBAL}.t`, 0);
  if (!force && Date.now() - t < HALF_DAY) return { ok: true, cached: true };
  try {
    const raw = await publicGet(`${SAFE_NODE}`, fetchFn);
    const keys = raw && typeof raw === 'object' ? Object.keys(raw).filter((k) => /^[a-z0-9]{6,16}$/.test(k) && raw[k] === true).slice(0, 20000) : [];
    prefs.set(K_SAFE_GLOBAL, keys); prefs.set(`${K_SAFE_GLOBAL}.t`, Date.now());
    return { ok: true, count: keys.length };
  } catch (e) { log.debug?.('sensitive', 'shared whitelist not refreshed', { message: e && e.message }); return { ok: false }; }
}

/** "Not a sensitive URL". Always applied on this device at once. For an account the report is counted (one vote per person; the rules enforce it) and, when 5 people agree, the address
 *  goes into the shared whitelist. Never throws; a failed report still leaves the local choice in place. */
export async function reportNotSensitive({ link, adapter = null, uid = '' } = {}) {
  const res = { local: markSafeLocal(link), sent: false, shared: false };
  const key = link && sensKey(link.url);
  if (!key || !adapter || !uid) return res;
  try {
    const n = Number(await adapter.get(`${REPORT_NODE}/${key}/n`)) || 0;
    await adapter.update({ [`${REPORT_NODE}/${key}/by/${uid}`]: true, [`${REPORT_NODE}/${key}/n`]: n + 1 });
    res.sent = true;
    if (n + 1 >= REPORT_THRESHOLD) { await adapter.update({ [`${SAFE_NODE}/${key}`]: true }); res.shared = true; }
  } catch (e) { log.debug?.('sensitive', 'report not sent (already reported, or offline)', { message: e && e.message }); }
  return res;
}
