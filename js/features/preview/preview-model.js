/**
 * Linkivo — js/features/preview/preview-model.js  (v2.3.0)
 * Purpose: the pure (DOM-free, unit-tested) logic of the link Preview: which tabs exist for a link, which one opens first, how a video address becomes
 *          something that can be shown, the rows of the Details tab and the packed engine log.
 * API: TABS  availableTabs(link, meta) -> ids   pickTab(avail, last, counts) -> id   frameState(meta) -> true|false|null
 *      videoSource(link, meta) -> { kind:'iframe'|'file', src } | null     shotUrl(url, width?)     packLog(log) -> string     parseLog(text) -> [{ engine, ok, ms, error }]
 *      detailsRows(link, meta, { folder, now }) -> [{ label, value, mono?, link? }]     needsFetch(link, meta) -> boolean
 * Tab order is fixed by FEATURES section 5: Page (embedded), Video, Photo, Screenshot, Details. A tab is listed only when it can work.
 */
import { safeHref } from '../library/folder-style.js';
import { hostOf } from '../../core/url-tools.js';
import { dateTime } from '../../core/format.js';

export const TABS = ['page', 'photo', 'shot', 'video', 'audio', 'pdf', 'details'];   // v2.3.1: Audio and PDF added (owner list: Page, Thumbnail/Screenshot, Video, Audio, PDF, Details)
export const TAB_LABELS = { page: 'Page', video: 'Video', audio: 'Audio', pdf: 'PDF', photo: 'Thumbnail', shot: 'Screenshot', details: 'Details', related: 'Suggested' };   // v2.6.2: 'related' is NOT in TABS: preview-page adds it last on screens without the side column
export const TAB_ICONS = { page: 'globe', video: 'video', audio: 'music', pdf: 'file', photo: 'image', shot: 'monitor', details: 'info', related: 'list' };

