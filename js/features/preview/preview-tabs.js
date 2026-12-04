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
import { bulk, flashIcon } from '../library/link-actions.js';   // v2.6.6: flashIcon for the Fetch details tick
import { frameState, videoSource, audioSource, pdfSource, mshotUrl, thumUrl, detailsRows, parseLog, fileKind } from './preview-model.js';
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
// v2.6.6 (owner item 23): a link that IS a picture file shows that picture itself (not the page image of some other page)
const photoTab = ({ link, meta }) => ({ el: h('div', { class: 'pv-tabbody' }, imageTab(fileKind(link.url) === 'photo' ? link.url : meta.image, link.title || (fileKind(link.url) === 'photo' ? 'Photo' : 'Page image'), null, link.fl)) });
function shotTab({ link, meta, engine }) {
  const thumSwitch = () => prefs.get('preview.thum', true) !== false;   // v2.6.6: the Settings switch = automatic thum.io
  const body = h('div', { class: 'pv-tabbody' });
  // v2.4.2 (owner): a thum.io screenshot is saved with the link details (linkMeta.shot) the first time it is taken, so the next visit shows it straight away
  // and does not use today's allowance again. "Take a new screenshot" makes a fresh one and replaces the saved address.
  const keep = (src) => { try { if (engine && engine.patchLinkMeta && link.id) engine.patchLinkMeta(link.id, { shot: src }).catch(() => {}); contributeMeta([{ url: link.url, shot: src }], { vault: !!link.lk }); } catch { /* optional */ } };   // v2.6.1: the screenshot address is shared too (thum.io and mShots addresses only)
  const showSaved = (src) => {
    const wrap = imageTab(src, `Screenshot of ${link.host || link.url}`, null, link.fl);
    body.replaceChildren(h('p', { class: 'pv-hint', text: 'Saved screenshot (taken with thum.io).' }), wrap, h('button', { type: 'button', class: 'btn btn-sm pv-reshoot', on: { click: () => show(true) } }, icon('refresh', { size: 16 }), 'Take a new screenshot'));
  };
  // thum.io while today's allowance lasts (counted once per new screenshot), then WordPress mShots; an image that fails to load also falls back to mShots
  const show = (bust, manual = false) => {
    // v2.6.6 (owner): switch ON = thum.io is used by itself; switch OFF = mShots, plus a button that takes ONE screenshot with thum.io (counted like any other)
    const thum = ((thumSwitch() && thumAllowed()) || manual) && canUseThum(); if (thum) countThum();
    const q = shotQuota(), src = thum ? thumUrl(link.url) : mshotUrl(link.url) + (bust ? `&v=${Date.now()}` : '');
    if (thum) keep(src);
    const hint = thum ? (q.limit === null ? 'Screenshot by thum.io.' : `Screenshot by thum.io. ${q.left} of ${q.limit} left today.`) : 'Screenshot by WordPress mShots (thum.io is off or its allowance for today is used).';
    const wrap = imageTab(src, `Screenshot of ${link.host || link.url}`, null, link.fl);
    if (thum) wrap.querySelector('img')?.addEventListener('error', () => { const img = wrap.querySelector('img'); if (img && !img.dataset.fb) { img.dataset.fb = '1'; img.src = mshotUrl(link.url); } }, { once: true });
    const thumBtn = !thumSwitch() && !thum ? h('button', { type: 'button', class: 'btn btn-sm pv-reshoot', on: { click: () => show(true, true) } }, icon('monitor', { size: 16 }), `Take screenshot with thum.io${q.limit === null ? '' : ` (${q.left}/${q.limit})`}`) : null;
    body.replaceChildren(h('p', { class: 'pv-hint', text: hint }), wrap, h('button', { type: 'button', class: 'btn btn-sm pv-reshoot', on: { click: () => show(true) } }, icon('refresh', { size: 16 }), 'Take a new screenshot'), ...(thumBtn ? [thumBtn] : []));
  };
  if (meta && typeof meta.shot === 'string' && /^https:\/\//.test(meta.shot)) showSaved(meta.shot); else show(false);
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

/** v2.6.6: a button that runs an async fetch with a visible busy state ("Fetching...") and a tick afterwards. The page rebuilds the tab when new data arrives, so the tick only shows when nothing changed. */
function fetchButton(run, { label = () => 'Fetch details', ic = 'refresh' } = {}) {
  const text = h('span', { text: label() });
  const btn = h('button', { type: 'button', class: 'btn btn-sm' }, icon(ic, { size: 16 }), text);
  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    btn.disabled = true; btn.setAttribute('aria-busy', 'true'); text.textContent = 'Fetching...';
    try { await run(); } catch { /* the page shows its own error line */ }
    if (!btn.isConnected) return;
    btn.disabled = false; btn.removeAttribute('aria-busy'); text.textContent = label(); flashIcon(btn);
  });
  return btn;
}

