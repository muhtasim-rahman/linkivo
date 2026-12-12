/**
 * Linkivo — js/core/microlink.js  (v2.3.1)
 * Purpose: Microlink as the FIRST metadata source (owner request). Its free endpoint is limited per caller address, so each user's own browser asks it
 *          (never the Worker: one shared Worker address would give all users one shared limit). It reads the widest range of pages and also returns video,
 *          audio and the page logo. When the daily allowance is used up, the switch is off, or a call fails, the normal chain (Worker, then device
 *          services) takes over. Every answer is stored once per link (linkMeta), so the same link never costs a second call.
 *          The day's count is kept on this device (UTC day) and corrected from the `x-rate-limit-*` response headers when the browser may read them.
 *          v2.3.2 (verified in Microlink's rate-limit docs, 2026-10-29): the free endpoint WITHOUT an API key allows 5 requests per window per IP address and 2 at a
 *          time (a 429 with ECONCURRENCY only means "wait a second"); 25 a day belongs to a free API KEY, which in a browser would be shared by every user.
 *          So the default is 5, the real numbers come from `x-rate-limit-limit`, `x-rate-limit-remaining` and `x-rate-limit-reset` (epoch seconds), and the
 *          window ends at that reset time, not at a fixed midnight.
 *          v2.3.2: `lastAttempt()` says why the last call gave nothing ('off', 'limit', 'busy', 'error', 'empty'); an answer with nothing readable returns
 *          { empty: true } so the caller can remember that Microlink was asked and does not ask again for the same link.
 *          v2.4.1 (owner; Microlink's own pages checked 2026-10-30: free use is 25 requests a DAY without a key, the headers report the daily window):
 *          the allowance is 25 and the count is only a REMINDER. Microlink is still asked when the count reads 0 (the real limit is on Microlink's side and
 *          can not be tracked exactly); only a real 429 pauses it for a minute, and an answer with no data hands over to the next service.
 *          v2.6.12 (owner: "the x/25 counter is not appropriate"): ALL limit-counter code is gone (quota, the stored day window, the x-rate-limit header reading, the Settings row and the "(Left: n/25)" labels). Nothing is counted and the
 *          button is never disabled by a count. Microlink is simply asked; when it fails the person gets ONE clear note (failureNote) that says what happened and what to do. A real 429 still pauses it for a minute.
 * API: lastAttempt() -> { ok, reason, ms }   failureNote(attempt?) -> string   mlEnabled() -> boolean   canUseMicrolink() -> boolean
 *      mapMicrolink(data, url) -> result | null   (the shape fetchMeta returns, plus `audio`)
 *      microlinkMeta(url, { fetch?, now? }) -> Promise<result | null>   (null = not used / failed; never throws)
 */
import { log } from './logger.js';

let coolUntil = 0;   // after a real "limit reached" answer Microlink is left alone for a minute (every call would only fail the same way)
const COOL_MS = 60000;

