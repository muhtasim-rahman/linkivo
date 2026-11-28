/**
 * Linkivo — js/features/preview/preview-related.js  (v2.6.2)
 * Purpose: the "Suggested links" list of the Preview (other links of the same folder, site or tags). One builder for BOTH places it shows:
 *          the side column of a wide screen and the last tab ("Suggested", after Details) of a phone or tablet (owner, v2.6.2).
 * API: relatedBlock(engine, link, { limit = 20, collapse = null }) -> Element
 *      `collapse` = { open: boolean, onToggle() } adds the hide / show button of the side column (wide screens only).
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { faviconUrl, linkTitle } from '../library/folder-style.js';
import { relatedLinks } from './preview-model.js';

export function relatedBlock(engine, link, { limit = 20, collapse = null } = {}) {
  const rel = relatedLinks(engine.listLinks(), link, limit);
  const item = (x) => {
    const fav = h('span', { class: 'pv-side-fav', 'aria-hidden': 'true' }, h('span', { text: (x.host || '?').replace(/^www\./, '').charAt(0).toUpperCase() }));
    const im = h('img', { src: faviconUrl(x.host), alt: '', width: '20', height: '20', loading: 'lazy', referrerpolicy: 'no-referrer' });
    im.addEventListener('error', () => im.remove(), { once: true }); fav.appendChild(im);
    // data-replace: swaps the history entry, so Back leaves the preview for the folder in one step (v2.4.1)
    return h('li', null, h('a', { href: `/link/${encodeURIComponent(x.id)}`, class: 'pv-side-item', 'data-replace': 'true' }, fav,
      h('span', { class: 'pv-side-tx' }, h('span', { class: 'pv-side-t', text: linkTitle(x) }), h('span', { class: 'pv-side-u', text: x.host || '' }))));
  };
  const toggle = collapse ? h('button', { type: 'button', class: 'btn-icon pv-side-toggle', 'aria-expanded': String(!!collapse.open), 'aria-label': collapse.open ? 'Hide suggested links' : 'Show suggested links', 'data-tip': collapse.open ? 'Hide suggested links' : 'Show suggested links', on: { click: collapse.onToggle } }, icon('panel', { size: 20 })) : null;
  return h('div', { class: 'pv-rel' },
    h('div', { class: 'pv-side-top' }, h('h2', { class: 'pv-side-h' }, h('span', { class: 'pv-side-h-t', text: 'Suggested links' }), h('span', { class: 'pv-side-n', text: String(rel.length) })), toggle),
    rel.length ? h('ul', { class: 'pv-side-list' }, rel.map(item)) : h('p', { class: 'muted', text: 'Nothing suggested yet. Links from the same folder, site or with the same tags show up here.' }));
}
