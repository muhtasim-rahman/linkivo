/**
 * Linkivo — js/features/history/history-page.js  (v2.4.1, layout v2.5.7)
 * Purpose: the History page (route /profile/history, reached from Profile and Settings). Every link you opened, newest first, grouped by day
 *          (Today, Yesterday, then dates). Search over title, address and site; a filter for how it was opened (Preview, Opened site, Random);
 *          a three-dot menu per entry; multi-select with Remove; Clear history in the page menu. The list is read from where the History setting keeps it
 *          (this device or the account) and entries past the chosen keep time are removed when the page opens.
 *          Long lists show 150 entries at a time ("Show more") so 2,000 entries stay light.
 *          v2.4.2 (owner): the header has a settings icon (opens Settings > History) instead of the three-dot menu; picking entries is the select icon only; the
 *          red Clear history button sits in the header row on wide screens and in a card above the list on phones; the favicon turns into a check box on hover
 *          (ui/pick-tile.js); a day heading shows how many entries it holds.
 * Page module: mount(container, ctx) -> unmount
 */
import { flagsOf } from '../../core/sensitive-lists.js';   // v2.6.2
import { browserHistoryNote } from '../../ui/browser-history-note.js';   // v2.5.5
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { loadCss } from '../../core/css-loader.js';
import { prefs } from '../../core/local-prefs.js';
import { getEngine, getHistory } from '../../core/app-data.js';
import { openMenu } from '../../ui/popover.js';
import { toast } from '../../ui/toast.js';
import { confirmDialog } from '../../ui/confirm.js';
import { openSheet } from '../../ui/sheet.js';   // v2.5.7: the "about clearing" note opens from an info button
import { emptyState } from '../../ui/empty-state.js';
import { mountDock } from '../../ui/dock.js';
import { selBarContent } from '../../ui/sel-bar.js';
import { faviconUrl, safeHref } from '../library/folder-style.js';
import { createPager } from '../../ui/paged.js';
import { syncPick, pickTile } from '../../ui/pick-tile.js';
import { refreshButton } from '../../ui/refresh-button.js';
import { createThumb } from '../../ui/thumb.js';
import { copyText } from '../library/link-actions.js';
import { keepMs } from '../../core/history.js';
import { isAdminView } from '../../core/admin.js';
import { plural } from '../../core/format.js';
import { createSelGuard } from '../../ui/sel-guard.js';   // v2.6.5: Back / Esc / reload ask before a selection is dropped
import { attachLongPress } from '../../ui/long-press.js';   // v2.6.5: long-press a row on a phone = select it
import { registerShortcuts } from '../../core/shortcuts.js';
import { reconcileList, resetKeyed } from '../../ui/keyed.js';   // v2.6.9: a change patches the day groups that changed
import { skeletonRows, createSkelGate } from '../../ui/skeleton.js';   // v2.6.9; v2.6.10: minimum skeleton time, then a fade
import { watchSticky } from '../../ui/sticky-fade.js';   // v2.6.9: soft fade under the fixed header while stuck
import { attachDragSelect } from '../../ui/drag-select.js';   // v2.6.9 (owner item 7)
import { rectsTouch } from '../../ui/drag-select.js';
import { softIn } from '../../ui/motion.js';   // v2.6.9
import { log } from '../../core/logger.js';

const PAGE = 100;   // v2.4.3 (owner): 100 at a time, the next 100 load while scrolling (was 150 with a button)
const SRC = { preview: { label: 'Preview', icon: 'eye' }, click: { label: 'Opened site', icon: 'external' }, random: { label: 'Random', icon: 'random' } };
const FILTERS = [['all', 'All'], ['preview', 'Preview'], ['click', 'Opened site'], ['random', 'Random']];

