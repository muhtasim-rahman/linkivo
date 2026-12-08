/**
 * Linkivo — js/features/preview/preview-tabs.js  (v2.3.0)
 * Purpose: the content of each Preview tab. buildPanel(tab, ctx) -> { el, dispose?, update?(next) }.
 *          page = the site in an iframe (sandboxed, no referrer), video = YouTube/Vimeo player or a <video> file, photo = the page image,
 *          shot = a screenshot from the screenshot service, details = every collected field plus the engine log (which service answered, which failed).
 *          Images and frames load only when their tab is open, so a closed tab never costs data.
 *          v2.3.1: Audio and PDF tabs; the screenshot comes from thum.io first (10 a day for normal users, no limit for admins), then WordPress mShots;
 *          the "Open in new tab" button above the frame moved into the tab row (preview-page.js); Details also shows what Microlink gave and its daily allowance.
 * ctx = { link, meta, engine, refetch(), fullscreen() }
 */
import { toast } from '../../ui/toast.js';
import { h } from '../../core/dom.js';
import { prefs } from '../../core/local-prefs.js';
import { icon } from '../../ui/icons.js';
import { safeHref } from '../library/folder-style.js';
import { bulk } from '../library/link-actions.js';
import { frameState, videoSource, audioSource, pdfSource, mshotUrl, thumUrl, detailsRows, parseLog, shotSpec, photoSource } from './preview-model.js';
import { canUseThum, countThum, shotQuota, isAdminView } from '../../core/admin.js';
import { thumAllowed } from './preview-ctx.js';
import { quota as mlQuota, mlEnabled } from '../../core/microlink.js';
import { contributeMeta } from '../../core/worker-client.js';   // v2.6.1
import { flagsOf } from '../../core/sensitive-lists.js';   // v2.6.2: replaces the v2.6.1 per-picture blur
import { sensitiveSection } from './sens-section.js';   // v2.6.3

const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';
const note = (text, ...kids) => h('div', { class: 'pv-note' }, h('span', { text }), ...kids);
// ! Unused since v2.3.1 (the button moved into the tab row); kept, safe to remove later.
const openBtn = (url) => h('a', { class: 'btn btn-sm', href: safeHref(url), target: '_blank', rel: 'noopener noreferrer' }, icon('external', { size: 16 }), 'Open in new tab');
const loading = () => h('div', { class: 'pv-loading', role: 'status' }, h('span', { class: 'dots', 'aria-hidden': 'true' }), h('span', { text: 'Loading' }));

function frame(src, title, { allow = '' } = {}) {
  const wrap = h('div', { class: 'pv-frame' }, loading());
  const f = h('iframe', { src, title, sandbox: SANDBOX, referrerpolicy: 'no-referrer', allow: allow || null, allowfullscreen: true });
  f.addEventListener('load', () => wrap.querySelector('.pv-loading')?.remove(), { once: true });
  wrap.appendChild(f);
  return { wrap, frame: f };
}

function pageTab({ link, meta }) {
  const state = frameState(meta);
  const { wrap, frame: f } = frame(safeHref(link.url), `Page: ${link.title || link.host}`);
  const el = h('div', { class: 'pv-tabbody' },
    wrap);   // v2.6.4 (owner): the "Some sites do not allow being shown..." badge is gone (it took room); ! `state` and note() are kept for now, unused here
  return { el, dispose: () => { f.src = 'about:blank'; } };
}

function videoTab({ link, meta }) {
  const v = videoSource(link, meta);
  if (v.kind === 'file') {
    const video = h('video', { class: 'pv-video', controls: true, playsinline: true, preload: 'metadata', src: v.src, 'aria-label': link.title || 'Video' });
    return { el: h('div', { class: 'pv-tabbody' }, video), dispose: () => { video.pause(); video.removeAttribute('src'); video.load(); } };
  }
  const { wrap, frame: f } = frame(v.src, `Video: ${link.title || link.host}`, { allow: 'fullscreen; picture-in-picture; encrypted-media' });
  return { el: h('div', { class: 'pv-tabbody' }, wrap), dispose: () => { f.src = 'about:blank'; } };
}

