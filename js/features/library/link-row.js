/**
 * Linkivo — js/features/library/link-row.js  (v2.2.0, v2.2.2)
 * Purpose: builds one link as a list row or as a grid card. Pure DOM, no listeners: the folder page uses event delegation on data-id and data-act,
 *          so windowed rows can be created and thrown away cheaply. Favicons load lazily and fall back to a letter tile.
 * v2.2.1: grid cards keep the flags INSIDE the text block, the checkbox is its own column (it used to float over the title) and the three-dot button
 *          has a fixed size so it can not leave the card. List rows get an "open in new tab" icon on mouse screens (it left the link menu).
 * v2.2.2 (owner request): there is no separate checkbox column any more. The check box is always in the row, laid over the favicon: on mouse screens it
 *          shows when the pointer is on the favicon (a click starts selecting), selected rows keep it, unselected rows show their favicon again until hovered.
 * v2.2.3 (owner): while select mode is ON every row shows its check box (no hover needed), on mouse screens too. Outside select mode only hover shows it.
 *          On touch screens it shows on every row while selecting.
 * API: createLinkRow(link, { card, selecting, selected, show: { url, points, added } }) -> Element      ROW_HEIGHT  CARD_HEIGHT  CARD_MIN_WIDTH
 */
import { flagsOf } from '../../core/sensitive-lists.js';
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { relativeTime } from '../../core/format.js';
import { faviconUrl, linkTitle, safeHref } from './folder-style.js';
import { createThumb } from '../../ui/thumb.js';

// v2.4.4 (owner): thumbnails, mid size cards. A row is 68px (64 x 44 picture); a card has a picture on top (a saved image, else a saved screenshot, else the site icon).
export const ROW_HEIGHT = 68, CARD_HEIGHT = 212, CARD_MIN_WIDTH = 210;
/** v2.6.3 (owner): on a narrow phone (under 480px) cards were one per row and the picture looked short. Now one wide card has a taller picture (132px, card 240px), and the
 *  setting "Cards per row on small screens" can put two small cards side by side. Larger screens are unchanged. Pure apart from the media query, so it can be tested with a stub. */
export const SMALL_SCREEN = '(max-width: 479px)';
export function cardLayout(perRow = '1', small = typeof matchMedia === 'function' && matchMedia(SMALL_SCREEN).matches) {
  if (!small) return { height: CARD_HEIGHT, minW: CARD_MIN_WIDTH, cover: 104 };
  return String(perRow) === '2' ? { height: CARD_HEIGHT, minW: 140, cover: 104 } : { height: 240, minW: 1000, cover: 132 };
}

