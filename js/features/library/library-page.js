/**
 * Linkivo — js/features/library/library-page.js  (v2.2.0, v2.2.1, v2.2.2)
 * Purpose: /library — every folder as a grid or list: search, filter, sort, the virtual Favourites folder, pin, and the three-dot menu with
 *          rename, color and icon, import here, export, duplicate, merge and delete. Works the same for guests and accounts (the engine hides the difference).
 * v2.2.1: flat minimal folder cards (css/pages/library.css), the shared dropdown for filter and sort, keyboard shortcuts (press ? to list them) and a refresh
 *          icon on wide screens.
 * v2.2.2 (owner request): the filter dropdown (all, pinned, with links, empty) is gone, Sort is an icon beside the search field on phones, and the
 *          "Add a link" button left the header. v2.6.5 (owner): the single-link popup is deleted (Import adds links), and the folder menu here has no select-mode item.
 *          v2.2.3: the install suggestion (a floating card above the bottom bar) lives on this page only.
 * Page module: mount(container, ctx) -> unmount;  refresh()
 */
import { attachLongPress } from '../../ui/long-press.js';   // v2.6.4
import { lockButton } from '../../ui/lock-button.js';
import { settingsShortcut } from '../../ui/settings-shortcut.js';   // ! unused since v2.6.9 (owner: the Library settings button left the header). Delete this import when nothing else needs it.
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { openMenu } from '../../ui/popover.js';
import { createSelect } from '../../ui/select.js';
import { refreshButton } from '../../ui/refresh-button.js';
import { jobsButton } from '../jobs/jobs-panel.js';   // v2.5.3: Background jobs
import { registerShortcuts } from '../../core/shortcuts.js';
import { openShortcutHelp } from '../../ui/shortcut-help.js';
import { emptyState } from '../../ui/empty-state.js';
import { skeletonRows, createSkelGate, dataWaiting, locksUnverified } from '../../ui/skeleton.js';   // v2.6.9: exact-size folder skeleton (was skeletonList); v2.6.10: minimum skeleton time
import { liveList, fadeText, fadeSwap, toggleClass } from '../../ui/live.js';   // v2.6.12 (owner): ONE in-place update rule (RULES.md section 11); liveList sits on ui/keyed.js reconcileList
// ! old (v2.6.11): import { reconcileList } from '../../ui/keyed.js'; the page called reconcileList + flip + fadeRemove itself, and a changed card was REBUILT (its whole face blinked).
import { watchSticky } from '../../ui/sticky-fade.js';   // v2.6.9
import { softIn } from '../../ui/motion.js';   // v2.6.9; v2.6.10: flip + fadeRemove (cards that appear or go away after an unlock, a lock or a filter)
import { toast } from '../../ui/toast.js';
import { loadCss } from '../../core/css-loader.js';
import { getEngine, getQueue } from '../../core/app-data.js';
import { plural, relativeTime } from '../../core/format.js';
import { favouritesFolder, savedFolder, isVirtualFolder, folderTile, colorOf } from './folder-style.js';
import { savedOn } from './saved-prefs.js';
import { folderMenuItems } from './folder-actions.js';
import { openFolderForm } from './pickers.js';

// v2.6.3 (owner): a folder that was just created is opened at once (the form resolves with the new record; Cancel resolves with null)
const createAndOpen = (engine, router) => openFolderForm({ engine }).then((f) => { if (f && f.id) router.navigate(`/folder/${f.id}`); });

import { pref, setPref, LIB } from './lib-prefs.js';
import { mountDock } from '../../ui/dock.js';
import { mountInstallSuggest } from '../shell/install-card.js';
import { isFresh as isFreshShare } from '../share/share-model.js';
import { prefs as prefsStore } from '../../core/local-prefs.js';

const SORTS = { manual: 'Default order', name: 'Name A to Z', recent: 'Recently changed', links: 'Most links', new: 'Newest first', old: 'Oldest first' };
const FILTERS = { all: 'All folders', pinned: 'Pinned', filled: 'With links', empty: 'Empty' };

