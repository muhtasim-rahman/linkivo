/**
 * Linkivo — js/core/send-limit.js  (v2.1.3)
 * Purpose: keeps e-mail sending buttons (password reset, verification) from being pressed over and over (owner report: the Settings
 *          reset row was so easy to reach that it could send many emails, which then land in spam). Two rules per kind:
 *            - the same address can not get another email for a few minutes
 *            - one device sends at most N per hour
 *          Firebase has its own server-side limit; this is the friendly client-side layer in front of it. Only time stamps and a short hash of
 *          the address are stored (never the address itself), through local-prefs.
 * v2.6.6 (owner): the "Forgot password" email and the start of "Delete account" wait LONGER every time they are used again for the same address (a ladder, at most 3 days);
 *          a quiet spell of 3 days starts the ladder over. The first repeat waits what it always did.
 * API: evaluate(history, key, now, rule) -> { ok } | { ok:false, waitMs, reason }   (pure, tested)
 *      sendAllowed(kind, key) -> same     recordSend(kind, key) -> void     friendlyWait(ms) -> '3 minutes'     RULES
 */
import { prefs } from './local-prefs.js';

export const RULES = Object.freeze({
  reset: { sameMs: 5 * 60 * 1000, perHour: 5, ladder: [5 * 60e3, 30 * 60e3, 2 * 3600e3, 12 * 3600e3, 24 * 3600e3, 72 * 3600e3], keepMs: 72 * 3600e3 },   // v2.6.6: 5 min, 30 min, 2 h, 12 h, 1 day, then 3 days
  verify: { sameMs: 2 * 60 * 1000, perHour: 6 },
  emailchange: { sameMs: 2 * 60 * 1000, perHour: 4 },   // v2.2.2: the link that confirms a new account email
  delete: { sameMs: 60 * 1000, perHour: 10, ladder: [60e3, 10 * 60e3, 3600e3, 6 * 3600e3, 24 * 3600e3, 72 * 3600e3], keepMs: 72 * 3600e3 }   // v2.6.6: starting "Delete account" again waits 1 min, 10 min, 1 h, 6 h, 1 day, then 3 days
});
const HOUR = 3600 * 1000;

/** Short non-reversible tag for an address (FNV-1a, 32 bit): enough to tell addresses apart, not to read them back. */
export function hashKey(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text).trim().toLowerCase()) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** Pure: may another email go out? `history` = [{ k, t }] of earlier sends. */
export function evaluate(history, key, now, rule) {
  const kept = (history || []).filter((e) => e && now - e.t < (rule.keepMs || HOUR));   // v2.6.6: the ladder needs the last 3 days, the hourly cap only the last hour
  const recent = kept.filter((e) => now - e.t < HOUR);
  const same = kept.filter((e) => e.k === key).map((e) => e.t);
  if (same.length) { const step = rule.ladder ? rule.ladder[Math.min(same.length, rule.ladder.length) - 1] : rule.sameMs; const left = Math.max(...same) + step - now; if (left > 0) return { ok: false, waitMs: left, reason: 'same' }; }
  if (recent.length >= rule.perHour) { const left = Math.min(...recent.map((e) => e.t)) + HOUR - now; return { ok: false, waitMs: Math.max(left, 1000), reason: 'hour' }; }
  return { ok: true };
}

const read = (kind) => { const v = prefs.get('auth.sends.' + kind, []); return Array.isArray(v) ? v : []; };
export const sendAllowed = (kind, key) => evaluate(read(kind), hashKey(key), Date.now(), RULES[kind]);
export function recordSend(kind, key) {
  const now = Date.now();
  prefs.set('auth.sends.' + kind, [...read(kind).filter((e) => e && now - e.t < (RULES[kind].keepMs || HOUR)), { k: hashKey(key), t: now }]);
}

export function friendlyWait(ms) {
  const m = Math.ceil(ms / 60000);
  if (m <= 1) return 'a minute';
  if (m < 60) return `${m} minutes`;
  const hrs = Math.ceil(m / 60);
  if (hrs < 48) return hrs === 1 ? 'an hour' : `${hrs} hours`;
  const d = Math.ceil(hrs / 24); return `${d} days`;   // v2.6.6: the ladder reaches days
}
