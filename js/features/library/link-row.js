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
 * v2.6.10 (owner): the flag icons (locked, pinned, favourite, read later, dead, blocked) have an HTML label each (title), so hovering one names it.
 * v2.6.9 (owner): (1) ONE tooltip: the row's address is the browser's own tooltip (`title`, kept by the app tooltip through data-native-title); the flag icons have no tooltip of their own, so the same
 *          address shows over them; only the three-dot and the open-in-new-tab button keep the app tooltip. (2) The flag icons always live in one `.lflags` element, so a favourite / pin / read later
 *          change only adds or removes ONE icon (`patchRow`), the row itself is not rebuilt. (3) Cards are 12px shorter (the empty strip under the text is gone).
 * API: createLinkRow(link, { card, selecting, selected, show: { url, points, added } }) -> Element      ROW_HEIGHT  CARD_HEIGHT  CARD_MIN_WIDTH
 *      flagSpecs(link) -> [{ k, cls, label, icon }] (pure)    rowSig(link) -> string (pure: what the row shows except its flags)    patchRow(node, next, prev) -> boolean (true = updated in place)
 */
import { savedOn } from './saved-prefs.js';
import { flagsOf } from '../../core/sensitive-lists.js';
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { relativeTime } from '../../core/format.js';
import { faviconUrl, linkTitle, safeHref } from './folder-style.js';
import { createThumb } from '../../ui/thumb.js';

// v2.4.4 (owner): thumbnails, mid size cards. A row is 68px (64 x 44 picture); a card has a picture on top (a saved image, else a saved screenshot, else the site icon).
export const ROW_HEIGHT = 68, CARD_HEIGHT = 200, CARD_MIN_WIDTH = 210;   // v2.6.9: 212 -> 200 (owner: a strip of empty space under every card)
/** v2.6.3 (owner): on a narrow phone (under 480px) cards were one per row and the picture looked short. Now one wide card has a taller picture (132px, card 240px), and the
 *  setting "Cards per row on small screens" can put two small cards side by side. Larger screens are unchanged. Pure apart from the media query, so it can be tested with a stub. */
export const SMALL_SCREEN = '(max-width: 479px)';
export function cardLayout(perRow = '1', small = typeof matchMedia === 'function' && matchMedia(SMALL_SCREEN).matches) {
  if (!small) return { height: CARD_HEIGHT, minW: CARD_MIN_WIDTH, cover: 104 };
  return String(perRow) === '2' ? { height: CARD_HEIGHT, minW: 140, cover: 104 } : { height: 228, minW: 1000, cover: 132 };
}

