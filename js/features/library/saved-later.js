/**
 * Linkivo — js/features/library/saved-later.js  (v2.6.12)
 * Purpose: the whole "Save for later" feature in one place (the old "Read later"; the stored link field is still `rl`).
 *          - the virtual folder (Library: right after Favourites; address /folder/saved-for-later) is built in folder-style.js (SAVED_ID, savedFolder)
 *          - a saved link that is SHOWN (Random, or a click that opens its preview) is NOT removed from Saved for later. It only gets the mark `rlv` ("viewed after it was saved"), see markViewed().
 *          - the folder header three-dot has "Remove viewed": a popup lists the viewed links (thumbnail or icon, title, address; all ticked), with a short summary on top; confirming removes the saved
 *            property from the ticked ones and takes back the points that saving gave them (200 each, never below the floor), see openRemoveViewed().
 * API: markViewed(engine, link) -> Promise<boolean>      viewedLinks(links) -> link[]      summary(links) -> { count, points }      openRemoveViewed({ engine }) -> Promise<number>   (how many were removed)
 * Rules: RULES.md section 11 (the list in the popup is built once; ticking only toggles classes and the summary line changes its numbers in place).
 */
import { flagsOf } from '../../core/sensitive-lists.js';
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { openSheet } from '../../ui/sheet.js';
import { createThumb, thumbsOn } from '../../ui/thumb.js';
import { fadeText, toggleClass } from '../../ui/live.js';
import { toast } from '../../ui/toast.js';
import * as P from '../../engine/points.js';
import { plural } from '../../core/format.js';
import { linkTitle, faviconUrl } from './folder-style.js';
import { patchWithUndo } from './link-actions.js';
import { savedOn, autoRemoveOn } from './saved-prefs.js';

// v2.6.13 (owner): "saved for later" inside the preview must not count as viewed until the preview is closed and opened again, however often the person steps away and back.
const savedAtFirstShow = new Map();   // link id -> was it already saved when this preview visit first showed it
export function viewOnOpen(engine, link) {
  if (!link) return Promise.resolve(false);
  if (!savedAtFirstShow.has(link.id)) savedAtFirstShow.set(link.id, !!link.rl);
  return savedAtFirstShow.get(link.id) ? markViewed(engine, link) : Promise.resolve(false);
}
export const endPreviewVisit = () => savedAtFirstShow.clear();

/** Mark a saved link as viewed (once). Quiet: no toast, no undo entry. Returns true when it changed something.
 *  Setting "Remove saved links after viewing" (default off): instead of the mark, the save itself goes away (and its points). Setting Save for later off: nothing happens. */
export async function markViewed(engine, link) {
  if (!savedOn()) return false;
  const l = link && engine && engine.getLink ? engine.getLink(link.id) : null;
  if (!l || !l.rl || l.del || (l.rlv && !autoRemoveOn())) return false;
  try {
    if (autoRemoveOn()) await engine.updateLinks([l.id], (x) => P.unreadLater(x) || {});
    else await engine.updateLinks([l.id], () => ({ rlv: true }));
    return true;
  } catch { return false; }
}

export const viewedLinks = (links) => links.filter((l) => l && l.rl && l.rlv && !l.del);

/** How many links, and how many points they would give back (what saving gave them; the floor is respected, so it is read from the points engine itself). */
export function summary(links) {
  let points = 0;
  for (const l of links) { const p = P.unreadLater(l); if (p && typeof p.pt === 'number') points += Math.max(0, (Number(l.pt) || 0) - p.pt); }
  return { count: links.length, points };
}

export function openRemoveViewed({ engine }) {
  const all = viewedLinks(engine.listLinks());
  return new Promise((resolve) => {
    if (!all.length) { toast('No viewed links in Saved for later yet. A saved link becomes viewed after you open it or Random shows it.', { duration: 4200 }); resolve(0); return; }
    const picked = new Set(all.map((l) => l.id));   // everything is ticked by default
    const sum = h('p', { class: 'sv-sum', role: 'status' }), allBtn = h('button', { type: 'button', class: 'btn btn-sm sv-all' });
    const rows = new Map();
    const row = (l) => {
      const face = thumbsOn() ? h('span', { class: 'sv-face' }, createThumb({ engine, id: l.id, host: l.host, url: l.url, favicon: faviconUrl(l.host), variant: 'sm', fl: flagsOf(l) })) : h('span', { class: 'sv-face is-icon', 'data-sx': flagsOf(l) || null }, h('img', { src: faviconUrl(l.host), alt: '', width: '20', height: '20', loading: 'lazy', referrerpolicy: 'no-referrer' }));
      const box = h('span', { class: 'sv-box', 'aria-hidden': 'true' }, icon('check', { size: 14 }));
      const b = h('button', { type: 'button', class: 'sv-row is-on', role: 'checkbox', 'aria-checked': 'true', on: { click: () => { if (picked.has(l.id)) picked.delete(l.id); else picked.add(l.id); paint(); } } },
        box, face, h('span', { class: 'sv-tx' }, h('span', { class: 'sv-t', text: linkTitle(l) }), h('span', { class: 'sv-u', text: l.url })));
      rows.set(l.id, b); return h('li', null, b);
    };
    const list = h('ul', { class: 'sv-list' }, all.map(row));
    function paint() {
      for (const l of all) { const b = rows.get(l.id), on = picked.has(l.id); toggleClass(b, 'is-on', on); b.setAttribute('aria-checked', String(on)); }
      const chosen = all.filter((l) => picked.has(l.id)), s = summary(chosen);
      fadeText(sum, chosen.length ? `${plural(chosen.length, 'viewed link')} selected of ${all.length}. Removing them from Saved for later takes back ${s.points} points. The links stay in their folders.` : 'Nothing selected.');
      fadeText(allBtn, picked.size === all.length ? 'Unselect all' : 'Select all');
      if (go) go.disabled = !chosen.length;
    }
    let go = null, done = 0;
    allBtn.addEventListener('click', () => { if (picked.size === all.length) picked.clear(); else for (const l of all) picked.add(l.id); paint(); });
    const body = h('div', { class: 'sv' }, h('p', { class: 'help', text: `${plural(all.length, 'saved link')} ${all.length === 1 ? 'was' : 'were'} viewed after saving.` }), sum, h('div', { class: 'sv-tools' }, allBtn), list);
    const sheet = openSheet({ title: 'Remove viewed links', body, wide: false,
      actions: [{ label: 'Cancel', variant: 'quiet' }, { label: 'Remove', variant: 'danger', closes: false, onClick: async () => {
        const ids = all.filter((l) => picked.has(l.id)).map((l) => l.id); if (!ids.length) return;
        done = await patchWithUndo(engine, ids, (l) => P.unreadLater(l), (n) => `Removed ${plural(n, 'link')} from Saved for later.`, { quiet: false });
        sheet.close();
      } }], onClose: () => resolve(done) });
    go = sheet.el ? sheet.el.querySelector('.sheet-foot .btn:last-child') : null;
    paint();
  });
}
