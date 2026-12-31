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
import { createVideoPlayer } from './video-player.js';
import { h } from '../../core/dom.js';
import { prefs } from '../../core/local-prefs.js';
import { icon } from '../../ui/icons.js';
import { safeHref } from '../library/folder-style.js';
import { bulk } from '../library/link-actions.js';
import { frameState, videoSource, audioSource, pdfSource, mshotUrl, thumUrl, detailsRows, parseLog, SHOT_SPEC, SHOT_WAITS, SHOT_ERROR_RETRIES, canonicalShot, isShotPlaceholder, photoSource } from './preview-model.js';
import { canUseThum, countThum, shotQuota, isAdminView } from '../../core/admin.js';
import { thumAllowed } from './preview-ctx.js';
import { microlinkMeta, failureNote } from '../../core/microlink.js';
import { contributeMeta, masterShot, fetchMeta } from '../../core/worker-client.js';   // v2.6.1; v2.7.5: fetchMeta for an expired video address
import { flagsOf } from '../../core/sensitive-lists.js';   // v2.6.2: replaces the v2.6.1 per-picture blur
import { sensitiveSection } from './sens-section.js';   // v2.6.3

const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';
const note = (text, ...kids) => h('div', { class: 'pv-note' }, h('span', { text }), ...kids);
// ! Unused since v2.3.1 (the button moved into the tab row); kept, safe to remove later.
// ! removed in v2.6.11 (owner: delete unused code after checking): `openBtn` (an "Open in new tab" button) was declared here but nothing used it; the preview header and bottom bar have the open button.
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

function videoTab({ link, meta, engine }) {
  const v = videoSource(link, meta);
  if (v.kind === 'file') {
    // v2.6.12 (owner): our own minimal player (features/preview/video-player.js) instead of the browser's bar; it keeps a 16:9 box while loading. ! old: <video controls> (130 px tall until the video loaded)
    // v2.7.6 (owner: old videos failed even after Refresh): sites hand out temporary video addresses. A failed one is read again by Linkivo's server; the fresh address is saved with the link.
    // v2.7.7 (owner): Microlink is no longer asked by itself; the error message has a button for it (never for a locked link: that address stays with us).
    let current = v.src;
    const fresh = (video) => { const next = video ? videoSource(link, { video }) : null; return next && next.kind === 'file' && next.src !== current ? next.src : null; };
    const renew = async () => {
      let next = null;
      try { const got = (await fetchMeta([link.url], { refresh: true, vault: !!link.lk })).get(link.url); next = got && got.ok !== false ? fresh(got.video) : null; } catch { /* try the second source */ }
      return next && keep(next);
    };
    const keep = (next) => { current = next; if (engine && engine.patchLinkMeta && link.id) engine.patchLinkMeta(link.id, { video: next }).catch(() => {}); return next; };
    const other = link.lk ? null : { label: 'Try Microlink', run: async () => {
      const ml = await microlinkMeta(link.url), next = ml ? fresh(ml.video) : null;
      if (next) return keep(next);
      toast(ml ? 'Microlink found no other address for this video.' : failureNote(), { type: 'error' }); return null;
    } };
    const player = createVideoPlayer({ src: v.src, title: link.title || 'Video', openHref: safeHref(link.url), renew, other });
    return { el: h('div', { class: 'pv-tabbody' }, player.el), dispose: player.dispose };
  }
  const { wrap, frame: f } = frame(v.src, `Video: ${link.title || link.host}`, { allow: 'fullscreen; picture-in-picture; encrypted-media' });
  const body = h('div', { class: 'pv-tabbody' }, wrap);
  let player = null;
  // v2.7.8 (owner: a failed video showed no Microlink button): a page shown in a frame can not tell us it failed, so the button is always under it
  // (not for YouTube or Vimeo, whose own players work, and never for a locked link: that address stays with us)
  if (!link.lk && !/(youtube(-nocookie)?\.com|youtu\.be|vimeo\.com)\//.test(v.src)) {
    const btn = actionBtn('zap', 'Video not playing? Try Microlink', async () => {
      btn.disabled = true;
      const ml = await microlinkMeta(link.url), next = ml && ml.video ? videoSource(link, { video: ml.video }) : null;
      btn.disabled = false;
      if (!next || next.src === v.src) { toast(ml ? 'Microlink found no other address for this video.' : failureNote(), { type: 'error' }); return; }
      if (engine && engine.patchLinkMeta && link.id) engine.patchLinkMeta(link.id, { video: ml.video }).catch(() => {});
      f.src = 'about:blank';
      if (next.kind === 'file') { player = createVideoPlayer({ src: next.src, title: link.title || 'Video', openHref: safeHref(link.url) }); body.replaceChildren(player.el); } else { f.src = next.src; btn.remove(); }
    });
    body.append(h('div', { class: 'pv-vretry' }, btn));
  }
  return { el: body, dispose: () => { f.src = 'about:blank'; player?.dispose(); } };
}