export const mlEnabled = () => true;   // v2.6.8 (owner): the on/off switch is gone from Settings and the menus; Microlink only runs on a button press (an old saved "off" must not lock the button)
// ! old: export const mlEnabled = () => prefs.get(K_ON, true) !== false;
/** Microlink may be asked unless a real 429 happened in the last minute. (v2.6.12: no counter any more; ! old: also the stored quota window.) */
export const canUseMicrolink = (now = Date.now()) => mlEnabled() && now >= coolUntil;

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const urlOf = (v) => { const u = v && typeof v === 'object' ? v.url : v; return typeof u === 'string' && /^https?:\/\//i.test(u) ? u.slice(0, 2048) : undefined; };

/** v2.4.3 (owner): the page's own keywords. Microlink returns them only when asked with data rules (see RULES below): `keywords` is the meta keywords text,
 *  `tags` the article:tag values (an array). Joined, de-duplicated, at most 200 characters (the link's `kw` limit). Pure, exported for the tests. */
export function keywordsOf(d) {
  const raw = [d && d.keywords, ...(Array.isArray(d && d.tags) ? d.tags : [d && d.tags])].filter((x) => typeof x === 'string').join(',');
  const seen = new Set(), out = [];
  for (const t of raw.split(',').map((x) => x.trim().toLowerCase()).filter((x) => x && x.length <= 40)) if (!seen.has(t)) { seen.add(t); out.push(t); }
  const text = out.join(', ').slice(0, 200).replace(/,\s*[^,]*$/, (m) => (out.join(', ').length > 200 ? '' : m));
  return text || undefined;
}
/** The extra data rules (owner: store meta tags, not only title and image). [verify] Microlink's data-rule query syntax: if it answers 400 the call is repeated plain. */
const RULES = `&data.keywords.selector=${encodeURIComponent('meta[name="keywords"]')}&data.keywords.attr=content&data.tags.selectorAll=${encodeURIComponent('meta[property="article:tag"]')}&data.tags.attr=content`;

/** Microlink `data` -> the result shape the app already uses (worker-client.js). null when nothing readable came back. */
export function mapMicrolink(d, url) {
  if (!d || typeof d !== 'object') return null;
  const r = { url, ok: true, engine: 'microlink', title: str(d.title, 300), desc: str(d.description, 2000), lang: str(d.lang, 16), author: str(d.author, 120), site: str(d.publisher, 120),
    canonical: urlOf(d.url) && urlOf(d.url) !== url ? urlOf(d.url) : undefined, favicon: urlOf(d.logo), image: urlOf(d.image), video: urlOf(d.video), audio: urlOf(d.audio), published: str(d.date, 40),
    kw: keywordsOf(d) };
  for (const k of Object.keys(r)) if (r[k] === undefined) delete r[k];
  if (!r.title && !r.desc && !r.image && !r.video) return null;
  return r;
}

/** A 429 body carries a code; ECONCURRENCY means "too many at the same time". An unreadable body counts as a real limit. */
async function isConcurrency(res) { try { const j = await (res.clone ? res.clone() : res).json(); return !!j && j.code === 'ECONCURRENCY'; } catch { return false; } }

let inflight = 0, attempt = { ok: false, reason: 'off', ms: 0 };
export const lastAttempt = () => attempt;
export async function microlinkMeta(url, { fetch: f = (typeof fetch === 'function' ? fetch : null), now = Date.now() } = {}) {
  if (!f || !canUseMicrolink(now)) { attempt = { ok: false, reason: mlEnabled() ? 'limit' : 'off', ms: 0 }; return null; }
  const t0 = Date.now();
  inflight++;
  try {
    const base = `https://api.microlink.io/?url=${encodeURIComponent(url)}&video=true&audio=true`;
    let endpoint = base + RULES;
    let res = await f(endpoint, { headers: { Accept: 'application/json' } });
    if (res.status === 400) { endpoint = base; res = await f(endpoint, { headers: { Accept: 'application/json' } }); }   // the data rules were not accepted: ask the plain way
    // 2 requests at a time are allowed: a 429 with ECONCURRENCY is not "used up", wait a second and try once more
    if (res.status === 429 && await isConcurrency(res)) { await new Promise((r) => setTimeout(r, 1100)); res = await f(endpoint, { headers: { Accept: 'application/json' } }); }
    if (res.status === 429) {
      if (await isConcurrency(res)) { log.info('microlink', 'too many at once'); attempt = { ok: false, reason: 'busy', ms: Date.now() - t0 }; return null; }   // busy, not used up
      coolUntil = now + COOL_MS;
      log.info('microlink', 'limit reached'); attempt = { ok: false, reason: 'limit', ms: Date.now() - t0 }; return null;
    }
    if (!res.ok) { attempt = { ok: false, reason: 'error', ms: Date.now() - t0 }; return null; }
    const j = await res.json();
    const out = j && j.status === 'success' ? mapMicrolink(j.data, url) : null;
    const ms = Date.now() - t0;
    if (!out) { attempt = { ok: false, reason: 'empty', ms }; return { empty: true, ok: false, engine: 'microlink', log: [{ engine: 'microlink', ok: false, ms, error: 'nothing readable' }] }; }
    attempt = { ok: true, reason: '', ms };
    out.log = [{ engine: 'microlink', ok: true, ms }];
    return out;
  } catch (e) { log.warn('microlink', 'call failed', { message: e && e.message }); attempt = { ok: false, reason: 'error', ms: Date.now() - t0 }; return null; }
  finally { inflight--; }
}

/** v2.6.12 (owner): the ONE note shown when a Microlink lookup did not give data. It names what happened and what to do, in plain words (no counter, no code). */
export function failureNote(a = attempt) {
  const why = { limit: 'its free limit is used up for now. Try again later (it resets by itself).', busy: 'it is busy right now. Try again in a moment.', error: 'the service did not answer. Check your connection and try again.', empty: 'it found nothing readable on this page.', off: 'it is switched off.' };
  return `Microlink failed: ${why[a && a.reason] || why.error}`;
}
