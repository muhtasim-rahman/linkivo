/**
 * Linkivo — js/admin/record.js  (v2.7.6.1; v2.7.7)
 * Purpose: one shared page record as the details column shows it (Shared pages, Reports, Reviewed): the media stage, every stored detail, and "Fetch again" with the
 *          same services the app uses (Linkivo server, Microlink, thum.io).
 * Rule for marked pages (v2.7.6.1): every sensitive/adult/violent/reported page stays blurred by default with a "Show" button (and "Hide" after opening) so admins and
 *          moderators can cross-check and decide on reports and shared metadata while keeping media protected until pressed. All stored text and media details are shown.
 * v2.7.7 (owner): a link marked "Not sensitive" (the record's ok, its address in the cleared list, or its whole domain allowed) is never covered, in the panel as in the app.
 *          The shared list keeps no link address for pages it could not read: Fetch again then asks for it and checks it against the record's one-way key.
 * API: judgeRecord(lists, { data, url, reasons, key }) -> { flags, sensitive, by, reasons, listed, cleared, url, host, adult, graphic }   (pure, tested)
 *      addressFor(key, judged) -> Promise<string>   ('' = cancelled or not this record's address)
 *      mediaStage(key, data, judged) -> stage spec for panel.js          recordSections(key, row, judged) -> sections for panel.js
 *      fetchAgain({ row, key, url, graphic }) -> Promise<boolean>        (true = the record was saved)      toFields(result) -> record fields (pure, tested)
 */
import { h } from '../core/dom.js';
import { hostOf } from '../core/url-tools.js';
import { metaKey } from '../core/meta-key.js';
import { sensKey } from '../core/sensitive-lists.js';
import { embedFor, thumUrl, mshotUrl } from '../features/preview/preview-model.js';
import { microlinkMeta, failureNote } from '../core/microlink.js';
import { call, metaFetch, say } from './api.js';
import { askFields, askPreview, flash, run, working } from './kit.js';
import { picture } from './panel.js';

