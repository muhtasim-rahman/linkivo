/**
 * Linkivo — js/admin/api.js  (v2.7.2)
 * Purpose: the admin panel's one way to talk to the Worker (the admin's own sign-in token on every call) and the words for its errors.
 * API: setAuth(fb) -> void   call(path, body) -> Promise<data>   say(code) -> string   downloadJson(name, data)
 */
import { WORKER_URL } from '../core/config.js';

let fb = null;
export const setAuth = (f) => { fb = f; };
const ERR = {
  wrong_pin: 'Wrong PIN.', locked_out: 'Too many tries. Wait a moment.', bad_pin: 'Use 4 to 8 digits.', no_pin: 'There is no PIN yet.',
  stale_login: 'Sign out and sign in again in the app, then come back: a fresh sign-in is needed to create a PIN.',
  forbidden: 'Your level cannot do this.', locked: 'The panel is locked. Enter your PIN.', bad_request: 'That was not accepted. Check the values.', bad_value: 'That value is not allowed.',
  no_such_account: 'No account with that e-mail. They must have signed in to Linkivo once.', rate_limited: 'Slow down for a moment.', firebase_db_failed: 'The Firebase list could not be changed. Try again.'
};
export const say = (code) => ERR[code] || `Something went wrong (${code || 'offline'}).`;

export async function call(path, body = {}) {
  const user = fb && fb.auth.currentUser;
  if (!user) { const e = new Error('unauthorized'); e.code = 'unauthorized'; e.status = 401; throw e; }
  let res;
  try { res = await fetch(`${WORKER_URL}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { const e = new Error('offline'); e.code = 'offline'; throw e; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) { const e = new Error(data.error || `http_${res.status}`); e.code = data.error; e.status = res.status; throw e; }
  return data;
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