// ! unused since v2.4.4: the site icon alone was replaced by createThumb (which keeps the site icon underneath as the last choice)
function favicon(l) {
  const letter = (l.host || l.url || '?').replace(/^www\./, '').charAt(0).toUpperCase();
  const img = h('img', { src: faviconUrl(l.host), alt: '', width: '20', height: '20', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.remove(), { once: true });
  return h('span', { class: 'lfav', 'aria-hidden': 'true' }, h('span', { class: 'lfav-l', text: letter }), img);
}

/** v2.6.9: the flag icons of a link, in their fixed order. `k` is the key of the icon (used to add or remove exactly that one). Pure. */
export function flagSpecs(l) {
  const out = [];
  if (l.lk) out.push({ k: 'lk', cls: '', label: 'In a locked folder', icon: 'lock' });   // v2.5.3
  if (l.pn) out.push({ k: 'pn', cls: '', label: 'Pinned', icon: 'pin' });
  if (l.fv) out.push({ k: 'fv', cls: 'is-fav', label: 'Favourite', icon: 'heart' });
  if (l.rl && savedOn()) out.push({ k: 'rl', cls: '', label: l.rlv ? 'Saved for later, viewed' : 'Saved for later', icon: 'clock' });
  if (l.dd) out.push({ k: 'dd', cls: 'is-dead', label: 'Dead link', icon: 'x-circle' });   // v2.3.0
  if (l.bl) out.push({ k: 'bl', cls: 'is-block', label: 'Blocked from Random', icon: 'block' });
  return out;
}
/** v2.6.9: what a row shows apart from its flags. When this is the same for the old and the new record, only the flags changed and the row is patched in place. */
export const rowSig = (l) => [l.title || '', l.url || '', l.host || '', l.ts || 0, l.pt ?? 100, l.fid || ''].join('\u0001');

// ! No tooltip on the flag icons (owner v2.6.9): the row's own address tooltip shows over them. `aria-hidden` icons are labelled through the title of the row; the label stays for screen readers.
// v2.6.10 (owner): every flag icon has its own HTML label: a plain `title` (the browser's tooltip, no css / js tooltip). The nearest title wins, so over the icon the label shows, over the rest of the row the address.
// ! old (v2.6.9): no label on the icons, the row's address showed over them.
const flagNode = (f) => h('span', { class: `lflag${f.cls ? ' ' + f.cls : ''}`, 'data-k': f.k, title: f.label, 'data-native-title': '' }, icon(f.icon, { size: 14, label: f.label }));

/** Brings the flag icons of a row in line with the link: icons that are gone fade out, new icons pop in, the others are not touched. */
export function patchFlags(box, l) {
  if (!box) return;
  const want = flagSpecs(l), have = new Map();
  for (const n of [...box.children]) { if (n.classList.contains('is-out')) continue; have.set(n.dataset.k, n); }
  const keep = new Set(want.map((f) => f.k));
  for (const [k, n] of have) if (!keep.has(k)) { n.classList.add('is-out'); setTimeout(() => n.remove(), 170); have.delete(k); }
  let ref = box.firstElementChild;
  for (const f of want) {
    let n = have.get(f.k);
    if (!n) { n = flagNode(f); n.classList.add('is-new'); }
    while (ref && ref.classList.contains('is-out')) ref = ref.nextElementSibling;
    if (n === ref) ref = ref.nextElementSibling; else box.insertBefore(n, ref);
  }
}

/** v2.6.9: the virtual list asks this for a row whose link record changed. Only flags changed -> update the icons and say so (true); anything else -> false (the row is rebuilt). */
export function patchRow(node, next, prev) {
  if (!node || !prev || rowSig(next) !== rowSig(prev)) return false;
  const box = node.querySelector('.lflags'); if (!box) return false;
  patchFlags(box, next); return true;
}

export function createLinkRow(l, { card = false, selecting = false, selected = false, cut = false, show = {}, engine = null } = {}) {
  const thumb = createThumb({ engine, id: l.id, host: l.host, url: l.url, favicon: faviconUrl(l.host), variant: card ? 'card' : 'row', fl: flagsOf(l) });   // v2.6.2: judged on this device by the domain and word lists (core/sensitive-lists.js)
  const flags = h('span', { class: 'lflags' }, flagSpecs(l).map(flagNode));   // v2.6.9: always there (empty = hidden by css), so a flag change is a patch
  const meta = [show.url !== false ? l.host : '', show.added !== false ? relativeTime(l.ts) : '', show.points ? `${l.pt ?? 100} pts` : ''].filter(Boolean).join('  \u00b7  ');
  // ! Removed in v2.6.3 (owner): tags are NOT shown in lists or grids any more, only in the Preview Details tab (the old tag chips under the address are gone).
  return h('div', { class: `lrow${card ? ' is-card' : ''}${selected ? ' is-selected' : ''}${selecting ? ' is-selecting' : ''}${cut ? ' is-cut' : ''}`, role: 'listitem', 'data-id': l.id },
    h('button', { type: 'button', class: 'lcheck', 'data-act': 'toggle', role: 'checkbox', tabindex: selecting ? '0' : '-1', 'aria-checked': String(selected), 'aria-label': `Select ${linkTitle(l)}` }, icon('check', { size: 16 })),
    // v2.6.9 (owner): the browser's own tooltip with the address (`title`); data-native-title keeps the app tooltip (ui/tooltip.js) from taking it over, so there is never a second tooltip
    h('a', { class: 'lmain', href: safeHref(l.url), target: '_blank', rel: 'noopener noreferrer', 'data-act': 'open', title: l.url, 'data-native-title': '', draggable: 'false' },
      card ? h('span', { class: 'lcover' }, thumb) : thumb,
      h('span', { class: 'ltext' }, h('span', { class: 'ltitle', text: linkTitle(l) }), h('span', { class: 'lsub', text: meta }), card && flags),
      !card && flags),
    // mouse screens: a quick "open in new tab" button beside the menu (the row itself opens the link on touch screens). Its app tooltip is one of the two that stay (with the three-dot).
    // v2.6.11 (owner): the grid card has the quick "open in new tab" button too (a round button beside the three-dot, mouse screens). ! old: `!card &&` (list rows only)
    h('a', { class: 'icon-btn is-sm lopen', href: safeHref(l.url), target: '_blank', rel: 'noopener noreferrer', 'data-act': 'open', 'aria-label': `Open ${linkTitle(l)} in a new tab`, 'data-tip': 'Open in new tab' }, icon('external', { size: 16 })),
    h('button', { type: 'button', class: 'icon-btn is-sm lmore', 'data-act': 'menu', 'aria-label': `Actions for ${linkTitle(l)}`, 'aria-haspopup': 'menu', 'data-tip': 'More actions' }, icon('more', { size: 18 })));
}

/** v2.6.3 (owner: ticking one row made the others flicker). Selecting changes only classes and aria values of rows that are already on screen: nothing is rebuilt, so
 *  pictures do not reload and no row blinks. `selecting` shows every check box, `selected` ticks this one. */
export function patchRowSelection(el, { selecting, selected, cut }) {
  el.classList.toggle('is-selecting', !!selecting); el.classList.toggle('is-selected', !!selected);
  if (cut !== undefined) el.classList.toggle('is-cut', !!cut);   // v2.6.7: muted while the link waits to be pasted
  const box = el.querySelector(':scope > .lcheck');
  if (box) { box.setAttribute('aria-checked', String(!!selected)); box.setAttribute('tabindex', selecting ? '0' : '-1'); }
}
