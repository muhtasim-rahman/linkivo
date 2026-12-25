/**
 * Linkivo — js/core/notice.js  (v2.7.2)
 * Purpose: what an admin set in Notices: an announcement bar people can dismiss, and maintenance mode, which stops the app for everyone except admins. Read from the public
 *          app_config row `notice` (guests too), at start and (v2.7.5) every 20 seconds while the app is on screen; any trouble means "no notice" (never a blocked app by mistake).
 * API: cleanNotice(raw) -> { announce:{on,text,tone,id}, maintenance:{on,text} }   (pure, tested)      startNotices({ fetchFn, close, reopen }) -> stop()
 */
import { h } from './dom.js';
import { prefs } from './local-prefs.js';
import { log } from './logger.js';
import { publicGet } from '../engine/supabase-adapter.js';
import { isAdminAccount, isAdminKnown, subscribeAdmin } from './admin.js';
import { getSession, subscribeSession } from './session.js';

const EVERY_MS = 20000, SEEN = 'notice.seen';
const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
export function cleanNotice(raw) {
  const a = raw && typeof raw === 'object' ? raw.announce || {} : {}, m = raw && typeof raw === 'object' ? raw.maintenance || {} : {};
  return { announce: { on: a.on === true && !!text(a.text, 280), text: text(a.text, 280), tone: a.tone === 'warn' ? 'warn' : 'info', id: text(a.id, 24) || 'a' }, maintenance: { on: m.on === true, text: text(m.text, 280) } };
}

/** v2.7.5 (owner: "maintenance on does not lock open apps at once"): checked every 20 seconds while the app is on screen, when it comes back to the front, and at once
 *  when the database refuses a write ('lk:closed'). When it closes, `close()` shuts the app's data and locks it; when it opens again `reopen()` starts it afresh. */
export function startNotices({ fetchFn = typeof fetch === 'function' ? fetch : null, close = null, reopen = () => location.reload() } = {}) {
  let notice = cleanNotice(null), bar = null, wall = null, wallText = null, timer = 0, stopped = false, closed = false;
  const tryAgain = async (b) => {
    b.disabled = true; b.classList.add('is-loading'); b.setAttribute('aria-busy', 'true');
    const wait = new Promise((r) => setTimeout(r, 1400));   // long enough to be seen: the answer itself is often instant
    await Promise.all([refresh(), wait]);
    if (b.isConnected) { b.disabled = false; b.classList.remove('is-loading'); b.removeAttribute('aria-busy'); wallText.textContent = `${notice.maintenance.text || 'We will be back soon.'} Still closed, checked just now.`; }
  };
  const showWall = () => {
    wallText = h('p', { 'aria-live': 'polite', text: notice.maintenance.text || 'We will be back soon.' });
    const again = h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => tryAgain(again) } }, 'Try again');
    wall = h('div', { class: 'lk-maint', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': 'Maintenance' }, h('div', { class: 'lk-maint-in' }, h('h1', { text: 'Linkivo is being looked after' }), wallText, again));
    for (const el of document.body.children) el.inert = true;
    document.body.appendChild(wall); again.focus();
  };
  const paint = () => {
    const a = notice.announce, m = notice.maintenance, admin = isAdminAccount();
    if (closed) { if (!m.on) { closed = false; reopen(); } return; }
    bar?.remove(); bar = null;
    if (m.on && !admin && needsLock()) { closed = true; showWall(); Promise.resolve().then(() => close && close()).catch((e) => log.warn('notice', 'the app did not close cleanly', { message: e && e.message })); return; }
    const lines = []; if (m.on && admin) lines.push(['warn', 'Maintenance mode is on. Only admins can use the app.', 'maint']);
    if (a.on && prefs.get(SEEN, '') !== a.id) lines.push([a.tone, a.text, a.id]);
    if (!lines.length) return;
    const [tone, msg, id] = lines[0];
    bar = h('div', { class: ['lk-notice', `is-${tone}`], role: 'status' }, h('span', { class: 'lk-notice-t', text: msg }), id === 'maint' ? null : h('button', { type: 'button', class: 'lk-notice-x', 'aria-label': 'Dismiss this message', on: { click: () => { prefs.set(SEEN, id); paint(); } } }, '\u00d7'));
    document.body.appendChild(bar);
  };
  /* An account is closed only once it is known whether it is an admin's; a guest at once; the login page stays usable (an admin must be able to sign in). */
  const needsLock = () => { const s = getSession(); return s.mode === 'guest' || (s.mode === 'account' && isAdminKnown()); };
  async function refresh() {
    if (stopped || !fetchFn || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    try { notice = cleanNotice(await publicGet('notice', fetchFn)); } catch (e) { log.debug?.('notice', 'not refreshed', { message: e && e.message }); return; }
    paint();
  }
  const offAdmin = subscribeAdmin(() => paint()), offSession = subscribeSession(() => paint());
  const tick = () => { if (!document.hidden) refresh(); };
  refresh(); timer = setInterval(tick, EVERY_MS); if (timer && typeof timer.unref === 'function') timer.unref();   // (Node tests: never keeps the process alive)
  document.addEventListener('visibilitychange', tick); window.addEventListener('lk:closed', refresh); window.addEventListener('online', tick);
  return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', tick); window.removeEventListener('lk:closed', refresh); window.removeEventListener('online', tick); try { offAdmin && offAdmin(); offSession && offSession(); } catch { /* ignore */ } bar?.remove(); wall?.remove(); };
}