function imageTab(src, alt, extra = null, fl = '') {
  const status = h('div', { class: 'pv-imgwrap' }, loading());
  const img = h('img', { class: 'pv-img', src, alt, referrerpolicy: 'no-referrer', decoding: 'async' });
  void fl;   // v2.6.2 (owner): the picture is never blurred or zoomed here; preview-page puts ONE cover with "See anyway" over the whole tab body
  img.addEventListener('load', () => status.querySelector('.pv-loading')?.remove(), { once: true });
  img.addEventListener('error', () => status.replaceChildren(note('This image could not be loaded.', extra || h('span'))), { once: true });
  status.appendChild(img);
  return status;
}
const photoTab = ({ link, meta }) => ({ el: h('div', { class: 'pv-tabbody' }, imageTab(photoSource(link, meta), link.title || 'Page image', null, link.fl)) });   // v2.6.9: a picture file shows itself
function shotTab({ link, meta, engine }) {
  const body = h('div', { class: 'pv-tabbody pv-shotbody' });   // v2.6.9: fills the tab like the others
  // v2.6.8 (owner): the tab starts with the FREE screenshot that has no limit (WordPress mShots) at once. Under it are two buttons that take another one: a free one, and thum.io (primary colour,
  // with its daily allowance). thum.io never starts by itself and has no switch in Settings. A screenshot made with thum.io is saved with the link details (linkMeta.shot) and shows next time.
  const keep = (src) => { try { if (engine && engine.patchLinkMeta && link.id) engine.patchLinkMeta(link.id, { shot: src }).catch(() => {}); contributeMeta([{ url: link.url, shot: src }], { vault: !!link.lk }); } catch { /* optional */ } };
  const spec = shotSpec(typeof window !== 'undefined' ? window.innerWidth : 1280, typeof window !== 'undefined' ? window.innerHeight : 800);   // v2.6.9 (owner): the picture follows this screen (phone / tablet / desktop / large)
  const hint = h('p', { class: 'pv-hint' }), box = h('div', { class: 'pv-shotbox' });
  const thumBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary pv-thumshot' });
  const paintBtn = () => {
    const q = shotQuota(), ok = canUseThum();
    thumBtn.disabled = !ok;
    // v2.6.9 (owner): the allowance is IN the button (admins: no limit). One short label so the row stays small.
    thumBtn.replaceChildren(icon('monitor', { size: 16 }), h('span', { text: q.limit === null ? 'thum.io screenshot (no limit)' : ok ? `thum.io screenshot (${q.left}/${q.limit} left)` : 'thum.io limit reached today' }));
  };
  const place = (src, text, fallback = false) => {
    hint.textContent = text;
    const retry = h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => place(src, text, fallback) } }, icon('refresh', { size: 16 }), 'Try again');
    const wrap = imageTab(src, `Screenshot of ${link.host || link.url}`, retry, link.fl);
    if (fallback) wrap.querySelector('img')?.addEventListener('error', () => { const img = wrap.querySelector('img'); if (img && !img.dataset.fb) { img.dataset.fb = '1'; img.src = mshotUrl(link.url, spec); hint.textContent = 'thum.io did not answer; showing the free screenshot.'; } }, { once: true });
    box.replaceChildren(wrap);
  };
  const free = (bust) => place(mshotUrl(link.url, spec) + (bust ? `&v=${Date.now()}` : ''), 'Free screenshot by WordPress mShots (no limit).');
  const thum = () => { if (!canUseThum()) return; countThum(); const src = thumUrl(link.url, spec); keep(src); place(src, 'Screenshot by thum.io.', true); paintBtn(); };
  thumBtn.addEventListener('click', thum);
  body.replaceChildren(hint, box, h('div', { class: 'pv-shot-actions' }, thumBtn, h('button', { type: 'button', class: 'btn btn-sm pv-reshoot', on: { click: () => free(true) } }, icon('refresh', { size: 16 }), h('span', { text: 'New free one' }))));
  paintBtn();
  if (meta && typeof meta.shot === 'string' && /^https:\/\//.test(meta.shot)) place(meta.shot, 'Saved screenshot.'); else free(false);
  return { el: body };
}

function audioTab({ link, meta }) {
  const src = audioSource(link, meta);
  const a = h('audio', { class: 'pv-audio', controls: true, preload: 'metadata', src, 'aria-label': link.title || 'Audio' });
  return { el: h('div', { class: 'pv-tabbody pv-audiobody' }, h('span', { class: 'pv-audio-ic' }, icon('music', { size: 36 })), h('strong', { class: 'pv-audio-t', text: link.title || link.host || 'Audio' }), a), dispose: () => { a.pause(); a.removeAttribute('src'); a.load(); } };
}
function pdfTab({ link }) {
  const { wrap, frame: f } = frame(safeHref(link.url), `PDF: ${link.title || link.host}`);
  return { el: h('div', { class: 'pv-tabbody' }, wrap), dispose: () => { f.src = 'about:blank'; } };
}

