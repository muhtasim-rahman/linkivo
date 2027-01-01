/**
 * Linkivo — js/admin/roles.js  (v2.7.9)
 * Purpose: ONE list of what each admin level can and cannot do, so the panel says the same thing everywhere. The Worker enforces it (need());
 *          this file only shows it. A change here needs the matching need() change in the Worker, and the other way round.
 * API: ROLE_ROWS   rolesFor(level) -> { can: string[], cannot: string[] }   atLeast(level, min) -> boolean   accessNode(level) -> Element
 */
import { h } from '../core/dom.js';
import { ic } from './icons.js';

const RANK = { moderator: 1, admin: 2, owner: 3 };
export const ROLE_ROWS = [
  ['See and close reports', 'moderator'],
  ['Add, change and remove Sensitive and Safe rules', 'moderator'],
  ['View, edit and fetch shared pages', 'moderator'],
  ['Delete a shared page', 'admin'],
  ['Import and export the shared list', 'admin'],
  ['Accounts, defaults, notices and statistics', 'admin'],
  ['Audit log and backup', 'admin'],
  ['Add and remove moderators', 'admin'],
  ['Add and remove admins, change levels', 'owner'],
  ['Restore a backup', 'owner']
];
export const atLeast = (level, min) => (RANK[level] || 0) >= RANK[min];
export function rolesFor(level) {
  const can = [], cannot = [];
  for (const [text, min] of ROLE_ROWS) (atLeast(level, min) ? can : cannot).push(text);
  return { can, cannot };
}
export function accessNode(level) {
  const r = rolesFor(level);
  const list = (items, icon, cls, label) => (items.length ? h('ul', { class: ['adm-access', cls], 'aria-label': label }, ...items.map((t) => h('li', null, ic(icon, 14), h('span', { text: t })))) : null);
  return h('div', { class: 'adm-access-box' }, list(r.can, 'check', 'is-can', 'Can do'), list(r.cannot, 'x', 'is-cannot', 'Cannot do'));
}
