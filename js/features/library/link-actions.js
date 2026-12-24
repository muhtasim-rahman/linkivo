/**
 * Linkivo — js/features/library/link-actions.js  (v2.2.0)
 * Purpose: every action on one link or on a selection of links, with Undo. The folder page, the link menu and the bulk bar all call these.
 *          Points follow the owner rules in engine/points.js (v2.3.1: like 50, 30, 20, then +10 each time; dislike -20; favourite +-100; read later +-200).
 *          v2.3.1: toasts of one link show the new points.
 * API: linkMenuItems({ engine, link }) -> menu items       bulk = { ... }  each (engine, ids) -> Promise
 *      openLink(link)  copyText(text)  patchWithUndo(engine, ids, patchOf, message)  normalizeTags(text)
 */
import { tagsForEdit } from '../../core/tag-merge.js';   // v2.7.2
import { savedOn } from './saved-prefs.js';
import { toast } from '../../ui/toast.js';
import { h } from '../../core/dom.js';
import { openSheet } from '../../ui/sheet.js';
import { icon } from '../../ui/icons.js';
import { dedupeKey, hostOf, parseUrl } from '../../core/url-tools.js';
import { confirmDialog } from '../../ui/confirm.js';
import { plural } from '../../core/format.js';
import { logActivity } from '../../core/activity.js';
import * as P from '../../engine/points.js';
import { flagsOf as sensFlagsOf } from '../../core/sensitive-lists.js';   // v2.6.8: Blur / Unblur in the link menu
import { openFolderPicker, openTextPrompt, openTagsSheet } from './pickers.js';
import { createTagInput } from '../../ui/tag-input.js';   // v2.6.7
import { safeHref } from './folder-style.js';
import { prefs } from '../../core/local-prefs.js';
import { LIB } from './lib-prefs.js';   // v2.6.7
import { goTo } from '../../core/nav-bridge.js';   // v2.6.7
import { pushUndo, undoEntry } from '../../core/undo-stack.js';   // v2.6.2: Ctrl+Z / Ctrl+Shift+Z

/** v2.6.12 (owner): the old "Read later" is "Save for later" in every menu, bar, filter and list. The stored link field stays `rl` (no data change). */
export const SAVE_ON = 'Save for later', SAVE_OFF = 'Remove from saved for later';

/** v2.3.0: a plain click on a link opens the Preview (setting "Open links in"); Ctrl, Cmd, Shift, a middle click or the setting "New tab" keep the normal browser link. Returns true when it handled the click. */
export function openInPreview(e, l, router) {
  if (e.defaultPrevented || (e.button || 0) > 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return false;
  if (prefs.get('lib.openIn', 'preview') !== 'preview') return false;
  e.preventDefault(); router.navigate(`/link/${encodeURIComponent(l.id)}`); return true;
}
export const openLink = (l) => { const href = safeHref(l.url); if (href !== '#') { window.open(href, '_blank', 'noopener,noreferrer'); window.dispatchEvent(new Event('lk:opened')); import('../../core/app-data.js').then((d) => d.recordOpen(l, 'click')).catch(() => {}); } };   // dynamic: app-data reaches this module through the import jobs   // v2.4.1: opening the site itself goes to History
/** v2.6.3 (owner: no \"Link copied\" toast). Copies silently. When the button that was pressed is passed, its icon turns into a tick for 2.5 seconds and then goes back
 *  (menu items do the same through `tick: true`, see ui/popover.js). Only a failure speaks, with a toast. Resolves true when the text was copied. */
export async function copyText(text, el = null) {
  try { await navigator.clipboard.writeText(text); if (el && el.nodeType === 1) flashIcon(el); return true; }
  catch { toast('Copy is blocked by the browser.', { type: 'error' }); return false; }
}
/** The first icon inside `el` becomes a tick for `ms`, then the old icon is put back (a second press while it shows just restarts the time). */
export function flashIcon(el, ms = 2500) {
  const svg = el.querySelector(':scope > svg') || el.querySelector('svg'); if (!svg) return;
  if (el.__flash) { clearTimeout(el.__flash.t); } else { el.__flash = { old: svg, t: 0 }; svg.replaceWith(icon('check', { size: Number(svg.getAttribute('width')) || 20 })); }
  el.classList.add('is-copied');
  el.__flash.t = setTimeout(() => { const f = el.__flash; el.__flash = null; el.classList.remove('is-copied'); const cur = el.querySelector(':scope > svg') || el.querySelector('svg'); if (cur && f) cur.replaceWith(f.old); }, ms);
}
export function normalizeTags(text) {
  const seen = new Set(), out = [];
  for (const t of String(text || '').split(/[,\n;]/)) { const v = t.trim().replace(/\s+/g, ' ').slice(0, 30); if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); } }
  return out.join(',').slice(0, 200);
}

