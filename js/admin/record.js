/**
 * Linkivo — js/admin/record.js  (v2.7.5)
 * Purpose: one shared page record as the details column shows it (Shared pages, Reports, Reviewed): the media stage, every stored detail, and "Fetch again" with the
 *          same services the app uses (Linkivo server, Microlink, thum.io).
 * Rule for marked pages: adult pages and listed gore sites never have their picture, screenshot or video loaded here; all their details are still shown as text.
 *          Any other marked page shows its media blurred until "Show" is pressed.
 * API: judgeRecord(lists, { data, url, reasons }) -> { flags, reasons, listed, url, host, adult, graphic, sensitive }   (pure, tested)
 *      mediaStage(key, data, judged) -> stage spec for panel.js          recordSections(key, row, judged) -> sections for panel.js
 *      fetchAgain({ row, key, url, graphic }) -> Promise<boolean>        (true = the record was saved)
 */
import { h } from '../core/dom.js';
import { hostOf } from '../core/url-tools.js';
import { metaKey } from '../core/meta-key.js';
import { embedFor, thumUrl, mshotUrl } from '../features/preview/preview-model.js';
import { microlinkMeta, failureNote } from '../core/microlink.js';
import { call, metaFetch, say } from './api.js';
import { askFields, askPreview, flash, run } from './kit.js';
import { picture } from './panel.js';

const web = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
const day = (v) => (v ? new Date(v).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' }) : '');

export function judgeRecord(lists, { data = null, url = '', reasons = {} } = {}) {
  const d = data || {}, link = web(d.c) || web(url), host = d.h || (link ? hostOf(link) : '');
  let path = ''; try { path = decodeURIComponent(new URL(link).pathname).replace(/[-_./+]+/g, ' '); } catch { /* no address */ }
  const w = lists.why({ host, text: [d.t, d.d, d.k, path].filter(Boolean).join(' '), fl: d.fl, reviewed: !!d.ok });
  const said = d.ok ? [] : Object.keys(reasons || {}).map((x) => x.toLowerCase());
  const adult = w.flags.includes('a') || said.includes('adult');
  const graphic = adult || (w.listed && w.flags.includes('v'));
  return { ...w, url: link, host, adult, graphic, sensitive: !graphic && (!!w.flags || said.includes('violence')) };
}

function videoNode(src) {
  if (src.kind === 'iframe') return h('iframe', { class: 'adm-pic is-on', src: src.src, title: 'Video', allow: 'fullscreen; encrypted-media; picture-in-picture', loading: 'lazy', referrerpolicy: 'strict-origin-when-cross-origin' });
  const v = h('video', { class: 'adm-pic is-on', controls: true, playsinline: true, preload: 'metadata' }); v.src = src.src; return v;
}

export function mediaStage(key, data, j) {
  const d = data || {}, url = j.url;
  if (j.graphic) return { covered: j.reasons.length ? j.reasons : ['Reported as adult content'], note: 'Its pictures and video are not loaded here. Every detail is below.' };
  const video = (d.v && embedFor(d.v)) || (url && embedFor(url)) || null;
  const tabs = [
    web(d.i) && { id: 'image', label: 'Thumbnail', make: () => picture(d.i, 'Picture of the page') },
    (web(d.sh) || url) && { id: 'shot', label: 'Screenshot', make: () => picture(web(d.sh) || mshotUrl(url, 960), 'Screenshot of the page') },
    url && { id: 'thum', label: 'thum.io', make: () => picture(thumUrl(url, 960), 'Screenshot from thum.io') },
    video && { id: 'video', label: 'Video', make: () => videoNode(video) },
    web(d.a) && { id: 'audio', label: 'Sound', make: () => { const a = h('audio', { class: 'adm-audio', controls: true, preload: 'none' }); a.src = d.a; return a; } }
  ].filter(Boolean);
  return tabs.length ? { tabs, href: url, key: [key, d.i, d.sh, d.v, d.a, url].join('|'), veil: j.sensitive ? { key: key || url, reasons: j.reasons } : null } : null;
}

export function recordSections(key, row, j) {
  const d = (row && row.data) || {}, link = !j.graphic;
  // for adult and gore pages the direct addresses of the media files are left out too: they lead only to the media itself (the page address is above)
  const media = [['Picture', d.i], ['Screenshot', d.sh], ['Video', d.v], ['Sound', d.a], ['Icon', d.f], ['Canonical', d.c]].filter((x) => x[1] && (link || !['Picture', 'Screenshot', 'Video', 'Sound'].includes(x[0]))).map(([l, v]) => [l, v, { link, copy: true, wide: true }]);
  const stored = link ? d : Object.fromEntries(Object.entries(d).map(([k, v]) => [k, ['i', 'sh', 'v', 'a'].includes(k) && v ? '(media address, not shown here)' : v]));
  const raw = Object.keys(d).length ? JSON.stringify(stored, null, 2) : '';
  const about = [['Title', d.t, { wide: true }], ['Description', d.d, { wide: true }]].filter((x) => x[1]);
  return [
    j.graphic && about.length ? { fold: { label: 'Show the page title and description', rows: about } } : { title: 'Description', quote: d.d || '' },
    { title: 'Page', rows: [['Site', d.h || j.host], ['Site name', d.s], ['Type', d.ty], ['Author', d.au], ['Published', d.p], ['Language', d.l], ['Fetched by', d.e], ['Quality', d.q], ['Retries', d.n], ['Can be framed', d.fr === 1 ? 'Yes' : d.fr === 0 ? 'No' : ''], ['Address', j.url, { link, copy: true, wide: true }]] },
    { title: 'Keywords', tags: String(d.k || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 20) },
    { title: 'Media addresses', rows: media },
    raw ? { fold: { label: 'All stored fields', code: raw } } : null,
    { title: 'Record', rows: [['Page key', key, { copy: true, wide: true }], ['Saved', day(row && row.updated_at), { wide: true }]] }
  ].filter(Boolean);
}

/** The answer of a service -> the short field names of a record (only the fields it really found). */
export const toFields = (r) => Object.fromEntries(Object.entries({ t: r.title, d: r.desc, i: r.image, v: r.video, a: r.audio, s: r.site, au: r.author, p: r.published, l: r.lang }).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => [k, v.slice(0, k === 'd' ? 600 : 1000)]));

