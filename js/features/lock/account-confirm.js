/**
 * Linkivo — js/features/lock/account-confirm.js  (v2.7.4)
 * Purpose: "confirm it is you" with the account itself, for sensitive actions when there is no app lock PIN (or when App lock says to use the account): the password, or Google's window.
 * API: confirmAccount(why) -> Promise<boolean>      needsConfirm(reason, { lockOn, account }) -> '' | 'pin' | 'account' (pure, tested)      CONFIRM_KEY
 */
import { h } from '../../core/dom.js';
import { openSheet } from '../../ui/sheet.js';
import { getSession } from '../../core/session.js';
import { reauthenticate, friendlyAuthError } from '../auth/auth-service.js';

export const CONFIRM_KEY = 'lock.confirmWith';   // this device: 'pin' (default) or 'account'
const EVERYDAY = new Set(['logout', 'delete-folder']);   // harmless or undoable: never worth a password when there is no lock
const OWN_PROOF = new Set(['password-change']);          // its own form already asks for the current password

export function needsConfirm(reason, { lockOn, account, prefer = 'pin' }) {
  if (lockOn) return account && prefer === 'account' ? 'account' : 'pin';
  return !account || EVERYDAY.has(reason) || OWN_PROOF.has(reason) ? '' : 'account';
}

export function confirmAccount(why = 'for this') {
  const providers = (getSession().user && getSession().user.providers) || [];
  return new Promise((resolve) => {
    let ok = false, busy = false, sheet = null;
    const err = h('p', { class: 'help acc-err', role: 'alert' });
    const prove = async (password) => {
      if (busy) return; busy = true; err.textContent = '';
      try { await reauthenticate(password); ok = true; sheet.close(); }
      catch (e) { err.textContent = friendlyAuthError(e) || ''; }
      finally { busy = false; }
    };
    const pass = h('input', { type: 'password', class: 'input', autocomplete: 'current-password', 'aria-label': 'Password', placeholder: 'Password' });
    const form = providers.includes('password') ? h('form', { class: 'acc-form', on: { submit: (e) => { e.preventDefault(); if (pass.value) prove(pass.value); else pass.focus(); } } }, pass, h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Confirm')) : null;
    const google = providers.includes('google.com') ? h('button', { type: 'button', class: 'btn btn-block', on: { click: () => prove('') } }, 'Continue with Google') : null;
    sheet = openSheet({ title: 'Confirm it is you', body: h('div', { class: 'acc-confirm' }, h('p', { class: 'pin-text', text: `Sign in again ${why}.` }), form, google, err), actions: [{ label: 'Cancel' }], onClose: () => resolve(ok) });
    if (form) setTimeout(() => pass.focus(), 60);
  });
}