/** Applies patchOf(link) to the links, remembers the old values, and offers Undo in the toast. Returns how many links changed. */
export async function patchWithUndo(engine, ids, patchOf, message, { quiet = null } = {}) {
  const patches = new Map(), prev = new Map();
  for (const id of ids) {
    const l = engine.getLink(id); if (!l) continue;
    const p = patchOf(l); if (!p || !Object.keys(p).length) continue;
    patches.set(id, p); prev.set(id, Object.fromEntries(Object.keys(p).map((k) => [k, l[k] ?? null])));
  }
  if (!patches.size) return 0;
  await engine.updateLinks([...patches.keys()], (l) => patches.get(l.id) || {});
  // v2.6.2 (owner): ONE link changed on a screen that already shows the result (heart, clock, pin, the points number) needs no toast. Many links still get one, with Undo.
  if (quiet === true || (quiet === null && patches.size === 1)) return patches.size;
  // v2.3.1: one link whose points changed shows its new points in the toast (diamond icon + number)
  const only = patches.size === 1 ? [...patches.values()][0] : null;
  toast(message(patches.size), { duration: 6000, many: patches.size > 1, points: only && typeof only.pt === 'number' ? only.pt : null, action: { label: 'Undo', onClick: () => engine.updateLinks([...prev.keys()], (l) => prev.get(l.id) || {}) } });
  return patches.size;
}