const FILE_VIDEO = /\.(mp4|webm|ogv|ogg|mov|m4v)(\?|#|$)/i;
const FILE_IMAGE = /\.(jpe?g|png|gif|webp|avif|bmp|svg|ico|heic|heif|tiff?)(\?|#|$)/i;

/** v2.6.9 (owner): what a web address IS when its path ends in a file extension: 'photo', 'video', 'audio', 'pdf', or null (an ordinary page). Only the PATH counts (not the host), so it is "sure". Pure. */
export function fileKind(raw) {
  let u; try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const p = u.pathname;
  if (FILE_IMAGE.test(p)) return 'photo';
  if (FILE_VIDEO.test(p)) return 'video';
  if (/\.(mp3|m4a|aac|wav|oga|opus|flac)$/i.test(p)) return 'audio';
  if (/\.pdf$/i.test(p)) return 'pdf';
  return null;
}
/** The address shown in the Photo tab: the link itself when it IS a picture file, else the page picture the details found. */
export const photoSource = (link, meta) => (fileKind(link && link.url) === 'photo' ? link.url : meta && /^https?:\/\//i.test(meta.image || '') ? meta.image : null);
/** The tab name: a direct picture file calls its tab "Photo" (not "Thumbnail"). */
export const tabLabel = (t, link) => (t === 'photo' && fileKind(link && link.url) === 'photo' ? 'Photo' : TAB_LABELS[t]);

/** true = the Worker said the page can be framed, false = it refuses (stored as `nf`), null = nobody knows yet. */
export const frameState = (meta) => (meta && meta.frameable ? true : meta && meta.nf ? false : null);

/** A video address the page can show: YouTube and Vimeo become their own player pages, a plain video file a <video>, anything else an iframe. */
export function videoSource(link, meta) {
  for (const raw of [meta && meta.video, link && link.url]) {
    const src = raw ? embedFor(raw) : null;
    if (src) return src;
  }
  return null;
}
export function embedFor(raw) {
  let u; try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  const id = (re, s) => { const m = re.exec(s); return m ? m[1] : null; };
  if (host === 'youtu.be') { const v = id(/^\/([\w-]{6,15})/, u.pathname); if (v) return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${v}` }; }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v') || id(/^\/(?:embed|shorts|live|v)\/([\w-]{6,15})/, u.pathname);
    if (v && /^[\w-]{6,15}$/.test(v)) return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${v}` };
    return null;   // a channel or playlist page is not one video
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') { const v = id(/\/(\d{5,12})(?:\/|$)/, u.pathname); if (v) return { kind: 'iframe', src: `https://player.vimeo.com/video/${v}` }; }
  if (FILE_VIDEO.test(u.pathname + u.search)) return { kind: 'file', src: u.toString() };
  return null;
}

/** Screenshot services. v2.3.1: thum.io first (no key; its free allowance is 1000 hits a month for the whole site, see CONTEXT), WordPress mShots as the second. */
/** v2.6.10 (owner): ONE screenshot layout for every device: the PC ratio (16:10, 1280 x 800, the page laid out for a 1366 px browser), because that shows a page well everywhere. The v2.6.9 logic that picked
 *  a size from the user's screen (phone / tablet / desktop / large) is removed. `width` x `height` is the picture asked from the service, `viewport` the browser width the page is laid out for. */
export const SHOT_SPEC = Object.freeze({ id: 'desktop', ratio: '16:10', width: 1280, height: 800, viewport: 1366 });
// ! removed (v2.6.10): export function shotSpec(vw, vh) { phone 9:16 / tablet 3:4 or 4:3 / desktop 16:10 / large 16:9 }
/** v2.6.11: WordPress mShots answers the FIRST request for a page with a small "Generating Preview" picture (400 x 300) and the real screenshot only a few seconds later. A picture that small, when a much
 *  bigger one was asked for, is that placeholder: wait and ask again. [verify in a browser: the placeholder size comes from public descriptions of mShots, it was not tested here] */
export const isShotPlaceholder = (w, h, wantedW = SHOT_SPEC.width) => wantedW > 400 && w > 0 && w <= 400 && h <= 300;
/** v2.6.11: how long to wait between asks while mShots makes the picture (ms). v2.6.12 (owner: "the free service needs time, but the app said not found before it arrived"): six more tries after the first, about 28 s in all.
 *  ! old (v2.6.11): [2500, 4000, 6000, 8000] = 20 s. A failed ask (network blip) is retried SHOT_ERROR_RETRIES times before the page says it failed. */
export const SHOT_WAITS = Object.freeze([2000, 3000, 4000, 5000, 6000, 8000]);
export const SHOT_ERROR_RETRIES = 2;
/** The address worth saving: the mShots address without the cache-busting `v` value of a manual "New free one" (the saved address must be the stable one). */
export const canonicalShot = (src) => String(src || '').replace(/([?&])v=\d+&?/, '$1').replace(/[?&]$/, '');
/** mShots: `w` and `h` are the picture. A plain number keeps the old call shape (width only). */
export const mshotUrl = (url, spec = 1200) => (typeof spec === 'number' ? `https://s.wordpress.com/mshots/v1/${encodeURIComponent(url)}?w=${spec}` : `https://s.wordpress.com/mshots/v1/${encodeURIComponent(url)}?w=${spec.width}&h=${spec.height}`);
/** thum.io: width, crop (the height) and viewportWidth. [verify in a browser: thum.io may ignore an option it does not offer without a key; the picture is then simply its default size] */
export const thumUrl = (url, spec = 1200) => (typeof spec === 'number' ? `https://image.thum.io/get/width/${spec}/${url}` : `https://image.thum.io/get/width/${spec.width}/crop/${spec.height}/viewportWidth/${spec.viewport}/${url}`);
export const shotUrl = mshotUrl;   // kept: older callers (and tests) ask for the plain mShots address

const FILE_AUDIO = /\.(mp3|m4a|aac|wav|oga|ogg|opus|flac)(\?|#|$)/i, FILE_PDF = /\.pdf(\?|#|$)/i;
/** v2.3.1: an audio address (Microlink found one, or the link itself is an audio file) and a PDF address (the link is a PDF). */
export function audioSource(link, meta) { for (const raw of [meta && meta.audio, link && link.url]) { if (raw && /^https?:\/\//i.test(raw) && FILE_AUDIO.test(raw)) return raw; } return (meta && meta.audio && /^https?:\/\//i.test(meta.audio)) ? meta.audio : null; }
export const pdfSource = (link) => (link && link.url && /^https?:\/\//i.test(link.url) && FILE_PDF.test(link.url) ? link.url : null);

export function availableTabs(link, meta) {
  const m = meta || {}, out = [];
  const web = safeHref(link && link.url) !== '#';
  // v2.6.9 (owner): an address that ends in a picture or video file extension IS that file: only its own tab (plus Details; Suggested is added by the page)
  const kind = web ? fileKind(link && link.url) : null;
  if (kind === 'photo') return ['photo', 'details'];
  if (kind === 'video') return ['video', 'details'];
  if (web && frameState(m) !== false && !pdfSource(link)) out.push('page');
  if (photoSource(link, m)) out.push('photo');
  if (web) out.push('shot');
  if (videoSource(link, m)) out.push('video');
  if (audioSource(link, m)) out.push('audio');
  if (pdfSource(link)) out.push('pdf');
  out.push('details');
  return out;
}

/** The tab that opens first: the one used last, else the one used most among the available ones, else the first in the fixed order. */
export function pickTab(avail, last, counts = {}) {
  if (!avail.length) return 'details';
  if (last && avail.includes(last)) return last;
  let best = null, top = 0;
  for (const t of avail) if ((counts[t] || 0) > top) { best = t; top = counts[t]; }
  return best || avail[0];
}

/** The engine log is stored as one short string (the linkMeta `log` field is 3000 characters): one engine per line, fields split by a tab. */
export function packLog(log) {
  if (!Array.isArray(log)) return '';
  const lines = log.map((x) => [String(x.engine || '?').replace(/[\t\n]/g, ' '), x.ok ? 1 : 0, Math.round(x.ms || 0), String(x.error || '').replace(/[\t\n]/g, ' ').slice(0, 80)].join('\t'));
  let out = ''; for (const l of lines) { if ((out + l).length + 1 > 2990) break; out += (out ? '\n' : '') + l; }
  return out;
}
export function parseLog(text) {
  if (!text || typeof text !== 'string') return [];
  return text.split('\n').map((l) => l.split('\t')).filter((p) => p[0]).map((p) => ({ engine: p[0], ok: p[1] === '1', ms: Number(p[2]) || 0, error: p[3] || '' }));
}

/** Does opening the preview need a metadata fetch? Only when the link has never been looked up (no `checkedAt`). Asked ONCE: a fetch always writes checkedAt. */
export const needsFetch = (link, meta) => !!link && !(meta && meta.checkedAt);   // v2.3.2: preview-meta also asks Microlink once for links it never answered (wantsMicrolink)

/** Everything known about the link EXCEPT image and video (FEATURES section 5), as rows for the Details tab. Empty values are left out. */
export function detailsRows(link, meta, { folder = '', now = Date.now() } = {}) {
  const m = meta || {}, l = link || {};
  const rows = [
    ['Title', l.title || ''], ['Address', l.url || '', { mono: true, link: safeHref(l.url) }], ['Domain', l.host || hostOf(l.url || '')],
    ['Folder', folder], ['Description', m.long || l.desc || ''], ['Keywords', l.kw || ''], ['Tags', (l.tags || '').split(',').filter(Boolean).join(', ')],
    ['Site name', m.site || ''], ['Audio', m.audio || '', { mono: true, link: m.audio ? safeHref(m.audio) : '' }], ['Logo', m.icon || '', { mono: true, link: m.icon ? safeHref(m.icon) : '' }], ['Author', m.author || ''], ['Language', m.lang || ''], ['Published', m.pub || ''], ['Type', m.type || ''],
    ['Canonical address', m.canon || '', { mono: true, link: m.canon ? safeHref(m.canon) : '' }], ['Theme color', m.theme || ''],
    ['Can be shown here', m.frameable ? 'Yes' : m.nf ? 'No, the site refuses' : ''],
    ['Added', l.ts ? dateTime(l.ts) : ''], ['Points', l.pt != null ? String(l.pt) : ''], ['Details fetched', m.checkedAt ? dateTime(m.checkedAt) : (now ? 'Not yet' : '')]
  ];
  return rows.filter(([, v]) => v !== '' && v != null).map(([label, value, o]) => ({ label, value: String(value), ...(o || {}) }));
}

/**
 * v2.3.2 (owner): the links shown beside a preview on wide screens ("Related links", 20), from ALL links, with variety. Ranking, strongest first:
 * shared tags, then words of the title, then words of the description, then the same site (weakest on purpose), a small bonus for the same folder.
 * To keep variety, a first round takes the best links but at most 2 per site; when fewer than the limit are found, the rest is filled with the best of
 * the remaining links (new sites first, pinned and newer first). The link itself and deleted links are never listed.
 */
const STOP = new Set('the and for with from that this you your are was were has have not but all can will how what why who when into about more than then them they their its it\'s of to in on at by an as is be or a i we'.split(' '));
const words = (t) => new Set(String(t || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w)));
const tagSet = (t) => new Set(String(t || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean));
const overlap = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n; };
/** v2.6.12 (owner): links opened during ONE visit of the preview (a chain of suggestions) should not come straight back in Suggested. By how recently it was opened (0 = the last one), the chance that a link is
 *  left out of the list: 90%, 70%, 50%, 30%, then 10% for a few more; any older link is not considered at all and shows normally. A left-out link is not gone: it goes to the END of the list and fills it up
 *  when the list needs more links ("show it only when needed"). */
export const SUPPRESS = Object.freeze([0.9, 0.7, 0.5, 0.3, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]);
export const suppressChance = (rank) => (rank >= 0 && rank < SUPPRESS.length ? SUPPRESS[rank] : 0);
/** `trail` = the opened ids, oldest first; `roll(id)` = a steady number in [0, 1) for that id (so the list does not change on every paint). Pure. */
export function reorderForTrail(list, trail, roll) {
  const rank = new Map(); [...trail].reverse().forEach((id, i) => { if (!rank.has(id)) rank.set(id, i); });
  const keep = [], later = [];
  for (const x of list) { const r = rank.get(x.id); if (r != null && roll(x.id) < suppressChance(r)) later.push(x); else keep.push(x); }
  later.sort((a, b) => rank.get(b.id) - rank.get(a.id));   // the most recently opened one is the very last
  return [...keep, ...later];
}

export function relatedLinks(all, link, limit = 20) {
  if (!link) return [];
  const tg = tagSet(link.tags), tw = words(link.title), dw = words(link.desc);
  const rows = [];
  for (const x of all) {
    if (!x || x.id === link.id || x.del) continue;
    const score = Math.min(3, overlap(tg, tagSet(x.tags))) * 40 + Math.min(5, overlap(tw, words(x.title))) * 10 + Math.min(8, overlap(dw, words(x.desc))) * 3
      + (x.host && x.host === link.host ? 6 : 0) + (x.fid === link.fid ? 4 : 0);
    rows.push({ link: x, score });
  }
  const byRank = (a, b) => b.score - a.score || ((b.link.pn ? 1 : 0) - (a.link.pn ? 1 : 0)) || (b.link.ts || 0) - (a.link.ts || 0);
  rows.sort(byRank);
  const out = [], seen = new Set(), perHost = new Map();
  for (const r of rows) {                                   // round 1: related links, at most 2 per site
    if (out.length >= limit) break; if (r.score <= 0) break;
    const h = r.link.host || ''; if ((perHost.get(h) || 0) >= 2) continue;
    out.push(r.link); seen.add(r.link.id); perHost.set(h, (perHost.get(h) || 0) + 1);
  }
  for (const r of rows) {                                   // round 2: strongest remaining related links of any site
    if (out.length >= limit) break; if (r.score <= 0 || seen.has(r.link.id)) continue; out.push(r.link); seen.add(r.link.id); perHost.set(r.link.host || '', (perHost.get(r.link.host || '') || 0) + 1);
  }
  for (const r of rows) {                                   // round 3: fill up with other links, sites not shown yet first
    if (out.length >= limit) break; if (seen.has(r.link.id) || perHost.has(r.link.host || '')) continue; out.push(r.link); seen.add(r.link.id); perHost.set(r.link.host || '', 1);
  }
  for (const r of rows) { if (out.length >= limit) break; if (!seen.has(r.link.id)) { out.push(r.link); seen.add(r.link.id); } }
  return out;
}
