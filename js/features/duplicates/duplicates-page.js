/**
 * Linkivo — js/features/duplicates/duplicates-page.js  (v2.6.9)
 * Purpose: the Duplicate scan (owner item 13). Finds the same page saved more than once, in the folders the person picks (all by default, or one folder from a folder's menu), chooses
 *          the best copy of every group to keep automatically, and removes the extra copies on request (to the Recycle Bin for 15 days, with Undo). The kept copy takes over the favourite,
 *          pin and read-later marks of the removed ones. Groups can be ignored for good ("Ignore this group" / "Ignore this site", js/features/duplicates/dup-ignore.js).
 *          Locked folders: scanned ONLY while the vault is unlocked (the engine does not hold them otherwise). The scan is live: it follows every change of the library.
 * Design: one calm column (a two-column grid on wide screens). Each group is one compact card: the page on top, then one tappable line per copy (a radio: the chosen one is kept, the
 *          others are marked "Remove"), then one button. The scan scope is a row of folder chips, not a form.
 * Page module: mount(container, ctx) / refresh()
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { emptyState } from '../../ui/empty-state.js';
import { confirmDialog } from '../../ui/confirm.js';
import { openMenu } from '../../ui/popover.js';
import { skeletonRows } from '../../ui/skeleton.js';
import { softIn } from '../../ui/motion.js';
import { reconcileList } from '../../ui/keyed.js';
import { watchSticky } from '../../ui/sticky-fade.js';
import { createThumb } from '../../ui/thumb.js';
import { loadCss } from '../../core/css-loader.js';
import { getEngine } from '../../core/app-data.js';
import { getVault, subscribeVault } from '../../core/vault.js';
import { pushUndo, undoEntry } from '../../core/undo-stack.js';
import { logActivity } from '../../core/activity.js';
import { plural, relativeTime } from '../../core/format.js';
import { log } from '../../core/logger.js';
import { colorOf, faviconUrl, linkTitle } from '../library/folder-style.js';
import { findGroups, extrasOf, mergePatch, summarize } from './duplicate-model.js';
import { isIgnored, ignoreGroup, ignoreHost, clearIgnored, ignoredCount } from './dup-ignore.js';

let inPlace = null;
export async function refresh() { try { return inPlace ? await inPlace() : false; } catch { return false; } }

export async function mount(container, ctx = {}) {
  const engine = getEngine();
  await Promise.all([loadCss('/css/pages/library.css'), loadCss('/css/pages/duplicates.css')]);
  if (!engine) { container.appendChild(emptyState({ art: 'lost', title: 'Duplicates are not available yet', text: 'Your library is still starting. Try again in a moment.' })); return () => {}; }
  const fid0 = new URLSearchParams(location.search).get('fid');
  const st = { fids: fid0 ? new Set([fid0]) : null, keep: new Map(), groups: [], painted: false };
  const isWide = () => typeof matchMedia === 'function' && matchMedia('(min-width: 900px)').matches;

  // ---- frame
  const sub = h('p', { class: 'dup-sub' }), chips = h('div', { class: 'dup-chips', role: 'group', 'aria-label': 'Folders to scan' });
  const sum = h('div', { class: 'dup-sum', role: 'status', 'aria-live': 'polite' }), list = h('div', { class: 'dup-list' }), foot = h('p', { class: 'dup-foot help' });
  const refreshBtn = h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Scan again', 'data-tip': 'Scan again', on: { click: () => { scan(); softIn(list, { from: 0.4, ms: 220 }); } } }, icon('refresh', { size: 20 }));
  const page = h('div', { class: 'page dup page-enter' },
    h('header', { class: 'page-head is-stack dup-head' }, h('div', { class: 'lib-headrow' },
      h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Back', on: { click: () => ctx.router.navigate(isWide() ? '/library' : '/menu') } }, icon('arrow-left', { size: 20 })),
      h('div', { class: 'dup-titles' }, h('h1', { class: 'page-title', text: 'Duplicates' }), sub), h('div', { class: 'page-actions' }, refreshBtn))),
    h('section', { class: 'dup-scope', 'aria-label': 'Scan' }, h('span', { class: 'dup-scope-l', text: 'Scan' }), chips),
    sum, list, foot);
  container.appendChild(page);
  const scroller = document.getElementById('page-root') || container;
  const stopSticky = watchSticky(page.querySelector('.dup-head'), scroller);

  // ---- scope chips
  const folders = () => engine.listFolders().filter((f) => (f.lc || 0) > 0 && (!f.lk || getVault().open));
  function paintChips() {
    const all = st.fids === null, fs = folders();
    chips.replaceChildren(
      h('button', { type: 'button', class: ['chip', all && 'is-on'], 'aria-pressed': String(all), on: { click: () => { st.fids = null; scan(); } } }, 'All folders'),
      ...fs.map((f) => { const on = !all && st.fids.has(f.id); return h('button', { type: 'button', class: ['chip', 'dup-chip', on && 'is-on'], 'aria-pressed': String(on), style: { '--dc': colorOf(f) }, on: { click: () => toggleFolder(f.id) } }, h('i', { class: 'dup-dot', 'aria-hidden': 'true' }), f.name, h('span', { class: 'chip-n', text: String(f.lc || 0) })); }));
  }
  function toggleFolder(id) {
    const next = new Set(st.fids || []); if (next.has(id)) next.delete(id); else next.add(id);
    st.fids = next.size ? next : null; scan();   // none picked = all again
  }

  // ---- the scan (live: every library change runs it again)
  function scan() {
    const open = getVault().open, links = engine.listLinks().filter((l) => !l.lk || open);   // locked links are scanned only while the vault is open
    const groups = findGroups(links, { fids: st.fids }).filter((g) => !isIgnored(g));
    const alive = new Set(groups.map((g) => g.key));
    for (const k of [...st.keep.keys()]) if (!alive.has(k)) st.keep.delete(k);
    for (const g of groups) { const c = st.keep.get(g.key); if (!c || !g.links.some((l) => l.id === c)) st.keep.set(g.key, g.keep); }
    st.groups = groups; paint();
  }
  const keepOf = (g) => st.keep.get(g.key) || g.keep;

  function paint() {
    paintChips();
    const s = summarize(st.groups, keepOf), scoped = st.fids ? ` in ${plural(st.fids.size, 'folder')}` : '';
    sub.textContent = s.groups ? `${plural(s.groups, 'link')} saved more than once${scoped}.` : 'The same link saved more than once.';
    sum.replaceChildren(...(s.groups ? [
      h('span', { class: 'dup-sum-t' }, h('strong', { text: plural(s.groups, 'group') }), `  \u00b7  ${plural(s.extra, 'extra copy', 'extra copies')}`),
      h('button', { type: 'button', class: 'btn btn-primary btn-sm', on: { click: () => cleanUp(st.groups) } }, icon('trash', { size: 16 }), `Remove ${s.extra} extra`)] : []));
    sum.hidden = !s.groups;
    if (!st.groups.length) {
      resetList(); list.replaceChildren(emptyState({ art: 'library', title: 'No duplicates', text: st.fids ? 'Every link in these folders is saved once.' : 'Every link in your library is saved once.' }));
    } else {
      if (!list.classList.contains('is-keyed')) { list.replaceChildren(); list.classList.add('is-keyed'); }
      reconcileList(list, st.groups, { key: (g) => g.key, sig: (g) => `${keepOf(g)}|${g.links.map((l) => `${l.id}:${l.fid}:${l.fv ? 1 : 0}${l.pn ? 1 : 0}${l.rl ? 1 : 0}:${l.pt ?? 100}`).join(',')}`, build: card });
    }
    const n = ignoredCount();
    foot.replaceChildren(...(n ? [`${plural(n, 'group')} ignored. `, h('button', { type: 'button', class: 'link-btn is-sm', on: { click: () => { clearIgnored(); scan(); softIn(list, { from: 0.4, ms: 220 }); } } }, 'Show them again')] : []));
    foot.hidden = !n;
    if (!st.painted) { st.painted = true; softIn(list, { from: 0.3, ms: 260 }); }
  }
  const resetList = () => { list.classList.remove('is-keyed'); list.__keyed = null; };

  // ---- one group = one card
  function card(g) {
    const keep = keepOf(g), best = g.links.find((l) => l.id === keep) || g.links[0], extras = extrasOf(g, keep);
    const menuBtn = h('button', { type: 'button', class: 'icon-btn is-sm', 'aria-label': 'More for this group', 'aria-haspopup': 'menu', 'data-tip': 'More', on: { click: (e) => openMenu(e.currentTarget, [
      { label: 'Open the link', icon: 'external', onSelect: () => window.open(best.url, '_blank', 'noopener,noreferrer') },
      { separator: true },
      { label: 'Ignore this group', icon: 'eye-off', onSelect: () => { ignoreGroup(g); toast('Ignored. It will not be suggested again.', { action: { label: 'Show again', onClick: () => { clearIgnored(); scan(); } } }); scan(); } },
      g.host && { label: `Ignore all from ${g.host}`, icon: 'eye-off', onSelect: () => { ignoreHost(g); toast(`Duplicates from ${g.host} will not be suggested again.`); scan(); } }].filter(Boolean)) } }, icon('more', { size: 18 }));
    const copies = g.links.map((l, i) => {
      const on = l.id === keep, f = engine.getFolder(l.fid);
      return h('li', {}, h('button', { type: 'button', class: ['dup-copy', on && 'is-keep'], role: 'radio', 'aria-checked': String(on), on: { click: () => { st.keep.set(g.key, l.id); paint(); } } },
        h('span', { class: 'dup-radio', 'aria-hidden': 'true' }, on && icon('check', { size: 14 })),
        h('span', { class: 'dup-where' }, h('i', { class: 'dup-dot', style: { '--dc': f ? colorOf(f) : 'var(--sub)' }, 'aria-hidden': 'true' }), h('span', { class: 'dup-fname', text: f ? f.name : 'Folder' }), l.lk && icon('lock', { size: 13, label: 'In a locked folder' })),
        h('span', { class: 'dup-meta' }, relativeTime(l.ts), l.fv && icon('heart', { size: 13, label: 'Favourite' }), l.pn && icon('pin', { size: 13, label: 'Pinned' }), l.rl && icon('clock', { size: 13, label: 'Read later' })),
        h('span', { class: ['dup-tag', on ? 'is-keep' : 'is-drop'] }, on ? (i === 0 ? 'Keep \u00b7 best' : 'Keep') : 'Remove')));
    });
    return h('article', { class: 'dup-card', 'data-key': g.key },
      h('header', { class: 'dup-top' }, h('span', { class: 'dup-thumb' }, createThumb({ engine, id: best.id, host: best.host, url: best.url, favicon: faviconUrl(best.host), variant: 'row', fl: best.fl })),
        h('span', { class: 'dup-id' }, h('strong', { class: 'dup-title', text: linkTitle(best) }), h('span', { class: 'dup-host', text: `${best.host || ''}  \u00b7  ${g.links.length} copies` })), menuBtn),
      h('ul', { class: 'dup-copies', role: 'radiogroup', 'aria-label': 'Which copy to keep' }, copies),
      h('footer', { class: 'dup-actions' }, h('button', { type: 'button', class: 'btn btn-sm dup-go', on: { click: () => cleanUp([g]) } }, icon('trash', { size: 15 }), `Remove ${extras.length} extra`)));
  }

  // ---- clean up: carry over the marks, send the extras to the Recycle Bin, offer Undo
  async function cleanUp(groups) {
    const jobs = groups.map((g) => { const keep = keepOf(g), keeper = g.links.find((l) => l.id === keep), extras = extrasOf(g, keep); return { keeper, extras, patch: mergePatch(keeper, extras) }; }).filter((j) => j.extras.length);
    const total = jobs.reduce((n, j) => n + j.extras.length, 0); if (!total) return;
    const many = groups.length > 1;
    const ok = await confirmDialog({ title: many ? `Remove ${plural(total, 'extra copy', 'extra copies')}?` : 'Remove the extra copies?',
      message: `${many ? `${plural(jobs.length, 'group')}: the` : 'The'} copy marked Keep stays and takes over the favourite, pin and read-later marks of the removed ones. The others go to the Recycle Bin for 15 days.`, confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    try {
      const undo = [];
      for (const j of jobs) {
        const prev = {}; for (const k of Object.keys(j.patch)) prev[k] = j.keeper[k] ?? null;
        if (Object.keys(j.patch).length) await engine.updateLinks([j.keeper.id], j.patch);
        const ids = j.extras.map((l) => l.id); await engine.deleteLinks(ids); undo.push({ keeper: j.keeper.id, prev, ids, patch: j.patch });
      }
      await logActivity(engine, 'dup-clean', `${plural(total, 'extra copy', 'extra copies')} removed`);
      const entry = pushUndo({ label: 'removed duplicates', undo: async () => { for (const u of undo) { await engine.restoreLinks(u.ids); if (Object.keys(u.prev).length) await engine.updateLinks([u.keeper], u.prev); } }, redo: async () => { for (const u of undo) { if (Object.keys(u.patch).length) await engine.updateLinks([u.keeper], u.patch); await engine.deleteLinks(u.ids); } } });
      toast(`Removed ${plural(total, 'extra copy', 'extra copies')}.`, { duration: 7000, many: true, action: { label: 'Undo', onClick: async () => { await undoEntry(entry); } } });
    } catch (e) { log.warn('duplicates', 'clean up failed', String(e && e.message || e)); toast('Could not remove them. Nothing was lost: try again.', { type: 'error' }); }
    scan();
  }

  // ---- go
  resetList(); list.replaceChildren(skeletonRows('group', 3)); sub.textContent = 'Looking for duplicates...';
  const first = requestAnimationFrame(() => scan());   // the skeleton paints first, then the result eases in
  let raf = 0; const again = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(scan); };
  const off = engine.subscribe((e) => { if (e.type === 'change' || e.type === 'ready') again(); });
  const offVault = subscribeVault(again);   // locking or unlocking the vault changes what the scan can see
  inPlace = () => { scan(); softIn(list, { from: 0.35, ms: 240 }); return true; };
  return () => { inPlace = null; cancelAnimationFrame(first); cancelAnimationFrame(raf); off(); offVault?.(); stopSticky(); };
}
