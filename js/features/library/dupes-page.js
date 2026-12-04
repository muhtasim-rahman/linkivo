/**
 * Linkivo — js/features/library/dupes-page.js  (v2.6.6, owner item 13)
 * Purpose: /duplicates (and /duplicates?fid=<folder>): scan the library, or the folders you choose, for links saved more than once.
 *          1. "Folders to scan": every folder with a tick box (All / None); a folder opened from its menu starts as the only one.   2. Scan.
 *          3. Each group of copies lists where every copy lives; "Auto-select best" ticks every copy EXCEPT the best one of its group (pinned, favourite, most details, then the oldest).
 *             You can tick or untick any copy yourself; the last copy of a group cannot be ticked, so at least one always stays.   4. Remove selected: the copies go to the Recycle Bin (15 days) with Undo.
 * Page module: mount(container, ctx) -> unmount
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { emptyState } from '../../ui/empty-state.js';
import { confirmDialog } from '../../ui/confirm.js';
import { getEngine } from '../../core/app-data.js';
import { loadCss } from '../../core/css-loader.js';
import { plural, relativeTime } from '../../core/format.js';
import { findDuplicateGroups, bestOf, autoSelect } from './dupes.js';

export async function mount(container, ctx) {
  await Promise.all([loadCss('/css/pages/library.css'), loadCss('/css/pages/data.css')]);
  const engine = getEngine();
  if (!engine) { container.appendChild(h('div', { class: 'page' }, emptyState({ art: 'lost', title: 'Your data is not ready', text: 'Wait a moment and try again, or reload the app.' }))); return () => {}; }
  const startFid = ctx.query && ctx.query.fid ? String(ctx.query.fid) : '';
  const folders = () => engine.listFolders().filter((f) => !f.del);
  const st = { fids: new Set(startFid && engine.getFolder(startFid) ? [startFid] : folders().map((f) => f.id)), groups: null, remove: new Set() };
  const page = h('div', { class: 'page dup page-enter' }); container.appendChild(page);
  const back = h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Back', on: { click: () => ctx.router.navigate(ctx.from && ctx.from !== '/duplicates' ? ctx.from : '/library') } }, icon('arrow-left', { size: 20 }));
  const scopeBox = h('div', { class: 'dup-folders', role: 'group', 'aria-label': 'Folders to scan' });
  const results = h('div', { class: 'dup-results', 'aria-live': 'polite' });
  const scanBtn = h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => scan() } }, icon('search', { size: 16 }), 'Scan for duplicates');
  const countOf = (f) => engine.listLinks().filter((l) => l.fid === f.id).length;

  function paintScope() {
    const list = folders();
    const all = h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => { st.fids = new Set(list.map((f) => f.id)); paintScope(); } } }, 'All folders');
    const none = h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => { st.fids = new Set(); paintScope(); } } }, 'None');
    scopeBox.replaceChildren(h('div', { class: 'dup-scope-tools' }, all, none, h('span', { class: 'help', text: `${st.fids.size} of ${plural(list.length, 'folder')} chosen` })),
      h('ul', { class: 'dup-flist' }, list.map((f) => {
        const cb = h('input', { type: 'checkbox', checked: st.fids.has(f.id), on: { change: () => { cb.checked ? st.fids.add(f.id) : st.fids.delete(f.id); paintScope(); } } });
        return h('li', null, h('label', { class: 'dup-f' }, cb, h('span', { class: 'dup-fn', text: f.name }), f.lk ? icon('lock', { size: 14 }) : null, h('span', { class: 'help', text: String(countOf(f)) })));
      })));
    scanBtn.disabled = st.fids.size === 0;
  }

  function scan() {
    st.groups = findDuplicateGroups(engine.listLinks(), { fids: [...st.fids] }); st.remove = new Set(); paintResults();
  }
  const folderName = (id) => (engine.getFolder(id) || {}).name || 'Folder';

  function paintResults() {
    if (!st.groups) { results.replaceChildren(); return; }
    if (!st.groups.length) { results.replaceChildren(emptyState({ art: 'search', title: 'No duplicates found', text: 'Every link in the chosen folders is saved only once.' })); return; }
    const extra = st.groups.reduce((n, g) => n + g.links.length - 1, 0);
    const bar = h('div', { class: 'dup-bar' },
      h('p', { class: 'help', text: `${plural(st.groups.length, 'group')} of duplicates, ${plural(extra, 'extra copy', 'extra copies')}.` }),
      h('div', { class: 'dup-acts' },
        h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => { st.remove = autoSelect(st.groups); paintResults(); } } }, icon('zap', { size: 16 }), 'Auto-select best'),
        h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => { st.remove = new Set(); paintResults(); } } }, 'Clear'),
        h('button', { type: 'button', class: 'btn btn-danger btn-sm', disabled: st.remove.size === 0, on: { click: removeSelected } }, icon('trash', { size: 16 }), `Remove ${st.remove.size || ''}`.trim())));
    results.replaceChildren(bar, ...st.groups.map((g) => {
      const keep = bestOf(g);
      return h('section', { class: 'dup-group' },
        h('h3', { class: 'dup-url', text: keep.title || keep.host || keep.url }, ),
        h('p', { class: 'dup-key help', text: g.key }),
        h('ul', { class: 'dup-copies' }, g.links.map((l) => {
          const on = st.remove.has(l.id), left = g.links.filter((x) => !st.remove.has(x.id)).length;
          const cb = h('input', { type: 'checkbox', checked: on, disabled: !on && left <= 1, 'aria-label': `Remove the copy in ${folderName(l.fid)}`, on: { change: () => { cb.checked ? st.remove.add(l.id) : st.remove.delete(l.id); paintResults(); } } });
          return h('li', { class: ['dup-copy', on && 'is-remove'] }, h('label', null, cb,
            h('span', { class: 'dup-where', text: folderName(l.fid) }),
            h('span', { class: 'help', text: [l.pn && 'pinned', l.fv && 'favourite', l.rl && 'read later', l.title ? '' : 'no title', relativeTime(l.ts)].filter(Boolean).join('  \u00b7  ') }),
            l.id === keep.id ? h('span', { class: 'dup-best', text: 'best' }) : null));
        })));
    }));
  }

  async function removeSelected() {
    const ids = [...st.remove]; if (!ids.length) return;
    if (!(await confirmDialog({ title: `Remove ${plural(ids.length, 'copy', 'copies')}?`, message: 'They go to the Recycle Bin for 15 days. One copy of every group stays in your library.', confirmLabel: 'Remove', danger: true }))) return;
    await engine.deleteLinks(ids);
    toast(`Removed ${plural(ids.length, 'copy', 'copies')}.`, { many: ids.length > 1, action: { label: 'Undo', onClick: async () => { await engine.restoreLinks(ids); scan(); } } });
    scan();
  }

  page.append(h('header', { class: 'page-head' }, h('div', { class: 'lib-headrow' }, back, h('div', { class: 'lib-titles' }, h('h1', { class: 'page-title', text: 'Duplicate links' }), h('p', { class: 'page-sub', text: 'Find links you saved more than once and keep the best copy.' })))),
    h('section', { class: 'card dup-scope' }, h('h2', { class: 'menu-h', text: 'Folders to scan' }), scopeBox, h('div', { class: 'page-actions' }, scanBtn)), results);
  paintScope(); if (startFid) scan();
  return () => {};
}