/** Why a point action changed nothing: a blocked link keeps 0, or the number is already at the cap or the floor. */
function noChange(engine, ids, dir) {
  const l = engine.getLink(ids[0]);
  if (l && l.bl) return 'A blocked link does not get points.';
  return dir === 'up' ? `Already at the highest points (${P.MAX}).` : 'Already at the lowest points.';
}
/** v2.6.5: move links to a folder and offer Undo (the menu items and Ctrl+X / Ctrl+V share this). Returns how many moved. */
// v2.6.7 (owner): after Move or Copy the target folder opens, unless the setting `lib.goTarget` is off (default on). core/nav-bridge.js holds the router's navigate function.
export const willOpenTarget = (fid) => !!fid && prefs.get(LIB.goTarget, true) !== false && (typeof location === 'undefined' || location.pathname !== `/folder/${encodeURIComponent(fid)}`);
export const openTarget = (fid) => { if (willOpenTarget(fid)) goTo(`/folder/${encodeURIComponent(fid)}`); };
export async function moveLinksTo(engine, ids, fid) {
  // v2.6.13 (owner): links that already sit in this folder are skipped (nothing is written) and the toast says so.
  const moving = ids.filter((i) => engine.getLink(i) && engine.getLink(i).fid !== fid), same = ids.length - moving.length;
  if (!moving.length) { toast(`Already in "${engine.getFolder(fid)?.name}". Nothing to move.`, { duration: 3000 }); return ids.length; }
  const from = new Map(moving.map((i) => [i, engine.getLink(i).fid]));
  await engine.moveLinks(moving, fid);
  toast(`Moved ${plural(moving.length, 'link')} to "${engine.getFolder(fid)?.name}".${same ? ` ${same} already there, skipped.` : ''}`, { duration: 6000, many: moving.length > 1, action: { label: 'Undo', onClick: async () => { const groups = new Map(); for (const [id, f] of from) { if (!groups.has(f)) groups.set(f, []); groups.get(f).push(id); } for (const [f, list] of groups) if (engine.getFolder(f)) await engine.moveLinks(list, f); } } });
  return ids.length;
}
/** v2.6.5: copy links into a folder (new ids, same data) and offer Undo. Returns how many were copied. */
export async function copyLinksTo(engine, ids, fid) {
  // v2.6.11 (owner): copying into the folder a link ALREADY sits in asks first, on EVERY path (Copy to folder, the menus, Ctrl+V). Until v2.6.10 only Ctrl+V asked (the question lived in folder-page.js pasteHere).
  // Returns 0 when the person says no, so callers must not close the selection or open the folder then.
  const here = ids.filter((i) => { const l = engine.getLink(i); return l && l.fid === fid; });
  if (here.length && !(await confirmDialog({ title: 'Already in this folder', message: `${plural(here.length, 'link')} ${here.length === 1 ? 'is' : 'are'} already here. Make ${here.length === 1 ? 'a duplicate' : 'duplicates'}?`, confirmLabel: 'Make duplicates', cancelLabel: 'Cancel' }))) return 0;
  const items = ids.map((i) => engine.getLink(i)).filter(Boolean).map(({ id, fid: _f, up, del, imp, ...fields }) => fields);
  const r = await engine.addLinks(items, { fid, dedupe: false });
  const copied = r.added.map((l) => l.id);
  toast(`Copied ${plural(copied.length, 'link')} to \"${engine.getFolder(fid)?.name}\".`, { duration: 6000, many: copied.length > 1, action: { label: 'Undo', onClick: () => engine.purgeLinks(copied) } });
  return copied.length;
}
export const bulk = {
  async favourite(engine, ids) { const all = ids.every((i) => engine.getLink(i)?.fv); return patchWithUndo(engine, ids, (l) => (all ? P.unfavourite(l) : P.favourite(l)), (n) => `${all ? 'Removed from' : 'Added to'} favourites: ${plural(n, 'link')}.`); },
  async block(engine, ids) { const all = ids.every((i) => engine.getLink(i)?.bl); return patchWithUndo(engine, ids, (l) => (all ? P.unblock(l) : P.block(l)), (n) => `${all ? 'Unblocked' : 'Blocked from Random'}: ${plural(n, 'link')}.`); },
  // v2.3.1: read later gives +200 points (taking it away gives them back) so such links come up more often in Random
  async readLater(engine, ids) { const all = ids.every((i) => engine.getLink(i)?.rl); return patchWithUndo(engine, ids, (l) => (all ? P.unreadLater(l) : P.readLater(l)), (n) => `${all ? 'Removed from' : 'Added to'} saved for later: ${plural(n, 'link')}.`); },
  async pin(engine, ids) { const all = ids.every((i) => engine.getLink(i)?.pn); return patchWithUndo(engine, ids, () => ({ pn: all ? null : true }), (n) => `${all ? 'Unpinned' : 'Pinned'}: ${plural(n, 'link')}.`); },
  async addTags(engine, ids) {
    // v2.6.7 (owner): one tag editor everywhere (badges with a close icon, tap a badge to edit it)
    const text = await openTagsSheet({ title: ids.length > 1 ? `Add tags to ${plural(ids.length, 'link')}` : 'Add tags', confirmLabel: 'Add tags' });
    const add = normalizeTags(text); if (!add) return 0;
    return patchWithUndo(engine, ids, (l) => ({ tags: normalizeTags(`${l.tags || ''},${add}`) || null }), (n) => `Tags added to ${plural(n, 'link')}.`, { quiet: false });
  },
  async editTags(engine, ids) {
    const l = engine.getLink(ids[0]); if (!l) return 0;
    const text = await openTagsSheet({ title: 'Edit tags', value: tagsForEdit(l), confirmLabel: 'Save' });
    if (text == null) return 0;
    return patchWithUndo(engine, ids, () => ({ tags: normalizeTags(text) || null }), () => 'Tags saved.', { quiet: false });
  },
  // ! Unused since v2.2.1: replaced by editLink() (title and address in one sheet). Kept, not deleted; safe to remove in a later cleanup.
  async editTitle(engine, ids) {
    const l = engine.getLink(ids[0]); if (!l) return 0;
    const text = await openTextPrompt({ title: 'Edit title', label: 'Title', value: l.title || '', placeholder: l.host || 'Title', maxLength: 300, help: 'Your title is kept when metadata is fetched again.' });
    if (text == null) return 0;
    return patchWithUndo(engine, ids, () => (text ? { title: text, tEdit: true } : { title: null, tEdit: null }), () => 'Title saved.', { quiet: false });
  },
  /** v2.2.1: one Edit sheet for the title AND the address (owner request). A changed address keeps the link's flags and points, updates the host,
   *  and is refused when another saved link already has it. A title typed here is kept when titles are fetched again (tEdit). */
  async editLink(engine, ids) {
    const l = engine.getLink(ids[0]); if (!l) return 0;
    return new Promise((resolve) => {
      let done = 0;
      const title = h('input', { class: 'input', value: l.title || '', placeholder: l.host || 'Title', maxlength: '300', 'aria-label': 'Title', autocomplete: 'off' });
      const url = h('input', { class: 'input', value: l.url, maxlength: '2048', inputmode: 'url', placeholder: 'https://example.com/page', 'aria-label': 'Address', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
      // v2.3.0: the same sheet now also edits the description and the tags (Preview > Details > Edit link)
      const desc = h('textarea', { class: 'input', rows: '3', maxlength: '300', value: l.desc || '', 'aria-label': 'Description', placeholder: 'Add a short note about this link' });
      const tags = createTagInput({ value: tagsForEdit(l), label: 'Tags' });   // v2.7.2 (owner): older links show the keywords their page declared   // v2.6.7: the same tag editor as Add tags
      const note = h('p', { class: 'help is-error', role: 'alert' });
      const save = async () => {
        const nextUrl = url.value.trim(); const parsed = parseUrl(nextUrl, { assumeHttps: true });
        if (!parsed) { note.textContent = 'This does not look like a web address.'; url.focus(); return false; }
        const href = parsed.toString(); const clash = dedupeKey(href) !== dedupeKey(l.url) && engine.findByUrl(href);
        if (clash) { note.textContent = `Already saved in "${engine.getFolder(clash.fid)?.name || 'another folder'}".`; return false; }
        const t = title.value.trim(); const patch = {};
        if (href !== l.url) { patch.url = href; patch.host = hostOf(href); }
        if (t !== (l.title || '')) { if (t) { patch.title = t; patch.tEdit = true; } else { patch.title = null; patch.tEdit = null; } }
        const d = desc.value.trim(); if (d !== (l.desc || '')) patch.desc = d || null;
        const tg = normalizeTags(tags.getValue()) || null; if (tg !== (l.tags || null)) patch.tags = tg;
        if (Object.keys(patch).length) { done = await patchWithUndo(engine, ids, () => patch, () => 'Link saved.', { quiet: false }); }
        return true;
      };
      const sheet = openSheet({ title: 'Edit link', body: h('div', { class: 'form' }, h('label', { class: 'label', text: 'Title' }), title, h('label', { class: 'label', text: 'Address' }), url, h('label', { class: 'label', text: 'Description' }), desc, h('label', { class: 'label', text: 'Tags' }), tags.el, note, h('p', { class: 'help', text: 'Your title and description are kept when details are fetched again.' })),
        actions: [{ label: 'Cancel', variant: 'quiet' }, { label: 'Save', variant: 'primary', onClick: async () => (await save()) }], onClose: () => resolve(done) });
      for (const i of [title, url]) i.addEventListener('keydown', async (e) => { if (e.key === 'Enter') { e.preventDefault(); if (await save()) sheet.close(); } });
      setTimeout(() => title.focus(), 60);
    });
  },
  // v2.6.2 (owner): +20 / -20, the new number shows where the button is (stepper, Details), so a single link gives no toast and no "already at the limit" toast either (the button is disabled then)
  async like(engine, ids) { const n = await patchWithUndo(engine, ids, (l) => P.like(l), (c) => `Points raised for ${plural(c, 'link')}.`); if (!n && ids.length > 1) toast(noChange(engine, ids, 'up')); return n; },
  async setPoints(engine, ids, n) { return patchWithUndo(engine, ids, (l) => P.setTo(l, n), (c) => `Points set for ${plural(c, 'link')}.`); },   // v2.6.8 (owner): typed points, 1 to 1000
  async dislike(engine, ids) { const n = await patchWithUndo(engine, ids, (l) => P.dislike(l), (c) => `Points lowered for ${plural(c, 'link')}.`); if (!n && ids.length > 1) toast(noChange(engine, ids, 'down')); return n; },
  /** v2.6.5: `onTarget(fid)` (optional) tells the caller where the links went, so the folder page can close the selection and open that folder (owner item 10). */
  async move(engine, ids, { onTarget = null } = {}) {
    const from = new Map(ids.map((i) => [i, engine.getLink(i)?.fid]));
    const fid = await openFolderPicker({ engine, title: `Move ${plural(ids.length, 'link')} to`, exclude: ids.length === 1 ? [from.get(ids[0])] : [] });
    if (!fid) return 0;
    const n = await moveLinksTo(engine, ids, fid);
    if (onTarget) onTarget(fid);
    openTarget(fid);
    return n;
  },
  async copy(engine, ids, { onTarget = null } = {}) {
    const fid = await openFolderPicker({ engine, title: `Copy ${plural(ids.length, 'link')} to` });
    if (!fid) return 0;
    const n = await copyLinksTo(engine, ids, fid);
    if (!n) return 0;   // v2.6.11: the person declined the same-folder question: nothing was copied, the selection stays and no folder opens
    if (onTarget) onTarget(fid);
    openTarget(fid);
    return n;
  },
  async remove(engine, ids, { ask = false } = {}) {
    if (ask && !(await confirmDialog({ title: `Delete ${plural(ids.length, 'link')}?`, message: 'They move to the Recycle Bin for 15 days.', confirmLabel: 'Delete', danger: true }))) return 0;
    await engine.deleteLinks(ids);
    await logActivity(engine, 'delete', plural(ids.length, 'link'));
    // v2.6.2 (owner): Ctrl+Z brings the links back, Ctrl+Shift+Z deletes them again (until the page is reloaded); the toast's Undo uses the same entry
    const entry = pushUndo({ label: `deleted ${plural(ids.length, 'link')}`, undo: () => engine.restoreLinks(ids), redo: () => engine.deleteLinks(ids) });
    toast(`Deleted ${plural(ids.length, 'link')}.`, { duration: 7000, many: ids.length > 1, action: { label: 'Undo', onClick: async () => { await undoEntry(entry); } } });
    return ids.length;
  }
};

/** v2.6.2 (owner): ONE row for Point up and Point down: [-] points [+]. The number is read from the engine after every press, so it changes right there (no toast).
 *  A blocked link has 0 points and both buttons are disabled; the floor and the cap disable the matching button. Used by the link menu and the Preview bar. */
export function pointsStepper(engine, id, { compact = false, link = null } = {}) {
  const num = h('span', { class: 'pts-n', 'aria-live': 'polite' });
  const minus = h('button', { type: 'button', class: 'pts-b', 'aria-label': 'Point down', 'data-tip': 'Point down (-20)' }, icon('minus', { size: 18 }));
  const plus = h('button', { type: 'button', class: 'pts-b', 'aria-label': 'Point up', 'data-tip': 'Point up (+20)' }, icon('plus', { size: 18 }));
  // v2.6.8 (owner): a tap on the number turns it into a small box: type 1 to 1000, Enter or tap away saves, Esc cancels
  const numBtn = h('button', { type: 'button', class: 'pts-num', 'aria-label': 'Set points', 'data-tip': 'Type the points (1 to 1000)' }, icon('points', { size: 14 }), num);
  const mid = h('span', { class: 'pts-mid' }, numBtn);
  const root = h('div', { class: ['pts', compact && 'is-compact'], role: 'group', 'aria-label': 'Points' }, minus, mid, plus);
  const editNumber = () => {
    const l = (engine.getLink && engine.getLink(id)) || link; if (!l || l.bl) return;
    const input = h('input', { class: 'pts-in', type: 'text', inputmode: 'numeric', maxlength: '4', autocomplete: 'off', placeholder: '1 to 1000', 'aria-label': 'Points, 1 to 1000', value: String(P.pointsOf(l)) });
    let closed = false;
    const finish = async (save) => {
      if (closed) return; closed = true;
      const n = parseInt(input.value, 10);
      mid.replaceChildren(numBtn);
      if (save && Number.isFinite(n)) await bulk.setPoints(engine, [id], n);
      paint();
    };
    input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 4); });
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', (e) => e.stopPropagation());
    mid.replaceChildren(input); input.focus(); input.select();
  };
  numBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); editNumber(); });
  const paint = () => { const l = (engine.getLink && engine.getLink(id)) || link; if (!l) return; num.textContent = String(P.pointsOf(l)); minus.disabled = !P.canDislike(l); plus.disabled = !P.canLike(l); numBtn.disabled = !!l.bl; root.classList.toggle('is-blocked', !!l.bl); };
  const step = (fn) => async (e) => { e.preventDefault(); e.stopPropagation(); await fn(engine, [id]); paint(); };
  minus.addEventListener('click', step(bulk.dislike)); plus.addEventListener('click', step(bulk.like));
  paint();
  const off = engine.subscribe && engine.subscribe((ev) => { if (!root.isConnected) { off && off(); return; } if (ev.type === 'change' && (ev.links || []).includes(id)) paint(); });
  root.paint = paint;
  return root;
}

