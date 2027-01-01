/**
 * Linkivo — js/features/library/folder-page.js  (v2.2.0, v2.2.1, v2.2.2)
 * Purpose: /folder/:fid — the links of one folder (or the virtual Favourites folder) with search, domain chips, sort, list/grid, windowed rendering
 *          for thousands of links, multi-select with a bulk bar (Undo on every change) and the folder header actions. A deleted or unknown
 *          folder shows a designed "not found" state.
 * v2.2.1: the selection bar is a dock (always fixed at the bottom), the "Show" filter uses the shared dropdown, domain chips scroll like every row,
 *          keyboard shortcuts (press ? to list them), a refresh icon on wide screens, and the link menu is the shorter grouped one.
 * v2.2.2: tab title "<name> - Folder | Linkivo"; the Show and Sort controls have the same height, on phones they share ONE row (Sort is an icon);
 *          the select icon of the header lives in the three-dot menu on phones; the selection bar is icon based (ui/sel-bar.js); a link row's favicon
 *          becomes a checkbox on hover (css) and a click on it starts selecting.
 * v2.6.5 (owner round): three-dot menu rebuilt (Refresh, Random preview, Select multiple / Rename folder, Fetch details, Add links here / Export, Delete / Folder settings), wide screens keep
 *          Add links, Random, Refresh and list/grid outside, phones only list/grid; the single "Add a link" popup is gone (Import does it); the scroll-to-top button is in <body> and shows after 700px;
 *          every domain can be reached (All sites popup); Ctrl+C / Ctrl+X / Ctrl+V between folders; Back, header back, Esc and reload ask before a selection is dropped (ui/sel-guard.js);
 *          the header three-dot becomes "Close selection" while selecting; bulk actions show Unpin / Unfavourite / ... when every picked link already has the flag; Move and Copy open the target folder.
 * Page module: mount(container, ctx) -> unmount;  refresh(ctx)
 */
import { attachLongPress } from '../../ui/long-press.js';   // v2.6.4
import { settingsShortcut } from '../../ui/settings-shortcut.js';
import { h, clear } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
// v2.6.4: unused now (the points display is public); kept so nothing else changes. ! Delete this import when nothing else needs it.
import { isAdminView } from '../../core/admin.js';
import { openMenu } from '../../ui/popover.js';
import { createSelect } from '../../ui/select.js';
import { attachScrollRow } from '../../ui/scroll-row.js';
import { mountDock } from '../../ui/dock.js';
import { selBarContent } from '../../ui/sel-bar.js';
import { flashRow, softIn } from '../../ui/motion.js';   // v2.6.3: Show in folder; v2.6.9: softIn (a refreshed or filtered list fades in)
import { skeletonRows, createSkelGate, dataWaiting, locksUnverified } from '../../ui/skeleton.js';   // v2.6.9; v2.6.10: the skeleton stays at least a moment, the content then fades in
import { fileKind, videoSource } from '../preview/preview-model.js';   // v2.6.9: photo / video / PDF filter
import { watchSticky } from '../../ui/sticky-fade.js';   // v2.6.9: soft fade below the fixed header while stuck
import { attachTouchRange } from '../../ui/touch-range.js';   // v2.7.0 (owner): hold and drag to select many on a touch screen
import { attachDragSelect } from '../../ui/drag-select.js';   // v2.6.9 (owner item 7): drag a rectangle with the mouse
import { refreshButton } from '../../ui/refresh-button.js';   // v2.6.3
import { refreshApp } from '../../core/refresh.js';   // v2.5.3: the three-dot menu Refresh uses the app-wide refresh
import { createPager } from '../../ui/paged.js';
import { registerShortcuts } from '../../core/shortcuts.js';
import { openShortcutHelp } from '../../ui/shortcut-help.js';
import { emptyState } from '../../ui/empty-state.js';
import { toast } from '../../ui/toast.js';
import { confirmDialog } from '../../ui/confirm.js';   // v2.6.8
import { createVirtualList } from '../../ui/virtual-list.js';
import { loadCss } from '../../core/css-loader.js';
import { getEngine, getQueue, recordOpen } from '../../core/app-data.js';
import { plural } from '../../core/format.js';
import { log } from '../../core/logger.js';
import { isEnabled } from '../../core/flags.js';
import { FAV_ID, SAVED_ID, favouritesFolder, savedFolder, colorOf, folderTile } from './folder-style.js';
import { savedOn } from './saved-prefs.js';
import { openRemoveViewed } from './saved-later.js';
import { createLinkRow, patchRowSelection, patchRow, cardLayout, ROW_HEIGHT } from './link-row.js';   // v2.6.9: patchRow = a flag change updates one icon
import { clipTitle } from '../../core/page-meta.js';
import { linkMenuItems, bulk, openInPreview, openLink, moveLinksTo, copyLinksTo, SAVE_ON, SAVE_OFF } from './link-actions.js';
import { runFetchDetails } from './fetch-missing.js';   // v2.6.10: the old runFetchMissing / runRefreshDetails are deleted (nothing used them)
import { setPreviewQueue } from '../preview/preview-queue.js';   // v2.6.0
import { renameFolderTo, deleteFolder } from './folder-actions.js';   // v2.6.5: the folder page has its own, shorter menu; v2.6.7: renaming is inline (no popup)
import { createSelGuard } from '../../ui/sel-guard.js';   // v2.6.5
import { willOpenTarget } from './link-actions.js';   // v2.6.7
import { openDomainPicker } from './domain-picker.js';   // v2.6.5
import { setClip, liveClip, clearClip } from './link-clip.js';   // v2.6.5
import { pref, setPref, LIB } from './lib-prefs.js';
import { prefs as prefsStore } from '../../core/local-prefs.js';   // v2.5.7: live settings
import { savePageState, takePageState } from '../../core/page-state.js';   // v2.4.1: Back from a preview returns to the same filters and scroll position

/** v2.3.2 (owner): the title's font size follows its length so a long name does not crowd the header; CSS keeps at most 2 lines with an ellipsis. */
export const lenClass = (name) => { const n = [...String(name || '')].length; return n > 40 ? 'xs' : n > 25 ? 's' : n > 15 ? 'm' : 'l'; };
export const TOP_AT = 700;   // v2.6.5 (owner): the scroll-to-top button shows after 700px of scrolling (v2.6.3 used 320) and hides again inside the first 700px
const SORTS = { new: 'Newest first', old: 'Oldest first', title: 'Title A to Z', domain: 'Domain', 'pts-hi': 'Points high to low', 'pts-lo': 'Points low to high', random: 'Random' };   // v2.4.3: Random
// v2.6.13 (owner): exactly these eight (Pinned left the list: pinned links are on top anyway). vd / th / ss look at the link's stored details, the rest at the link itself.
export const SCOPES = { all: 'All links', fv: 'Favourites', rl: 'Saved for later', vd: 'Videos', th: 'With thumbnail', ss: 'With screenshot', bl: 'Blocked', dd: 'Dead links' };   // v2.3.0: dd = flagged by the link checker
const META_SCOPES = ['vd', 'th', 'ss'];
/** Pure: the ids of the links that match a detail scope. `meta` = Map id -> stored details. */
export function idsWithDetail(list, meta, scope) {
  return new Set(list.filter((l) => { const m = meta.get(l.id); if (scope === 'th') return !!(m && m.image) || fileKind(l.url) === 'photo'; if (scope === 'ss') return !!(m && m.shot); return fileKind(l.url) === 'video' || !!videoSource(l, m); }).map((l) => l.id));
}
const text = (l) => `${l.title || ''} ${l.url} ${l.host || ''} ${l.desc || ''} ${l.tags || ''} ${l.kw || ''}`.toLowerCase();

