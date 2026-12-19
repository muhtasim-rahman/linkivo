/**
 * Linkivo — js/ui/secret-field.js  (v2.6.7)
 * Purpose: password-type fields that are NOT the account password (the export passphrase, the backup passphrase, a PIN typed to confirm) made the browser's password manager open its
 *          "Save / update password" popup for the person's Google or account login, and a "yes" replaced the real account password. Two fixes together:
 *          1) a hidden USERNAME field with a name of its own sits in front of such a field, so the manager ties anything it saves to "Linkivo secret", never to the account email;
 *          2) the field itself says "do not save, do not autofill" (autocomplete new-password / off plus the ignore hints of the common managers).
 * API: secretName(fileName) -> string   SECRET_PREFIX   secretUser(label?) -> Element (hidden)      markSecret(input, { kind: 'new' | 'once' }) -> input      secretGroup(...nodes) -> Element (hidden username + the nodes)
 */
import { h } from '../core/dom.js';

/** Visually hidden, not focusable, not read aloud: only the browser's password manager looks at it. */
export function secretUser(label = 'Linkivo secret') {
  return h('input', { type: 'text', class: 'secret-user', name: 'linkivo-secret-user', value: label, autocomplete: 'username', readonly: true, tabindex: '-1', 'aria-hidden': 'true',
    'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-bwignore': 'true', 'data-form-type': 'other' });
}

/** `new`: the person chooses a passphrase (autocomplete new-password so nothing old is filled); `once`: a code typed to unlock something (autocomplete off). */
export function markSecret(input, { kind = 'once' } = {}) {
  input.setAttribute('autocomplete', kind === 'new' ? 'new-password' : 'off');
  input.setAttribute('name', 'linkivo-secret'); input.setAttribute('data-lpignore', 'true'); input.setAttribute('data-1p-ignore', 'true'); input.setAttribute('data-bwignore', 'true'); input.setAttribute('data-form-type', 'other');
  input.setAttribute('autocapitalize', 'off'); input.setAttribute('spellcheck', 'false');
  return input;
}

/** v2.7.2 (owner: several exports overwrote one saved entry): the user name of a saved backup passphrase names the file. The login page ignores entries that start with this. */
export const SECRET_PREFIX = 'backup: ';
export const secretName = (fileName) => `${SECRET_PREFIX}${String(fileName || '').trim().slice(0, 60)}`;

export const secretGroup = (...nodes) => h('div', { class: 'secret-group' }, secretUser(), ...nodes);
