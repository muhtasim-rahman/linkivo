/**
 * Linkivo — js/admin/pin-tools.js  (v2.7.3)
 * Purpose: change or reset the ADMIN PIN from inside the panel (owner: "a way to reset or change the admin PIN").
 *          Change = the current PIN and a new one (the Worker checks the current one). Reset = "I forgot it": sign in again (Google popup, or the account password), then choose a new PIN; the Worker
 *          accepts that only for a sign-in made in the last 5 minutes and only for someone who is already an admin. The PIN never leaves the form except to the Worker.
 * API: changeAdminPin() -> true | false      resetAdminPin(fb) -> true | false
 */
import { call, say } from './api.js';
import { askFields, flash } from './kit.js';

/** Asks for a new PIN twice. Resolves the PIN, or null when the person closed the dialog. */
async function askNewPin(title, text, extraFields = []) {
  for (;;) {
    const v = await askFields({ title, text, fields: [...extraFields, { name: 'next', label: 'New PIN', pin: true }, { name: 'again', label: 'New PIN again', pin: true }], action: 'Save' });
    if (!v) return null;
    if (!/^\d{4,8}$/.test(v.next)) { flash('The PIN is four to eight digits.', true); continue; }
    if (v.next !== v.again) { flash('The two new PINs are not the same.', true); continue; }
    return v;
  }
}

export async function changeAdminPin() {
  const v = await askNewPin('Change the admin PIN', 'The current PIN, then the new one.', [{ name: 'current', label: 'Current PIN', pin: true }]); if (!v) return false;
  try { await call('/admin/pin', { pin: v.current, newPin: v.next }); flash('Admin PIN changed'); return true; } catch (e) { flash(say(e.code), true); return false; }
}

/** Forgot the PIN: prove it is you again, then set a new one. `fb` is the loaded Firebase ({ auth, mods }). */
export async function resetAdminPin(fb) {
  const u = fb.auth.currentUser; if (!u) { flash('Sign in again first.', true); return false; }
  const usesPassword = u.providerData.some((p) => p.providerId === 'password');
  const proof = await askFields({ title: 'Forgot the admin PIN?', text: usesPassword ? 'Type your account password to prove it is you, then choose a new PIN.' : 'A Google window opens to prove it is you, then you choose a new PIN.', fields: usesPassword ? [{ name: 'password', label: 'Account password', type: 'password' }] : [], action: 'Sign in again' });
  if (!proof) return false;
  try {
    if (usesPassword) await fb.mods.auth.reauthenticateWithCredential(u, fb.mods.auth.EmailAuthProvider.credential(u.email, proof.password));
    else await fb.mods.auth.reauthenticateWithPopup(u, new fb.mods.auth.GoogleAuthProvider());
    await u.getIdToken(true);   // the new token carries the fresh sign-in time the Worker looks at
  } catch { flash('That did not work. Try again.', true); return false; }
  const v = await askNewPin('Choose a new admin PIN', 'Four to eight digits.'); if (!v) return false;
  try { await call('/admin/pin', { reset: true, newPin: v.next }); flash('Admin PIN reset'); return true; } catch (e) { flash(say(e.code), true); return false; }
}