/** v2.4.3 (owner): a stable shuffle for ONE seed. The same seed gives the same order (so a list does not jump while it is edited); a new seed (a new open, a reload, Refresh)
 *  gives a new order. FNV-1a over id + seed, no Math.random inside the comparator. Pure and exported for the tests. */
export function shuffleKey(id, seed) { let x = 2166136261; const t = `${seed}:${id}`; for (let i = 0; i < t.length; i++) { x ^= t.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; }
export function sortLinks(list, sort, seed = 0) {
  // v2.2.2 (owner): pinned links are ALWAYS first, whatever the sort; the old 'folder' value (Pinned, then newest) now means plain newest
  const by = { folder: (a, b) => b.ts - a.ts, new: (a, b) => b.ts - a.ts, old: (a, b) => a.ts - b.ts, title: (a, b) => (a.title || a.host || a.url).localeCompare(b.title || b.host || b.url), domain: (a, b) => (a.host || '').localeCompare(b.host || '') || b.ts - a.ts, 'pts-hi': (a, b) => (b.pt ?? 100) - (a.pt ?? 100), 'pts-lo': (a, b) => (a.pt ?? 100) - (b.pt ?? 100), random: (a, b) => shuffleKey(a.id, seed) - shuffleKey(b.id, seed) }[sort] || ((a, b) => b.ts - a.ts);
  return [...list].sort((a, b) => (b.pn ? 1 : 0) - (a.pn ? 1 : 0) || by(a, b));
}
export function filterLinks(list, { q = '', domain = null, scope = 'all', has = null }) {
  const needle = q.trim().toLowerCase();
  return list.filter((l) => (!domain || l.host === domain) && (scope === 'all' || (has ? has.has(l.id) : !!l[scope])) && (!needle || text(l).includes(needle)));
}
/** v2.7.7 (owner: the site chips counted links the filters had hidden). Each row of chips counts what is left after every OTHER filter: a site's number follows the search, "Show" and the
 *  kind; a kind's number follows the search, "Show" and the site. Pure, tested. */
export function facetCounts(list, filters, kindOf) {
  const { domain = null, kind = null } = filters, base = filterLinks(list, { ...filters, domain: null });
  const hosts = new Map(), kinds = new Map();
  for (const l of base) {
    const k = kindOf(l);
    if (l.host && (!kind || k === kind)) hosts.set(l.host, (hosts.get(l.host) || 0) + 1);
    if (k && (!domain || l.host === domain)) kinds.set(k, (kinds.get(k) || 0) + 1);
  }
  return { hosts, kinds };
}

export async function mount(container, ctx) {
  if (!getEngine()) {   // v2.6.8 (owner): the page frame (back button, refresh) stays; only the list area says it could not load and offers Reload
    const rb = refreshButton(() => refreshApp());
    container.appendChild(h('div', { class: 'page fp' },
      h('header', { class: 'fp-head' }, h('button', { type: 'button', class: 'btn-icon fp-back', 'aria-label': 'Back to library', on: { click: () => ctx.router.navigate('/library') } }, icon('arrow-left', { size: 20 })), h('div', { class: 'fp-titles' }, h('h1', { class: 'page-title fp-name', text: 'Folder' })), h('div', { class: 'page-actions fp-actions' }, rb)),
      emptyState({ art: 'lost', title: 'The links could not load', text: 'Your data is not ready yet. Check the connection, then reload.', actions: [{ label: 'Reload', primary: true, onClick: () => refreshApp() }, { label: 'Open library', href: '/library' }] })));
    return () => {};
  }
  await loadCss('/css/pages/library.css');
  const engine = getEngine(), queue = getQueue(), router = ctx.router;
  const fid = ctx.params.fid, isFav = fid === FAV_ID, isSaved = fid === SAVED_ID, isVirt = isFav || isSaved;   // v2.6.12: Favourites and Saved for later are virtual folders (no rename, no add, no paste)
  if (isSaved && !savedOn()) { ctx.router.navigate('/library', { replace: true }); return () => {}; }   // Save for later is off in Settings: its folder is not there
  const scroller = document.getElementById('page-root') || document.scrollingElement;
  const st = { cut: new Set(), q: '', domain: null, scope: 'all', sort: pref(LIB.fsort) === 'folder' ? 'new' : pref(LIB.fsort), view: pref(LIB.fview), selecting: ctx.query.select === '1', selected: new Set(), last: -1, rows: [], seed: Math.random().toString(36).slice(2), limitKey: '', kind: null, clipSig: null, chipSig: '', headSig: '', ids: new Set(), skel: false, painted: false, fade: false };   // v2.6.9: clipSig = the picks right after Ctrl+C / Ctrl+X (no question while they are unchanged); chipSig / headSig = nothing to repaint; ids = this folder's links (which data changes concern it)
  // v2.4.1 (owner): after Back or Forward the folder comes back as it was left (search, domain row, scope, sort, view and scroll); a fresh visit starts clean
  const stateKey = `folder:${isFav ? 'fav' : isSaved ? 'saved' : fid}`;
  const saved = takePageState(stateKey, { pop: ctx.pop === true });
  // v2.7.9 (owner): the random order is part of the page too: closing a preview shows the same order; only leaving, Refresh or a reload shuffles again
  if (saved) Object.assign(st, { q: saved.q, domain: saved.domain, scope: saved.scope, sort: saved.sort, view: saved.view, seed: saved.seed || st.seed });
  const pager = createPager({ scroller, noun: 'links', endText: 'End of list', onGrow: () => update() });   // v2.6.3 (owner): a muted "End of list" under the last link   // v2.4.3: 100 links at a time, the next 100 while scrolling
  if (saved && saved.limit) { st.limitKey = [saved.q, saved.domain, saved.scope, saved.sort].join('|'); pager.setLimit(saved.limit); }
  reshuffle = () => { st.seed = Math.random().toString(36).slice(2); if (st.sort === 'random') update(); };
  const sourceLinks = () => (isFav ? engine.listLinks().filter((l) => l.fv) : isSaved ? engine.listLinks().filter((l) => l.rl) : engine.listLinks({ fid }));
  const folder = () => (isFav ? favouritesFolder(sourceLinks().length) : isSaved ? savedFolder(sourceLinks().length) : engine.getFolder(fid));
  const page = h('div', { class: 'page fp page-enter' });
  container.appendChild(page);

  if (!folder() || folder().del) { page.append(h('header', { class: 'page-head' }, h('h1', { class: 'page-title', text: 'Folder not found' })), emptyState({ art: 'lost', title: 'This folder does not exist', text: 'It may have been deleted. Deleted folders stay in the Recycle Bin for 15 days.', actions: [{ label: 'Open library', href: '/library', primary: true }, { label: 'Open Recycle Bin', href: '/settings/recycle-bin' }] })); return () => {}; }

  // ---- static parts ---------------------------------------------------------------------------------------------------
  // v2.6.7 (owner): the folder is renamed INLINE: a small pencil after the title swaps the title for an input in the same place (Enter or a tap elsewhere saves, Esc cancels). The menu item is gone.
  const title = h('h1', { class: 'page-title fp-name' }), sub = h('p', { class: 'fp-sub', 'aria-live': 'polite' }), tile = h('span', { class: 'fp-tile' });
  const renameInput = h('input', { class: 'input fp-rename', type: 'text', maxlength: '80', placeholder: 'Folder name', 'aria-label': 'Folder name', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', hidden: true });
  const editBtn = h('button', { type: 'button', class: 'btn-icon fp-edit', 'aria-label': 'Rename folder', 'data-tip': 'Rename folder' }, icon('edit', { size: 16 }));
  // v2.6.10: the pencil is a child of the title (so it follows the last letter, also on a second line). When the 2-line clamp would hide it (a very long name) it is parked beside the title.
  // A title that wraps gets `is-wrap` (css shrinks it a little on phones). Measured with the class removed first, so the result never flips between frames.
  const titleRow = h('div', { class: 'fp-trow' }, title, renameInput);
  const placeEdit = () => {
    if (isVirt || !title.isConnected) return;
    // v2.6.12 (owner): on a small device the title is ONE line with an ellipsis and the pencil stays on that same line, beside the title (inside it the ellipsis would hide it)
    if (typeof matchMedia === 'function' && matchMedia('(max-width: 899px)').matches) { title.classList.remove('is-wrap'); if (editBtn.parentNode !== titleRow) titleRow.insertBefore(editBtn, renameInput); return; }
    title.classList.remove('is-wrap'); if (editBtn.parentNode !== title) title.append(editBtn);
    const lh = typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(title).lineHeight) || 0 : 0;
    if (title.scrollHeight > title.clientHeight + 2) titleRow.insertBefore(editBtn, renameInput);
    else if (lh && title.clientHeight > lh * 1.5) title.classList.add('is-wrap');
  };
  const roEdit = typeof ResizeObserver === 'function' ? new ResizeObserver(() => requestAnimationFrame(placeEdit)) : null;
  let renaming = false;
  // v2.6.10 (owner): the title stays in the layout (hidden by css `.is-renaming`) and the input is laid OVER the row, so the input's border never changes the header height.
  // ! old: title.hidden = true / false (the row shrank to the input's own height)
  const stopRename = () => { renaming = false; renameInput.hidden = true; titleRow.classList.remove('is-renaming'); editBtn.hidden = isVirt; };
  // v2.6.11 (owner): the rename field copies the title's CURRENT size and weight (the title shrinks for long names and grows on wide screens), so the text does not jump when it turns into a field.
  const startRename = () => { const f = folder(); if (!f || isVirt || renaming) return; renaming = true; renameInput.value = f.name;
    try { const cs = getComputedStyle(title); if (cs.fontSize) renameInput.style.fontSize = cs.fontSize; if (cs.fontWeight) renameInput.style.fontWeight = cs.fontWeight; } catch { /* the css sizes are enough */ }
    titleRow.classList.add('is-renaming'); editBtn.hidden = true; renameInput.hidden = false; renameInput.focus(); renameInput.select(); };
  const saveRename = async () => { if (!renaming) return; const f = folder(); const v = renameInput.value; renaming = false; if (f) await renameFolderTo(engine, f, v); stopRename(); paintHead(); };
  editBtn.addEventListener('click', startRename);
  renameInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); saveRename(); } else if (e.key === 'Escape') { e.preventDefault(); stopRename(); } });
  renameInput.addEventListener('blur', () => { if (renaming) saveRename(); });
  if (isVirt) editBtn.hidden = true;
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search in this folder', 'aria-label': 'Search in this folder', autocomplete: 'off' });
  const scopeSel = createSelect({ options: Object.entries(SCOPES).filter(([value]) => value !== 'rl' || savedOn()).map(([value, label]) => ({ value, label })), value: 'all', label: 'Show', onChange: (v) => { st.scope = v; update(); } });
  scopeSel.classList.add('fp-scope'); if (saved) { scopeSel.setValue(st.scope); search.value = st.q; }
  const sortBtn = createSelect({ options: Object.entries(SORTS).map(([value, label]) => ({ value, label })), value: st.sort || 'new', label: 'Sort links', lead: 'sort', compact: true, align: 'end', onChange: (v) => { st.sort = v; if (v === 'random') st.seed = Math.random().toString(36).slice(2); setPref(LIB.fsort, v); update(); } });
  sortBtn.classList.add('fp-sort');
  const chips = h('div', { class: 'fp-chips fade-x', role: 'toolbar', 'aria-label': 'Filter by domain' });
  const chipRow = h('div', { class: 'fp-chiprow' }, chips);
  const info = h('div', { class: 'fp-info', role: 'status' });
  const viewBtn = h('button', { type: 'button', class: 'btn-icon fp-view', 'aria-label': 'Switch view' });   // v2.4.1: on phones this icon is hidden and the same action lives in the three-dot menu
  const refreshBtn = refreshButton(() => { reshuffle && reshuffle(); return refreshApp(); });   // wide screens only (phones pull down to refresh)
  // ! Not shown since v2.6.3: the select icon left the header (the three-dot menu has "Select multiple"). The element stays because the selecting code keeps its state in it.
  const selBtn = h('button', { type: 'button', class: 'btn-icon fp-sel', 'aria-label': 'Select links', 'aria-pressed': 'false' }, icon('check-square', { size: 20 }));
  const moreBtn = h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'More actions', 'aria-haspopup': 'menu' }, icon('more-h', { size: 20 }));
  const bar = h('div', { class: 'selbar', role: 'toolbar', 'aria-label': 'Selected links', hidden: true });
  const body = h('div', { class: 'fp-body' });
  // v2.6.5 (owner item 12): while selecting, the three-dot button is replaced by this one. It asks first when something is picked (the three-dot was in the same place and is easy to tap by habit).
  const closeSelBtn = h('button', { type: 'button', class: 'btn btn-sm fp-closesel', 'aria-label': 'Close selection', 'data-tip': 'Close selection', hidden: true, on: { click: () => guard.ask() } }, icon('select-off', { size: 18 }), h('span', { class: 'fp-closesel-t', text: 'Close' }));   // v2.6.7: a labelled button on wide screens (the owner saw an unclear icon there), icon only on phones
  // v2.6.5 (owner item 2): the single \"Add a link\" popup is deleted; every way to add links opens the Import popup for this folder
  const openImportHere = () => { if (!isVirt) import('../import/import-sheet.js').then((m) => m.openImport({ engine, router, fid })); };
  const guard = createSelGuard({ count: () => st.selected.size, drop: () => setSelecting(false), noun: 'link', skipAsk: () => st.clipSig !== null && st.clipSig === [...st.selected].sort().join('|'), back: () => { if (typeof history !== 'undefined') history.back(); } });   // v2.6.7: Back asks, then really goes back   // v2.6.5 (items 11, 49)

  page.append(
    h('header', { class: 'fp-head' },
      h('button', { type: 'button', class: 'btn-icon fp-back', 'aria-label': 'Back to library', on: { click: () => { if (st.selecting) { guard.ask({ leaving: true }).then((ok) => { if (ok) router.navigate('/library'); }); return; } router.navigate('/library'); } } }, icon('arrow-left', { size: 20 })),   // v2.6.7 (owner): while selecting, Back asks (when something is picked) and a YES closes the selection AND goes back
      tile, h('div', { class: 'fp-titles' }, titleRow, sub),
      h('div', { class: 'page-actions fp-actions' }, !isVirt && h('button', { type: 'button', class: 'btn btn-sm fp-add', on: { click: openImportHere } }, icon('plus', { size: 18 }), h('span', { class: 'fp-add-t', text: 'Add links' })), !isVirt && isEnabled('randomFromFolder') && h('button', { type: 'button', class: 'btn-icon fp-rand', 'aria-label': 'Random preview', 'data-tip': 'Random preview', on: { click: () => router.navigate(`/random?folder=${encodeURIComponent(fid)}`) } }, icon('random', { size: 20 })), refreshBtn, viewBtn, moreBtn, closeSelBtn)),   // v2.6.3 (owner): the refresh icon is OUTSIDE the three-dot menu on wide screens, and "Select multiple" moved INTO the menu   // v2.4.3 (owner): Refresh and Folder settings moved into the three-dot menu
    h('div', { class: 'fp-tools' }, h('div', { class: 'fp-search' }, icon('search', { size: 18 }), search), scopeSel, sortBtn), chipRow, info, body);
  const removeDock = mountDock(bar);
  const detachChips = attachScrollRow(chips);
  const stopSticky = watchSticky(page.querySelector('.fp-head'), scroller);   // v2.6.9
  roEdit && roEdit.observe(titleRow);   // v2.6.10
  // v2.6.9 (owner item 7): PC drag-rectangle select. A drag that starts on the list (not on a button or tick box) selects every row it touches; Ctrl / Shift adds to the picks. A drag that selects
  // nothing leaves the page as it was; Esc puts the old picks back. The rectangle follows the page while it scrolls by itself near an edge (ui/drag-select.js).
  let dsBase = new Set(), dsWas = false;
  const stopDrag = attachDragSelect({ area: body, outer: scroller, host: () => vl && vl.el, scroller, canStart: () => !!vl && st.rows.length > 0,
    hitTest: (r) => (vl ? vl.hitClient(r) : []).map((i) => st.rows[i] && st.rows[i].id).filter(Boolean),
    onStart: ({ remove }) => { dsWas = st.selecting; dsBase = new Set(st.selected); if (!st.selecting && !remove) { setSelecting(true); st.byBox = true; } },   // v2.6.10: Alt + drag only unselects, so it never turns selecting on by itself
    onUpdate: (ids, { additive, remove }) => { st.selected = remove ? new Set([...dsBase].filter((x) => !ids.includes(x))) : additive ? new Set([...dsBase, ...ids]) : new Set(ids); st.last = ids.length ? st.rows.findIndex((x) => x.id === ids[ids.length - 1]) : st.last; paintBar(); patchSel(); },
    onEnd: ({ cancelled }) => { if (cancelled) st.selected = new Set(dsBase); if (!dsWas && !st.selected.size) setSelecting(false); else { paintBar(); patchSel(); } } });
  // v2.6.2 (owner): a round "scroll to top" button appears at the right edge after a long scroll (not on a short one) and slides out to the right again when you are back near the top
  const topBtn = h('button', { type: 'button', class: 'fp-top', 'aria-label': 'Scroll to top', 'data-tip': 'Back to top', tabindex: '-1', on: { click: () => scroller.scrollTo({ top: 0, behavior: 'smooth' }) } }, icon('chevron-up', { size: 22 }));
  document.body.appendChild(topBtn);   // v2.6.5 (owner item 8): in <body>, so no ancestor of the page (animation, transform, clipping) can pin a position:fixed button to the end of the list
  const onTopScroll = () => { const show = scroller.scrollTop > TOP_AT; if (show !== topBtn.classList.contains('is-on')) { topBtn.classList.toggle('is-on', show); topBtn.tabIndex = show ? 0 : -1; } };
  scroller.addEventListener('scroll', onTopScroll, { passive: true });

  let vl = null;
  const paintHead = (count = null) => {
    const f = folder(); if (!f) return;
    const n = count ?? sourceLinks().length, sig = [f.name, f.lk ? 1 : 0, colorOf(f), f.icon || '', n, st.view, st.selecting ? 1 : 0].join('|');   // v2.6.9: nothing changed in the header = nothing is rebuilt (no icon flicker on every data change)
    if (sig === st.headSig) return; st.headSig = sig;
    title.textContent = f.name; if (f.lk) title.append(h('span', { class: 'fp-lock', 'aria-label': 'Locked folder', 'data-tip': 'Locked folder' }, icon('lock', { size: 16 }))); title.dataset.len = lenClass(f.name); title.title = f.name; if (!isVirt) { title.append(editBtn); requestAnimationFrame(placeEdit); } document.title = `${clipTitle(f.name)} - Folder | Linkivo`;   // v2.2.2; v2.6.12 (owner): a long name is cut with "..." (core/page-meta.js clipTitle)
    tile.replaceChildren(folderTile(f, 44)); page.style.setProperty('--fc', colorOf(f));
    sub.textContent = plural(n, 'link');
    viewBtn.replaceChildren(icon(st.view === 'grid' ? 'list' : 'grid', { size: 20 })); viewBtn.setAttribute('aria-label', st.view === 'grid' ? 'Switch to list' : 'Switch to grid');
    selBtn.setAttribute('aria-pressed', String(st.selecting)); selBtn.classList.toggle('is-on', st.selecting);
    moreBtn.hidden = st.selecting; closeSelBtn.hidden = !st.selecting;   // v2.6.5 (item 12)
  };

  // v2.6.9 (owner): filters for Photos, Videos and PDFs (by the file extension of the address; only the kinds this folder really has show). A link object never changes, so its kind is worked out once.
  const KINDS = [['photo', 'Photos'], ['video', 'Videos'], ['pdf', 'PDFs']], kindMemo = new WeakMap();
  const kindOf = (l) => { let k = kindMemo.get(l); if (k === undefined) { k = fileKind(l.url) || ''; kindMemo.set(l, k); } return k; };
  const CHIP_MAX = 24;   // the biggest sites stay as chips; every other site is reachable through \"All sites\" (v2.6.5, owner item 4: the old limit hid all the rest)
  function paintChips(all, has) {
    const { hosts: counts, kinds: kc } = facetCounts(all, { ...st, has }, kindOf);
    const sorted = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    let top = sorted.slice(0, CHIP_MAX);
    if (st.domain && !top.some(([d]) => d === st.domain)) top = [[st.domain, counts.get(st.domain) || 0], ...top.slice(0, CHIP_MAX - 1)];   // the chosen site always shows, even when it is a small one or the filters left none of it
    const kinds = KINDS.filter(([k]) => kc.has(k) || st.kind === k);
    chipRow.hidden = sorted.length < 2 && !st.domain && !kinds.length && !st.q && st.scope === 'all';   // with a filter on, the row stays where it was
    const csig = `${st.domain}|${st.kind}|${kinds.map(([k]) => `${k}:${kc.get(k) || 0}`).join(',')}|${sorted.length}|${top.map(([d, c]) => `${d}:${c}`).join(',')}`; if (csig === st.chipSig) return; st.chipSig = csig;   // v2.6.9: the same chips are not rebuilt
    const chip = (d, n) => h('button', { type: 'button', class: ['chip', st.domain === d && 'is-on'], 'aria-pressed': String(st.domain === d), on: { click: () => { st.domain = st.domain === d ? null : d; update(); } } }, d, h('span', { class: 'chip-n', text: String(n) }));
    const kchip = ([k, label]) => h('button', { type: 'button', class: ['chip', 'chip-kind', st.kind === k && 'is-on'], 'aria-pressed': String(st.kind === k), on: { click: () => { st.kind = st.kind === k ? null : k; update(); } } }, label, h('span', { class: 'chip-n', text: String(kc.get(k) || 0) }));
    chips.replaceChildren(h('button', { type: 'button', class: ['chip', !st.domain && !st.kind && 'is-on'], 'aria-pressed': String(!st.domain && !st.kind), on: { click: () => { st.domain = null; st.kind = null; update(); } } }, 'All'),
      ...kinds.map(kchip),
      ...top.map(([d, n]) => chip(d, n)),
      ...(sorted.length > top.length ? [h('button', { type: 'button', class: 'chip chip-more', 'aria-haspopup': 'dialog', on: { click: async () => { const v = await openDomainPicker({ counts: sorted, current: st.domain }); if (v === undefined) return; st.domain = v; update(); } } }, `All sites (${sorted.length})`)] : []));
  }

  const show = () => ({ url: pref(LIB.showUrl), added: pref(LIB.showAdded) });   // v2.7.7 (owner): the testing-only points on rows are gone with Testing > Points
  const renderRow = (l) => createLinkRow(l, { card: st.view === 'grid', selecting: st.selecting, selected: st.selected.has(l.id), cut: st.cut.has(l.id), show: show(), engine });

  // v2.6.3: a selection change patches the rows on screen (no rebuild, no flicker); `vl.refresh()` stays for real data changes
  const patchSel = () => { if (vl) for (const r of vl.el.querySelectorAll('.lrow')) patchRowSelection(r, { selecting: st.selecting, selected: st.selected.has(r.dataset.id), cut: st.cut.has(r.dataset.id) }); };

  /** Opens the export popup for exactly these links. Never fails silently. */
  function exportSelection(lids) {
    return import('../export/export-sheet.js').then((m) => m.openExport({ engine, scope: { type: 'links', lids }, title: `Export ${plural(lids.length, 'link')}` }))
      .catch((e) => { log.warn('export', 'selection export failed', String(e && e.message || e)); toast('The export could not open. Try again.', { type: 'error' }); });
  }
  function paintBar() {
    const n = st.selected.size;
    bar.hidden = !st.selecting; if (!st.selecting) return;
    const ids = () => [...st.selected];
    // v2.6.7 (owner): after an action the picks STAY (favourite, pin, tags, read later, block, fetch ...). Only Delete and Move close the selection (the picked links are gone from this folder).
    const done = (promise) => promise.then((c) => { if (c) { paintBar(); patchSel(); } });
    const gone = (promise) => promise.then((c) => { if (c) setSelecting(false); });
    // v2.6.5 (owner item 10): after Move or Copy the selection closes and the TARGET folder opens (the links are there now)
    // v2.6.7: link-actions opens the target folder itself (setting "Open the folder after Move or Copy"); the selection must be dropped BEFORE that (it would ask to leave). Move always ends the selection, Copy only when the page is left.
    // v2.6.11 (owner): after a Copy or Move the multi-select ALWAYS ends (before, it stayed when the target was this same folder or "open the target folder" was off).
    // ! old (v2.6.10): onTarget: (f) => { if (move || willOpenTarget(f)) setSelecting(false); }
    const toTarget = (call) => call({ onTarget: () => setSelecting(false) }).then((c) => { if (c) { paintBar(); patchSel(); } });
    // v2.6.5 (owner item 9): the actions say what they will do NOW: Unpin when every picked link is pinned, and so on (the same rule the bulk actions already used for the toast)
    const every = (k) => n > 0 && ids().every((i) => engine.getLink(i)?.[k]);
    const allFv = every('fv'), allRl = every('rl'), allPn = every('pn'), allBl = every('bl');
    const shown = st.rows.reduce((c, l) => c + (st.selected.has(l.id) ? 1 : 0), 0), hidden = n - shown;   // v2.6.1: selected links the current filter hides
    const allOn = st.rows.length > 0 && shown === st.rows.length;
    bar.replaceChildren(...selBarContent({
      count: n, hidden, allOn, closeLabel: 'Done selecting', onClose: () => setSelecting(false),
      onAll: () => { if (allOn) st.selected.clear(); else for (const l of st.rows) st.selected.add(l.id); paintBar(); patchSel(); },   // v2.6.1: select all ADDS the visible links (hidden selected ones stay)
      actions: [
        { icon: 'move-folder', label: 'Move', onClick: () => toTarget((o) => bulk.move(engine, ids(), o)) },
        { icon: allFv ? 'heart-off' : 'heart', label: allFv ? 'Unfavourite' : 'Favourite', onClick: () => done(bulk.favourite(engine, ids())) },
        { icon: 'trash', label: 'Delete', danger: true, onClick: () => gone(bulk.remove(engine, ids())) }],
      more: () => [
        // v2.6.1 (owner: \"export from a multi-select does not work\"): Export is the FIRST item of the menu, and a failure to open the popup is shown instead of being swallowed.
        { label: 'Export selection', icon: 'download', onSelect: () => exportSelection(ids()) },
        { label: 'Fetch details', icon: 'cloud-down', onSelect: () => { runFetchDetails({ engine, queue, ids: ids() }); } },   // v2.6.4 (owner): one action replaces Check links, Fetch missing details and Refresh details
        { label: 'Add tags', icon: 'tag', onSelect: () => done(bulk.addTags(engine, ids())) },
        { label: 'Copy to folder', icon: 'copy-folder', onSelect: () => toTarget((o) => bulk.copy(engine, ids(), o)) },
        savedOn() && { label: allRl ? SAVE_OFF : SAVE_ON, icon: allRl ? 'clock-x' : 'clock', onSelect: () => done(bulk.readLater(engine, ids())) },
        { label: allPn ? 'Unpin' : 'Pin', icon: allPn ? 'pin-off' : 'pin', onSelect: () => done(bulk.pin(engine, ids())) },
        { label: allBl ? 'Unblock from Random' : 'Block from Random', icon: allBl ? 'unblock' : 'block', onSelect: () => done(bulk.block(engine, ids())) }]
    }));
  }

  function setSelecting(on) { st.selecting = on; st.byBox = false; if (!on) { st.selected.clear(); st.clipSig = null; } if (on) guard.start(); else guard.stop(); page.classList.toggle('is-selecting', on); page.classList.toggle('has-dock', on); paintHead(); paintBar(); patchSel(); }

  /** v2.6.8 (owner): a failure while the list is built shows a placeholder with Reload in the list area; the header, the search and the filters stay. */
  const gate = createSkelGate(); let gateT = 0;   // v2.6.10 (owner): no blink when the first data arrives
  function update() {
    try { updateCore(); } catch (e) {
      log.warn('folder', 'list failed', String(e && e.message || e));
      try { vl?.destroy(); } catch { /* ignore */ } vl = null;
      body.replaceChildren(emptyState({ art: 'lost', title: 'The links could not load', text: 'Something went wrong while showing this folder.', actions: [{ label: 'Reload links', primary: true, onClick: () => { update(); } }, { label: 'Refresh the app', onClick: () => refreshApp() }] }));
    }
  }
  // v2.6.13: the stored details are read only when a detail filter is chosen, once per set of links.
  let details = null, detailsKey = '';
  function detailIds(all) {
    if (!META_SCOPES.includes(st.scope)) return null;
    const ids = all.map((l) => l.id), key = ids.join();
    if (key !== detailsKey) {
      detailsKey = key; details = null;
      engine.exportLinkMeta(ids).catch(() => []).then((rows) => { if (detailsKey !== key || !body.isConnected) return; details = new Map((rows || []).map((m) => [m.id, m])); updateCore(); });
    }
    return details ? idsWithDetail(all, details, st.scope) : undefined;
  }
  function updateCore() {
    const f = folder(); if (!f || f.del) { router.navigate('/library', { replace: true }); return; }
    if (!SCOPES[st.scope]) st.scope = 'all';   // a remembered scope that no longer exists (Pinned)
    const all = sourceLinks(), has = detailIds(all);
    if (has === undefined) { body.setAttribute('aria-busy', 'true'); return; }   // the details are being read: the list stays as it is, then changes once
    body.removeAttribute('aria-busy');
    st.rows = sortLinks(filterLinks(st.kind ? all.filter((l) => kindOf(l) === st.kind) : all, { ...st, has }), st.sort, st.seed);   // v2.6.9: st.kind = photo / video / pdf
    const lkey = [st.q, st.domain, st.kind, st.scope, st.sort].join('|'); if (lkey !== st.limitKey) { st.limitKey = lkey; pager.reset(); if (st.painted) st.fade = true; }   // a new search or sort starts at the first 100 again; v2.6.9: and the list fades in softly
    pager.setTotal(st.rows.length);
    // v2.6.1 (owner): a filter, search or sort change must NOT uncheck links. Only links that are gone from this folder (deleted, moved) leave the selection.
    // ! old: for (const id of [...st.selected]) if (!st.rows.some((l) => l.id === id)) st.selected.delete(id);   (dropped every selected link the filter hid)
    const alive = new Set(all.map((l) => l.id));
    for (const id of [...st.selected]) if (!alive.has(id)) st.selected.delete(id);
    st.ids = alive;   // v2.6.9: which links belong to this folder now (a data change that touches none of them does not repaint the page)
    paintHead(all.length); paintChips(all, has); paintBar();
    info.textContent = st.rows.length === all.length ? '' : `${st.rows.length} of ${all.length} links`;
    // v2.6.9 (owner: skeleton wherever a list loads): no links yet while the account is still loading is a skeleton, not "This folder is empty"
    if (locksUnverified(engine) || (!all.length && dataWaiting(engine))) { st.skel = true; gate.shown(); vl?.destroy(); vl = null; body.replaceChildren(st.view === 'grid' ? skeletonRows('card', 6, cardLayout(pref(LIB.gridCols))) : skeletonRows('link', 6)); return; }   // v2.7.3: cards use the layout the real cards use
    { const w = gate.wait(); if (w) { clearTimeout(gateT); gateT = setTimeout(update, w); return; } }   // v2.6.10: data is here but the skeleton has only just been drawn: keep it a moment
    if (gate.reveal()) softIn(body, { from: 0, ms: 320 });   // v2.6.10: the content eases in where the skeleton was
    st.skel = false;
    if (!all.length) {
      vl?.destroy(); vl = null;
      body.replaceChildren(emptyState({ art: isVirt ? 'search' : 'import', title: isFav ? 'No favourites yet' : isSaved ? 'Nothing saved for later' : 'This folder is empty', text: isFav ? 'Open a link menu and choose "Add to favourites". Favourites from every folder appear here.' : isSaved ? 'Open a link menu and choose "Save for later". The links you saved from every folder appear here.' : 'Add a link, or import many at once from a file or pasted text.', actions: isVirt ? [] : [{ label: 'Import links', primary: true, onClick: () => import('../import/import-sheet.js').then((m) => m.openImport({ engine, router, fid })) }] }));   // v2.6.3 (owner): Import is the primary button, Add link the secondary one
      return;
    }
    if (!st.rows.length) { vl?.destroy(); vl = null; body.replaceChildren(emptyState({ art: 'search', title: 'No links match', text: 'Try another word, or clear the filters.', actions: [{ label: 'Clear filters', onClick: () => { st.q = ''; st.domain = null; st.scope = 'all'; search.value = ''; scopeSel.setValue('all'); update(); } }] })); return; }
    const card = st.view === 'grid';
    if (!vl) { clear(body); const cl = cardLayout(pref(LIB.gridCols)); vl = createVirtualList({ scroller, rowHeight: card ? cl.height : ROW_HEIGHT, minColWidth: card ? cl.minW : 0, gap: card ? 10 : 0, render: renderRow, patch: patchRow }); vl.el.setAttribute('role', 'list'); vl.el.setAttribute('aria-label', 'Links'); body.appendChild(vl.el); body.appendChild(pager.el); vl.setLayout({ rowHeight: card ? cl.height : ROW_HEIGHT, minColWidth: card ? cl.minW : 0 }); vl.el.style.setProperty('--cover-h', `${cl.cover}px`); }
    else { const cl = cardLayout(pref(LIB.gridCols)); vl.setLayout({ rowHeight: card ? cl.height : ROW_HEIGHT, minColWidth: card ? cl.minW : 0 }); vl.el.style.setProperty('--cover-h', `${cl.cover}px`); }
    vl.el.classList.toggle('is-grid', card); vl.setItems(st.rows.slice(0, pager.limit()));
    if (st.fade) { st.fade = false; softIn(vl.el, { from: 0.45, ms: 190 }); }   // v2.6.9: a search, filter or sort change eases in
    st.painted = true;
  }

  // ---- events ---------------------------------------------------------------------------------------------------------
  let t = 0; search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = search.value; update(); }, 120); });
  const toggleView = () => { st.view = st.view === 'grid' ? 'list' : 'grid'; setPref(LIB.fview, st.view); vl?.destroy(); vl = null; update(); softIn(body, { from: 0.3, ms: 260 }); };   // v2.6.9: list <-> grid fades
  viewBtn.addEventListener('click', toggleView);
  // v2.5.7 (owner): layout and display settings that arrive from another device (settings sync) apply at once, without a reload
  const offPrefs = [
    prefsStore.onChange(LIB.fview, () => { const v = pref(LIB.fview); if (v !== st.view) { st.view = v; vl?.destroy(); vl = null; update(); } }),
    ...[LIB.showUrl, LIB.showAdded, LIB.gridCols].map((k) => prefsStore.onChange(k, () => { vl?.destroy(); vl = null; update(); }))
  ];
  selBtn.addEventListener('click', () => setSelecting(!st.selecting));
  moreBtn.addEventListener('click', () => {
    const f = folder();
    const phone = typeof matchMedia === 'function' && matchMedia('(max-width: 899px)').matches;   // wide screens show Add links, Random, Refresh and list/grid OUTSIDE the menu, so the menu does not repeat them
    const canRandom = !isVirt && isEnabled('randomFromFolder');
    const fetchAll = { label: 'Fetch details', icon: 'cloud-down', onSelect: () => runFetchDetails({ engine, queue, ids: sourceLinks().map((l) => l.id), title: 'Fetching details' }) };
    const removeViewedItems = isSaved ? [{ label: 'Remove viewed', icon: 'clock-x', onSelect: () => openRemoveViewed({ engine }) }].slice(0) : new Array(0);   // v2.6.12: only in the Saved for later folder menu
    const groups = isVirt ? [
      [phone && { label: 'Refresh', icon: 'refresh', onSelect: () => { reshuffle && reshuffle(); refreshApp(); } }, { label: 'Select multiple', icon: 'check-square', onSelect: () => setSelecting(true) }],
      [fetchAll],
      [...removeViewedItems, { label: isSaved ? 'Export saved for later' : 'Export favourites', icon: 'download', onSelect: () => import('../export/export-sheet.js').then((m) => m.openExport({ engine, scope: { type: isSaved ? 'saved' : 'favourites' }, title: isSaved ? 'Export saved for later' : 'Export favourites' })) }],
      [{ label: 'Folder settings', icon: 'settings', onSelect: () => router.navigate('/settings/library') }]
    ] : [
      [phone && { label: 'Refresh', icon: 'refresh', onSelect: () => { reshuffle && reshuffle(); refreshApp(); } },
       phone && canRandom && { label: 'Random preview', icon: 'random', onSelect: () => router.navigate(`/random?folder=${encodeURIComponent(fid)}`) },
       { label: 'Select multiple', icon: 'check-square', onSelect: () => setSelecting(true) }],
      // v2.6.10 (owner): the same "Find duplicate links" as the Library folder menu: scans just this folder
      [fetchAll, { label: 'Find duplicate links', icon: 'dup-find', onSelect: () => router.navigate(`/duplicates?fid=${encodeURIComponent(f.id)}`) }, phone && { label: 'Add links here', icon: 'plus', onSelect: openImportHere }],   // v2.6.7: "Rename folder" left the menu (the pencil after the title renames inline)
      [{ label: 'Export this folder', icon: 'download', onSelect: () => import('../export/export-sheet.js').then((m) => m.openExport({ engine, scope: { type: 'folders', fids: [f.id] }, title: `Export \"${f.name}\"` })) },
       { label: 'Delete', icon: 'trash', danger: true, onSelect: async () => { if (await deleteFolder(engine, f)) router.navigate('/library', { replace: true }); } }],
      [{ label: 'Folder settings', icon: 'settings', onSelect: () => router.navigate('/settings/library') }]
    ];
    const items = []; for (const g of groups) { const part = g.filter(Boolean); if (!part.length) continue; if (items.length) items.push({ separator: true }); items.push(...part); }
    moreBtn._m = openMenu(moreBtn, items);
  });
  // v2.6.4 (owner): press and hold a link row on a phone to start selecting it (holding another one adds or removes it)
  let rangeBase = new Set(), rangeAdd = true;
  const range = attachTouchRange(body, { selector: '.lrow', scroller, indexOfId: (id) => st.rows.findIndex((x) => x.id === id), onRange: (a, b) => {
    const ids = st.rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id);
    st.selected = rangeAdd ? new Set([...rangeBase, ...ids]) : new Set([...rangeBase].filter((x) => !ids.includes(x)));
    if (!st.selecting) setSelecting(true); st.last = b; paintBar(); patchSel();
  } });
  const stopHold = attachLongPress(body, { selector: '.lrow', onPress: (row) => {
    const id = row.dataset.id; if (!id || !engine.getLink(id)) return;
    if (!st.selecting) setSelecting(true);
    if (st.selected.has(id)) st.selected.delete(id); else st.selected.add(id);
    st.last = st.rows.findIndex((x) => x.id === id);
    rangeAdd = st.selected.has(id); rangeBase = new Set(st.selected); range.begin(row);   // v2.7.0: keep holding and drag: the same choice (add or remove) spreads over the rows passed
    if (!st.selected.size) { setSelecting(false); return; }   // v2.6.11 (owner): a multi-select with nothing picked ends by itself
    paintBar(); patchSel();
  } });
  body.addEventListener('click', (e) => {
    const row = e.target.closest('.lrow'); if (!row) return;
    const id = row.dataset.id, act = e.target.closest('[data-act]')?.dataset.act, l = engine.getLink(id); if (!l) return;
    if (act === 'menu') { const a = e.target.closest('[data-act]'); const items = linkMenuItems({ engine, link: l }); if (matchMedia('(hover: none)').matches) items.unshift({ label: 'Open in new tab', icon: 'external', onSelect: () => openLink(l) }); /* v2.7.0 (owner): a touch screen has no hover button for it */ if (isVirt && l.fid && engine.getFolder(l.fid)) items.splice(2, 0, { label: 'Show in folder', icon: 'folder-open', onSelect: () => router.navigate(`/folder/${encodeURIComponent(l.fid)}?show=${encodeURIComponent(l.id)}`) });   /* v2.6.5 (owner item 28): Favourites mixes all folders, so its link menu can jump to the real folder */
      a._m = openMenu(a, items); return; }
    if (act === 'toggle' && !st.selecting) {   // v2.2.2: the favicon turned into a checkbox on hover: a click on it starts selecting
      e.preventDefault(); setSelecting(true); st.byBox = true; st.selected.add(id); st.last = st.rows.findIndex((x) => x.id === id); paintBar(); patchSel(); return;   // v2.6.5: st.byBox = started by the hover box, so unticking the LAST one ends the selection again
    }
    // v2.6.0: the Preview gets the folder's current order (sort, filter, search), so it can offer Previous and Next link
    if (act === 'open' && !st.selecting && e.target.closest('.lmain')) setPreviewQueue({ ids: st.rows.map((x) => x.id), from: location.pathname + location.search });
    if (act === 'open' && !st.selecting && e.target.closest('.lmain') && openInPreview(e, l, router)) return;   // v2.3.0: the row opens the Preview (the Preview records it)
    if (act === 'open' && !st.selecting) recordOpen(l, 'click');   // v2.4.1 (owner): a link opened in a new tab or page goes to History too
    if (st.selecting && act !== 'menu') {
      e.preventDefault();
      const idx = st.rows.findIndex((x) => x.id === id);
      if (e.shiftKey && st.last >= 0) { const [a, b] = [Math.min(st.last, idx), Math.max(st.last, idx)]; for (let i = a; i <= b; i++) st.selected.add(st.rows[i].id); }
      else st.selected.has(id) ? st.selected.delete(id) : st.selected.add(id);
      st.last = idx; if (!st.selected.size) { setSelecting(false); return; }   // v2.6.11 (owner): the multi-select needs at least ONE pick, so removing the last one ends it (always). ! old (v2.6.5): only when the hover box had started it (st.byBox)
      paintBar(); patchSel();
    }
  });
  // ---- keyboard (v2.2.1): never while typing in a field or while a popup is open (core/shortcuts.js decides) ----
  const removeSelected = () => { if (st.selected.size) bulk.remove(engine, [...st.selected], { ask: true }).then((c) => { if (c) setSelecting(false); }); };   // v2.6.7: Delete closes the selection
  const textSelected = () => { const g = typeof getSelection === 'function' ? getSelection() : null; return !!g && String(g).length > 0; };   // Ctrl+C on selected TEXT must stay the browser's copy
  const canClip = () => st.selecting && st.selected.size > 0 && !textSelected();
  // v2.6.5 (owner item 5): Ctrl+C / Ctrl+X remember the picked links (memory only), Ctrl+V in a folder page copies or moves them there
  const clipFrom = (mode) => { const ids = [...st.selected]; setClip(ids, mode, isVirt ? null : fid);
    st.cut = mode === 'cut' ? new Set(ids) : new Set();   // v2.6.7 (owner): cut links look muted until pasted, or until another cut/copy, a refresh, Back or another page; a new copy un-mutes the earlier cut
    // ! old (v2.6.7): setSelecting(false) here. v2.6.9 (owner): the picks STAY after Ctrl+C / Ctrl+X; closing the selection later (Back, page switch, Esc) asks nothing while they are unchanged (clipSig).
    st.clipSig = [...st.selected].sort().join('|'); paintBar(); patchSel(); toast(mode === 'cut' ? `${plural(ids.length, 'link')} cut. Open a folder and press Ctrl+V to move them.` : `${plural(ids.length, 'link')} copied. Open a folder and press Ctrl+V to paste them.`, { duration: 4000 }); };
  const pasteHere = async () => {
    const c = liveClip(engine); if (!c || isVirt) return;
    try {
      if (c.mode === 'cut') { const ids = c.ids.filter((i) => engine.getLink(i)?.fid !== fid); clearClip(); if (!ids.length) { st.cut = new Set(); vl?.refresh(); setSelecting(false); return; } await moveLinksTo(engine, ids, fid); st.cut = new Set(); vl?.refresh(); setSelecting(false); }   // v2.6.8 (owner): pasting cut links back into the SAME folder changes nothing: they are just no longer muted. v2.6.11 (owner): a finished paste always ends the multi-select
      else {
        // v2.6.11: the "Already in this folder" question moved INTO copyLinksTo (link-actions.js), so every copy path asks it, not only Ctrl+V. ! old (v2.6.8): the confirmDialog lived here.
        const n = await copyLinksTo(engine, c.ids, fid);
        if (n) setSelecting(false);   // v2.6.11 (owner): after copy/move the multi-select must not stay active (declined question = nothing happened, so the picks stay)
      }
    } catch (e) { log.warn('folder', 'paste failed', String(e && e.message || e)); toast('The links could not be pasted. Try again.', { type: 'error' }); }
  };
  const keys = [
    { keys: 'mod+a', desc: 'Select all links', run: () => { if (!st.selecting) setSelecting(true); st.selected = new Set(st.rows.map((l) => l.id)); paintBar(); vl?.refresh(); } },
    { keys: 'escape', desc: 'Close the selection (asks first when links are selected)', run: () => { if (st.selecting) guard.ask(); } },   // v2.6.5 (item 11)
    { keys: 'mod+c', desc: 'Copy the selected links', when: canClip, run: () => clipFrom('copy') },
    { keys: 'mod+x', desc: 'Cut the selected links', when: canClip, run: () => clipFrom('cut') },
    { keys: 'mod+v', desc: 'Paste the copied or cut links here', when: () => !isVirt && !!liveClip(engine), run: pasteHere },
    { keys: 'delete', desc: 'Delete the selected links', run: removeSelected },
    { keys: 'backspace', desc: 'Delete the selected links, or go back to the Library', run: () => { if (st.selecting && st.selected.size) removeSelected(); else if (!st.selecting) router.navigate('/library'); } },
    { keys: '/', desc: 'Search in this folder', run: () => search.focus() },
    { keys: 'mod+f', desc: 'Search in this folder', run: () => search.focus() },
    { keys: 's', desc: 'Select links', run: () => setSelecting(!st.selecting) },
    { keys: 'n', desc: 'Add links to this folder', run: openImportHere },   // v2.6.5: opens Import (the single-link popup is gone)
    { keys: 'i', desc: 'Import links into this folder', run: openImportHere },
    { keys: '?', desc: 'Show these shortcuts', run: () => openShortcutHelp(keys) }
  ];
  const offKeys = registerShortcuts(keys);
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape') { search.value = ''; st.q = ''; search.blur(); update(); } });

  page.classList.toggle('is-selecting', st.selecting); page.classList.toggle('has-dock', st.selecting); if (st.selecting) guard.start();
  // v2.6.9 (owner): a data change repaints this page only when it concerns this folder; the list itself is patched (ui/virtual-list.js), never rebuilt
  const relevant = (ev) => { const L = ev.links || [], F = ev.folders || []; if (!L.length && !F.length) return true; if (!isVirt && F.includes(fid)) return true; return L.some((id) => st.ids.has(id) || (isFav ? !!engine.getLink(id)?.fv : isSaved ? !!engine.getLink(id)?.rl : engine.getLink(id)?.fid === fid)); };
  let raf = 0; const off = engine.subscribe((ev) => {
    const go = ev.type === 'ready' || (ev.type === 'change' && relevant(ev)) || (ev.type === 'sync' && st.skel && engine.status().state !== 'syncing');   // the skeleton ends when the first sync ends
    if (go) { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }
  });
  update();
  /** v2.6.3 (owner): \"Show in folder\" (Preview menu) opens /folder/:fid?show=<link id>: the list scrolls to that link and marks it for 5 seconds. A search or filter that would
   *  hide the link is cleared first, and the page of 100 that holds it is loaded. */
  function reveal(id) {
    let idx = st.rows.findIndex((x) => x.id === id);
    if (idx < 0 && (st.q || st.domain || st.kind || st.scope !== 'all')) { st.q = ''; search.value = ''; st.domain = null; st.kind = null; st.scope = 'all'; scopeSel.setValue('all'); update(); idx = st.rows.findIndex((x) => x.id === id); }
    if (idx < 0 || !vl) return;
    if (pager.limit() <= idx) { pager.setLimit(idx + 21); update(); }
    // v2.6.7 (owner): the mark must always show (it was missing when the list painted the row a frame late, e.g. when coming from the Random preview), so wait for the row (up to ~1 s) and keep it 5 seconds
    requestAnimationFrame(() => requestAnimationFrame(() => {
      vl.scrollToIndex(idx);
      const sel = `.lrow[data-id="${(window.CSS && CSS.escape) ? CSS.escape(id) : id}"]`;
      let tries = 0;
      const mark = () => { const row = vl.el.querySelector(sel); if (row) { flashRow(row, { ms: 5000 }); return; } if (++tries < 60) requestAnimationFrame(mark); };
      requestAnimationFrame(mark);
    }));
  }
  const showId = ctx.query.show;
  if (showId) reveal(showId);
  else if (saved && saved.scroll > 0) requestAnimationFrame(() => requestAnimationFrame(() => { scroller.scrollTop = saved.scroll; }));   // after the list has laid out
  inPlace = () => { vl?.refresh(); update(); softIn(body, { from: 0.3, ms: 280 }); return true; };   // v2.6.9 (owner): the refreshed list eases in, no hard cut   // v2.6.8: Refresh and pull-to-refresh rebuild only the list, never the header and filters
  return () => { inPlace = null; clearTimeout(gateT); roEdit && roEdit.disconnect(); stopSticky(); stopDrag(); guard.stop(); stopHold(); range.detach(); offPrefs.forEach((o) => o()); savePageState(stateKey, { q: st.q, domain: st.domain, scope: st.scope, sort: st.sort, view: st.view, seed: st.seed, scroll: scroller.scrollTop, limit: pager.limit() }); reshuffle = null; pager.destroy(); off(); offKeys(); removeDock(); detachChips(); scroller.removeEventListener('scroll', onTopScroll); topBtn.remove(); cancelAnimationFrame(raf); clearTimeout(t); vl?.destroy(); };
}

let inPlace = null;   // v2.6.8: set by the mounted page (refresh() below answers true when it was used)
let reshuffle = null;   // set by the mounted page: a Refresh gives the Random sort a new order (owner)
export async function refresh() { try { reshuffle && reshuffle(); return inPlace ? inPlace() : false; } catch { return false; } }   // v2.6.8: true = refreshed in place; false = the router rebuilds the page as before (v2.5.3)
