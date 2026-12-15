/**
 * Linkivo — js/features/library/recycle-bin-page.js  (v2.2.0)
 * Purpose: /settings/recycle-bin — deleted folders and links, grouped by day, kept 15 days. Search, multi-select, Restore, Delete forever, Empty.
 *          A folder deleted together with its links is one row (restoring it brings the links back). Items older than 15 days are purged when the app opens.
 * v2.2.1: the selection bar is a dock (always fixed at the bottom), keyboard shortcuts (Ctrl+A, Esc, Delete, R, / and ?), a refresh icon on wide screens.
 * Page module: mount(container, ctx) -> unmount
 */
import { pickTile, faviconFace, syncPick } from '../../ui/pick-tile.js';
import { selBarContent } from '../../ui/sel-bar.js';   // v2.2.2
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { emptyState } from '../../ui/empty-state.js';
import { confirmDialog } from '../../ui/confirm.js';
import { createVirtualList } from '../../ui/virtual-list.js';
import { createPager } from '../../ui/paged.js';
import { mountDock } from '../../ui/dock.js';
import { refreshButton } from '../../ui/refresh-button.js';
import { registerShortcuts } from '../../core/shortcuts.js';
import { openShortcutHelp } from '../../ui/shortcut-help.js';
import { loadCss } from '../../core/css-loader.js';
import { getEngine } from '../../core/app-data.js';
import { plural, relativeTime } from '../../core/format.js';
import { logActivity } from '../../core/activity.js';
import { folderTile, linkTitle, faviconUrl } from './folder-style.js';
import { createSelGuard } from '../../ui/sel-guard.js';   // v2.6.5: Back / header back / Esc / reload ask before a selection is dropped
import { attachLongPress } from '../../ui/long-press.js';   // v2.6.5: long-press a row on a phone = select it
import { skeletonRows, createSkelGate, dataWaiting } from '../../ui/skeleton.js';   // v2.6.9; v2.6.10: minimum skeleton time, then a fade
import { watchSticky } from '../../ui/sticky-fade.js';   // v2.6.9: soft fade under the fixed header while stuck
import { attachTouchRange } from '../../ui/touch-range.js';   // v2.7.0
import { attachDragSelect } from '../../ui/drag-select.js';   // v2.6.9 (owner item 7)
import { softIn } from '../../ui/motion.js';   // v2.6.9
import { log } from '../../core/logger.js';

const DAY = 86400000, KEEP_DAYS = 15;
export const daysLeft = (del, now = Date.now()) => Math.max(0, KEEP_DAYS - Math.floor((now - del) / DAY));
export function dayGroup(del, now = Date.now()) { const d = Math.floor((now - del) / DAY); return d < 1 ? 'Today' : d < 2 ? 'Yesterday' : d < 7 ? 'This week' : 'Earlier'; }

/** Rows of the bin: folders first-class; links only when they were deleted on their own (or their folder was deleted at another time). */
export function binItems(engine) {
  const gone = engine.listLinks({ deleted: true });
  // v2.6.13 (owner: a binned folder showed 0 links): the stored count `lc` counts LIVE links, so it is 0 once the folder is deleted. Count what Restore would bring back instead.
  const inside = new Map();
  for (const l of gone) { const f = engine.getFolder(l.fid); if (f && f.del && f.del === l.del) inside.set(f.id, (inside.get(f.id) || 0) + 1); }
  const folders = engine.listFolders({ deleted: true }).map((f) => ({ kind: 'folder', id: f.id, del: f.del, name: f.name, rec: f, n: inside.get(f.id) || 0 }));
  const links = gone.filter((l) => { const f = engine.getFolder(l.fid); return !(f && f.del && f.del === l.del); }).map((l) => ({ kind: 'link', id: l.id, del: l.del, name: linkTitle(l), rec: l }));
  return [...folders, ...links].sort((a, b) => b.del - a.del);
}

