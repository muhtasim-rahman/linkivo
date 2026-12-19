/**
 * Linkivo — js/core/notice.js  (v2.7.2)
 * Purpose: what an admin set in Notices: an announcement bar people can dismiss, and maintenance mode, which stops the app for everyone except admins. Read from the public
 *          app_config row `notice` (guests too), at start and every 5 minutes while the app is open; any trouble means "no notice" (never a blocked app by mistake).
 * API: cleanNotice(raw) -> { announce:{on,text,tone,id}, maintenance:{on,text} }   (pure, tested)      startNotices({ fetchFn }) -> stop()
 */
import { h } from './dom.js';
import { prefs } from './local-prefs.js';
import { log } from './logger.js';
import { publicGet } from '../engine/supabase-adapter.js';
import { isAdminAccount, subscribeAdmin } from './admin.js';

const EVERY_MS = 300000, SEEN = 'notice.seen';
const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
export function cleanNotice(raw) {
  const a = raw && typeof raw === 'object' ? raw.announce || {} : {}, m = raw && typeof raw === 'object' ? raw.maintenance || {} : {};
  return { announce: { on: a.on === true && !!text(a.text, 280), text: text(a.text, 280), tone: a.tone === 'warn' ? 'warn' : 'info', id: text(a.id, 24) || 'a' }, maintenance: { on: m.on === true, text: text(m.text, 280) } };
}

export function startNotices({ fetchFn = typeof fetch === 'function' ? fetch : null } = {}) {
  let notice = cleanNotice(null), bar = null, wall = null, timer = 0, stopped = false;
  const paint = () => {
    bar?.remove(); wall?.remove(); bar = wall = null;
    const a = notice.announce, m = notice.maintenance, admin = isAdminAccount();
    if (m.on && !admin) {
      wall = h('div', { class: 'lk-maint', role: 'alert' }, h('div', { class: 'lk-maint-in' }, h('h1', { text: 'Linkivo is being looked after' }), h('p', { text: m.text || 'We will be back soon.' }), h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => refresh() } }, 'Try again')));
      document.body.appendChild(wall); return;
    }
    const lines = []; if (m.on && admin) lines.push(['warn', 'Maintenance mode is on. Only admins can use the app.', 'maint']);
    if (a.on && prefs.get(SEEN, '') !== a.id) lines.push([a.tone, a.text, a.id]);
    if (!lines.length) return;
    const [tone, msg, id] = lines[0];
    bar = h('div', { class: ['lk-notice', `is-${tone}`], role: 'status' }, h('span', { class: 'lk-notice-t', text: msg }), id === 'maint' ? null : h('button', { type: 'button', class: 'lk-notice-x', 'aria-label': 'Dismiss this message', on: { click: () => { prefs.set(SEEN, id); paint(); } } }, '\u00d7'));
    document.body.appendChild(bar);
  };
  async function refresh() {
    if (stopped || !fetchFn || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    try { notice = cleanNotice(await publicGet('notice', fetchFn)); } catch (e) { log.debug?.('notice', 'not refreshed', { message: e && e.message }); return; }
    paint();
  }
  const offAdmin = subscribeAdmin(() => paint());
  refresh(); timer = setInterval(refresh, EVERY_MS); if (timer && typeof timer.unref === 'function') timer.unref();   // (Node tests: never keeps the process alive)
  const onVis = () => { if (!document.hidden) refresh(); }; document.addEventListener('visibilitychange', onVis);
  return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVis); try { offAdmin && offAdmin(); } catch { /* ignore */ } bar?.remove(); wall?.remove(); };
}