function imageTab(src, alt, extra = null, fl = '') {
  const status = h('div', { class: 'pv-imgwrap' }, loading());
  const img = h('img', { class: 'pv-img', src, alt, referrerpolicy: 'no-referrer', decoding: 'async' });
  void fl;   // v2.6.2 (owner): the picture is never blurred or zoomed here; preview-page puts ONE cover with "See anyway" over the whole tab body
  img.addEventListener('load', () => status.querySelector('.pv-loading')?.remove(), { once: true });
  img.addEventListener('error', () => status.replaceChildren(note('This image could not be loaded.', extra || h('span'))), { once: true });
  status.appendChild(img);
  attachZoom(status, img);
  return status;
}
/** v2.6.13 (owner): on a mouse screen a click on the picture zooms in, the next click (or Esc, preview-page.js) zooms out. Phones keep their own pinch zoom.
 *  v2.7.6 (owner: "a tall screenshot does not follow the cursor"): the pointer's place inside the BOX is mapped onto the whole zoomed picture, so the top edge of the box shows the top
 *  of the picture and the bottom edge its bottom, whatever the picture's height. (The old rule zoomed around a point of the picture and lost everything outside the box.) */
export const ZOOM = 2.4;
/** Where the zoomed picture's edge sits inside the box, for one axis: `at` = pointer 0..1, `size` = zoomed length, `box` = box length. */
export const panOffset = (at, size, box) => (size > box ? -Math.min(1, Math.max(0, at)) * (size - box) : (box - size) / 2);
function attachZoom(wrap, img) {
  if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) return attachPinch(wrap, img);   // v2.7.2 (owner): two fingers zoom on a phone too
  if (typeof matchMedia !== 'function' || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  let zoomed = false;
  const follow = (e) => {
    const r = wrap.getBoundingClientRect(), bw = wrap.clientWidth, bh = wrap.clientHeight;
    const x = panOffset((e.clientX - r.left - wrap.clientLeft) / (bw || 1), img.offsetWidth * ZOOM, bw), y = panOffset((e.clientY - r.top - wrap.clientTop) / (bh || 1), img.offsetHeight * ZOOM, bh);
    img.style.transform = `translate(${x - (img.offsetLeft - wrap.scrollLeft)}px, ${y - (img.offsetTop - wrap.scrollTop)}px) scale(${ZOOM})`;
  };
  const set = (on, e) => {
    zoomed = on; wrap.classList.toggle('is-zoomed', on); wrap.classList.remove('is-panning');
    if (on && e) follow(e); else img.style.transform = '';
  };
  wrap.classList.add('can-zoom');
  img.addEventListener('click', (e) => set(!zoomed, e));
  wrap.addEventListener('mousemove', (e) => { if (!zoomed) return; wrap.classList.add('is-panning'); follow(e); });
  wrap.addEventListener('lk:unzoom', () => set(false));
}
/** v2.7.2 (owner): pinch to zoom (1x to 5x) around the fingers, one finger moves a zoomed picture, a double tap zooms in / back. The page's own tab swipe is off while the picture is zoomed. */
export function attachPinch(wrap, img) {
  let sc = 1, tx = 0, ty = 0, g = null, lastTap = 0;
  const apply = (smooth = false) => { img.style.transition = smooth ? 'transform 180ms var(--ease)' : 'none'; img.style.transformOrigin = '50% 50%'; img.style.transform = sc === 1 && !tx && !ty ? '' : `translate(${tx}px, ${ty}px) scale(${sc})`; wrap.classList.toggle('is-pinched', sc > 1.02); wrap.style.touchAction = sc > 1.02 ? 'none' : ''; };
  const limit = () => { const mx = (img.offsetWidth * sc - wrap.clientWidth) / 2, my = (img.offsetHeight * sc - wrap.clientHeight) / 2; tx = Math.max(-Math.max(0, mx), Math.min(Math.max(0, mx), tx)); ty = Math.max(-Math.max(0, my), Math.min(Math.max(0, my), ty)); };
  const mid = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) });
  const centre = () => { const r = wrap.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  wrap.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) { const m = mid(e.touches), c = centre(); g = { kind: 'pinch', d0: m.d, s0: sc, qx: (m.x - c.x - tx) / sc, qy: (m.y - c.y - ty) / sc }; }
    else if (e.touches.length === 1 && sc > 1.02) { g = { kind: 'pan', x: e.touches[0].clientX, y: e.touches[0].clientY, tx, ty }; }
    else if (e.touches.length === 1) {
      const now = Date.now(), t = e.touches[0];
      if (now - lastTap < 300) { const c = centre(); if (sc > 1.02) { sc = 1; tx = ty = 0; } else { sc = 2.5; tx = (c.x - t.clientX) * 1.5; ty = (c.y - t.clientY) * 1.5; limit(); } apply(true); lastTap = 0; } else lastTap = now;
      g = null;
    }
  }, { passive: true });
  wrap.addEventListener('touchmove', (e) => {
    if (!g) return;
    if (g.kind === 'pinch' && e.touches.length === 2) { e.preventDefault(); const m = mid(e.touches), c = centre(); sc = Math.max(1, Math.min(5, g.s0 * (m.d / (g.d0 || 1)))); tx = m.x - c.x - g.qx * sc; ty = m.y - c.y - g.qy * sc; limit(); apply(); }
    else if (g.kind === 'pan' && e.touches.length === 1) { e.preventDefault(); tx = g.tx + (e.touches[0].clientX - g.x); ty = g.ty + (e.touches[0].clientY - g.y); limit(); apply(); }
  }, { passive: false });
  wrap.addEventListener('touchend', (e) => { if (e.touches.length === 0) { if (sc < 1.05) { sc = 1; tx = ty = 0; apply(true); } g = null; } else if (e.touches.length === 1 && sc > 1.02) g = { kind: 'pan', x: e.touches[0].clientX, y: e.touches[0].clientY, tx, ty }; }, { passive: true });
  wrap.addEventListener('lk:unzoom', () => { sc = 1; tx = ty = 0; apply(true); });
  wrap.classList.add('can-pinch');
}
const photoTab = ({ link, meta }) => ({ el: h('div', { class: 'pv-tabbody' }, imageTab(photoSource(link, meta), link.title || 'Page image', null, link.fl)) });   // v2.6.9: a picture file shows itself
/** v2.6.11: load a picture off-screen and report its size (or that it failed), so the tab can tell the mShots placeholder from a real screenshot. */
const probeImage = (src) => new Promise((resolve) => {
  const im = new Image(); im.referrerPolicy = 'no-referrer';
  im.addEventListener('load', () => resolve({ ok: true, w: im.naturalWidth, h: im.naturalHeight }), { once: true });
  im.addEventListener('error', () => resolve({ ok: false, w: 0, h: 0 }), { once: true });
  im.src = src;
});