export function sortFolders(list, sort) {
  const by = { manual: (a, b) => (a.order ?? 0) - (b.order ?? 0) || a.ts - b.ts, name: (a, b) => a.name.localeCompare(b.name), recent: (a, b) => b.up - a.up, links: (a, b) => (b.lc || 0) - (a.lc || 0), new: (a, b) => b.ts - a.ts, old: (a, b) => a.ts - b.ts }[sort] || (() => 0);
  return [...list].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || by(a, b));
}
export function filterFolders(list, { q = '', filter = 'all' }) {
  const needle = q.trim().toLowerCase();
  return list.filter((f) => (!needle || f.name.toLowerCase().includes(needle)) && (filter === 'all' || (filter === 'pinned' && f.pinned) || (filter === 'filled' && (f.lc || 0) > 0) || (filter === 'empty' && !(f.lc || 0))));
}

export async function mount(container, ctx) {
  if (!getEngine()) { container.appendChild(h('div', { class: 'page' }, emptyState({ art: 'lost', title: 'Your data is not ready', text: 'Wait a moment and try again, or reload the app.', actions: [{ label: 'Open library', href: '/library', primary: true }] }))); return () => {}; }
  // v2.3.0: a page shared to the app before login waits in local prefs; right after login the Library hands it to the Save to Linkivo page
  if (isFreshShare(prefsStore.get('share.pending', null))) { ctx.router.navigate('/share', { replace: true }); return; }
  await loadCss('/css/pages/library.css');
  const engine = getEngine(), queue = getQueue(), router = ctx.router;
  const st = { q: '', filter: 'all', sort: pref(LIB.sort), view: pref(LIB.view) };
  const page = h('div', { class: 'page lib page-enter' });
  container.appendChild(page);

  const sub = h('p', { class: 'page-sub lib-sub', 'aria-live': 'polite' });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search folders', 'aria-label': 'Search folders', autocomplete: 'off' });
  const pairs = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));
  // ! Unused since v2.2.2: the folder filter dropdown was removed (owner request). `filterFolders` and FILTERS stay because tests and a later search use them.
  const sortSel = createSelect({ options: pairs(SORTS), value: st.sort, label: 'Sort folders', lead: 'sort', compact: true, align: 'end', onChange: (v) => { st.sort = v; setPref(LIB.sort, v); update(); } });
  const viewBtn = h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Switch view' });
  const body = h('div', { class: 'lib-body' });
  page.append(
    h('header', { class: 'page-head is-stack lib-head' }, h('div', { class: 'lib-headrow' }, h('h1', { class: 'page-title', text: 'Library' }),
      h('div', { class: 'page-actions' }, lockButton(), jobsButton({ queue: getQueue(), engine }), refreshButton(), viewBtn,   // v2.6.9 (owner): the Library settings button is gone from this header (was: settingsShortcut('library', 'Library settings'), wide screens only)
      // ! old (v2.6.10): the wide-screen "Find duplicate links" icon button lived here. v2.6.11 (owner): removed from the Library header (the scan stays in the Menu, the folder three-dot menu and the Duplicates page).
        // v2.5.4 (owner): on a phone the big "New folder" button is a round icon button (a folder with a plus in its top-right corner); wide screens keep the labelled button
        h('button', { type: 'button', class: 'btn btn-primary btn-sm is-wide-only', on: { click: () => createAndOpen(engine, router) } }, icon('folder-plus', { size: 18 }), 'New folder'),   // v2.6.3: same folder-plus icon as on phones, with the text
        h('button', { type: 'button', class: 'btn-icon lib-add is-phone', 'aria-label': 'New folder', 'data-tip': 'New folder', on: { click: () => createAndOpen(engine, router) } }, icon('folder-plus', { size: 22 })))), sub),
    h('div', { class: 'fp-tools' }, h('div', { class: 'fp-search' }, icon('search', { size: 18 }), search), sortSel), body);

  // ---- v2.6.12 (owner: when something changes, update ONLY what changed, with a short transition; no card is rebuilt) ----
  const flagSig = (f) => `${f.lk ? 1 : 0}${f.pinned ? 1 : 0}`;
  const flagNodes = (f) => [
    f.lk && h('span', { class: 'fcard-lock', 'aria-label': 'Locked folder', 'data-tip': 'Locked folder' }, icon('lock', { size: 13 })),
    f.pinned && h('span', { class: 'fcard-pin', 'aria-label': 'Pinned' }, icon('pin', { size: 14 }))].filter(Boolean);
  const metaText = (f, virtual) => `${plural(f.lc || 0, 'link')}${!virtual && f.up ? '  \u00b7  ' + relativeTime(f.up) : ''}`;
  /** A card whose folder changed (name, count, colour, icon, pin, lock) keeps its node: the text that changed eases in, the colour and the empty look follow by CSS transition, sheets and flags change by themselves. */
  function patchCard(node, f) {
    const virtual = isVirtualFolder(f.id), n = f.lc || 0;
    node.style.setProperty('--fc', colorOf(f));
    toggleClass(node, 'is-empty', n === 0);
    fadeText(node.querySelector('.fcard-name'), f.name);
    fadeText(node.querySelector('.fcard-meta'), metaText(f, virtual));
    const flags = node.querySelector('.fd-flags');
    if (flags && flags.dataset.sig !== flagSig(f)) { flags.dataset.sig = flagSig(f); fadeSwap(flags, flagNodes(f), { ms: 180 }); }
    const ic = node.querySelector('.fd-ic, .fd-mini'), want = f.icon || 'folder';
    if (ic && ic.dataset.icon !== want) { ic.dataset.icon = want; fadeSwap(ic, icon(want, { size: ic.classList.contains('fd-mini') ? 14 : 16 }), { ms: 180 }); }
    const sheets = node.querySelector('.fd-sheets');   // paper sheets peek out from 1 link (one) and from 3 links (two)
    if (sheets) for (const [cls, on] of [['s1', n > 0], ['s2', n > 2]]) { const el = sheets.querySelector(`.${cls}`); if (on && !el) fadeSwap(sheets, [...sheets.children, h('i', { class: `fd-sheet ${cls}` })].sort((a, b) => a.className.localeCompare(b.className)), { ms: 160 }); else if (!on && el) el.remove(); }
    node.querySelector('.fcard-more')?.setAttribute('aria-label', `Actions for ${f.name}`);
    return true;
  }

  function card(f, wide) {
    const virtual = isVirtualFolder(f.id);
    const more = virtual ? null : h('button', { type: 'button', class: 'btn-icon fcard-more', 'aria-label': `Actions for ${f.name}`, 'aria-haspopup': 'menu', on: { click: (e) => { const b = e.currentTarget; /* v2.6.7 (owner): pressing the three-dot again CLOSES its open menu (openMenu does that); the old `if open return` blocked it */ b._m = openMenu(b, folderMenuItems({ engine, router, folder: engine.getFolder(f.id) || f })); } } }, icon('more', { size: 18 }));
    // v2.6.3 (owner: the flat tiles were boring): a folder that looks like a folder. A colored back panel with a tab, a neutral front panel with the name, and paper
    // sheets that peek out when the folder has links (one sheet from 1 link, two from 3) and rise a little on hover. The text sits on the neutral front panel, so
    // it is always readable, whatever the folder color. The list layout is one grouped list with a small folder glyph. Color = --fc (the accent when the folder has none).
    const n = f.lc || 0;
    const flags = h('span', { class: 'fd-flags', 'data-sig': flagSig(f) }, ...flagNodes(f));
    const name = h('span', { class: 'fcard-name', text: f.name });
    const meta = h('span', { class: 'fcard-meta', text: metaText(f, virtual) });
    const face = wide
      ? h('a', { class: 'fcard fd-row', href: `/folder/${f.id}` }, h('span', { class: 'fd-mini', 'aria-hidden': 'true', 'data-icon': f.icon || 'folder' }, icon(f.icon || 'folder', { size: 14 })), h('span', { class: 'fcard-text' }, name, meta), flags)
      : h('a', { class: 'fcard fd', href: `/folder/${f.id}` }, h('span', { class: 'fd-back', 'aria-hidden': 'true' }),
        h('span', { class: 'fd-sheets', 'aria-hidden': 'true' }, n > 0 && h('i', { class: 'fd-sheet s1' }), n > 2 && h('i', { class: 'fd-sheet s2' })),
        h('span', { class: 'fd-front' }, h('span', { class: 'fd-top' }, h('span', { class: 'fd-ic', 'aria-hidden': 'true', 'data-icon': f.icon || 'folder' }, icon(f.icon || 'folder', { size: 16 })), flags), h('span', { class: 'fcard-text' }, name, meta)));
    return h('div', { class: ['fcard-wrap', wide && 'is-row', virtual && 'is-virtual', n === 0 && 'is-empty'], style: { '--fc': colorOf(f) } }, face, more);
  }

  // v2.6.4 (owner): press and hold a folder card on a phone to open its menu (the same menu as the three dots)
  const stopHold = attachLongPress(body, { selector: '.fcard-wrap', onPress: (el) => el.querySelector('.fcard-more')?.click() });

  const gate = createSkelGate(); let gateT = 0;   // v2.6.10 (owner): no blink when the first data arrives
  function update() {
    const folders = engine.listFolders(), counts = engine.counts(), all = engine.listLinks(), favCount = all.filter((l) => l.fv).length, savedCount = savedOn() ? all.filter((l) => l.rl && !l.del).length : 0;
    sub.textContent = folders.length ? `${plural(counts.folders, 'folder')}  \u00b7  ${plural(counts.links, 'link')}` : '';
    if (st.viewSig !== st.view) { st.viewSig = st.view; viewBtn.replaceChildren(icon(st.view === 'grid' ? 'list' : 'grid', { size: 20 })); viewBtn.setAttribute('aria-label', st.view === 'grid' ? 'Switch to list' : 'Switch to grid'); }   // v2.6.9: not rebuilt on every change
    const syncing = dataWaiting(engine);   // v2.6.12: also while the first sync of a reload has not finished (it was: only while a sync runs)
    if (locksUnverified(engine) || (!folders.length && syncing)) { sub.textContent = ''; grid = null; gate.shown(); body.replaceChildren(skeletonRows('folder', 6, { list: st.view === 'list' })); return; }   // v2.7.3: the same grid or list the real folders use
    { const w = gate.wait(); if (w) { clearTimeout(gateT); gateT = setTimeout(update, w); return; } }   // v2.6.10: keep the skeleton a moment
    if (gate.reveal()) softIn(body, { from: 0, ms: 320 });   // v2.6.10: the folders ease in where the skeleton was
    if (!folders.length) { grid = null; body.replaceChildren(emptyState({ art: 'library', title: 'Your library is empty', text: 'Create a folder for a topic, or import links and let Linkivo file them for you.', actions: [{ label: 'New folder', primary: true, onClick: () => createAndOpen(engine, router) }, { label: 'Import links', href: '/import' }] })); return; }
    const list = sortFolders(filterFolders(folders, st), st.sort);
    const showFav = (!st.q.trim() || 'favourites'.includes(st.q.trim().toLowerCase())) && st.filter === 'all';
    const showSaved = savedOn() && (!st.q.trim() || 'saved for later'.includes(st.q.trim().toLowerCase())) && st.filter === 'all';   // v2.6.12: the fixed Saved for later folder, right after Favourites (hidden when it is switched off)
    const wide = st.view === 'list';
    const entries = [...(showFav ? [favouritesFolder(favCount)] : []), ...(showSaved ? [savedFolder(savedCount)] : []), ...list];
    if (!list.length && !showFav && !showSaved) { grid = null; body.replaceChildren(emptyState({ art: 'search', title: 'No folder matches', text: 'Try another name or clear the filter.', actions: [{ label: 'Clear filters', onClick: () => { st.q = ''; st.filter = 'all'; search.value = ''; update(); } }] })); return; }
    // v2.6.9 (owner: "after an action everything loads again"): the grid stays; only the cards whose data changed are rebuilt, new ones are added, gone ones removed, moved ones moved
    const fresh = !grid || !grid.isConnected || grid.dataset.wide !== String(wide);
    if (fresh) { grid = h('div', { class: ['lib-grid', wide && 'is-list'], role: 'list', 'data-wide': String(wide) }); body.replaceChildren(grid); }
    // v2.6.10 (owner: after an unlock or any load, lists must not just pop): a card that appears fades in, one that goes away fades out, the rest glide to their new place
    liveList(grid, entries, {
      key: (f) => f.id,
      sig: (f) => [f.name, f.lc || 0, f.up || 0, colorOf(f), f.icon || '', f.pinned ? 1 : 0, f.lk ? 1 : 0].join('|'),
      build: (f) => { const n = card(f, wide); n.setAttribute('role', 'listitem'); return n; },
      patch: (node, f) => patchCard(node, f),   // v2.6.12: in place, never rebuilt
      enter: !(fresh || !st.painted)
    });
    if (fresh && st.painted) softIn(grid, { from: 0.4, ms: 220 });   // a switch of view or a return from an empty state eases in
    st.painted = true;
  }
  let grid = null;   // v2.6.9: the folder grid element that is reconciled

  const stopSticky = watchSticky(page.querySelector('.lib-head'), document.getElementById('page-root') || document.scrollingElement);   // v2.6.9: soft fade under the fixed header while stuck
  let t = 0; search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = search.value; update(); }, 120); });
    viewBtn.addEventListener('click', () => { st.view = st.view === 'grid' ? 'list' : 'grid'; setPref(LIB.view, st.view); update(); });
  let raf = 0; const off = engine.subscribe((ev) => { if (ev.type === 'change' || ev.type === 'ready' || ev.type === 'sync') { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); } });
  // v2.5.7 (owner): Library layout and folder order that arrive from another device (settings sync) apply at once, without a reload
  const offPrefs = [
    prefsStore.onChange(LIB.view, () => { const v = pref(LIB.view); if (v !== st.view) { st.view = v; update(); } }),
    prefsStore.onChange(LIB.sort, () => { const v = pref(LIB.sort); if (v !== st.sort) { st.sort = v; try { sortSel.setValue(v); } catch { /* ignore */ } update(); } })
  ];
  // ---- keyboard (v2.2.1) ----
  const keys = [
    { keys: '/', desc: 'Search folders', run: () => search.focus() },
    { keys: 'mod+f', desc: 'Search folders', run: () => search.focus() },
    { keys: 'n', desc: 'New folder', run: () => createAndOpen(engine, router) },
    { keys: 'i', desc: 'Import links', run: () => router.navigate('/import') },
    { keys: 'v', desc: 'Switch grid and list', run: () => viewBtn.click() },
    { keys: '?', desc: 'Show these shortcuts', run: () => openShortcutHelp(keys) }
  ];
  const offKeys = registerShortcuts(keys);
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape') { search.value = ''; st.q = ''; search.blur(); update(); } });
  update();
  // v2.2.3 (owner): the install suggestion shows HERE only (not on other pages), as a dock that follows the bottom bar
  const suggest = mountInstallSuggest({ mountDock, page });
  return () => { clearTimeout(gateT); stopSticky(); stopHold(); off(); offPrefs.forEach((o) => o()); offKeys(); cancelAnimationFrame(raf); clearTimeout(t); suggest.remove(); };
}

export async function refresh() { /* v2.5.3: the router rebuilds the page after the app-wide refresh (core/refresh.js); nothing page-specific is left to do */ }