const web = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
const day = (v) => (v ? new Date(v).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' }) : '');

/** One answer for a page, the same as the app gives: sensitive or safe, and why. `lists.addr` (record key -> address of a link rule) lets a page without a stored address be judged by its rule. */
export function judgeRecord(lists, { data = null, url = '', reasons = {}, key = '' } = {}) {
  const d = data || {}, link = web(url) || web(d.c) || lists.addr?.get(key) || '', host = d.h || (link ? hostOf(link) : '');
  let path = ''; try { path = decodeURIComponent(new URL(link).pathname).replace(/[-_./+]+/g, ' '); } catch { /* no address */ }
  const w = lists.why({ url: link, host, text: [d.t, d.d, d.k, path].filter(Boolean).join(' '), fl: d.fl, reviewed: !!d.ok });
  const ruledSensitive = w.by === 'link' && w.sensitive;
  const cleared = !ruledSensitive && !!(d.ok || (w.by && !w.sensitive) || (link && lists.safe && lists.safe.has(sensKey(link))));
  if (cleared) return { ...w, flags: '', sensitive: false, reasons: w.by && !w.sensitive ? w.reasons : ['Marked safe by an admin'], cleared, url: link, host, adult: false, graphic: false };
  const said = Object.keys(reasons || {}).map((x) => x.toLowerCase());
  const adult = w.flags.includes('a') || said.includes('adult');   // the picture stays veiled while people say it is adult
  const graphic = adult || said.includes('violence') || (w.listed && w.flags.includes('v'));   // veiled while people report it, even before a rule exists
  return { ...w, cleared, url: link, host, adult, graphic, sensitive: !!w.flags };
}

const given = new Map();   // record key -> the address an admin gave in this visit (never stored)
/** The page's address: the one in the record, the site's front page when the key says so, else the admin pastes it (checked against the one-way key). */
export async function addressFor(key, j) {
  if (j.url) return j.url;
  if (given.has(key)) return given.get(key);
  const host = j.host || '';
  for (const guess of host ? [`https://${host}/`, `https://www.${host}/`] : []) if (await metaKey(guess) === key) { given.set(key, guess); return guess; }
  const v = await askFields({ title: 'Which link is this?', text: 'The shared list keeps no address for this page. Paste the exact link: it is checked against the record.', action: 'Use this link',
    fields: [{ name: 'url', label: 'Link', type: 'url', placeholder: `https://${host || 'example.com'}/…` }] });
  if (!v || !v.url) return '';
  const url = web(v.url) || web(`https://${v.url}`);
  if (!url || await metaKey(url) !== key) { flash('That link belongs to a different record. Paste the exact address.', true); return ''; }
  given.set(key, url); return url;
}

function videoNode(src) {
  if (src.kind === 'iframe') return h('iframe', { class: 'adm-pic is-on', src: src.src, title: 'Video', allow: 'fullscreen; encrypted-media; picture-in-picture', loading: 'lazy', referrerpolicy: 'strict-origin-when-cross-origin' });
  const v = h('video', { class: 'adm-pic is-on', controls: true, playsinline: true, preload: 'metadata' }); v.src = src.src; return v;
}

export function mediaStage(key, data, j) {
  const d = data || {}, url = j.url;
  const video = (d.v && embedFor(d.v)) || (url && embedFor(url)) || null;
  const tabs = [
    web(d.i) && { id: 'image', label: 'Thumbnail', make: () => picture(d.i, 'Picture of the page') },
    (web(d.sh) || url) && { id: 'shot', label: 'Screenshot', make: () => picture(web(d.sh) || mshotUrl(url, 960), 'Screenshot of the page') },
    url && { id: 'thum', label: 'thum.io', make: () => picture(thumUrl(url, 960), 'Screenshot from thum.io') },
    video && { id: 'video', label: 'Video', make: () => videoNode(video) },
    web(d.a) && { id: 'audio', label: 'Sound', make: () => { const a = h('audio', { class: 'adm-audio', controls: true, preload: 'none' }); a.src = d.a; return a; } }
  ].filter(Boolean);
  const veil = j.sensitive || j.graphic ? { key: key || url, reasons: j.reasons.length ? j.reasons : ['People reported this page'] } : null;
  return tabs.length ? { tabs, href: url, key: [key, d.i, d.sh, d.v, d.a, url].join('|'), veil } : null;
}

export function recordSections(key, row, j) {
  const d = (row && row.data) || {};
  const media = [['Picture', d.i], ['Screenshot', d.sh], ['Video', d.v], ['Sound', d.a], ['Icon', d.f]].filter((x) => x[1]).map(([l, v]) => [l, v, { link: true, copy: true, wide: true }]);
  const raw = Object.keys(d).length ? JSON.stringify(d, null, 2) : '';
  return [
    { title: 'Description', quote: d.d || '' },
    { title: 'Page', rows: [['Site', d.h || j.host], ['Site name', d.s], ['Type', d.ty], ['Author', d.au], ['Published', d.p], ['Language', d.l], ['Fetched by', d.e], ['Quality', d.q], ['Retries', d.n], ['Can be framed', d.fr === 1 ? 'Yes' : d.fr === 0 ? 'No' : ''], ['Address', j.url, { link: true, copy: true, wide: true }]] },
    { title: 'Keywords', tags: String(d.k || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 20) },
    { title: 'Media addresses', rows: media },
    raw ? { fold: { label: 'All stored fields', code: raw } } : null,
    { title: 'Record', rows: [['Page key', key, { copy: true, wide: true }], ['Saved', day(row && row.updated_at), { wide: true }]] }
  ].filter(Boolean);
}

/** The answer of a service -> the short field names of a record (only the fields it really found), with the same limits the Worker uses when it saves a record. */
export function toFields(r) {
  const text = { t: [r.title, 300], d: [r.desc, 500], k: [r.kw, 200], s: [r.site, 100], au: [r.author, 100], l: [r.lang, 16], p: [r.published, 40], ty: [r.type, 20] };
  const links = { i: r.image, v: r.video, a: r.audio, f: /google\.com\/s2\/favicons/.test(r.favicon || '') ? '' : r.favicon };
  const out = {};
  for (const [k, [v, n]] of Object.entries(text)) if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, n);
  for (const [k, v] of Object.entries(links)) if (typeof v === 'string' && /^https:\/\//i.test(v) && v.length <= 2048) out[k] = v;
  return out;
}
/** A record holds 4,000 characters: the least needed fields go first when the merged one is too long. */
function fit(data) {
  const out = { ...data };
  for (const k of ['f', 'c', 'a', 'v', 'k']) { if (JSON.stringify(out).length <= 4000) break; delete out[k]; }
  return out;
}
const MORE = [['s', 'Site name'], ['au', 'Author'], ['p', 'Published'], ['l', 'Language'], ['ty', 'Type'], ['k', 'Keywords'], ['i', 'Picture'], ['sh', 'Screenshot'], ['v', 'Video'], ['a', 'Sound'], ['f', 'Icon'], ['c', 'Canonical']];

/** The "Fetch again" footer button (v2.7.9, owner: the choice sits beside the button, not in a dialog in the middle): the main press asks our server, the arrow lists the other ways. */
export function fetchAction(opts, after) {
  const go = (by) => (b) => fetchAgain({ ...opts, by }, b).then((ok) => (ok ? after() : null));
  return { label: 'Fetch again', icon: 'refresh', run: go('worker'), menu: [['worker', 'Linkivo server', 'refresh'], ['microlink', 'Microlink', 'link'], ['thum', 'thum.io screenshot', 'eye']].map(([by, label, icon]) => ({ label, icon, run: go(by) })) };
}
export async function fetchAgain({ row = null, key = '', url = '', graphic = false, host = '', by = 'worker' } = {}, button) {
  const link = web(url) || (key ? await addressFor(key, { url: '', host }) : '');
  if (!link) return false;
  let fields = null;
  await run(button, () => working(button, async () => {
    if (by === 'thum') { fields = { sh: thumUrl(link, 960) }; return; }
    const r = by === 'microlink' ? await microlinkMeta(link) : ((await metaFetch(link)).results || [])[0];
    if (!r || r.ok === false) { flash(by === 'microlink' ? failureNote() : `The server could not read the page${r && r.error ? ` (${say(r.error)})` : ''}.`, true); return; }
    fields = toFields(r);
  }));
  if (!fields || !Object.keys(fields).length) return false;
  const save = async () => {
    const id = key || await metaKey(link);
    const full = (await call('/admin/master', { op: 'get', key: id })).row;
    const data = { ...(full ? full.data : { h: hostOf(link), }), ...fields };
    if (row && row.data) delete data.w;   // the record has page text now
    await call('/admin/master', { op: 'put', key: id, data: fit(data) });
  };
  const ok = await askPreview({ title: 'Save what was found?', rows: [['Title', fields.t], ['Description', fields.d]].filter((x) => x[1]),
    more: MORE.filter(([k]) => fields[k]).map(([k, label]) => [label, fields[k]]), image: fields.sh || fields.i || '', blur: graphic, action: 'Save into the record', seconds: 10, save });
  if (ok) flash('Saved');
  return ok;
}