/* ---- v2.6.13 (owner): a screenshot that was asked for is finished and saved even when the tab is switched, the preview is closed or the page is reloaded ------------
 * The wait used to live inside the tab: leaving it stopped the wait, nothing was saved, and the start card came back although the service had already made the picture. */
const SHOT_PENDING = 'shot.pending', SHOT_PENDING_MS = 10 * 60 * 1000;
const shotJobs = new Map();   // link address -> promise of { ok, src, text }
const pendingShots = () => ({ ...(prefs.get(SHOT_PENDING, {}) || {}) });
function setPendingShot(url, value) { const all = pendingShots(); if (value) all[url] = value; else delete all[url]; prefs.set(SHOT_PENDING, Object.fromEntries(Object.entries(all).slice(-20))); }
function saveShot(engine, link, src) {
  try { const shot = canonicalShot(src); link.__shot = shot; if (engine && engine.patchLinkMeta && link.id) engine.patchLinkMeta(link.id, { shot }).catch(() => {}); contributeMeta([{ url: link.url, shot }], { vault: !!link.lk }); } catch { /* optional */ }
}
function freeShotJob(engine, link, src) {
  if (shotJobs.has(link.url)) return shotJobs.get(link.url);
  setPendingShot(link.url, { src, at: Date.now() });
  const job = (async () => {
    let errs = 0;
    for (let i = 0; i <= SHOT_WAITS.length; i++) {
      const r = await probeImage(src);
      if (r.ok && !isShotPlaceholder(r.w, r.h, SHOT_SPEC.width)) { saveShot(engine, link, src); return { ok: true, src }; }
      if (!r.ok && ++errs > SHOT_ERROR_RETRIES) return { ok: false, text: 'The free screenshot service did not answer. Check your connection, then try again or use thum.io.' };
      if (i < SHOT_WAITS.length) await new Promise((res) => setTimeout(res, r.ok ? SHOT_WAITS[i] : 2500));
    }
    return { ok: false, text: 'The free service could not finish this screenshot in time. Try again, or use thum.io.' };
  })().finally(() => { shotJobs.delete(link.url); setPendingShot(link.url, null); });
  shotJobs.set(link.url, job);
  return job;
}