export async function fetchAgain({ row = null, key = '', url = '', graphic = false } = {}, button) {
  if (!web(url)) { flash('There is no address to fetch.', true); return false; }
  const pick = await askFields({ title: 'Fetch this page again', text: url.length > 90 ? `${url.slice(0, 90)}…` : url, action: 'Fetch',
    fields: [{ name: 'by', label: 'With', options: [['worker', 'Linkivo server'], ['microlink', 'Microlink'], ...(graphic ? [] : [['thum', 'thum.io screenshot']])] }] });
  if (!pick) return false;
  let fields = null;
  await run(button, async () => {
    if (pick.by === 'thum') { fields = { sh: thumUrl(url, 960) }; return; }
    const r = pick.by === 'microlink' ? await microlinkMeta(url) : ((await metaFetch(url)).results || [])[0];
    if (!r || r.ok === false) { flash(pick.by === 'microlink' ? failureNote() : `The server could not read the page${r && r.error ? ` (${say(r.error)})` : ''}.`, true); return; }
    fields = toFields(r);
  });
  if (!fields || !Object.keys(fields).length) return false;
  const shown = [['Title', fields.t], ['Description', fields.d], ['Site name', fields.s], ['Author', fields.au]].filter((x) => x[1]);
  const image = graphic ? '' : fields.sh || fields.i || '';
  const ok = await askPreview({ title: 'Save what was found?', rows: graphic ? [['Found', `${Object.keys(fields).length} fields. Titles of covered pages are read in the details column.`]] : shown, image, action: 'Save into the record' });
  if (!ok) return false;
  const id = key || await metaKey(url);
  const full = (await call('/admin/master', { op: 'get', key: id })).row;
  const data = { ...(full ? full.data : { h: hostOf(url), c: url }), ...fields };
  if (row && row.data) delete data.w;   // the record has page text now
  await call('/admin/master', { op: 'put', key: id, data });
  flash('Saved'); return true;
}
