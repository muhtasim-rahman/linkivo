/**
 * Linkivo — js/admin/api.js  (v2.7.2)
 * Purpose: the admin panel's one way to talk to the Worker (the admin's own sign-in token on every call) and the words for its errors.
 * v2.7.3: an answer "not_found" from a /admin/ route means the Cloudflare Worker is older than this panel (routes missing): it becomes the code `worker_old`, so every view can say "Update the Worker"
 *          instead of a generic error. workerInfo() reads /health (public) and compares the version with the one this build expects.
 * API: setAuth(fb) -> void   call(path, body) -> Promise<data>   say(code) -> string   downloadJson(name, data)   workerInfo() -> { ok, version, old, expected }
 */
import { WORKER_URL } from '../core/config.js';
import { EXPECTED_WORKER, isWorkerOutdated } from '../core/worker-client.js';

let fb = null;
export const setAuth = (f) => { fb = f; };
const ERR = {
  wrong_pin: 'Wrong PIN.', locked_out: 'Too many tries. Wait a moment.', bad_pin: 'Use 4 to 8 digits.', no_pin: 'There is no PIN yet.',
  stale_login: 'Sign out and sign in again in the app, then come back: a fresh sign-in is needed to create a PIN.',
  forbidden: 'Your level cannot do this.', need_admin: 'Only an admin or the owner can do this.', need_owner: 'Only the owner can do this.', already_admin: 'This account is already on the team.', locked: 'The panel is locked. Enter your PIN.', bad_request: 'That was not accepted. Check the values.', bad_value: 'That value is not allowed.',
  pin_needed: 'Enter the admin PIN again.', not_yourself: 'You cannot do this to your own account.', not_ready: 'Run the newest SQL files in @ Creator/sql/v2.7 first.', mail_failed: 'Google did not send the e-mail. Check the service account of the Worker, or try again later.', auth_failed: 'Firebase did not accept that. Try again.', token_failed: 'The Worker could not sign in to Firebase: check the FIREBASE_SERVICE_ACCOUNT secret in Cloudflare.', db_failed: 'The database (Supabase) did not answer.', not_found: 'That is gone already.',
  worker_old: 'Update the Worker.', not_configured: 'The Worker is missing a setting (secret).', no_such_account: 'No account with that e-mail. They must have signed in to Linkivo once.', rate_limited: 'Slow down for a moment.',
};
export const say = (code) => ERR[code] || (code ? `Something went wrong (${code}).` : 'Something went wrong. Refresh and try again.');   // v2.7.7: a fault without a code was reported as "offline"

export async function call(path, body = {}) {
  const user = fb && fb.auth.currentUser;
  if (!user) { const e = new Error('unauthorized'); e.code = 'unauthorized'; e.status = 401; throw e; }
  let res;
  try { res = await fetch(`${WORKER_URL}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { const e = new Error('offline'); e.code = 'offline'; throw e; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const e = new Error(data.error || `http_${res.status}`); e.code = data.error === 'forbidden' && data.need ? `need_${data.need}` : data.error; e.status = res.status; e.detail = data.detail || '';   // v2.7.9: say which level is needed
    if (e.code === 'not_found' && /^\/admin\//.test(path)) { e.code = 'worker_old'; e.message = 'worker_old'; }   // v2.7.3: that route does not exist on this Worker: it is older than the panel
    throw e;
  }
  return data;
}

/** v2.7.5: the signed-in admin's id, and the reset e-mail Firebase sends to a person who signs in with a password. */
export const myUid = () => (fb && fb.auth.currentUser ? fb.auth.currentUser.uid : '');
export const sendReset = (email) => fb.mods.auth.sendPasswordResetEmail(fb.auth, email);

/** v2.7.5: "Fetch again": a fresh read of one page (the Worker also updates the shared record). */
export async function metaFetch(url) {
  const user = fb && fb.auth.currentUser;
  if (!user) { const e = new Error('unauthorized'); e.code = 'unauthorized'; throw e; }
  const res = await fetch(`${WORKER_URL}/meta`, { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ urls: [url], refresh: true }) });
  const data = await res.json().catch(() => ({})); if (!res.ok) { const e = new Error(data.error || `http_${res.status}`); e.code = data.error; throw e; }
  return data;
}

/** v2.7.3: which Worker answers, and is it the one this panel was built for? Never throws. */
export async function workerInfo() {
  try {
    const r = await fetch(`${WORKER_URL}/health`, { cache: 'no-store' }), d = await r.json().catch(() => ({}));
    const version = d.version || d.v || '';
    return { ok: r.ok, version, old: !version || isWorkerOutdated(version), expected: EXPECTED_WORKER };
  } catch { return { ok: false, version: '', old: false, expected: EXPECTED_WORKER, offline: true }; }
}

/** Hands a JSON file to the browser (a link the page clicks itself). */
export function downloadJson(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** A GET with the admin's token (the Worker's /health?check=1). */
export async function getJson(path) {
  const user = fb && fb.auth.currentUser;
  if (!user) { const e = new Error('unauthorized'); e.code = 'unauthorized'; throw e; }
  const res = await fetch(`${WORKER_URL}${path}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
  const data = await res.json().catch(() => ({})); if (!res.ok) { const e = new Error(data.error || `http_${res.status}`); e.code = data.error; throw e; }
  return data;
}
/** A /meta call for the tester: the admin's token unlocks body.test (which engines run, no cache). */
export async function metaTest(url, test) {
  const user = fb.auth.currentUser;
  const res = await fetch(`${WORKER_URL}/meta`, { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ urls: [url], test }) });
  const data = await res.json().catch(() => ({})); if (!res.ok) { const e = new Error(data.error || `http_${res.status}`); e.code = data.error; throw e; }
  return data;
}