function shotTab({ link, meta, engine }) {
  const body = h('div', { class: 'pv-tabbody pv-shotbody' });   // v2.6.9: fills the tab like the others
  // v2.6.11 (owner): opening this tab never takes a screenshot by itself; a start card offers the two sources and the person clicks one.
  // v2.6.12 (owner, the whole workflow re-checked):
  //   1. A screenshot that is SAVED with the link shows at once. Before the start card is shown the ACCOUNT is asked too (engine.getLinkMetaFresh): this device's record may lack the shot the account has.
  //   2. EVERY screenshot that really loaded is saved with the link (linkMeta.shot): the free one (mShots) as well as thum.io, so it is never asked for twice. ! old: only thum.io pictures were saved.
  //   3. The free service needs time (it answers with a small "Generating Preview" picture first). The tab waits patiently (about 28 s, SHOT_WAITS) and retries a failed ask twice BEFORE it says anything failed.
  //   4. When the free one did fail, the picture area itself says so and offers Try again and Try with thum.io.
  const keep = (src) => saveShot(engine, link, src);
  const spec = SHOT_SPEC;   // v2.6.10 (owner): one layout for every device (the PC ratio); the size is no longer taken from this screen
  const hint = h('p', { class: 'pv-hint' }), box = h('div', { class: 'pv-shotbox' });
  let dead = false, run = 0;   // run: a newer click replaces what the tab is waiting for
  const thumBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary pv-thumshot' });
  const paintBtn = () => {
    const q = shotQuota(), ok = canUseThum();
    thumBtn.disabled = !ok;
    // v2.6.9 (owner): the allowance is IN the button (admins: no limit). One short label so the row stays small.
    thumBtn.replaceChildren(icon('monitor', { size: 16 }), h('span', { text: q.limit === null ? 'thum.io screenshot (no limit)' : ok ? `thum.io screenshot (${q.left}/${q.limit} left)` : 'thum.io limit reached today' }));
  };
  const show = (src, text) => { hint.textContent = text; box.replaceChildren(imageTab(src, `Screenshot of ${link.host || link.url}`, null, link.fl)); };
  /** A skeleton the size of the screenshot while it is made (the owner wants a skeleton, not a spinner). */
  const waiting = (text) => { hint.textContent = text; box.replaceChildren(h('div', { class: 'pv-imgwrap pv-shotwait', role: 'status', 'aria-label': text }, h('div', { class: 'sk pv-shotskel' }))); };
  const failed = (text, ...actions) => { hint.textContent = ''; box.replaceChildren(h('div', { class: 'pv-imgwrap' }, note(text, ...actions))); };
  const btn = (label, ic, fn, disabled = false) => { const b = h('button', { type: 'button', class: 'btn btn-sm', on: { click: fn } }, icon(ic, { size: 16 }), label); b.disabled = disabled; return b; };

  /** Shows the wait for a job that runs outside the tab; `old` = an address asked for earlier (same address, so the service is not asked to start over). */
  async function follow(job) {
    const my = ++run;
    waiting('Taking the free screenshot. It can take up to 30 seconds. You can leave this tab: it is saved when it is ready.');
    const r = await job;
    if (dead || my !== run) return;
    if (r.ok) show(r.src, 'Free screenshot by WordPress mShots (no limit). Saved with this link.'); else failShot(r.text);
  }
  const free = (bust, old) => follow(freeShotJob(engine, link, old || mshotUrl(link.url, spec) + (bust ? `&v=${Date.now()}` : '')));
  /** v2.6.12: the picture area names the problem and offers both ways on. */
  function failShot(text) { failed(text, btn('Try again', 'refresh', () => free(true)), btn(canUseThum() ? 'Try with thum.io' : 'thum.io limit reached today', 'monitor', thum, !canUseThum())); }
  async function thum() {
    if (!canUseThum()) return;
    const my = ++run; countThum(); paintBtn();
    const src = thumUrl(link.url, spec);
    waiting('Taking the screenshot with thum.io...');
    const r = await probeImage(src);
    if (dead || my !== run) return;
    if (r.ok) { keep(src); show(src, 'Screenshot by thum.io. Saved with this link.'); return; }
    // thum.io answers an error picture (or nothing) when its free allowance, which every Linkivo user shares, is used up: say so and use the free source instead
    await free(false);
    if (!dead && box.querySelector('img.pv-img')) hint.textContent = 'thum.io did not answer (its free allowance is shared by everyone who uses Linkivo and may be used up for this month). This is the free screenshot instead.';
  }
  thumBtn.addEventListener('click', thum);
  const startCard = () => {
    hint.textContent = '';
    box.replaceChildren(h('div', { class: 'pv-imgwrap pv-shotstart' }, h('div', { class: 'pv-shotstart-in' }, icon('monitor', { size: 28 }), h('strong', { text: 'Take a screenshot of this page' }),
      h('span', { class: 'help', text: 'A screenshot is made only when you ask, so opening this tab costs nothing. It is saved with the link.' }),
      h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => free(false) } }, icon('monitor', { size: 18 }), 'Take a free screenshot'))));
  };
  /** A saved address shows at once. A saved mShots address that has gone back to the placeholder is made again (free) instead of showing the small "Generating Preview" picture. */
  async function showSaved(src) {
    if (!/mshots/i.test(src)) { show(src, 'Saved screenshot.'); return; }
    waiting('Opening the saved screenshot...');
    const my = ++run, r = await probeImage(src);
    if (dead || my !== run) return;
    if (r.ok && !isShotPlaceholder(r.w, r.h, spec.width)) show(src, 'Saved screenshot.'); else free(false);
  }
  body.replaceChildren(hint, box, h('div', { class: 'pv-shot-actions' }, thumBtn, h('button', { type: 'button', class: 'btn btn-sm pv-reshoot', on: { click: () => free(true) } }, icon('refresh', { size: 16 }), h('span', { text: 'New free one' }))));
  paintBtn();
  const saved = (m) => (m && typeof m.shot === 'string' && /^https:\/\//.test(m.shot) ? m.shot : '');
  if (saved(meta)) showSaved(saved(meta));
  else {
    // this device's record may lack what the account has: ask the account too (at most 3.5 s), then decide between the saved picture and the start card
    waiting('Looking for a saved screenshot...');
    const fresh = engine && engine.getLinkMetaFresh && link.id ? Promise.race([engine.getLinkMetaFresh(link.id), new Promise((res) => setTimeout(() => res(null), 3500))]).catch(() => null) : Promise.resolve(null);
    fresh.then(async (m) => {
      if (dead) return;
      if (shotJobs.has(link.url)) { follow(shotJobs.get(link.url)); return; }
      let src = saved(m) || link.__shot || '';
      // v2.6.13 (owner): another copy of this address may already have a screenshot: the shared list knows it
      if (!src) { src = await Promise.race([masterShot(link.url), new Promise((res) => setTimeout(() => res(''), 3500))]); if (dead) return; if (src) saveShot(engine, link, src); }
      if (src) { showSaved(src); return; }
      const p = pendingShots()[link.url];
      if (p && Date.now() - p.at < SHOT_PENDING_MS) free(false, p.src); else startCard();
    });
  }
  return { el: body, dispose: () => { dead = true; } };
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
/** v2.6.8 (owner): Microlink for THIS link only, on a button press. v2.6.12 (owner): no counter and the button is never disabled by one; a failed lookup shows one clear note (core/microlink.js failureNote). */
function microBtn(ctx) {
  return h('span', { class: 'pv-ml' }, actionBtn('zap', 'Extract with Microlink', () => ctx.refetch({ microlink: true })), h('span', { class: 'help', text: 'Asks Microlink for this link only, when you press the button.' }));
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
      log.length ? h('ul', { class: 'pv-log' }, log.map((x) => h('li', { class: x.ok ? 'is-ok' : 'is-bad' }, icon(x.ok ? 'check-circle' : 'x-circle', { size: 16 }), h('span', { class: 'pv-log-e', text: x.engine }), h('span', { class: 'pv-log-m', text: x.ok ? `${x.ms} ms` : (x.error || 'failed') })))) : h('p', { class: 'muted', text: meta && meta.checkedAt ? 'No log was kept for this link.' : 'The details have not been fetched yet.' })
      ] : []),
      // v2.6.9 (owner: the Details buttons were broken): row 1 = Fetch details + Edit link, row 2 = the Microlink button with its note under it. Nothing floats to the far right any more.
      h('div', { class: 'pv-det-actions' }, h('div', { class: 'pv-det-row' }, actionBtn('cloud-down', 'Fetch details', () => ctx.refetch()), h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => bulk.editLink(ctx.engine, [link.id]) } }, icon('edit', { size: 16 }), 'Edit link')), microBtn(ctx)),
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
