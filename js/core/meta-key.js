/**
 * Linkivo — js/core/meta-key.js  (v2.6.1)
 * Purpose: the app's half of the shared master list of page details (database table meta_master). The Worker writes it; the app looks up the keys of its own
 *          addresses directly, so a link somebody already looked up needs no Worker call at all. Everything here is PURE and a MIRROR of the helpers in
 *          @ Creator/worker/worker.js (normalizeKeyUrl, metaKey, sharable, masterAction, fromRecord). @ Creator/tests/v261-client.test.mjs proves both sides give the same key.
 * API: normalizeKeyUrl(href) -> string|null   metaKey(href) -> Promise<string|null> (22 chars)   sharable(urlOrHref) -> boolean   masterAction(rec, now) -> 'hit'|'weakhit'|'live'
 *      recordToResult(rec, input) -> the same result shape /meta returns   hasFlag(fl, 'a'|'v')   FLAGS   MASTER_FRESH_MS
 * Why a mirror and not an import: the Worker is one file pasted into the Cloudflare dashboard, it can not import app files.
 */
export const MASTER_FRESH_MS = 30 * 86400000;
const TRACKING_PARAM = /^(utm_.+|fbclid|gclid|dclid|msclkid|igshid|mc_cid|mc_eid|_ga|_gl|ref_src|ref_url|yclid|twclid|ttclid|si|feature|spm)$/i;
const SECRET_PARAM = /^(token|access_token|id_token|auth|authkey|key|apikey|api_key|secret|password|passwd|pwd|sig|signature|session|sessionid|sid|code|otp|jwt|bearer|email|mail|ticket|credential|invite|expires|exp|se|sp|sv|skoid|x-amz-.+|x-goog-.+)$/i;
const PRIVATE_HOST = /(^|\.)(docs\.google\.com|drive\.google\.com|mail\.google\.com|calendar\.google\.com|accounts\.google\.com|meet\.google\.com|notion\.so|dropbox\.com|onedrive\.live\.com|1drv\.ms|sharepoint\.com|figma\.com|airtable\.com|trello\.com|slack\.com|zoom\.us|teams\.microsoft\.com)$/i;
export const FLAGS = { adult: 'a', violence: 'v' };
export const hasFlag = (fl, f) => typeof fl === 'string' && fl.includes(f);

/** One page written in different ways gives one string: http = https, no fragment (a #! route stays), no tracking words, sorted query, no trailing slash. */
export function normalizeKeyUrl(href) {
  let u; try { u = new URL(href); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const kept = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAM.test(k)).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const q = new URLSearchParams(); for (const [k, v] of kept) q.append(k, v);
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') || '/' : '/';
  const qs = q.toString(), hash = u.hash.startsWith('#!') ? u.hash : '';
  return `https://${u.host.toLowerCase()}${path}${qs ? '?' + qs : ''}${hash}`;
}
const b64u = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
/** The record key: first 16 bytes of SHA-256 of the normalized address, base64url (22 characters). The address can not be read back from it. */
export async function metaKey(href) {
  const n = normalizeKeyUrl(href); if (!n) return null;
  const c = globalThis.crypto && globalThis.crypto.subtle; if (!c) return null;
  return b64u(new Uint8Array(await c.digest('SHA-256', new TextEncoder().encode(n))).subarray(0, 16));
}
/** May details of this address be shared? Not with credentials, secret-looking parameters or private document hosts. */
export function sharable(input) {
  let u; try { u = input instanceof URL ? input : new URL(input); } catch { return false; }
  if (u.username || u.password || u.href.length > 1000 || PRIVATE_HOST.test(u.hostname)) return false;
  for (const k of u.searchParams.keys()) if (SECRET_PARAM.test(k)) return false;
  return true;
}
/** hit = use the record, weakhit = tried lately and still weak (do not ask again yet), live = ask the Worker. */
export function masterAction(rec, now = Date.now()) {
  if (!rec || typeof rec !== 'object') return 'live';
  const age = now - (Number(rec.ts) || 0);
  if (!rec.w) return age < MASTER_FRESH_MS ? 'hit' : 'live';
  return age < ((rec.n || 0) >= 6 ? 14 * 86400000 : 3 * 86400000) ? 'weakhit' : 'live';
}
/** A stored record -> the answer shape the rest of the app already understands (see Worker fromRecord). */
export function recordToResult(rec, input) {
  let host = ''; try { host = new URL(input).hostname.replace(/^www\./, ''); } catch { /* keep empty */ }
  return {
    url: input, ok: true, partial: !!rec.w, title: rec.t || '', desc: rec.d || '', kw: rec.k || '', lang: rec.l || '', author: rec.au || '', site: rec.s || '', published: rec.p || '',
    canonical: rec.c || '', favicon: rec.f || (host ? `https://www.google.com/s2/favicons?domain=${host}&sz=64` : ''), image: rec.i || '', video: rec.v || '', audio: rec.a || '', shot: rec.sh || '',
    type: rec.ty || 'website', themeColor: '', rss: '', archived: false, frameable: rec.fr === 1 ? true : rec.fr === 0 ? false : null, fl: rec.fl || '',
    engine: 'master', finalUrl: input, log: [{ engine: 'master', ok: true, ms: 0 }], cached: 'master', ms: 0
  };
}