// ! unused since v2.4.4: the site icon alone was replaced by createThumb (which keeps the site icon underneath as the last choice)
function favicon(l) {
  const letter = (l.host || l.url || '?').replace(/^www\./, '').charAt(0).toUpperCase();
  const img = h('img', { src: faviconUrl(l.host), alt: '', width: '20', height: '20', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.remove(), { once: true });
  return h('span', { class: 'lfav', 'aria-hidden': 'true' }, h('span', { class: 'lfav-l', text: letter }), img);
}

export function createLinkRow(l, { card = false, selecting = false, selected = false, cut = false, show = {}, engine = null } = {}) {
  const thumb = createThumb({ engine, id: l.id, host: l.host, url: l.url, favicon: faviconUrl(l.host), variant: card ? 'card' : 'row', fl: flagsOf(l) });   // v2.6.2: judged on this device by the domain and word lists (core/sensitive-lists.js)
  // v2.6.8: the row address and the flag icons all use the app tooltip (data-tip); the nearest one wins, so only ONE tooltip shows (v2.6.7 used `title=""`, which tooltip.js removed again)
  const flags = h('span', { class: 'lflags' },
    l.lk && h('span', { class: 'lflag', 'data-tip': 'Locked folder' }, icon('lock', { size: 14, label: 'In a locked folder' })),   // v2.5.3
    l.pn && h('span', { class: 'lflag', 'data-tip': 'Pinned' }, icon('pin', { size: 14, label: 'Pinned' })),
    l.fv && h('span', { class: 'lflag is-fav', 'data-tip': 'Favourite' }, icon('heart', { size: 14, label: 'Favourite' })),
    l.rl && h('span', { class: 'lflag', 'data-tip': 'Read later' }, icon('clock', { size: 14, label: 'Read later' })),
    l.dd && h('span', { class: 'lflag is-dead', 'data-tip': 'Dead link: the site says this page is gone' }, icon('x-circle', { size: 14, label: 'Dead link' })),   // v2.3.0
    l.bl && h('span', { class: 'lflag is-block', 'data-tip': 'Blocked from Random' }, icon('block', { size: 14, label: 'Blocked from Random' })));
  const hasFlags = l.lk || l.pn || l.fv || l.rl || l.bl || l.dd;
  const meta = [show.url !== false ? l.host : '', show.added !== false ? relativeTime(l.ts) : '', show.points ? `${l.pt ?? 100} pts` : ''].filter(Boolean).join('  \u00b7  ');
  // ! Removed in v2.6.3 (owner): tags are NOT shown in lists or grids any more, only in the Preview Details tab (the old tag chips under the address are gone).
  return h('div', { class: `lrow${card ? ' is-card' : ''}${selected ? ' is-selected' : ''}${selecting ? ' is-selecting' : ''}${cut ? ' is-cut' : ''}`, role: 'listitem', 'data-id': l.id },
    h('button', { type: 'button', class: 'lcheck', 'data-act': 'toggle', role: 'checkbox', tabindex: selecting ? '0' : '-1', 'aria-checked': String(selected), 'aria-label': `Select ${linkTitle(l)}` }, icon('check', { size: 16 })),
    h('a', { class: 'lmain', href: safeHref(l.url), target: '_blank', rel: 'noopener noreferrer', 'data-act': 'open', 'data-tip': l.url },   /* v2.6.8 (owner, screenshot): ONE tooltip: the address is the app tooltip (data-tip), no native `title`, so it can no longer show together with the flag tip */
      card ? h('span', { class: 'lcover' }, thumb) : thumb,
      h('span', { class: 'ltext' }, h('span', { class: 'ltitle', text: linkTitle(l) }), h('span', { class: 'lsub', text: meta }), card && hasFlags && flags),
      !card && hasFlags && flags),
    // mouse screens: a quick "open in new tab" button beside the menu (the row itself opens the link on touch screens)
    !card && h('a', { class: 'icon-btn is-sm lopen', href: safeHref(l.url), target: '_blank', rel: 'noopener noreferrer', 'data-act': 'open', 'aria-label': `Open ${linkTitle(l)} in a new tab`, 'data-tip': 'Open in new tab' }, icon('external', { size: 16 })),
    h('button', { type: 'button', class: 'icon-btn is-sm lmore', 'data-act': 'menu', 'aria-label': `Actions for ${linkTitle(l)}`, 'aria-haspopup': 'menu' }, icon('more', { size: 18 })));
}

/** v2.6.3 (owner: ticking one row made the others flicker). Selecting changes only classes and aria values of rows that are already on screen: nothing is rebuilt, so
 *  pictures do not reload and no row blinks. `selecting` shows every check box, `selected` ticks this one. */
export function patchRowSelection(el, { selecting, selected, cut }) {
  el.classList.toggle('is-selecting', !!selecting); el.classList.toggle('is-selected', !!selected);
  if (cut !== undefined) el.classList.toggle('is-cut', !!cut);   // v2.6.7: muted while the link waits to be pasted
  const box = el.querySelector(':scope > .lcheck');
  if (box) { box.setAttribute('aria-checked', String(!!selected)); box.setAttribute('tabindex', selecting ? '0' : '-1'); }
}