function detailsTab(ctx) {
  const body = h('div', { class: 'pv-tabbody pv-details' });
  const paint = ({ link, meta, error } = ctx) => {
    const f = ctx.engine.getFolder(link.fid);
    const rows = detailsRows(link, meta, { folder: f ? f.name : '' }).filter((r) => r.value != null && !['', 'null', 'undefined'].includes(String(r.value).trim()));   // v2.6.4 (owner): a row with no real value (it showed the word null) is left out
    const log = parseLog(meta && meta.log);
    body.replaceChildren(
      error && h('p', { class: 'help is-error', role: 'alert', text: error }),
      h('dl', { class: 'kv pv-kv' }, rows.flatMap((r) => [h('dt', { text: r.label }), h('dd', { class: r.mono ? 'is-mono' : null }, r.link && r.link !== '#' ? h('a', { href: r.link, target: '_blank', rel: 'noopener noreferrer', text: r.value }) : r.value)])),
      ...(isAdminView() ? [   // v2.5.3 (owner): how the details were found (services, timings, Microlink quota) is a testing tool: admins only
      h('h3', { class: 'pv-h3', text: 'How these details were found' }),
      h('p', { class: 'pv-hint', text: mlEnabled() ? `Microlink: ${mlQuota().left} of ${mlQuota().limit} lookups left today.` : 'Microlink is switched off.' }),
      log.length ? h('ul', { class: 'pv-log' }, log.map((x) => h('li', { class: x.ok ? 'is-ok' : 'is-bad' }, icon(x.ok ? 'check-circle' : 'x-circle', { size: 16 }), h('span', { class: 'pv-log-e', text: x.engine }), h('span', { class: 'pv-log-m', text: x.ok ? `${x.ms} ms` : (x.error || 'failed') })))) : h('p', { class: 'muted', text: meta && meta.checkedAt ? 'No log was kept for this link.' : 'The details have not been fetched yet.' })
      ] : []),
      // v2.6.6 (owner): ONE "Fetch details" button (the same name as in the folder menus; "Refresh details" gave no sign that anything happened: now the button shows Fetching... and a tick when it is done).
      //   With Microlink switched OFF in Settings a second button asks Microlink for this one address, with the daily counter.
      h('div', { class: 'pv-det-actions' }, fetchButton(() => ctx.refetch()), ...(mlEnabled() ? [] : [fetchButton(() => ctx.refetch({ manualMl: true }), { label: () => `Extract URL with Microlink (${mlQuota().left}/${mlQuota().limit})`, ic: 'zap' })]), h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => bulk.editLink(ctx.engine, [link.id]) } }, icon('edit', { size: 16 }), 'Edit link')),
      // v2.6.3 (owner): Sensitive content block: a personal blur choice for this link (kept in the account) and the two reports with the same steps (report-flow.js).
      // ! Replaces the v2.6.2 single \"Not a sensitive URL\" button, which only existed for links the lists had flagged.
      // v2.6.6 (owner): the block is ALWAYS shown (v2.6.5 hid it while Settings > Blur sensitive content was off; that was a mistake)
      sensitiveSection({ link, engine: ctx.engine, onChange: () => { if (ctx.onSafe) ctx.onSafe(); } }));
  };
  paint();
  return { el: body, update: paint };
}

const BUILDERS = { page: pageTab, video: videoTab, audio: audioTab, pdf: pdfTab, photo: photoTab, shot: shotTab, details: detailsTab };
export function buildPanel(tab, ctx) { return (BUILDERS[tab] || detailsTab)(ctx); }