/** v2.2.1: shorter menu in four groups (v2.2.2: separated by plain rules, no group names). "Open in new tab" moved next to the three dots (and the row itself opens the link) and "Select" left the
 *  menu because the folder page has a select button. Edit title and Edit tags became Edit link plus Tags. */
export function linkMenuItems({ engine, link: l }) {
  const ids = [l.id];
  return [
    // v2.6.3 (owner): the Points row (point down, the number, point up) is the FIRST row of the menu
    { label: 'Points', node: h('div', { class: 'pop-row' }, h('span', { class: 'pop-row-l', text: 'Points' }), pointsStepper(engine, l.id, { link: l })) },
    { separator: true },
    { label: 'Edit link', icon: 'edit', onSelect: () => bulk.editLink(engine, ids) },
    // ! Removed in v2.6.8 (owner): "Add tags" / "Edit tags" left this menu; Edit link already has the tags field.
    { label: 'Copy URL', icon: 'copy', tick: 'Copied', onSelect: () => copyText(l.url) },   // v2.6.3: no toast, the item shows a tick
    // v2.6.8 (owner): Blur / Unblur right in the link menu (the same personal choice as Details > Sensitive content, kept in the account)
    ...(ids.length === 1 ? [blurItem(engine, l)] : []),
    { separator: true },
    { label: l.pn ? 'Unpin' : 'Pin to top', icon: l.pn ? 'pin-off' : 'pin', onSelect: () => bulk.pin(engine, ids) },
    { label: l.fv ? 'Remove from favourites' : 'Add to favourites', icon: l.fv ? 'heart-off' : 'heart', onSelect: () => bulk.favourite(engine, ids) },
    savedOn() && { label: l.rl ? SAVE_OFF : SAVE_ON, icon: l.rl ? 'clock-x' : 'clock', onSelect: () => bulk.readLater(engine, ids) },   // v2.6.12: hidden while Save for later is off (Settings)
    { label: l.bl ? 'Unblock from Random' : 'Block from Random', icon: l.bl ? 'unblock' : 'block', onSelect: () => bulk.block(engine, ids) },
    // v2.6.8 (owner): "Check link" is gone from this menu; Fetch details (the same action as the folder menu) replaces it
    { label: 'Fetch details', icon: 'cloud-down', onSelect: () => import('./fetch-missing.js').then((m) => import('../../core/app-data.js').then((d) => m.runFetchDetails({ engine, queue: d.getQueue(), ids, title: 'Fetching details' }))) },
    { separator: true },
    { label: 'Move to folder', icon: 'move-folder', onSelect: () => bulk.move(engine, ids) },
    { label: 'Copy to folder', icon: 'copy-folder', onSelect: () => bulk.copy(engine, ids) },
    { separator: true },
    { label: 'Delete', icon: 'trash', danger: true, onSelect: () => bulk.remove(engine, ids) }
  ].filter(Boolean);
}

/** v2.6.8: the menu item for the person's own blur choice. It reads the lists lazily (this file is loaded early) and flips the choice: a blurred or listed link gets "Unblur" (Do not blur), any other "Blur". */
function blurItem(engine, l) {
  const blurred = sensFlagsOf(l) !== '';
  return {
    label: blurred ? 'Unblur' : 'Blur', icon: blurred ? 'eye' : 'eye-off',
    onSelect: async () => {
      const [lists, rep] = await Promise.all([import('../../core/sensitive-lists.js'), import('../../core/sensitive-reports.js')]);
      const now = lists.flagsOf(l) !== '';
      await rep.setOverride({ link: l, value: now ? 's' : 'b', adapter: engine.adapter || null, uid: engine.uid || '' });
      lists.announceSensChange();
    }
  };
}
