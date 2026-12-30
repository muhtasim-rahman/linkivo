/**
 * Linkivo — js/features/duplicates/duplicates-page.js  (v2.6.9, v2.6.10)
 * Purpose: the Duplicate scan (owner item 13). Finds the same page saved more than once, in the folders the person picks (all by default, or one folder from a folder's menu), chooses
 *          the best copy of every group to keep automatically, and removes the extra copies on request (to the Recycle Bin for 15 days, with Undo). The kept copy takes over the favourite,
 *          pin and read-later marks of the removed ones. Groups can be ignored for good ("Ignore this group" / "Ignore this site", js/features/duplicates/dup-ignore.js).
 *          Locked folders: scanned ONLY while the vault is unlocked (the engine does not hold them otherwise). The scan is live: it follows every change of the library.
 * Design: one calm column (a two-column grid on wide screens). Each group is one compact card: the page on top, then one tappable line per copy (a radio: the chosen one is kept, the
 *          others are marked "Remove"), then one button. The scan scope is a row of folder chips, not a form.
 * v2.6.10 (owner): (1) the cards of one row have the SAME height (the button row sits at the bottom); (2) much less red: the kept copy is the accent badge, the others a quiet grey "Remove",
 *          the per-card button is neutral (only the confirmation is red); (3) Sort (most copies, newest, oldest, title, site) and Keep (best copy = default, first saved, last saved, the copy in a
 *          folder) for ALL groups; a click on a copy still overrides one group; (4) results never pop: new cards fade in, removed ones fade out and the rest glide (ui/motion.js, ui/keyed.js);
 *          (5) removing: the cards of every chosen group fade out TOGETHER first, then the copies are deleted in the background in batches of 50 with a running count under the title.
 * v2.6.12 (owner: "when one thing changes, update only that thing, with a short transition"): a group card that changes (another copy kept, one copy gone, a mark added) is PATCHED in place: its picture, title and
 *          copy rows stay, only the radio, the Keep / Remove tag, the count and the button text change, each with a short fade (ui/live.js). The folder chips and the summary line follow the same rule.
 * Page module: mount(container, ctx) / refresh()
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { emptyState } from '../../ui/empty-state.js';
import { confirmDialog } from '../../ui/confirm.js';
import { openMenu } from '../../ui/popover.js';
import { skeletonRows } from '../../ui/skeleton.js';
import { softIn, fadeRemove } from '../../ui/motion.js';
import { liveList, fadeText, fadeSwap, toggleClass } from '../../ui/live.js';   // v2.6.12: ONE in-place update rule (RULES.md section 11)
import { createSelect } from '../../ui/select.js';   // v2.6.10: Sort and Keep
import { chunk } from '../../engine/chunker.js';   // v2.6.10: the background delete runs in batches
import { watchSticky } from '../../ui/sticky-fade.js';
import { createThumb } from '../../ui/thumb.js';
import { loadCss } from '../../core/css-loader.js';
import { getEngine } from '../../core/app-data.js';
import { getVault, subscribeVault, vaultOn } from '../../core/vault.js';
import { pushUndo, undoEntry } from '../../core/undo-stack.js';
import { logActivity } from '../../core/activity.js';
import { plural, relativeTime } from '../../core/format.js';
import { log } from '../../core/logger.js';
import { colorOf, faviconUrl, linkTitle } from '../library/folder-style.js';
import { findGroups, extrasOf, mergePatch, summarize, pickKeep, sortGroups, SORTS, KEEP_RULES } from './duplicate-model.js';
import { isIgnored, ignoreGroup, ignoreHost, clearIgnored, ignoredCount } from './dup-ignore.js';

let inPlace = null;
export async function refresh() { try { return inPlace ? await inPlace() : false; } catch { return false; } }

export async function mount(container, ctx = {}) {
  const engine = getEngine();
  await Promise.all([loadCss('/css/pages/library.css'), loadCss('/css/pages/duplicates.css')]);
  if (!engine) { container.appendChild(emptyState({ art: 'lost', title: 'Duplicates are not available yet', text: 'Your library is still starting. Try again in a moment.' })); return () => {}; }
  const fid0 = new URLSearchParams(location.search).get('fid');
  const st = { fids: fid0 ? new Set([fid0]) : null, keep: new Map(), groups: [], painted: false,
    rule: 'best', ruleFid: null, sort: 'copies',   // v2.6.10: how the kept copy is chosen for every group, and the order of the groups
    hiding: new Set(), busy: null };   // v2.6.10: group keys whose extras are being removed (their cards are already gone from the page); { done, total } while the background delete runs
  let disposed = false, emptying = null;
  const isWide = () => typeof matchMedia === 'function' && matchMedia('(min-width: 900px)').matches;

  // ---- frame
  const sub = h('p', { class: 'dup-sub' }), chips = h('div', { class: 'dup-chips', role: 'group', 'aria-label': 'Folders to scan' });
  const sum = h('div', { class: 'dup-sum', role: 'status', 'aria-live': 'polite' }), list = h('div', { class: 'dup-list' }), foot = h('p', { class: 'dup-foot help' });
  const refreshBtn = h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Scan again', 'data-tip': 'Scan again', on: { click: () => { scan(); softIn(list, { from: 0.4, ms: 220 }); } } }, icon('refresh', { size: 20 }));
  // v2.6.10 (owner): Sort and Keep. Keep applies to EVERY group (a click on one copy still overrides that group); changing the rule forgets those single choices.
  const sortSel = createSelect({ options: SORTS.map(([value, label]) => ({ value, label })), value: st.sort, label: 'Sort the groups', onChange: (v) => { st.sort = v; paint(); } });
  const keepOpts = () => [...KEEP_RULES, ['folder', st.ruleFid && engine.getFolder(st.ruleFid) ? `In ${engine.getFolder(st.ruleFid).name}` : 'In a folder...']].map(([value, label]) => ({ value, label }));
  // v2.6.11 (owner): "In a folder..." no longer opens a small menu that floats over the list. It opens an INLINE row of folder chips right under Sort / Keep (it grows open smoothly, pushes the list down
  // a little, covers nothing). The row stays open while the rule is "In <folder>" so the folder can be switched with one tap; any other rule closes it.
  // ! old (v2.6.10): pickFolderRule() opened a popover menu (openMenu) anchored on the Keep select.
  const keepSel = createSelect({ options: keepOpts(), value: st.rule, label: 'Which copy to keep', onChange: (v) => { if (v === 'folder') openFolderRow(); else applyRule(v, null); } });
  const tools = h('section', { class: 'dup-tools', 'aria-label': 'Sort and keep' }, h('span', { class: 'dup-scope-l', text: 'Sort' }), sortSel, h('span', { class: 'dup-scope-l', text: 'Keep' }), keepSel);
  const fpickIn = h('div', { class: 'dup-fpick-in' });
  const fpick = h('div', { class: 'dup-fpick', 'aria-hidden': 'true' }, fpickIn);
  fpick.toggleAttribute('inert', true);
  /** The folders that really hold a copy of a duplicate, with how many copies each holds. */
  function dupFolders() { const n = new Map(); for (const g of st.groups) for (const l of g.links) n.set(l.fid, (n.get(l.fid) || 0) + 1); return folders().filter((f) => n.has(f.id)).map((f) => ({ f, n: n.get(f.id) })); }
  function paintFolderRow() {
    const list2 = dupFolders();
    fpickIn.replaceChildren(h('p', { class: 'help dup-fpick-h', text: list2.length ? 'In every group, keep the copy that sits in:' : 'No folder has duplicates right now.' }),
      h('div', { class: 'dup-fchips', role: 'group', 'aria-label': 'Folder whose copy stays' }, list2.map(({ f, n }) => {
        const on = st.rule === 'folder' && st.ruleFid === f.id;
        return h('button', { type: 'button', class: ['dup-fchip', on && 'is-on'], 'aria-pressed': String(on), on: { click: () => applyRule('folder', f.id) } },
          h('span', { class: 'dup-fdot', 'aria-hidden': 'true', style: { background: f.color || 'var(--accent)' } }), h('span', { class: 'dup-fname', text: f.name }), h('span', { class: 'dup-fn', text: String(n) }));
      })));
  }
  function showFolderRow(on) { fpick.classList.toggle('is-open', on); fpick.setAttribute('aria-hidden', String(!on)); fpick.toggleAttribute('inert', !on); if (on) paintFolderRow(); }
  function openFolderRow() { showFolderRow(true); }
  function applyRule(rule, fid) { st.rule = rule; st.ruleFid = fid; st.keep.clear(); keepSel.setOptions(keepOpts()); keepSel.setValue(rule); showFolderRow(rule === 'folder'); paint(); }
  const page = h('div', { class: 'page dup page-enter' },
    h('header', { class: 'page-head is-stack dup-head' }, h('div', { class: 'lib-headrow' },
      h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Back', on: { click: () => ctx.router.navigate(isWide() ? '/library' : '/menu') } }, icon('arrow-left', { size: 20 })),
      h('div', { class: 'dup-titles' }, h('h1', { class: 'page-title', text: 'Duplicates' }), sub), h('div', { class: 'page-actions' }, refreshBtn))),
    h('section', { class: 'dup-scope', 'aria-label': 'Scan' }, h('span', { class: 'dup-scope-l', text: 'Scan' }), chips),
    tools, fpick, sum, list, foot);
  container.appendChild(page);
  const scroller = document.getElementById('page-root') || container;
  const stopSticky = watchSticky(page.querySelector('.dup-head'), scroller);

  // ---- scope chips
  const folders = () => engine.listFolders().filter((f) => (f.lc || 0) > 0 && (!f.lk || getVault().open));
  function paintChips() {
    // v2.6.12 (owner): the chips are kept and patched (a count or a selection changes in place), never thrown away on every scan. ! old: chips.replaceChildren(...) on every paint
    const all = st.fids === null, shut = vaultOn() && !(getVault().open && !getVault().quiet);
    // v2.7.7 (owner): while the locked folders are locked, a last chip opens them; they then join this list
    const items = [{ id: '__all', name: 'All folders', lc: 0 }, ...folders(), ...(shut ? [{ id: '__locked', name: 'Locked folders', lc: 0 }] : [])];
    liveList(chips, items, {
      key: (f) => f.id, sig: (f) => `${f.name}|${f.lc || 0}|${f.id === '__all' ? all : (!all && st.fids.has(f.id))}|${f.color || ''}`,
      build: (f) => {
        if (f.id === '__locked') return h('button', { type: 'button', class: ['chip', 'dup-lockchip'], 'aria-haspopup': 'dialog', on: { click: () => import('../vault/vault-unlock.js').then((m) => m.unlockFlow()).catch(() => toast('Could not open the code pad.', { type: 'error' })) } }, icon('lock', { size: 14 }), h('span', { class: 'chip-t', text: 'Locked folders' }));
        if (f.id === '__all') return h('button', { type: 'button', class: ['chip', all && 'is-on'], 'aria-pressed': String(all), on: { click: () => { st.fids = null; scan(); } } }, h('span', { class: 'chip-t', text: 'All folders' }));
        const on = !all && st.fids.has(f.id);
        return h('button', { type: 'button', class: ['chip', 'dup-chip', on && 'is-on'], 'aria-pressed': String(on), style: { '--dc': colorOf(f) }, on: { click: () => toggleFolder(f.id) } }, h('i', { class: 'dup-dot', 'aria-hidden': 'true' }), h('span', { class: 'chip-t', text: f.name }), h('span', { class: 'chip-n', text: String(f.lc || 0) }));
      },
      patch: (node, f) => {
        if (f.id === '__locked') return true;
        const on = f.id === '__all' ? all : (!all && st.fids.has(f.id));
        toggleClass(node, 'is-on', on); node.setAttribute('aria-pressed', String(on));
        if (f.id !== '__all') { node.style.setProperty('--dc', colorOf(f)); fadeText(node.querySelector('.chip-t'), f.name); fadeText(node.querySelector('.chip-n'), String(f.lc || 0)); }
        return true;
      },
      enter: st.painted
    });
  }
  function toggleFolder(id) {
    const next = new Set(st.fids || []); if (next.has(id)) next.delete(id); else next.add(id);
    st.fids = next.size ? next : null; scan();   // none picked = all again
  }

  // ---- the scan (live: every library change runs it again)
  function scan() {
    if (disposed) return;
    const open = getVault().open, links = engine.listLinks().filter((l) => !l.lk || open);   // locked links are scanned only while the vault is open
    // v2.6.10: groups whose extras are being removed in the background stay out of the page while that runs (their cards already faded out), so a half-finished delete never flickers back
    const groups = findGroups(links, { fids: st.fids }).filter((g) => !isIgnored(g) && !st.hiding.has(g.key));
    const alive = new Set(groups.map((g) => g.key));
    for (const k of [...st.keep.keys()]) { const g = groups.find((x) => x.key === k); if (!g || !g.links.some((l) => l.id === st.keep.get(k))) st.keep.delete(k); }   // v2.6.10: only a single hand-picked copy is remembered; every other group follows the Keep rule
    void alive;
    st.groups = groups; paint();
  }
  /** The copy that stays: the person's click on one copy, else the Keep rule (best copy unless changed). */
  const keepOf = (g) => { const c = st.keep.get(g.key); return c && g.links.some((l) => l.id === c) ? c : pickKeep(g, st.rule, { fid: st.ruleFid }); };

  function paintSub(s) {
    const scoped = st.fids ? ` in ${plural(st.fids.size, 'folder')}` : '';
    sub.textContent = st.busy ? `Removing ${st.busy.done} of ${plural(st.busy.total, 'extra copy', 'extra copies')}...` : (s.groups ? `${plural(s.groups, 'link')} saved more than once${scoped}.` : 'The same link saved more than once.');
  }
  function showEmpty() {
    resetList(); list.replaceChildren(emptyState({ art: 'library', title: 'No duplicates', text: st.fids ? 'Every link in these folders is saved once.' : 'Every link in your library is saved once.' }));
    softIn(list, { from: 0, ms: 260 });
  }

  /** v2.6.12: the summary line (groups, extra copies, the Remove button) is built once and its numbers change in place. */
  let sumBtn = null, sumT = null, sumN = null;
  function paintSummary(s, sorted) {
    if (!s.groups) { sum.replaceChildren(); sumBtn = null; return; }
    if (!sumBtn || !sum.contains(sumBtn)) {
      sumT = h('strong', { text: plural(s.groups, 'group') }); sumN = h('span', { class: 'dup-sum-n', text: `  \u00b7  ${plural(s.extra, 'extra copy', 'extra copies')}` });
      sumBtn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, icon('trash', { size: 16 }), h('span', { class: 'dup-sum-b', text: `Remove ${s.extra} extra` }));
      sumBtn.addEventListener('click', () => cleanUp(st.sumSorted || []));
      sum.replaceChildren(h('span', { class: 'dup-sum-t' }, sumT, sumN), sumBtn);
    }
    st.sumSorted = sorted;
    fadeText(sumT, plural(s.groups, 'group')); fadeText(sumN, `  \u00b7  ${plural(s.extra, 'extra copy', 'extra copies')}`); fadeText(sumBtn.querySelector('.dup-sum-b'), `Remove ${s.extra} extra`);
    sumBtn.disabled = !!st.busy;
  }

  function paint() {
    if (fpick.classList.contains('is-open')) paintFolderRow();   // v2.6.11: the folder chips follow the groups (counts, folders that no longer hold a duplicate)
    if (disposed) return;
    paintChips();
    const sorted = sortGroups(st.groups, st.sort), s = summarize(sorted, keepOf);
    paintSub(s);
    paintSummary(s, sorted);
    sum.hidden = !s.groups; tools.hidden = !s.groups; if (!s.groups) showFolderRow(false);
    if (!sorted.length) {
      // v2.6.10: the cards that are still on the page fade out first, then "No duplicates" eases in (it used to replace them at once)
      const nodes = list.__keyed ? [...list.__keyed.values()].map((r) => r.node) : [];
      if (nodes.length) { list.__keyed.clear(); emptying = fadeRemove(nodes).then(() => { emptying = null; if (!disposed && !st.groups.length) showEmpty(); }); }
      else if (!emptying) showEmpty();
    } else {
      if (!list.classList.contains('is-keyed')) { list.replaceChildren(); list.classList.add('is-keyed'); }
      // v2.6.10: a sort, a scan or a removal glides, new cards fade in, removed ones fade out together. v2.6.12: a card whose group changed is patched IN PLACE (patchCard), never rebuilt.
      liveList(list, sorted, { key: (g) => g.key, sig: (g) => `${keepOf(g)}|${g.links.map((l) => `${l.id}:${l.fid}:${l.fv ? 1 : 0}${l.pn ? 1 : 0}${l.rl ? 1 : 0}:${l.pt ?? 100}`).join(',')}`, build: card, patch: patchCard, enter: st.painted });
    }
    const n = ignoredCount();
    foot.replaceChildren(...(n ? [`${plural(n, 'group')} ignored. `, h('button', { type: 'button', class: 'link-btn is-sm', on: { click: () => { clearIgnored(); scan(); softIn(list, { from: 0.4, ms: 220 }); } } }, 'Show them again')] : []));
    foot.hidden = !n;
    if (!st.painted) { st.painted = true; softIn(list, { from: 0.3, ms: 260 }); }
  }
  const resetList = () => { list.classList.remove('is-keyed'); list.__keyed = null; };

  // ---- one group = one card (v2.6.12: built once, then PATCHED in place; see ui/live.js)
  const rowSig = (g, l) => `${l.id === keepOf(g) ? 1 : 0}${l.id === g.keep ? 1 : 0}|${l.fid}|${l.lk ? 1 : 0}${l.fv ? 1 : 0}${l.pn ? 1 : 0}${l.rl ? 1 : 0}|${l.ts}`;
  const metaNodes = (l) => [relativeTime(l.ts), l.fv && icon('heart', { size: 13, label: 'Favourite' }), l.pn && icon('pin', { size: 13, label: 'Pinned' }), l.rl && icon('clock', { size: 13, label: 'Saved for later' })].filter(Boolean);
  const tagText = (g, l) => (l.id === keepOf(g) ? (l.id === g.keep ? 'Keep \u00b7 best' : 'Keep') : 'Remove');   // \"best\" marks the automatic best copy, whichever copy stays
  /** One copy line (a radio). `art.__g` always holds the CURRENT group, so a click and every patch read fresh data. */
  function copyRow(art, l) {
    const g = art.__g, on = l.id === keepOf(g), f = engine.getFolder(l.fid);
    const li = h('li', { 'data-lid': l.id }, h('button', { type: 'button', class: ['dup-copy', on && 'is-keep'], role: 'radio', 'aria-checked': String(on), on: { click: () => { st.keep.set(art.__g.key, l.id); paint(); } } },
      h('span', { class: 'dup-radio', 'aria-hidden': 'true' }, on && icon('check', { size: 14 })),
      h('span', { class: 'dup-where' }, h('i', { class: 'dup-dot', style: { '--dc': f ? colorOf(f) : 'var(--sub)' }, 'aria-hidden': 'true' }), h('span', { class: 'dup-fname', text: f ? f.name : 'Folder' }), l.lk && icon('lock', { size: 13, label: 'In a locked folder' })),
      h('span', { class: 'dup-meta' }, ...metaNodes(l)),
      h('span', { class: ['dup-tag', on ? 'is-keep' : 'is-drop'], text: tagText(g, l) })));
    return li;
  }
  function patchRow(art, li, l) {
    const g = art.__g, on = l.id === keepOf(g), f = engine.getFolder(l.fid), btn = li.firstElementChild;
    toggleClass(btn, 'is-keep', on); btn.setAttribute('aria-checked', String(on));
    const radio = btn.querySelector('.dup-radio'); if (!!radio.firstChild !== on) fadeSwap(radio, on ? icon('check', { size: 14 }) : [], { ms: 140 });
    const tag = btn.querySelector('.dup-tag'); toggleClass(tag, 'is-keep', on); toggleClass(tag, 'is-drop', !on); fadeText(tag, tagText(g, l));
    fadeText(btn.querySelector('.dup-fname'), f ? f.name : 'Folder'); btn.querySelector('.dup-dot')?.style.setProperty('--dc', f ? colorOf(f) : 'var(--sub)');
    const meta = btn.querySelector('.dup-meta'), msig = `${l.ts}${l.fv ? 1 : 0}${l.pn ? 1 : 0}${l.rl ? 1 : 0}`; if (meta.dataset.sig !== msig) { meta.dataset.sig = msig; fadeSwap(meta, metaNodes(l), { ms: 160 }); }
    return true;
  }
  function paintCopies(art, ul, { enter }) {
    liveList(ul, art.__g.links, { key: (l) => l.id, sig: (l) => rowSig(art.__g, l), build: (l) => copyRow(art, l), patch: (li, l) => patchRow(art, li, l), enter });
  }
  function thumbOf(best) { return createThumb({ engine, id: best.id, host: best.host, url: best.url, favicon: faviconUrl(best.host), variant: 'row', fl: best.fl }); }

  function card(g) {
    const keep = keepOf(g), best = g.links.find((l) => l.id === keep) || g.links[0], extras = extrasOf(g, keep);
    const art = h('article', { class: 'dup-card', 'data-key': g.key, 'data-best': best.id }); art.__g = g;
    const menuBtn = h('button', { type: 'button', class: 'icon-btn is-sm', 'aria-label': 'More for this group', 'aria-haspopup': 'menu', 'data-tip': 'More', on: { click: (e) => { const cur = art.__g, b = cur.links.find((l) => l.id === keepOf(cur)) || cur.links[0]; openMenu(e.currentTarget, [
      { label: 'Open the link', icon: 'external', onSelect: () => window.open(b.url, '_blank', 'noopener,noreferrer') },
      { separator: true },
      { label: 'Ignore this group', icon: 'eye-off', onSelect: () => { ignoreGroup(cur); toast('Ignored. It will not be suggested again.', { action: { label: 'Show again', onClick: () => { clearIgnored(); scan(); } } }); scan(); } },
      cur.host && { label: `Ignore all from ${cur.host}`, icon: 'eye-off', onSelect: () => { ignoreHost(cur); toast(`Duplicates from ${cur.host} will not be suggested again.`); scan(); } }].filter(Boolean)); } } }, icon('more', { size: 18 }));
    const ul = h('ul', { class: 'dup-copies', role: 'radiogroup', 'aria-label': 'Which copy to keep' });
    art.append(
      h('header', { class: 'dup-top' }, h('span', { class: 'dup-thumb' }, thumbOf(best)),
        h('span', { class: 'dup-id' }, h('strong', { class: 'dup-title', text: linkTitle(best) }), h('span', { class: 'dup-host', text: `${best.host || ''}  \u00b7  ${g.links.length} copies` })), menuBtn),
      ul,
      h('footer', { class: 'dup-actions' }, h('button', { type: 'button', class: 'btn btn-sm dup-go', disabled: st.busy ? '' : null, on: { click: () => cleanUp([art.__g]) } }, icon('trash', { size: 15 }), h('span', { class: 'dup-go-t', text: `Remove ${extras.length} extra` }))));
    paintCopies(art, ul, { enter: false });
    return art;
  }
  /** v2.6.12: the group of this card changed (another copy kept, a copy gone, a mark added): only the pieces that differ are touched. */
  function patchCard(art, g) {
    art.__g = g;
    const keep = keepOf(g), best = g.links.find((l) => l.id === keep) || g.links[0], extras = extrasOf(g, keep);
    if (art.dataset.best !== best.id) { art.dataset.best = best.id; fadeSwap(art.querySelector('.dup-thumb'), thumbOf(best), { ms: 200 }); }
    fadeText(art.querySelector('.dup-title'), linkTitle(best));
    fadeText(art.querySelector('.dup-host'), `${best.host || ''}  \u00b7  ${g.links.length} copies`);
    paintCopies(art, art.querySelector('.dup-copies'), { enter: true });
    fadeText(art.querySelector('.dup-go-t'), `Remove ${extras.length} extra`);
    const go = art.querySelector('.dup-go'); if (go) go.disabled = !!st.busy;
    return true;
  }

  // ---- clean up (v2.6.10): confirm, then the cards of every chosen group fade out TOGETHER, then the copies are deleted in the background in batches. The kept copy takes over the marks first.
  async function cleanUp(groups) {
    if (st.busy) { toast('Wait until the current removal is finished.'); return; }
    const jobs = groups.map((g) => { const keep = keepOf(g), keeper = g.links.find((l) => l.id === keep), extras = extrasOf(g, keep); return { key: g.key, keeper, extras, patch: mergePatch(keeper, extras) }; }).filter((j) => j.extras.length);
    const total = jobs.reduce((n, j) => n + j.extras.length, 0); if (!total) return;
    const many = groups.length > 1;
    const ok = await confirmDialog({ title: many ? `Remove ${plural(total, 'extra copy', 'extra copies')}?` : 'Remove the extra copies?',
      message: `${many ? `${plural(jobs.length, 'group')}: the` : 'The'} copy marked Keep stays and takes over the favourite, pin and read-later marks of the removed ones. The others go to the Recycle Bin for 15 days.`, confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    for (const j of jobs) st.hiding.add(j.key);
    st.busy = { done: 0, total }; scan();   // the cards leave now, with their animation
    runRemoval(jobs, total);   // not awaited: the page is already showing the result, the work goes on behind it
  }
  async function runRemoval(jobs, total) {
    const applied = new Set(), deleted = new Set();
    try {
      for (const j of jobs) { if (Object.keys(j.patch).length) { await engine.updateLinks([j.keeper.id], j.patch); applied.add(j.key); } }
      const ids = jobs.flatMap((j) => j.extras.map((l) => l.id));
      for (const part of chunk(ids, 50)) { await engine.deleteLinks(part); for (const id of part) deleted.add(id); if (st.busy) st.busy.done = deleted.size; if (!disposed) paintSub(summarize(st.groups, keepOf)); }
      await logActivity(engine, 'dup-clean', `${plural(total, 'extra copy', 'extra copies')} removed`);
    } catch (e) { log.warn('duplicates', 'clean up failed', String(e && e.message || e)); toast('Not everything could be removed. Nothing was lost: try again.', { type: 'error' }); }
    const undo = jobs.map((j) => ({ keeper: j.keeper.id, ids: j.extras.map((l) => l.id).filter((id) => deleted.has(id)), patch: applied.has(j.key) ? j.patch : {}, prev: Object.fromEntries(Object.keys(applied.has(j.key) ? j.patch : {}).map((k) => [k, j.keeper[k] ?? null])) })).filter((u) => u.ids.length);
    st.hiding.clear(); st.busy = null; scan();
    if (!undo.length) return;
    const count = undo.reduce((n, u) => n + u.ids.length, 0);
    try {
      const entry = pushUndo({ label: 'removed duplicates', undo: async () => { for (const u of undo) { await engine.restoreLinks(u.ids); if (Object.keys(u.prev).length) await engine.updateLinks([u.keeper], u.prev); } }, redo: async () => { for (const u of undo) { if (Object.keys(u.patch).length) await engine.updateLinks([u.keeper], u.patch); await engine.deleteLinks(u.ids); } } });
      toast(`Removed ${plural(count, 'extra copy', 'extra copies')}.`, { duration: 7000, many: true, action: { label: 'Undo', onClick: async () => { await undoEntry(entry); } } });
    } catch (e) { log.warn('duplicates', 'undo entry failed', String(e && e.message || e)); }
  }

  // ---- go
  resetList(); list.replaceChildren(skeletonRows('group', 3)); sub.textContent = 'Looking for duplicates...';
  const first = requestAnimationFrame(() => scan());   // the skeleton paints first, then the result eases in
  let raf = 0; const again = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(scan); };
  const off = engine.subscribe((e) => { if (e.type === 'change' || e.type === 'ready') again(); });
  const offVault = subscribeVault(again);   // locking or unlocking the vault changes what the scan can see
  inPlace = () => { scan(); softIn(list, { from: 0.35, ms: 240 }); return true; };
  return () => { disposed = true; inPlace = null; cancelAnimationFrame(first); cancelAnimationFrame(raf); off(); offVault?.(); stopSticky(); };
}
