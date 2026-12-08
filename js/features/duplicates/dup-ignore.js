/**
 * Linkivo — js/features/duplicates/dup-ignore.js  (v2.6.9)
 * Purpose: "Ignore these" / "Ignore duplicates from this site": groups the person said are fine are never suggested again.
 *          Privacy: an ignored group is stored as a short one-way TOKEN (never the address). A group that contains a LOCKED link is only remembered until the app is closed
 *          (nothing about locked links is kept on the device after that). The list lives on this device (local preference `dup.ignored`), capped at 3000 tokens.
 * API: isIgnored(group) -> boolean      ignoreGroup(group)      ignoreHost(host)      clearIgnored()      ignoredCount() -> number
 */
import { prefs } from '../../core/local-prefs.js';
import { keyToken, hostToken } from './duplicate-model.js';

const KEY = 'dup.ignored', MAX = 3000, session = new Set();
const saved = () => { const v = prefs.get(KEY, []); return Array.isArray(v) ? v : []; };

export function isIgnored(group) {
  const u = keyToken(group.key), hh = hostToken(group.host);
  if (session.has(u) || session.has(hh)) return true;
  const s = saved(); return s.includes(u) || s.includes(hh);
}
function remember(token, locked) {
  if (locked) { session.add(token); return; }   // a locked link leaves no trace on the device
  const s = saved(); if (s.includes(token)) return;
  s.push(token); prefs.set(KEY, s.slice(-MAX));
}
export const ignoreGroup = (group) => remember(keyToken(group.key), !!group.locked);
export const ignoreHost = (group) => remember(hostToken(group.host), !!group.locked);   // a whole site: for a group with a locked link, only until the app closes
export function clearIgnored() { session.clear(); prefs.set(KEY, []); }
export const ignoredCount = () => saved().length + session.size;
