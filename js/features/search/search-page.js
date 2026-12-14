/**
 * Linkivo — js/features/search/search-page.js  (v2.3.0)
 * Purpose: global search, route /search (bottom bar, sidebar, Ctrl or Cmd + K). One field searches settings, folders and links at once; results come in
 *          categories that each start short and grow by 10 with "See more". With an empty field it lists the recent searches (5, then all 50 on request).
 *          A tapped result saves the search. Links open in the Preview (or a new tab, setting "Open links in"). Matching words are shown in bold.
 *          v2.3.1: the app's own pages are found too (Pages group); a setting result opens its category scrolled to THAT row, which flashes ("?focus="); results
 *          rise in one after another and new rows of "See more" rise in on their own; the search field is a sticky header with a small top gap and a fade under it.
 * Page module: mount(container, ctx)      Pure logic: search-core.js
 */
import { flagsOf } from '../../core/sensitive-lists.js';   // v2.6.2
import { settingsShortcut } from '../../ui/settings-shortcut.js';
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { loadCss } from '../../core/css-loader.js';
import { prefs } from '../../core/local-prefs.js';
import { getEngine } from '../../core/app-data.js';
import { getLock } from '../../core/lock.js';
import { vaultOn, vaultCodeMatch, getVault, subscribeVault, VAULT_PREFIXES } from '../../core/vault.js';
import { tryCode } from '../vault/vault-unlock.js';
import { toast } from '../../ui/toast.js';   // v2.6.9
import { playUnlockBurst, unlockToastLead } from '../../ui/unlock-burst.js';   // v2.6.9: the animation plays inside a toast (owner)
import { plural } from '../../core/format.js';
import { registerShortcuts } from '../../core/shortcuts.js';
import { faviconUrl, linkTitle, safeHref, folderTile } from '../library/folder-style.js';
import { createThumb } from '../../ui/thumb.js';
import { visibleCatalog, visibleSections } from '../settings/catalog.js';
import { appPages } from './search-pages.js';
import { staggerIn } from '../../ui/motion.js';
import { createIndex, searchFolders, searchSettings, searchPages, tokens, highlightParts, readHistory, pushHistory, removeHistory } from './search-core.js';
import { clearSearchHistory, historyStore } from './search-store.js';

let phoneFocused = false;   // lives until the page is reloaded (a module variable on purpose)
const SHOW = { pages: 3, settings: 3, folders: 4, links: 8 }, STEP = 10, RECENT = 5;
let lastQuery = '';   // kept while the app stays open, so Back from a result returns to the same search
const index = createIndex();
subscribeVault((v) => { if (!v.open) index.clear(); });   // v2.5.3: links of an open vault are searchable; when it closes their words leave the index at once

/** v2.5.4 (owner): once locked folders are set up, any search text that STARTS with one of the code symbols (@ # % $ !) is never remembered (not in the recent searches, not as the last query),
 *  whether it is a real code, a wrong code or half typed. It still searches like any text. Before this (v2.5.2) only text shaped like a code was skipped. */
const codeLike = (t) => vaultOn() && VAULT_PREFIXES.includes(String(t ?? '').trim()[0]);
const marked = (text, words) => highlightParts(text, words).map((p) => (p.hit ? h('mark', { text: p.text }) : p.text));

let activeRefresh = null;   // v2.6.12: pull-to-refresh on Search repaints the results from the freshly synced data; the typed text and the scroll stay
export async function refresh() { if (activeRefresh) await activeRefresh(); return true; }

