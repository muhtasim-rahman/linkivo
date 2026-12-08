/**
 * Linkivo — js/ui/thumb.js  (v2.4.4)
 * Purpose: the picture of a link in every list (owner: thumbnails instead of site icons everywhere). Order: the saved page image, then the saved screenshot, then (v2.5.3, owner:
 *          "it used to work") a free screenshot of the page itself (WordPress mShots, no quota, requested only for rows that scroll into view), then the site icon, which is always
 *          there underneath so a row never looks empty and nothing jumps. mShots answers a brand-new address with a placeholder picture first: only a picture of the asked width is
 *          accepted, anything else is dropped and the next paint asks again. Switch it off in Settings (ui.thumbs): then only the site icon shows.
 * v2.5.4: the account's saved picture is read before the screenshot is used (see lookup()).
 * API: thumbSources(meta, url?) -> [url, ...]   (pure, tested)      thumbsOn() -> boolean      shotFallback(url) -> url | ''
 *      createThumb({ engine, id, host, url, favicon, variant: 'row'|'sm'|'card' }) -> Element
 */
import { h } from '../core/dom.js';
import { prefs } from '../core/local-prefs.js';
import { faviconFace } from './pick-tile.js';
import { markSensitive, isSensitive } from '../core/blur.js';
import { flagsOf } from '../core/sensitive-lists.js';   // v2.6.5   // v2.6.1

const web = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : '');
export const SHOT_W = 320;
export const shotFallback = (url) => (web(url) ? `https://s.wordpress.com/mshots/v1/${encodeURIComponent(url)}?w=${SHOT_W}` : '');
export const thumbSources = (meta, url = '') => [meta ? web(meta.image) : '', meta && typeof meta.shot === 'string' && /^https:\/\//.test(meta.shot) ? meta.shot : '', shotFallback(url)].filter(Boolean);
export const thumbsOn = () => prefs.get('ui.thumbs', true) !== false;

// the saved extra data is read once per link (a short memory); "no picture yet" is only remembered for a few seconds, so a picture saved by a preview shows up soon
const found = new Map(), missed = new Map(), MISS_MS = 20000, MAX = 3000;
// v2.5.4 (owner: a screenshot showed although the link HAS a thumbnail): the page picture lives in the account (linkMeta), and this device only has a copy of it after the link was fetched or previewed HERE.
// With no local copy the row used to jump straight to the free screenshot. Now the account is asked once (4 reads at a time, only for rows that are on screen; the answer is kept on the device), and the
// screenshot is only the last choice. An id the account has nothing for is not asked again in this session.
const remoteNone = new Set();
/** v2.5.6: forget every remembered picture and every "nothing there" answer. Called when the vault opens or closes: a locked link's picture must not stay in memory after the lock,
 *  and an earlier "no picture" answer (asked while the link was not readable) must not block the real one after the unlock. */
export function forgetThumbs() { found.clear(); missed.clear(); remoteNone.clear(); okSrc.clear(); }
// v2.6.9 (owner: coming back from a preview reloaded every picture): the address that really loaded for a link is remembered (memory only), and the next row of that link starts with it at once
const okSrc = new Map();
let active = 0; const waiting = [];
const slot = () => new Promise((res) => { const go = () => { active++; res(); }; if (active < 4) go(); else waiting.push(go); });
const release = () => { active--; const n = waiting.shift(); if (n) n(); };
async function lookup(engine, id) {
  let local = null;
  try { local = engine && engine.peekLinkMeta ? await engine.peekLinkMeta(id) : null; } catch { local = null; }
  // v2.6.8 (owner: a screenshot showed although a thumbnail exists): a local copy that only holds a SAVED SCREENSHOT is not enough; the account is asked for the page picture first
  if ((local && web(local.image)) || !engine || !engine.getLinkMeta || remoteNone.has(id)) return local;
  await slot();
  try { const m = await engine.getLinkMeta(id); if (!m || !web(m.image)) { if (remoteNone.size > MAX) remoteNone.clear(); remoteNone.add(id); } return m || local; }
  catch { return local; } finally { release(); }
}
async function sourcesFor(engine, id, url) {
  if (found.has(id)) return found.get(id);
  const t = missed.get(id); if (t && Date.now() - t < MISS_MS) return thumbSources(null, url);
  const meta = await lookup(engine, id);
  const saved = thumbSources(meta).length > 0, list = thumbSources(meta, url);
  if (saved) { if (found.size > MAX) found.clear(); found.set(id, list); } else { if (missed.size > MAX) missed.clear(); missed.set(id, Date.now()); }
  return list;
}

let sensBound = false;
/** v2.6.5: one listener for every thumbnail. After a Blur / Do not blur choice, a report or a whitelist change each built thumbnail asks its own judge again (el.__sens). */
function bindSens() {
  if (sensBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return; sensBound = true;
  window.addEventListener('lk:sens', () => { for (const el of document.querySelectorAll('.thb')) { const f = typeof el.__sens === 'function' ? el.__sens() : undefined; if (f === undefined) continue; if (isSensitive(f)) el.setAttribute('data-sx', f); else el.removeAttribute('data-sx'); } });
}

export function createThumb({ engine, id, host, url = '', favicon, variant = 'row', fl = '' }) {
  const el = h('span', { class: `thb is-${variant}`, 'aria-hidden': 'true' }, faviconFace(host, favicon, variant === 'card' ? 40 : 28));
  markSensitive(el, fl);
  el.__sens = () => flagsOf((engine && id && engine.getLink && engine.getLink(id)) || { url, host });   // v2.6.5
  bindSens();   // v2.6.1: a link marked adult or violent has its picture blurred when the person turned that on
  if (!thumbsOn() || !id) return el;
  const known = okSrc.get(id);
  if (known) {   // v2.6.9: no lookup, no waiting: the picture that worked last time, drawn at once (the browser has it cached)
    const im = h('img', { class: 'thb-img', src: known, alt: '', loading: 'eager', decoding: 'async', referrerpolicy: 'no-referrer' });
    im.addEventListener('error', () => { im.remove(); el.classList.remove('has-img'); okSrc.delete(id); }, { once: true });
    el.prepend(im); if (im.complete && im.naturalWidth > 0) el.classList.add('has-img'); else im.addEventListener('load', () => el.classList.add('has-img'), { once: true });
    return el;
  }
  sourcesFor(engine, id, url).then((list) => {
    const queue = [...list];
    // v2.5.3 (owner: thumbnails did not show): a row is built BEFORE it is put on the page and the saved data can answer in the same moment, so the old check "is it on the page"
    // failed and nothing was ever loaded. Wait a few frames for the row to arrive; only a row that never arrives (removed meanwhile) is skipped.
    const arrived = (cb, tries = 12) => { if (el.isConnected || el.parentNode) cb(); else if (tries > 0) (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 16))(() => arrived(cb, tries - 1)); };
    const next = () => {
      const src = queue.shift(); if (!src) return;
      if (!(el.isConnected || el.parentNode)) { queue.unshift(src); arrived(next); return; }
      const im = h('img', { class: 'thb-img', src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
      const isShot = src.includes('/mshots/v1/');
      im.addEventListener('load', () => { if (isShot && im.naturalWidth !== SHOT_W) { im.remove(); return; } el.classList.add('has-img'); if (okSrc.size > MAX) okSrc.clear(); okSrc.set(id, src); }, { once: true });   // a placeholder (other width) is not a picture of the page
      im.addEventListener('error', () => { im.remove(); next(); }, { once: true });
      el.prepend(im);
    };
    next();
  });
  return el;
}
