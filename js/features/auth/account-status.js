/**
 * Linkivo — js/features/auth/account-status.js  (v2.1.0)
 * Purpose: the "account status hook". After sign-in it reads users/<uid>/profile: a deleted account (status written only by the
 *          Worker, v2.5.0) is routed to /reactivate; a brand-new account gets its profile record.
 * API: loadAccountStatus(firebase, user) -> Promise<'active'|'deleted'>
 */
import { createSupabaseAdapter } from '../../engine/supabase-adapter.js';
import { log } from '../../core/logger.js';
import { withTimeout } from '../../core/utils.js';

/**
 * v2.4.2 (owner: an installed app opened offline stayed on the splash). Cause: this check is awaited by the boot sequence, and a Firebase read or update
 * made while offline never settles. Now: offline -> 'active' at once (the data rules still protect the data); online -> the read has a 4 s limit and the
 * lastLogin write is sent without waiting for it.
 */
/** v2.5.4: accounts whose profile record was created during THIS start, i.e. a brand-new sign-up. The welcome flow (profile, then the intro video) reads and clears it. */
const fresh = new Set();
export const isNewAccount = (uid) => fresh.has(uid);
export const clearNewAccount = (uid) => { fresh.delete(uid); };

export async function loadAccountStatus(fb, user) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'active';
  const db = createSupabaseAdapter({ firebase: fb });
  const base = `users/${user.uid}/profile`;
  try {
    const profile = await withTimeout(db.get(base), 6000, 'account status');
    if (profile && profile.status === 'deleted') return 'deleted';
    const now = Date.now();
    const updates = { [`${base}/lastLogin`]: now };
    if (!profile || !profile.createdAt) { fresh.add(user.uid); updates[`${base}/createdAt`] = now; updates[`${base}/name`] = String(user.name || 'Account').slice(0, 60); }
    db.update(updates).catch((e) => log.warn('account', 'profile write failed', { code: e && e.code }));   // not awaited: it settles only when the server answers
    return 'active';
  } catch (e) {
    // Offline or slow: do not lock the user out; the database protects the data by itself.
    log.warn('account', 'profile check failed', { code: e && e.code, message: e && e.message });
    return 'active';
  }
}
