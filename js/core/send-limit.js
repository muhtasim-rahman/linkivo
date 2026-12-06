/**
 * Linkivo — js/core/send-limit.js  (v2.1.3)
 * Purpose: keeps e-mail sending buttons (password reset, verification) from being pressed over and over (owner report: the Settings
 *          reset row was so easy to reach that it could send many emails, which then land in spam). Two rules per kind:
 *            - the same address can not get another email for a few minutes
 *            - one device sends at most N per hour
 *          Firebase has its own server-side limit; this is the friendly client-side layer in front of it. Only time stamps and a short hash of
 *          the address are stored (never the address itself), through local-prefs.
 * API: evaluate(history, key, now, rule) -> { ok } | { ok:false, waitMs, reason }   (pure, tested)
 *      sendAllowed(kind, key) -> same     recordSend(kind, key) -> void     friendlyWait(ms) -> '3 minutes'     RULES
 */
import { prefs } from './local-prefs.js';

export const RULES = Object.freeze({
  reset: { sameMs: 5 * 60 * 1000, perHour: 5 },
  verify: { sameMs: 2 * 60 * 1000, perHour: 6 },
  emailchange: { sameMs: 2 * 60 * 1000, perHour: 4 }   // v2.2.2: the link that confirms a new account email
});
const HOUR = 3600 * 1000;
/** v2.6.8 (owner): the e-mail of Forgot password waits LONGER after every send: 5 min, 15 min, 1 h, 6 h, 1 day, then 3 days at most. A quiet time of twice the last wait
 *  (at least 3 days) starts the steps again. One streak per kind and address (short hash); only time stamps and a count are kept. */
export const GROW_STEPS = Object.freeze([5 * 60e3, 15 * 60e3, HOUR, 6 * HOUR, 24 * HOUR, 72 * HOUR]);
const stepWait = (n) => GROW_STEPS[Math.min(Math.max(n, 1), GROW_STEPS.length) - 1];
export function evaluateGrowing(streak, key, now) {
  if (!streak || streak.k !== key || !(streak.n > 0)) return { ok: true };
  const left = streak.t + stepWait(streak.n) - now;
  return left > 0 ? { ok: false, waitMs: left, reason: 'growing' } : { ok: true };
}
export function nextStreak(streak, key, now) {
  if (streak && streak.k === key && streak.n > 0) {
    if (now - streak.t > Math.max(stepWait(streak.n) * 2, 72 * HOUR)) return { k: key, n: 1, t: now };
    return { k: key, n: streak.n + 1, t: now };
  }
  return { k: key, n: 1, t: now };
}
const GROWS = new Set(['reset']);
const readStreak = (kind) => { const v = prefs.get('auth.streak.' + kind, null); return v && typeof v === 'object' ? v : null; };

/** Short non-reversible tag for an address (FNV-1a, 32 bit): enough to tell addresses apart, not to read them back. */
export function hashKey(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text).trim().toLowerCase()) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** Pure: may another email go out? `history` = [{ k, t }] of earlier sends. */
export function evaluate(history, key, now, rule) {
  const recent = (history || []).filter((e) => e && now - e.t < HOUR);
  const same = recent.filter((e) => e.k === key).map((e) => e.t);
  if (same.length) { const left = Math.max(...same) + rule.sameMs - now; if (left > 0) return { ok: false, waitMs: left, reason: 'same' }; }
  if (recent.length >= rule.perHour) { const left = Math.min(...recent.map((e) => e.t)) + HOUR - now; return { ok: false, waitMs: Math.max(left, 1000), reason: 'hour' }; }
  return { ok: true };
}

const read = (kind) => { const v = prefs.get('auth.sends.' + kind, []); return Array.isArray(v) ? v : []; };
export const sendAllowed = (kind, key) => {
  const now = Date.now(), k = hashKey(key), base = evaluate(read(kind), k, now, RULES[kind]);
  if (!GROWS.has(kind)) return base;
  const grow = evaluateGrowing(readStreak(kind), k, now);
  return !grow.ok && (base.ok || grow.waitMs > base.waitMs) ? grow : base;
};
export function recordSend(kind, key) {
  const now = Date.now();
  prefs.set('auth.sends.' + kind, [...read(kind).filter((e) => e && now - e.t < HOUR), { k: hashKey(key), t: now }]);
  if (GROWS.has(kind)) prefs.set('auth.streak.' + kind, nextStreak(readStreak(kind), hashKey(key), now));
}

export function friendlyWait(ms) {
  const m = Math.ceil(ms / 60000);
  if (m <= 1) return 'a minute';
  if (m < 60) return `${m} minutes`;
  const hr = Math.ceil(m / 60);
  if (hr < 48) return hr === 1 ? 'an hour' : `${hr} hours`;
  return `${Math.ceil(hr / 24)} days`;   // v2.6.8: waits can now be hours or days
}