export async function mount(container, ctx) {
  await loadCss('/css/pages/search.css');
  const engine = getEngine(), router = ctx.router, store = historyStore();
  const st = { q: ctx.query.q || lastQuery, shown: { ...SHOW }, all: false };
  const input = h('input', { class: 'input sp-input', type: 'search', placeholder: 'Search links, folders, pages and settings', 'aria-label': 'Search links, folders, pages and settings', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search', value: st.q });
  const clear = h('button', { type: 'button', class: 'btn-icon sp-clear', 'aria-label': 'Clear search', hidden: !st.q, on: { click: () => { input.value = ''; setQuery(''); input.focus(); } } }, icon('close', { size: 18 }));
  const out = h('div', { class: 'sp-out', 'aria-live': 'polite' });
  const page = h('div', { class: 'page sp page-enter' }, h('h1', { class: 'sr-only', text: 'Search' }), h('div', { class: 'sp-head' }, h('div', { class: 'sp-bar' }, icon('search', { size: 20 }), input, clear, settingsShortcut('search', 'Search settings'))), out);
  container.appendChild(page);
  const headEl = page.querySelector('.sp-head');   // v2.4.2: the fade under the bar only shows while the page is scrolled
  const onScroll = () => headEl.classList.toggle('is-stuck', container.scrollTop > 6);
  container.addEventListener('scroll', onScroll, { passive: true });

  const keep = (q) => { if (codeLike(q)) return; if (prefs.get('search.recent', true) !== false) pushHistory(store, q); };   // v2.3.1: setting "Remember recent searches"
  const openFrom = (e, q) => { keep(q); return e; };

  function setQuery(q) { st.q = q; lastQuery = codeLike(q) ? '' : q; st.shown = { ...SHOW }; clear.hidden = !q; paint({ fresh: !st.had }); }   // rows rise in when results APPEAR (from the recent list or an empty result); later keystrokes just update them

  const added = [];   // v2.3.1: the rows that are new in this paint (all of them for a new query, only the newly shown ones after "See more")
  function group(title, count, items, kind, shown) {
    const more = count - shown, from = st.grow && st.grow.kind === kind ? st.grow.from : 0;
    if (st.fresh) added.push(...items); else if (st.grow && st.grow.kind === kind) added.push(...items.slice(from));
    return h('section', { class: 'sp-group', 'aria-label': title },
      h('h2', { class: 'sp-h' }, title, h('span', { class: 'sp-count', text: String(count) })),
      h('ul', { class: 'sp-list' }, items),
      more > 0 && h('button', { type: 'button', class: 'btn btn-sm sp-more', on: { click: () => { st.grow = { kind, from: shown }; st.shown[kind] += STEP; paint(); } } }, `See more (${Math.min(STEP, more)} of ${more})`));
  }
  const li = (...kids) => h('li', null, ...kids);
  /** The "Nothing found" placeholder. A code typed in the box shows THIS too (v2.5.4), so a screen never tells a wrong code from a search without results; `ic` is the icon slot where the unlock animation plays. */
  const nothingFound = () => { const ic = h('div', { class: 'sp-empty-ic' }, icon('search', { size: 28 })); return { ic, el: h('div', { class: 'sp-empty' }, ic, h('strong', { text: 'Nothing found' }), h('span', { text: 'Try fewer or different words. Every word you type must appear somewhere in the link, folder, page or setting.' })) }; };

  const pages = appPages(visibleSections());
  function paint({ fresh = false } = {}) {
    const q = st.q.trim(), ws = tokens(q);
    st.fresh = fresh; added.length = 0;
    if (!ws.length) { st.grow = null; st.had = false; return paintRecent(); }
    const withApp = prefs.get('search.pages', true) !== false;   // v2.3.1: setting "Find app pages and settings"
    const pgs = withApp ? searchPages(pages, q, 12) : [];
    const links = engine ? index.search(engine.listLinks(), q, 400) : [];
    const folders = engine ? searchFolders(engine.listFolders(), q) : [];
    const sets = withApp ? searchSettings(visibleCatalog(), visibleSections(), q) : [];
    const tab = prefs.get('lib.openIn', 'preview') === 'tab';
    // v2.6.9 (owner: an action must not rebuild the whole page): a data change that leaves every shown result the same (a pin, a favourite: the results do not show them) repaints nothing
    const sig = [q, tab, st.shown.pages, st.shown.settings, st.shown.folders, st.shown.links, pgs.map((r) => r.page.path).join(), sets.map((r) => r.entry.id).join(), folders.map((r) => r.folder.id + r.folder.name).join(), links.map(({ link: l }) => `${l.id}${l.title}${l.host}${engine ? (engine.getFolder(l.fid) || {}).name : ''}`).join()].join('\u0001');
    if (!fresh && st.had && sig === st.sig) { st.grow = null; return; }
    st.sig = sig;
    const nodes = [];
    if (pgs.length) nodes.push(group('Pages', pgs.length, pgs.slice(0, st.shown.pages).map((r) => li(h('a', { class: 'sp-item', href: r.page.path, on: { click: (e) => openFrom(e, q) } }, h('span', { class: 'sp-ic' }, icon(r.page.icon, { size: 18 })), h('span', { class: 'sp-t' }, h('span', { class: 'sp-name' }, marked(r.page.label, ws)), h('span', { class: 'sp-sub', text: r.page.desc }))))), 'pages', st.shown.pages));
    // v2.6.2 (owner): a settings result must always lead somewhere: the Recycle Bin entry is a card at the top (not a row of a section), so it opens its page directly
    if (sets.length) nodes.push(group('Settings', sets.length, sets.slice(0, st.shown.settings).map((r) => li(h('a', { class: 'sp-item', href: r.entry.id === 'recycleBin' ? '/settings/recycle-bin' : `/settings/${r.section}?focus=${encodeURIComponent(r.entry.id)}`, on: { click: (e) => openFrom(e, q) } }, h('span', { class: 'sp-ic' }, icon(visibleSections().find((s) => s.id === r.section)?.icon || 'settings', { size: 18 })), h('span', { class: 'sp-t' }, h('span', { class: 'sp-name' }, marked(r.entry.label, ws)), h('span', { class: 'sp-sub', text: r.sectionLabel }))))), 'settings', st.shown.settings));
    if (folders.length) nodes.push(group('Folders', folders.length, folders.slice(0, st.shown.folders).map((r) => li(h('a', { class: 'sp-item', href: `/folder/${encodeURIComponent(r.folder.id)}`, on: { click: (e) => openFrom(e, q) } }, folderTile(r.folder, 32), h('span', { class: 'sp-t' }, h('span', { class: 'sp-name' }, marked(r.folder.name, ws)), h('span', { class: 'sp-sub', text: plural(r.folder.lc || 0, 'link') }))))), 'folders', st.shown.folders));
    if (links.length) nodes.push(group('Links', links.length, links.slice(0, st.shown.links).map(({ link: l }) => {
      const f = engine.getFolder(l.fid);
      const a = h('a', { class: 'sp-item', href: tab ? safeHref(l.url) : `/link/${encodeURIComponent(l.id)}`, target: tab ? '_blank' : null, rel: tab ? 'noopener noreferrer' : null, 'data-native': tab ? '' : null, on: { click: (e) => openFrom(e, q) } },
        createThumb({ engine, id: l.id, host: l.host, url: l.url, favicon: faviconUrl(l.host), variant: 'sm', fl: flagsOf(l) }),   // v2.4.4: thumbnail, else screenshot, else the site icon
        h('span', { class: 'sp-t' }, h('span', { class: 'sp-name' }, marked(linkTitle(l), ws)), h('span', { class: 'sp-sub' }, marked(l.host || l.url, ws), f ? ` \u00b7 ${f.name}` : '')));
      return li(a);
    }), 'links', st.shown.links));
    out.replaceChildren(...(nodes.length ? nodes : [nothingFound().el]));
    st.had = nodes.length > 0;
    staggerIn(added.map((x) => x.firstElementChild || x), { step: 22, max: 14 });
    st.grow = null; st.fresh = false;
  }

  function paintRecent() {
    const hist = prefs.get('search.recent', true) !== false ? readHistory(store) : [];
    if (!hist.length) { out.replaceChildren(h('div', { class: 'sp-empty' }, icon('search', { size: 28 }), h('strong', { text: 'Search everything' }), h('span', { text: 'Type a word from a title, address, tag or description. Folders and settings are found too.' }))); return; }
    const list = st.all ? hist : hist.slice(0, RECENT);
    out.replaceChildren(h('section', { class: 'sp-group', 'aria-label': 'Recent searches' },
      h('h2', { class: 'sp-h' }, 'Recent searches', h('button', { type: 'button', class: 'link sp-clearall', on: { click: () => { clearSearchHistory(); paint(); } } }, 'Clear all')),
      h('ul', { class: 'sp-list' }, list.map((q) => li(h('div', { class: 'sp-recent' },
        h('button', { type: 'button', class: 'sp-item', on: { click: () => { input.value = q; setQuery(q); input.focus(); } } }, h('span', { class: 'sp-ic' }, icon('history', { size: 18 })), h('span', { class: 'sp-t' }, h('span', { class: 'sp-name', text: q }))),
        h('button', { type: 'button', class: 'btn-icon sp-x', 'aria-label': `Remove ${q} from recent searches`, on: { click: () => { removeHistory(store, q); paint(); } } }, icon('close', { size: 16 })))))),
      !st.all && hist.length > RECENT && h('button', { type: 'button', class: 'btn btn-sm sp-more', on: { click: () => { st.all = true; paint(); } } }, `Show all ${hist.length}`)));
  }

  let timer = 0;
  // v2.5.3 (owner): the code (symbol + six digits, e.g. %000000) is recognised by its SHAPE only, locally, and tried when Enter is pressed. Until then it is an ordinary search text (never remembered, see codeLike).
  // v2.5.4 (owner): the box is emptied and the page shows the SAME "Nothing found" placeholder as for any search without results. A wrong code leaves it like that (no message, no sign that locked folders exist;
  // the Worker counts the miss like any wrong PIN). A right code plays the unlock animation INSIDE that placeholder (no full-screen burst, no toast).
  async function tryVaultCode(code) {
    const nf = nothingFound(); out.replaceChildren(nf.el); st.had = false;
    if (getVault().open) return;
    // v2.6.9 (owner): a right code shows a toast and the padlock opens INSIDE it (a wrong code still shows nothing: no sign that locked folders exist)
    if (await tryCode(code)) { const lead = unlockToastLead(); toast('Locked folders are open.', { lead, duration: 2400 }); playUnlockBurst(lead, { inline: true, hold: 1500 }); }
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => setQuery(input.value), 70); clear.hidden = !input.value; });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const code = vaultOn() ? vaultCodeMatch(input.value, getLock().vaultPrefix) : null;
    if (code) { e.preventDefault(); clearTimeout(timer); input.value = ''; clear.hidden = true; st.q = ''; lastQuery = ''; input.blur(); tryVaultCode(code); return; }
    clearTimeout(timer); setQuery(input.value); keep(input.value);
    const first = matchMedia('(hover: hover) and (pointer: fine)').matches && out.querySelector('.sp-item');
    if (first) first.focus(); else input.blur();   // v2.6.13 (owner): on a PC the keyboard goes on into the results
  });
  // v2.6.13 (owner): Up / Down walk through the results, Enter opens (native), Esc or typing goes back to the field.
  page.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const items = [...out.querySelectorAll('.sp-item')], i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length || (i < 0 && document.activeElement !== input)) return;
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : i - 1;
      if (next < 0) input.focus(); else { items[next].focus(); items[next].scrollIntoView({ block: 'nearest' }); }
    } else if (i >= 0 && (e.key === 'Escape' || (e.key.length === 1 && e.key !== ' '))) { if (e.key === 'Escape') e.preventDefault(); input.focus(); }
  });
  const off = registerShortcuts([{ keys: 'mod+k', desc: 'Search', inInput: true, run: (e) => { e.preventDefault(); input.focus(); input.select(); } }, { keys: '/', desc: 'Focus the search field', run: (e) => { e.preventDefault(); input.focus(); } }]);
  const offEngine = engine ? engine.subscribe((e) => { if (e.type === 'change' && st.q.trim()) paint(); }) : () => {};   // a data change repaints without the rise animation
  paint();
  // v2.3.2 (owner): on a PC the field is active every time the page opens; on a phone (touch) only the FIRST visit after a (re)load focuses it and opens the
  // keyboard, later visits show the page quietly so the keyboard does not jump up each time.
  const fine = typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (fine || !phoneFocused) { phoneFocused = true; setTimeout(() => input.focus({ preventScroll: true }), 60); }
  // v2.6.2 (owner): already on Search and the person taps Search in the bottom bar (or the sidebar) again: the field gets the focus, so the phone's keyboard opens. Capture phase: it runs
  // before the router would treat the tap as a navigation to the page that is already open.
  const onSearchTab = (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[href="/search"], a[href^="/search?"]');
    if (!a || !container.contains(input)) return;
    if (a.closest('.sp, .sp-head, .sp-bar')) return;   // links inside the page itself are not the bar
    e.preventDefault(); e.stopPropagation(); input.focus(); try { input.select(); } catch { /* not selectable */ }
  };
  document.addEventListener('click', onSearchTab, true);
  activeRefresh = async () => { paint({}); };
  return () => { activeRefresh = null; clearTimeout(timer); off(); offEngine(); container.removeEventListener('scroll', onScroll); document.removeEventListener('click', onSearchTab, true); };
}