/** v2.6.8 (owner): ONE \"Fetch details\" button (the same name and action as the folder menu). It shows a spinner while it works and gets its label back when it is done. */
function actionBtn(ic, label, fn, { disabled = false } = {}) {
  const b = h('button', { type: 'button', class: 'btn btn-sm' }, icon(ic, { size: 16 }), label);
  b.disabled = disabled;
  b.addEventListener('click', async () => {
    if (b.disabled) return; b.disabled = true; b.classList.add('is-loading');
    try { await fn(); } finally { if (b.isConnected) { b.disabled = disabled; b.classList.remove('is-loading'); } }
  });
  return b;
}
/** v2.6.8 (owner): Microlink for THIS link only, on a button press, with the estimated allowance (25 a day on this device). */
function microBtn(ctx) {
  const q = mlQuota();
  return h('span', { class: 'pv-ml' }, actionBtn('zap', `Extract with Microlink (${q.left}/${q.limit})`, () => ctx.refetch({ microlink: true }), { disabled: q.left <= 0 }), h('span', { class: 'help', text: 'An estimate, counted on this device. It runs only when you press the button.' }));
}
function detailsTab(ctx) {
  const body = h('div', { class: 'pv-tabbody pv-details' });
  const paint = ({ link, meta, error } = ctx) => {
    const f = ctx.engine.getFolder(link.fid);
    const rows = detailsRows(link, meta, { folder: f ? f.name : '' }).filter((r) => r.value != null && !['', 'null', 'undefined'].includes(String(r.value).trim()));   // v2.6.4 (owner): a row with no real value (it showed the word null) is left out
    const log = parseLog(meta && meta.log);
    body.replaceChildren(
      error ? h('p', { class: 'help is-error', role: 'alert', text: error }) : null,
      h('dl', { class: 'kv pv-kv' }, rows.flatMap((r) => [h('dt', { text: r.label }), h('dd', { class: r.mono ? 'is-mono' : null }, r.link && r.link !== '#' ? h('a', { href: r.link, target: '_blank', rel: 'noopener noreferrer', text: r.value }) : r.value)])),
      ...(isAdminView() ? [   // v2.5.3 (owner): how the details were found (services, timings, Microlink quota) is a testing tool: admins only
      h('h3', { class: 'pv-h3', text: 'How these details were found' }),
      h('p', { class: 'pv-hint', text: `Microlink: ${mlQuota().left} of ${mlQuota().limit} lookups left today. It runs only when you press its button.` }),   // v2.6.9: no more "switched off" (the switch was removed in v2.6.8)
      log.length ? h('ul', { class: 'pv-log' }, log.map((x) => h('li', { class: x.ok ? 'is-ok' : 'is-bad' }, icon(x.ok ? 'check-circle' : 'x-circle', { size: 16 }), h('span', { class: 'pv-log-e', text: x.engine }), h('span', { class: 'pv-log-m', text: x.ok ? `${x.ms} ms` : (x.error || 'failed') })))) : h('p', { class: 'muted', text: meta && meta.checkedAt ? 'No log was kept for this link.' : 'The details have not been fetched yet.' })
      ] : []),
      // v2.6.9 (owner: the Details buttons were broken): row 1 = Fetch details + Edit link, row 2 = the Microlink button with its note under it. Nothing floats to the far right any more.
      h('div', { class: 'pv-det-actions' }, h('div', { class: 'pv-det-row' }, actionBtn('download', 'Fetch details', () => ctx.refetch()), h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => bulk.editLink(ctx.engine, [link.id]) } }, icon('edit', { size: 16 }), 'Edit link')), microBtn(ctx)),
      // v2.6.3 (owner): Sensitive content block: a personal blur choice for this link (kept in the account) and the two reports with the same steps (report-flow.js).
      // ! Replaces the v2.6.2 single \"Not a sensitive URL\" button, which only existed for links the lists had flagged.
      // v2.6.5 hid this block when Settings > Blur sensitive content was OFF; v2.6.7 (owner: \"I added that by mistake\"): it is ALWAYS shown again (sens-section.js explains the OFF state)
      sensitiveSection({ link, engine: ctx.engine, onChange: () => { if (ctx.onSafe) ctx.onSafe(); } }));
  };
  paint();
  return { el: body, update: paint };
}

const BUILDERS = { page: pageTab, video: videoTab, audio: audioTab, pdf: pdfTab, photo: photoTab, shot: shotTab, details: detailsTab };
export function buildPanel(tab, ctx) { return (BUILDERS[tab] || detailsTab)(ctx); }