export async function mount(container, ctx) {
  if (!getEngine()) { container.appendChild(h('div', { class: 'page' }, emptyState({ art: 'lost', title: 'Your data is not ready', text: 'Wait a moment and try again, or reload the app.', actions: [{ label: 'Open library', href: '/library', primary: true }] }))); return () => {}; }
  await loadCss('/css/pages/library.css'); await loadCss('/css/pages/data.css');
  const engine = getEngine(), scroller = document.getElementById('page-root') || document.scrollingElement;
  const st = { q: '', sel: new Set(), rows: [] };
  const page = h('div', { class: 'page bin page-enter' }); container.appendChild(page);
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search the Recycle Bin', 'aria-label': 'Search the Recycle Bin', autocomplete: 'off' });
  const sub = h('p', { class: 'page-sub' }), body = h('div', { class: 'fp-body' }), bar = h('div', { class: 'selbar', role: 'toolbar', 'aria-label': 'Selected items', hidden: true });
  const emptyBtn = h('button', { type: 'button', class: 'btn btn-sm btn-danger bin-empty', 'aria-label': 'Empty bin', on: { click: emptyBin } }, icon('trash', { size: 16 }), h('span', { class: 'bin-empty-t', text: 'Empty bin' }));
  // v2.6.2 (owner): on a small screen the caption used to drop to a row of its own under the arrow; it now sits right under the title, and Empty bin shrinks to an icon
  page.append(h('header', { class: 'page-head is-stack' }, h('div', { class: 'lib-headrow bin-headrow' }, h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Back to settings', on: { click: () => { if (st.sel.size) { guard.ask(); return; } ctx.router.navigate('/settings'); }   /* v2.6.5: back closes a selection first */ } }, icon('arrow-left', { size: 20 })), h('div', { class: 'bin-titles' }, h('h1', { class: 'page-title', text: 'Recycle Bin' }), sub), refreshButton(), emptyBtn)),
    h('div', { class: 'fp-tools' }, h('div', { class: 'fp-search' }, icon('search', { size: 18 }), search)), body);
  const unDock = mountDock(bar);
  let vl = null, lastQ = '';
  const pager = createPager({ scroller, noun: 'items', onGrow: () => update() });
  const guard = createSelGuard({ count: () => st.sel.size, drop: () => { st.sel.clear(); paintBar(); patchSel(); }, noun: 'item', back: () => { if (typeof history !== 'undefined') history.back(); } });   // v2.6.7: Back asks, then goes back; v2.6.5 (owner items 11, 49): this page is "selecting" while at least one row is ticked
  let rangeBase = new Set();
  const range = attachTouchRange(body, { selector: '.bin-row', scroller, indexOfId: (id) => st.rows.findIndex((x) => x.id === id), onRange: (a, b) => { st.sel = new Set([...rangeBase, ...st.rows.slice(Math.min(a, b), Math.max(a, b) + 1).filter((x) => x.kind).map((x) => x.id)]); paintBar(); patchSel(); } });   // v2.7.0
  const stopHold = attachLongPress(body, { selector: '.bin-row', onPress: (row) => { const r = st.rows.find((x) => x.id === row.dataset.id); if (r && r.kind) { st.sel.add(r.id); rangeBase = new Set(st.sel); range.begin(row); paintBar(); patchSel(); } } });   // v2.6.5 (owner)   // v2.4.3: 100 rows at a time

  const pick = () => { const folderIds = [], linkIds = []; for (const r of st.rows) if (st.sel.has(r.id) && r.kind) (r.kind === 'folder' ? folderIds : linkIds).push(r.id); return { folderIds, linkIds }; };
  /** v2.6.7 (owner): Restore asks first when it comes from the selection bar (many items), a single row's restore icon does not. Both end with an Undo toast: one item uses the person's Toast time,
   *  several items stay at least 5 seconds. Undo puts the items back into the bin (their 15 days start again). */
  async function restoreIds(folderIds, linkIds, { ask = false } = {}) {
    const parentFolders = new Set();
    for (const id of linkIds) { const l = engine.listLinks({ deleted: true }).find((x) => x.id === id); const f = l && engine.getFolder(l.fid); if (f && f.del && !folderIds.includes(f.id)) parentFolders.add(f.id); }
    const n = folderIds.length + linkIds.length; if (!n) return;
    if (ask && !(await confirmDialog({ title: `Restore ${plural(n, 'item')}?`, message: parentFolders.size ? 'Their deleted folder comes back too.' : 'They go back to where they were.', confirmLabel: 'Restore' }))) return;
    const foldersBack = [...folderIds, ...parentFolders];
    if (foldersBack.length) await engine.restoreFolders(foldersBack);
    if (linkIds.length) await engine.restoreLinks(linkIds);
    await logActivity(engine, 'restore', `${folderIds.length} folders, ${linkIds.length} links`);
    st.sel.clear(); update();
    toast(`Restored ${plural(n, 'item')}${parentFolders.size ? ' and their folder' : ''}.`, { many: n > 1, action: { label: 'Undo', onClick: async () => { if (linkIds.length) await engine.deleteLinks(linkIds); if (foldersBack.length) await engine.deleteFolders(foldersBack); update(); } } });
  }
  async function restore() { const { folderIds, linkIds } = pick(); return restoreIds(folderIds, linkIds, { ask: true }); }
  const restoreOne = (r) => restoreIds(r.kind === 'folder' ? [r.id] : [], r.kind === 'link' ? [r.id] : []);
  async function purge(all = false) {
    const { folderIds, linkIds } = all ? { folderIds: st.rows.filter((r) => r.kind === 'folder').map((r) => r.id), linkIds: st.rows.filter((r) => r.kind === 'link').map((r) => r.id) } : pick();
    return purgeIds(folderIds, linkIds, all);
  }
  /** v2.6.2 (owner): every row has its own Delete forever icon; it uses the same confirm and the same work as the bar. */
  async function purgeIds(folderIds, linkIds, all = false) {
    const n = folderIds.length + linkIds.length; if (!n) return;
    if (!(await confirmDialog({ title: all ? 'Empty the Recycle Bin?' : `Delete ${plural(n, 'item')} forever?`, message: 'This can not be undone.', confirmLabel: 'Delete forever', danger: true }))) return;
    if (folderIds.length) await engine.purgeFolders(folderIds); if (linkIds.length) await engine.purgeLinks(linkIds);
    await logActivity(engine, all ? 'empty-bin' : 'delete', `${n} items deleted forever`); toast(`Deleted ${plural(n, 'item')} forever.`); st.sel.clear(); update();
  }
  const purgeOne = (r) => purgeIds(r.kind === 'folder' ? [r.id] : [], r.kind === 'link' ? [r.id] : []);
  async function emptyBin() { await purge(true); }

  const row = (r) => {
    if (r.head) return h('div', { class: 'bin-head', role: 'presentation', text: r.head });
    const on = st.sel.has(r.id), f = r.kind === 'folder';
    // v2.4.2 (owner): the picture of a row becomes the check box on hover (ui/pick-tile.js), like the folder lists; a click anywhere on the row toggles it
    const toggle = () => { st.sel.has(r.id) ? st.sel.delete(r.id) : st.sel.add(r.id); paintBar(); patchSel(); };   // v2.6.3: patched in place, no blink
    const face = f ? folderTile(r.rec, 32) : faviconFace(r.rec.host, faviconUrl(r.rec.host));
    // v2.6.7 (owner): a deleted FOLDER row looks different from a link row (a folder card: coloured tile, bold name, "Folder" tag and how many links come back); the icons are side by side: Restore, Delete forever
    const acts = h('span', { class: 'bin-acts' },
      h('button', { type: 'button', class: 'icon-btn is-sm bin-res', 'aria-label': `Restore ${r.name}`, 'data-tip': 'Restore', on: { click: (e) => { e.stopPropagation(); restoreOne(r); } } }, icon('restore', { size: 18 })),
      h('button', { type: 'button', class: 'icon-btn is-sm bin-del', 'aria-label': `Delete ${r.name} forever`, 'data-tip': 'Delete forever', on: { click: (e) => { e.stopPropagation(); purgeOne(r); } } }, icon('trash', { size: 18 })));
    return h('div', { class: ['bin-row', 'pk-row', f && 'is-folder', on && 'is-selected'], role: 'listitem', 'data-id': r.id, on: { click: toggle } },   /* v2.6.10 (owner): the address is the browser's own HTML tooltip again, like the folder page (it sits on the name area below, so the Restore / Delete buttons never show two tooltips). ! old (v2.6.8): 'data-tip' on the row */
      pickTile({ face, on, selecting: false, label: `Select ${r.name}`, onToggle: toggle }),   // v2.6.2 (owner): site icons stay icons while others are ticked; the box shows on hover and on ticked rows only
      h('span', Object.assign({ class: 'ltext' }, f ? {} : { title: r.rec.url || null, 'data-native-title': '' }), h('span', { class: 'ltitle' }, f ? h('span', { class: 'bin-kind', text: 'Folder' }) : null, h('span', { class: 'bin-name', text: r.name })), h('span', { class: 'lsub', text: f ? `${plural(r.n, 'link')} inside  \u00b7  ${relativeTime(r.del)}` : `${r.rec.host || 'Link'}  \u00b7  ${relativeTime(r.del)}` })),
      h('span', { class: ['badge', daysLeft(r.del) <= 2 && 'is-warn'], text: `${daysLeft(r.del)} d left` }), acts);
  };
  function patchSel() { if (!vl) return; for (const row of vl.el.querySelectorAll('.bin-row')) { const on = st.sel.has(row.dataset.id); row.classList.toggle('is-selected', on); syncPick(row.querySelector('.pk'), { on, selecting: false }); } }
  function paintBar() {
    const n = st.sel.size; emptyBtn.disabled = n > 0; emptyBtn.title = n > 0 ? 'Clear the selection to empty the bin' : ''; bar.hidden = n === 0; page.classList.toggle('has-dock', n > 0); if (n > 0) guard.start(); else guard.stop(); if (!n) return;
    const pickable = st.rows.filter((r) => r.kind), allOn = pickable.length > 0 && pickable.length === st.sel.size;
    // v2.2.2: icon based like the folder page (ui/sel-bar.js): count pill in the corner, select all as an icon, Restore and Delete forever as icons
    bar.replaceChildren(...selBarContent({
      count: n, allOn, closeLabel: 'Clear selection', onClose: () => { st.sel.clear(); paintBar(); patchSel(); },
      onAll: () => { st.sel = new Set(allOn ? [] : pickable.map((r) => r.id)); paintBar(); patchSel(); },
      actions: [{ icon: 'restore', label: 'Restore', onClick: restore }, { icon: 'trash', label: 'Delete forever', danger: true, onClick: () => purge(false) }]
    }));
  }
  /** v2.6.9 (owner): a failure while the list is built shows a placeholder with Reload in the list area; the header, the search and the filters stay. */
  const gate = createSkelGate(); let gateT = 0;   // v2.6.10 (owner): no blink when the first data arrives
  function update() {
    try { updateCore(); } catch (e) {
      log.warn('bin', 'list failed', String(e && e.message || e));
      try { vl?.destroy(); } catch { /* ignore */ } vl = null;
      body.replaceChildren(emptyState({ art: 'lost', title: 'The Recycle Bin could not load', text: 'Something went wrong while showing it.', actions: [{ label: 'Reload', primary: true, onClick: () => update() }] }));
    }
  }
  function updateCore() {
    const all = binItems(engine), q = st.q.trim().toLowerCase(), shown = all.filter((r) => !q || r.name.toLowerCase().includes(q) || (r.rec.url || '').toLowerCase().includes(q));
    sub.textContent = all.length ? `${plural(all.length, 'item')}. Items are deleted forever after ${KEEP_DAYS} days.` : `Deleted folders and links stay here for ${KEEP_DAYS} days.`; emptyBtn.hidden = !all.length;
    const rows = []; let last = '';
    for (const r of shown) { const g = dayGroup(r.del); if (g !== last) { rows.push({ head: g }); last = g; } rows.push(r); }
    if (st.q !== lastQ) { lastQ = st.q; pager.reset(); }
    pager.setTotal(rows.length);
    st.rows = rows; for (const id of [...st.sel]) if (!shown.some((r) => r.id === id)) st.sel.delete(id);
    paintBar();
    if (!all.length && dataWaiting(engine)) { gate.shown(); vl?.destroy(); vl = null; body.replaceChildren(skeletonRows('bin', 5)); return; }   // v2.6.9: the account is still loading
    { const w = gate.wait(); if (w) { clearTimeout(gateT); gateT = setTimeout(update, w); return; } }   // v2.6.10: keep the skeleton a moment
    if (gate.reveal()) softIn(body, { from: 0, ms: 320 });   // v2.6.10: the content eases in
    if (!shown.length) { vl?.destroy(); vl = null; body.replaceChildren(emptyState({ art: 'library', title: all.length ? 'Nothing matches' : 'The Recycle Bin is empty', text: all.length ? 'Try another word.' : 'Deleted folders and links wait here, so a mistake is never final.' })); return; }
    if (!vl) { body.replaceChildren(); vl = createVirtualList({ scroller, rowHeight: 56, render: row, same: (a, b) => (a.head ? a.head === b.head : a.rec === b.rec && a.n === b.n && a.del === b.del) }); vl.el.setAttribute('role', 'list'); body.appendChild(vl.el); body.appendChild(pager.el); }   // v2.6.9: `same` = binItems() builds new objects every time; the SAME record is the same row (no rebuild)
    vl.setItems(rows.slice(0, pager.limit()));
  }
  // ---- keyboard (v2.2.1) ----
  const keys = [
    { keys: 'mod+a', desc: 'Select everything', run: () => { st.sel = new Set(st.rows.filter((r) => r.kind).map((r) => r.id)); paintBar(); patchSel(); } },
    { keys: 'escape', desc: 'Clear the selection (asks first)', run: () => { if (st.sel.size) guard.ask(); } },
    { keys: 'delete', desc: 'Delete the selected items forever', run: () => { if (st.sel.size) purge(false); } },
    { keys: 'r', desc: 'Restore the selected items', run: () => { if (st.sel.size) restore(); } },
    { keys: 'backspace', desc: 'Back to Settings', run: () => ctx.router.navigate('/settings') },
    { keys: '/', desc: 'Search the Recycle Bin', run: () => search.focus() },
    { keys: 'mod+f', desc: 'Search the Recycle Bin', run: () => search.focus() },
    { keys: '?', desc: 'Show these shortcuts', run: () => openShortcutHelp(keys) }
  ];
  const offKeys = registerShortcuts(keys);
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape') { search.value = ''; st.q = ''; search.blur(); update(); } });
  let t = 0; search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = search.value; update(); }, 120); });
  let raf = 0; const off = engine.subscribe((e) => { if (e.type === 'change' || (e.type === 'sync' && !vl)) { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); } });
  const stopSticky = watchSticky(page.querySelector('.page-head'), scroller);   // v2.6.9
  // v2.6.9 (owner item 7): PC drag-rectangle select (day headings are skipped, only deleted links and folders can be picked)
  let dsBase = new Set();
  const stopDrag = attachDragSelect({ area: body, outer: scroller, host: () => vl && vl.el, scroller, canStart: () => !!vl && st.rows.some((r) => r.kind),
    hitTest: (r) => (vl ? vl.hitClient(r) : []).map((i) => st.rows[i]).filter((x) => x && x.kind).map((x) => x.id),
    onStart: () => { dsBase = new Set(st.sel); },
    onUpdate: (ids, { additive, remove }) => { st.sel = remove ? new Set([...dsBase].filter((x) => !ids.includes(x))) : additive ? new Set([...dsBase, ...ids]) : new Set(ids);   // v2.6.10: Alt + drag unselects
    paintBar(); patchSel(); },
    onEnd: ({ cancelled }) => { if (cancelled) st.sel = new Set(dsBase); paintBar(); patchSel(); } });
  update();
  inPlace = () => { vl?.refresh(); update(); softIn(body, { from: 0.3, ms: 280 }); return true; };   // v2.6.9: refresh repaints the list only
  return () => { inPlace = null; clearTimeout(gateT); stopSticky(); stopDrag(); guard.stop(); stopHold(); range.detach(); off(); offKeys(); unDock(); cancelAnimationFrame(raf); clearTimeout(t); vl?.destroy(); pager.destroy(); };
}

let inPlace = null;   // v2.6.9: set by the mounted page
/** v2.6.9 (owner): refresh repaints only the list (header and search stay); true = done in place (core/router.js refreshCurrent). */
export async function refresh() { try { return inPlace ? inPlace() : false; } catch { return false; } }
