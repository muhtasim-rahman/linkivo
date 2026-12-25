/**
 * Linkivo — js/ui/admin-entry.js  (v2.7.2)
 * Purpose: the direct way into the admin panel (owner v2.7.2) for an account that is on the admin list: a row on the Menu page, at the top of Settings and on the Profile page, and an item in the
 *          sidebar account menu. Nothing is drawn for anyone else. The panel itself still checks the Firebase list, the Supabase list and the admin PIN.
 * API: adminEntry() -> Element (a row, empty unless the account is an admin)   openAdminPanel()   remembers where to come back to (the panel's "Back to Linkivo")
 */
import { h } from '../core/dom.js';
import { icon } from './icons.js';
import { isAdminAccount, subscribeAdmin } from '../core/admin.js';
import { sessionPrefs } from '../core/local-prefs.js';
import { leaveTo } from '../core/nav-stack.js';

export function openAdminPanel() {
  sessionPrefs.set('admin.from', `${location.pathname}${location.search}`);
  leaveTo('/admin');
}
export function adminEntry() {
  const box = h('div', { class: 'adm-entry-wrap' });
  const draw = () => box.replaceChildren(...(isAdminAccount() ? [h('a', { class: 'adm-entry', href: '/admin', 'data-native': '', 'aria-label': 'Open the admin panel', on: { click: (e) => { e.preventDefault(); openAdminPanel(); } } },
    h('span', { class: 'adm-entry-ic' }, icon('shield', { size: 20 })), h('span', { class: 'adm-entry-t' }, h('b', { text: 'Admin panel' }), h('span', { text: 'Reports, lists, defaults and testing' })), icon('chevron-right', { size: 18 }))] : []));
  draw(); subscribeAdmin(() => { if (box.isConnected) draw(); });
  return box;
}
