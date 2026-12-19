/**
 * Linkivo — js/features/preview/preview-related.js  (v2.6.2)
 * Purpose: the "Suggested links" list of the Preview (other links of the same folder, site or tags). One builder for BOTH places it shows:
 *          the side column of a wide screen and the last tab ("Suggested", after Details) of a phone or tablet (owner, v2.6.2).
 * API: relatedBlock(engine, link, { limit = 20, collapse = null }) -> Element   (v2.6.5: a "All folders / This folder" switch, default All folders)
 *      `collapse` = { open: boolean, onToggle() } adds the hide / show button of the side column (wide screens only).
 */
import { flagsOf } from '../../core/sensitive-lists.js';
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { faviconUrl, linkTitle } from '../library/folder-style.js';
import { relatedLinks, reorderForTrail } from './preview-model.js';
import { createThumb, thumbsOn } from '../../ui/thumb.js';   // v2.6.8
import { prefs } from '../../core/local-prefs.js';

// ---- v2.6.12 (owner): the links opened in this visit of the preview (see preview-model.js reorderForTrail). A visit = previews that follow each other (a suggestion click); a pause longer than VISIT_GAP_MS starts a new one.
const VISIT_GAP_MS = 4000;
let trail = [], closedAt = 0; const rolls = new Map();
export function noteOpened(id) { if (Date.now() - closedAt > VISIT_GAP_MS) { trail = []; rolls.clear(); } if (trail[trail.length - 1] !== id) trail.push(id); if (trail.length > 40) trail = trail.slice(-40); }
export const noteClosed = () => { closedAt = Date.now(); };
const roll = (id) => { if (!rolls.has(id)) rolls.set(id, Math.random()); return rolls.get(id); };

/** v2.6.5 (owner): the list can come from ALL folders (default) or from the folder of the link only; the choice is kept for this visit of the app. */
let relScope = 'all';
export function relatedBlock(engine, link, { limit = 20, collapse = null } = {}) {
  let shown = limit;   // v2.6.8 (owner): \"Show 20 more\" adds another page of suggestions (at most 100 in all)
  // v2.6.12: ask for a few more, move the recently opened ones back (or to the end), cut to the size
  const compute = () => reorderForTrail(relatedLinks(relScope === 'folder' ? engine.listLinks().filter((x) => x.fid === link.fid) : engine.listLinks(), link, shown + 40), trail, roll).slice(0, shown);
  const item = (x) => {
    // v2.6.8 (owner): a thumbnail instead of the small site icon (Settings > Preview > Thumbnails in suggested links)
    const fav = thumbsOn()   // v2.7.2 (owner): the separate switch is gone; "Show thumbnails for URLs" decides
      ? h('span', { class: 'pv-side-thumb', 'aria-hidden': 'true' }, createThumb({ engine, id: x.id, host: x.host, url: x.url, variant: 'sm', fl: flagsOf(x) })   /* v2.6.12 (owner): a sensitive link's thumbnail in Suggested is blurred like everywhere else (it was the one place that did not pass the flags) */)
      : null;
    if (fav) return h('li', null, h('a', { href: `/link/${encodeURIComponent(x.id)}`, class: 'pv-side-item', 'data-replace': 'true' }, fav,
      h('span', { class: 'pv-side-tx' }, h('span', { class: 'pv-side-t', text: linkTitle(x) }), h('span', { class: 'pv-side-u', text: x.host || '' }))));
    const fav2 = h('span', { class: 'pv-side-fav', 'aria-hidden': 'true', 'data-sx': flagsOf(x) || null }, h('span', { text: (x.host || '?').replace(/^www\./, '').charAt(0).toUpperCase() }));
    const im = h('img', { src: faviconUrl(x.host), alt: '', width: '20', height: '20', loading: 'lazy', referrerpolicy: 'no-referrer' });
    im.addEventListener('error', () => im.remove(), { once: true }); fav2.appendChild(im);
    // data-replace: swaps the history entry, so Back leaves the preview for the folder in one step (v2.4.1)
    return h('li', null, h('a', { href: `/link/${encodeURIComponent(x.id)}`, class: 'pv-side-item', 'data-replace': 'true' }, fav2,
      h('span', { class: 'pv-side-tx' }, h('span', { class: 'pv-side-t', text: linkTitle(x) }), h('span', { class: 'pv-side-u', text: x.host || '' }))));
  };
  const toggle = collapse ? h('button', { type: 'button', class: 'btn-icon pv-side-toggle', 'aria-expanded': String(!!collapse.open), 'aria-label': collapse.open ? 'Hide suggested links' : 'Show suggested links', 'data-tip': collapse.open ? 'Hide suggested links' : 'Show suggested links', on: { click: collapse.onToggle } }, icon('panel', { size: 20 })) : null;
  const root = h('div', { class: 'pv-rel' });
  const scopeBtn = (v, label) => h('button', { type: 'button', class: ['chip', relScope === v && 'is-on'], 'aria-pressed': String(relScope === v), on: { click: () => { if (relScope !== v) { relScope = v; paint(); } } } }, label);
  /** v2.7.2 (owner): an icon-only button opens ONE random link: from this folder while \"This folder\" is chosen, else from every folder. It is a link, so the router handles it like any suggestion. */
  const poolForRandom = () => (relScope === 'folder' ? engine.listLinks().filter((x) => x.fid === link.fid) : engine.listLinks()).filter((x) => x.id !== link.id && !x.del && !x.bl);
  const randomBtn = h('a', { class: 'btn-icon pv-rel-rand', href: '#', role: 'button', 'data-replace': 'true', 'aria-label': 'Open a random link', 'data-tip': 'Random link' }, icon('random', { size: 20 }));
  randomBtn.addEventListener('click', (e) => { const pool = poolForRandom(); if (!pool.length) { e.preventDefault(); return; } randomBtn.setAttribute('href', `/link/${encodeURIComponent(pool[Math.floor(Math.random() * pool.length)].id)}`); });
  function paint() {
    const rel = compute();
    randomBtn.toggleAttribute('aria-disabled', !poolForRandom().length);
    root.replaceChildren(
      h('div', { class: 'pv-side-top' }, h('h2', { class: 'pv-side-h' }, h('span', { class: 'pv-side-h-t', text: 'Suggested links' }), h('span', { class: 'pv-side-n', text: String(rel.length) })), randomBtn, toggle),
      h('div', { class: 'pv-rel-scope', role: 'group', 'aria-label': 'Suggest links from' }, scopeBtn('all', 'All folders'), scopeBtn('folder', 'This folder')),
      rel.length ? h('ul', { class: 'pv-side-list' }, rel.map(item)) : h('p', { class: 'muted', text: relScope === 'folder' ? 'No other links in this folder yet.' : 'Nothing suggested yet. Links from the same folder, site or with the same tags show up here.' }),
      rel.length >= shown && shown < 100 ? h('button', { type: 'button', class: 'btn btn-sm pv-rel-more', on: { click: () => { shown = Math.min(100, shown + 20); paint(); } } }, icon('plus', { size: 16 }), 'Show 20 more') : null);
  }
  paint();
  return root;
}