/** "Today", "Yesterday", a weekday for the last week, otherwise the date. */
export function dayLabel(ts, now = Date.now()) {
  const d = new Date(ts), n = new Date(now);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 864e5);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return d.toLocaleDateString('en', { weekday: 'long' });
  return d.toLocaleDateString('en', { day: 'numeric', month: 'long', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' });
}
const timeOf = (ts) => new Date(ts).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
/** Groups entries (already newest first) by calendar day. */
export function groupByDay(rows, now = Date.now()) {
  const out = []; let key = '';
  for (const e of rows) { const label = dayLabel(e.ts, now); const k = new Date(e.ts).toDateString(); if (k !== key) { key = k; out.push({ label, rows: [] }); } out[out.length - 1].rows.push(e); }
  return out;
}

export async function mount(container, ctx) {
  const engine = getEngine(), hist = getHistory(), router = ctx.router;
  await loadCss('/css/pages/history.css');
  if (!engine || !hist) { container.appendChild(h('div', { class: 'page' }, emptyState({ art: 'lost', title: 'History is not ready', text: 'Wait a moment and try again, or reload the app.', actions: [{ label: 'Open profile', href: '/profile', primary: true }] }))); return () => {}; }

  const gate = createSkelGate();   // v2.6.10
  const st = { q: '', src: 'all', shown: PAGE, selecting: false, selected: new Set(), loading: true, failed: false, fSig: null };   // v2.6.9: loading = the first read of the list is still running (skeleton); failed = it could not be read (placeholder with Reload)
  const pager = createPager({ scroller: document.getElementById('page-root'), noun: 'entries', onGrow: () => paint() });
  const list = h('div', { class: 'hs-list' });
  const guard = createSelGuard({ count: () => st.selected.size, drop: () => setSelecting(false), noun: 'item', back: () => { if (typeof history !== 'undefined') history.back(); } });   // v2.6.5 (owner items 11, 49); v2.6.7: Back asks, then goes back
  const info = h('p', { class: 'hs-info', role: 'status' });
  const bar = h('div', { class: 'selbar', role: 'toolbar', 'aria-label': 'Selected entries', hidden: true });
  const removeDock = mountDock(bar);
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search history', 'aria-label': 'Search history', autocomplete: 'off' });
  const filter = h('div', { class: 'seg hs-filter', role: 'radiogroup', 'aria-label': 'How it was opened' });
  const setBtn = h('a', { class: 'btn-icon', href: '/settings/history', 'aria-label': 'History settings', 'data-tip': 'History settings' }, icon('settings', { size: 20 }));   // v2.4.2: replaces the three-dot menu
  // v2.5.7 (owner): ONE small Clear button (no big card, same on phones and wide screens) and the note about the browser's own history behind an info button
  const clearBtn = h('button', { type: 'button', class: 'btn btn-sm hs-clear', 'aria-label': 'Clear all history' }, icon('trash', { size: 16 }), h('span', { text: 'Clear all' }));
  const noteBtn = h('button', { type: 'button', class: 'btn-icon hs-note-btn', 'aria-label': 'About clearing history', 'data-tip': 'About clearing history' }, icon('info', { size: 18 }));
  const selBtn = h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Select entries', 'aria-pressed': 'false' }, icon('check-square', { size: 20 }));

  container.appendChild(h('div', { class: 'page hs page-enter' },
    h('header', { class: 'page-head hs-head' },
      h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Back to profile', on: { click: () => router.navigate('/profile') } }, icon('arrow-left', { size: 20 })),
      h('h1', { class: 'page-title', text: 'History' }), h('div', { class: 'page-actions' }, refreshButton(), selBtn, setBtn)),
    h('div', { class: 'hs-tools' }, h('div', { class: 'hs-search' }, icon('search', { size: 18 }), search), filter),
    h('div', { class: 'hs-meta' }, info, h('div', { class: 'hs-meta-act' }, noteBtn, clearBtn)), list));

  const rows = () => {
    const q = st.q.trim().toLowerCase();
    return hist.list().filter((e) => (st.src === 'all' || e.src === st.src) && (!q || `${e.title} ${e.url} ${e.host}`.toLowerCase().includes(q)));
  };
  const keepText = () => { const k = keepMs(prefs.get('history.keep', '7d'), isAdminView()); return k === 0 ? 'History is off' : k === Infinity ? 'Kept with no time limit' : `Kept for ${Math.round(k / 36e5) < 24 ? plural(Math.round(k / 36e5), 'hour') : plural(Math.round(k / 864e5), 'day')}`; };
  const whereText = () => (hist.where() === 'account' ? 'in your account' : 'on this device');

  function paintFilter() {
    if (st.fSig === st.src) return; st.fSig = st.src;   // v2.6.9: the filter row is rebuilt only when the choice changed
    filter.replaceChildren(...FILTERS.map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(st.src === v), text: l, on: { click: () => { st.src = v; pager.reset(); paint(); } } })));
  }
  function menuFor(e, anchor) {
    const l = engine.getLink(e.lid); const live = l && !l.del;
    return openMenu(anchor, [
      live && { label: 'Open preview', icon: 'eye', onSelect: () => router.navigate(`/link/${encodeURIComponent(e.lid)}`) },
      { label: 'Open in new tab', icon: 'external', onSelect: () => { const href = safeHref(e.url); if (href !== '#') window.open(href, '_blank', 'noopener,noreferrer'); } },
      { label: 'Copy URL', icon: 'copy', tick: 'Copied', onSelect: () => copyText(e.url) },
      { separator: true },
      { label: 'Remove from history', icon: 'trash', danger: true, onSelect: () => hist.remove([e.id]).then(() => toast('Removed from history.')).catch(() => toast('Could not remove it.', { type: 'error' })) }
    ].filter(Boolean));
  }
  function item(e) {
    const l = engine.getLink(e.lid), live = l && !l.del, s = SRC[e.src] || SRC.preview;
    const on = st.selected.has(e.id);
    const toggle = () => { st.selected.has(e.id) ? st.selected.delete(e.id) : st.selected.add(e.id); if (st.selecting && !st.selected.size) { setSelecting(false); return; }   /* v2.6.11 (owner): nothing picked = the multi-select ends by itself */ if (!st.selecting) { st.selecting = true; selBtn.setAttribute('aria-pressed', 'true'); guard.start(); } patchSelection(); paintBar(); };   // v2.6.3: patched in place, no rebuild
    const tile = pickTile({ face: createThumb({ engine, id: e.lid, host: e.host, url: e.url, favicon: faviconUrl(e.host), fl: flagsOf({ ...(l || {}), url: e.url, host: e.host, title: e.title || (l && l.title) || '' }) }), corner: true, on, selecting: st.selecting, label: `Select ${e.title || e.host || 'entry'}`, onToggle: toggle });
    const more = h('button', { type: 'button', class: 'btn-icon hs-more', 'aria-label': `Options for ${e.title || e.host || 'entry'}`, 'aria-haspopup': 'menu' }, icon('more', { size: 18 }));
    more.addEventListener('click', (ev) => { ev.stopPropagation(); more._m = menuFor(e, more); });
    const main = h(live ? 'a' : 'div', { class: 'hs-main', draggable: 'false', href: live ? `/link/${encodeURIComponent(e.lid)}` : null, 'data-native': st.selecting ? '' : null, title: e.url || null, 'data-native-title': '' },   // v2.6.10 (owner): the address is the browser's own tooltip, like the folder page (! old: 'data-tip': e.url)
      tile,
      h('span', { class: 'hs-tx' }, h('span', { class: 'hs-t', text: e.title || e.host || e.url }),
        h('span', { class: 'hs-u' }, h('span', { class: 'hs-host', text: e.host || e.url }), h('span', { class: 'hs-dot', 'aria-hidden': 'true', text: '\u00b7' }), h('time', { class: 'hs-time', text: timeOf(e.ts), datetime: new Date(e.ts).toISOString() }), live ? null : h('em', { class: 'hs-gone', text: 'removed' }))),
      h('span', { class: 'hs-src', title: s.label, 'data-native-title': '' }, icon(s.icon, { size: 14, label: s.label })));   // v2.6.10: HTML label (! old: data-tip)
    main.addEventListener('click', (ev) => {
      if (st.selecting) { ev.preventDefault(); toggle(); return; }
      if (!live) { ev.preventDefault(); const href = safeHref(e.url); if (href !== '#') window.open(href, '_blank', 'noopener,noreferrer'); }
    });
    more.hidden = st.selecting;   // v2.6.3: hidden, not removed, so a selection change does not rebuild the row
    return h('li', { class: ['hs-item', 'pk-row', on && 'is-on'], 'data-id': e.id }, main, more);
  }

  function paintBar() {
    bar.hidden = !st.selecting; if (!st.selecting) return;
    const all = rows(), allOn = all.length > 0 && all.every((e) => st.selected.has(e.id));
    bar.replaceChildren(...selBarContent({ count: st.selected.size, allOn, closeLabel: 'Done selecting', onClose: () => setSelecting(false),
      onAll: () => { st.selected = new Set(allOn ? [] : all.map((e) => e.id)); patchSelection(); paintBar(); },
      actions: [{ icon: 'trash', label: 'Remove', danger: true, onClick: async () => { const ids = [...st.selected]; if (!ids.length) return; try { await hist.remove(ids); st.selected.clear(); toast(`Removed ${plural(ids.length, 'entry', 'entries')}.`); } catch { toast('Could not remove them.', { type: 'error' }); } } }] }));
  }
  function setSelecting(on) { st.selecting = on; if (!on) st.selected.clear(); if (on) guard.start(); else guard.stop(); selBtn.setAttribute('aria-pressed', String(on)); patchSelection(); paintBar(); }
  /** v2.6.3 (owner): ticking one entry made every other row blink (the whole list was rebuilt). Now the rows on screen are patched. */
  function patchSelection() {
    for (const li of list.querySelectorAll('.hs-item')) {
      const on = st.selected.has(li.dataset.id);
      li.classList.toggle('is-on', on); syncPick(li.querySelector('.pk'), { on, selecting: st.selecting });
      const main = li.querySelector('.hs-main'), more = li.querySelector('.hs-more');
      if (main) { if (st.selecting) main.setAttribute('data-native', ''); else main.removeAttribute('data-native'); }
      if (more) more.hidden = st.selecting;
    }
  }

  const paintClear = () => { clearBtn.disabled = hist.list().length === 0; };   // v2.5.7: replaces the summary card
  async function clearAll() {
    // v2.5.5 (owner): the popup says what is NOT cleared (the browser's own history) and links to the steps
    if (!(await confirmDialog({ title: 'Clear all history?', message: h('div', null, h('p', { text: `Every entry ${whereText()} is removed. Your links and folders are not touched.` }), browserHistoryNote()), confirmLabel: 'Clear history', danger: true }))) return;
    try { await hist.clear(); toast('History cleared.'); } catch { toast('Could not clear history. Try again.', { type: 'error' }); }
  }
  /** v2.6.9 (owner): a failure while the list is built shows a placeholder with Reload in the list area; the header, the search and the filter stay. */
  const showStatic = (node) => { resetKeyed(list); list.classList.remove('is-keyed'); list.replaceChildren(node); };
  function paint() {
    try { paintCore(); } catch (e) {
      log.warn('history', 'list failed', String(e && e.message || e));
      showStatic(emptyState({ art: 'lost', title: 'The history could not load', text: 'Something went wrong while reading it.', actions: [{ label: 'Reload', primary: true, onClick: () => reloadList() }] }));
    }
  }
  function paintCore() {
    if (st.failed) { showStatic(emptyState({ art: 'lost', title: 'The history could not load', text: 'It could not be read. Check the connection, then reload.', actions: [{ label: 'Reload', primary: true, onClick: () => reloadList() }] })); return; }
    const all = rows(), shown = all.slice(0, pager.limit());
    pager.setTotal(all.length);
    paintFilter(); paintBar();
    const keep = keepMs(prefs.get('history.keep', '7d'), isAdminView());
    paintClear();
    info.textContent = keep === 0 ? 'History is off. Nothing is being recorded.' : `${all.length ? plural(all.length, 'entry', 'entries') : 'No entries'} \u00b7 ${keepText()} \u00b7 ${whereText()}`;
    if (!all.length && st.loading) { gate.shown(); showStatic(skeletonRows('group', 6)); return; }   // v2.6.9: the first read is still running
    if (!all.length) {
      showStatic(emptyState({ art: 'search', title: st.q || st.src !== 'all' ? 'Nothing matches' : keep === 0 ? 'History is off' : 'No history yet',
        text: st.q || st.src !== 'all' ? 'Try another word or show every kind of entry.' : keep === 0 ? 'Choose how long to keep history and links you open will be listed here.' : 'Links you open from a folder, the preview or Random Discover show up here, newest first.',
        actions: [st.q || st.src !== 'all' ? { label: 'Clear search', onClick: () => { st.q = ''; st.src = 'all'; search.value = ''; paint(); } } : { label: 'History settings', href: '/settings/history', primary: true }] }));
      return;
    }
    const groups = groupByDay(shown);
    if (!list.classList.contains('is-keyed')) { resetKeyed(list); list.replaceChildren(); list.classList.add('is-keyed'); }
    // v2.6.9 (owner: "an action loads everything again"): a day group is rebuilt only when one of its entries changed; the others stay exactly as they are
    reconcileList(list, groups, {
      key: (g) => g.label,
      sig: (g) => g.rows.map((e) => `${e.id}:${e.title || ''}:${e.ts}:${engine.getLink(e.lid)?.del ? 1 : 0}`).join('|'),
      build: (g) => h('section', { class: 'hs-group' }, h('h2', { class: 'hs-day' }, h('span', { text: g.label }), h('span', { class: 'hs-day-n', text: String(g.rows.length) })), h('ul', { class: 'hs-ul' }, g.rows.map(item)))
    });
    list.appendChild(pager.el);   // v2.4.3: the pager footer ("Showing 100 of 840", auto loads the next 100), always last
  }
  /** v2.6.9: Reload of the placeholder and the pull-to-refresh both read the list again; the page frame is never rebuilt. */
  async function reloadList() {
    st.loading = true; st.failed = false; paint();
    try { await hist.load(); await hist.prune(); } catch (e) { log.warn('history', 'reload failed', String(e && e.message || e)); st.failed = true; }
    await settle();
    st.loading = false; paint(); softIn(list, { from: 0, ms: 300 });
  }
  /** v2.6.10 (owner): the skeleton is never gone before it has been seen for a moment (gate.wait), and the list then fades in */
  const settle = () => new Promise((res) => setTimeout(res, gate.wait()));
  inPlace = reloadList;

  let t = 0; search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = search.value; pager.reset(); paint(); }, 120); });
  selBtn.addEventListener('click', () => setSelecting(!st.selecting));
  clearBtn.addEventListener('click', clearAll);
  noteBtn.addEventListener('click', () => openSheet({ title: 'About clearing history', body: browserHistoryNote(), actions: [{ label: 'Got it', variant: 'primary' }] }));
  const off = hist.subscribe(() => paint());
  // v2.6.5 (owner): a long press on a row selects it (touch only, like the folder page); Esc closes the selection after a question
  const stopHold = attachLongPress(list, { selector: '.hs-item', onPress: (li) => { if (!st.selecting) setSelecting(true); st.selected.add(li.dataset.id); patchSelection(); paintBar(); } });
  const offKeys = registerShortcuts([{ keys: 'escape', desc: 'Close the selection (asks first when items are selected)', run: () => { if (st.selecting) guard.ask(); } }]);
  const stopSticky = watchSticky(container.querySelector('.hs-head'), document.getElementById('page-root') || document.scrollingElement);   // v2.6.9
  // v2.6.9 (owner item 7): PC drag-rectangle select over the day groups (the rows are real elements here, so the hit test reads their boxes)
  let dsBase = new Set(), dsWas = false;
  const stopDrag = attachDragSelect({ area: list, outer: document.getElementById('page-root') || document.scrollingElement, host: () => list, scroller: document.getElementById('page-root') || document.scrollingElement, canStart: () => !!list.querySelector('.hs-item'),
    hitTest: (r) => [...list.querySelectorAll('.hs-item')].filter((li) => { const b = li.getBoundingClientRect(); return rectsTouch(r, { left: b.left, top: b.top, right: b.right, bottom: b.bottom }); }).map((li) => li.dataset.id),
    onStart: ({ remove }) => { dsWas = st.selecting; dsBase = new Set(st.selected); if (!st.selecting && !remove) setSelecting(true); },   // v2.6.10: Alt + drag unselects
    onUpdate: (ids, { additive, remove }) => { st.selected = remove ? new Set([...dsBase].filter((x) => !ids.includes(x))) : additive ? new Set([...dsBase, ...ids]) : new Set(ids); patchSelection(); paintBar(); },
    onEnd: ({ cancelled }) => { if (cancelled) st.selected = new Set(dsBase); if (!dsWas && !st.selected.size) setSelecting(false); else { patchSelection(); paintBar(); } } });
  paint();   // the first paint shows the skeleton while the list is read
  hist.load().then(() => hist.prune()).catch((e) => { log.warn('history', 'load failed', String(e && e.message || e)); st.failed = true; }).finally(async () => { await settle(); st.loading = false; gate.reveal(); paint(); softIn(list, { from: 0, ms: 300 }); });   // v2.6.10: minimum skeleton time, then a fade   // reads the chosen store again (the account list may have grown on another device) and applies the keep time
  return () => { inPlace = null; stopSticky(); stopDrag(); guard.stop(); stopHold(); offKeys(); off(); removeDock(); clearTimeout(t); pager.destroy(); };
}

let inPlace = null;   // v2.6.9: set by the mounted page
/** v2.6.9 (owner): refresh reads the list again and repaints the LIST only (header, search and filter stay); true = done in place (core/router.js refreshCurrent). */
export async function refresh() { try { if (!inPlace) return false; await inPlace(); return true; } catch { return false; } }
