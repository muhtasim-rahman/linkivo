/**
 * Linkivo — js/admin/people.js  (v2.7.6)
 * Purpose: how a person is shown anywhere in the panel (owner): a photo (a grey circle while it loads, the first letter only when there is no photo), the name, and an e-mail
 *          that stays masked until "Show" is pressed in the details column. Lists only ever show the masked form.
 * API: avatar(photo, name, { big }) -> Element      waitingAvatar({ big }) -> Element      masked(email) -> string      emailNode(email) -> Element (masked, show, copy)
 *      personCell({ name, email, photo, uid }) -> Element (a table cell: photo, name, masked e-mail)
 */
import { h } from '../core/dom.js';
import { maskEmail } from '../core/mask.js';
import { iconBtn } from './kit.js';
import { copyBtn } from './panel.js';
import { ic } from './icons.js';

export const masked = (email) => maskEmail(email) || (email ? '*****' : '');
const cls = (big) => ['adm-av', big && 'is-big'];
export const waitingAvatar = ({ big = false } = {}) => h('span', { class: [...cls(big), 'is-wait'], role: 'status', 'aria-label': 'Loading the photo' });

export function avatar(photo, name, { big = false } = {}) {
  const letter = () => h('span', { class: cls(big), 'aria-hidden': 'true', text: (name || '?').charAt(0).toUpperCase() });
  if (!/^(https:\/\/|data:image\/)/i.test(photo || '')) return letter();
  // a shimmer until the picture is here: never a letter that is about to be replaced
  const img = h('img', { alt: '', referrerpolicy: 'no-referrer', decoding: 'async' }), box = h('span', { class: [...cls(big), 'is-wait'], 'aria-hidden': 'true' }, img);
  img.addEventListener('load', () => box.classList.remove('is-wait'), { once: true });
  img.addEventListener('error', () => box.replaceWith(letter()), { once: true });
  img.src = photo; return box;
}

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
