/**
 * Linkivo — js/admin/people.js  (v2.7.6)
 * Purpose: how a person is shown anywhere in the panel (owner): a photo (a grey circle while it loads, the first letter only when there is no photo), the name, and an e-mail
 *          that stays masked until "Show" is pressed in the details column. Lists only ever show the masked form.
 * API: avatar(photo, name, { big }) -> Element      masked(email) -> string      emailNode(email) -> Element (masked, show, copy)      idNode(uid) (v2.7.8, same)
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

/** A value that stays hidden until "Show" is pressed, with a copy button. */
function secretNode(value, hidden, what) {
  let open = false;
  const text = h('span', { class: 'adm-mail-t', text: hidden });
  const eye = iconBtn('eye', `Show the ${what}`, () => {
    open = !open; text.textContent = open ? value : hidden;
    eye.replaceChildren(ic(open ? 'eyeoff' : 'eye', 16)); eye.setAttribute('aria-label', `${open ? 'Hide' : 'Show'} the ${what}`); eye.title = eye.getAttribute('aria-label');
  }, { kind: 'small' });
  return h('span', { class: 'adm-mail' }, text, h('span', { class: 'adm-mail-b' }, eye, copyBtn(value, `Copy the ${what}`)));
}
export const emailNode = (email) => (email ? secretNode(email, masked(email), 'e-mail') : '');
/** v2.7.8 (owner): an account id is hidden like an e-mail. Only its last four characters show. */
export const idNode = (id) => (id ? secretNode(id, `••••••••${String(id).slice(-4)}`, 'account id') : '');

export const personCell = ({ name = '', email = '', photo = '', uid = '' } = {}) => h('span', { class: 'adm-person' },
  avatar(photo, name || email || uid),
  h('span', { class: 'adm-person-t' }, h('b', { text: name || masked(email) || uid }), name && email ? h('small', { text: masked(email) }) : null));
