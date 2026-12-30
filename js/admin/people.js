/**
 * Linkivo — js/admin/people.js  (v2.7.6)
 * Purpose: how a person is shown anywhere in the panel (owner): a photo (a grey circle while it loads, the first letter only when there is no photo), the name, and an e-mail
 *          that stays masked until "Show" is pressed in the details column. Lists only ever show the masked form.
 * API: avatar(photo, name, { big }) -> Element      masked(email) -> string      emailNode(email) -> Element (masked, show, copy)
 *      personCell({ name, email, photo, uid }) -> Element (a table cell: photo, name, masked e-mail)
 */
import { h } from '../core/dom.js';
import { maskEmail } from '../core/mask.js';
import { iconBtn } from './kit.js';
import { copyBtn } from './panel.js';
import { ic } from './icons.js';

export const masked = (email) => maskEmail(email) || (email ? '*****' : '');
const cls = (big) => ['adm-av', big && 'is-big'];
export function avatar(photo, name, { big = false } = {}) {
  const letter = () => h('span', { class: cls(big), 'aria-hidden': 'true', text: (name || '?').charAt(0).toUpperCase() });
  if (!/^(https:\/\/|data:image\/)/i.test(photo || '')) return letter();
  // a shimmer until the picture is here: never a letter that is about to be replaced
  // v2.7.7 (owner: the photo of the row is already here): a picture seen before appears at once, without the shimmer
  const img = h('img', { alt: '', referrerpolicy: 'no-referrer' }), box = h('span', { class: [...cls(big), !loaded.has(photo) && 'is-wait'], 'aria-hidden': 'true' }, img);
  img.addEventListener('load', () => { loaded.add(photo); box.classList.remove('is-wait'); }, { once: true });
  img.addEventListener('error', () => box.replaceWith(letter()), { once: true });
  img.src = photo; if (img.complete && img.naturalWidth) box.classList.remove('is-wait');
  return box;
}
const loaded = new Set();

export function emailNode(email) {
  if (!email) return '';
  let open = false;
  const text = h('span', { class: 'adm-mail-t', text: masked(email) });
  const eye = iconBtn('eye', 'Show the e-mail', () => {
    open = !open; text.textContent = open ? email : masked(email);
    eye.replaceChildren(ic(open ? 'eyeoff' : 'eye', 16)); eye.setAttribute('aria-label', open ? 'Hide the e-mail' : 'Show the e-mail'); eye.title = eye.getAttribute('aria-label');
  }, { kind: 'small' });
  return h('span', { class: 'adm-mail' }, text, h('span', { class: 'adm-mail-b' }, eye, copyBtn(email, 'Copy the e-mail')));
}

export const personCell = ({ name = '', email = '', photo = '', uid = '' } = {}) => h('span', { class: 'adm-person' },
  avatar(photo, name || email || uid),
  h('span', { class: 'adm-person-t' }, h('b', { text: name || masked(email) || uid }), name && email ? h('small', { text: masked(email) }) : null));
