/**
 * Linkivo — js/admin/admin.js  (v2.7.0, v2.7.1, rebuilt in v2.7.2)
 * Purpose: the admin panel (admin.html). Who may enter = in Firebase admins/<uid> AND in the Supabase admins table (the Worker checks both on every call), then the admin's own PIN (30 minutes per sign-in).
 *          v2.7.2: anyone else is sent to the site's own "Page not found" page (/404), the panel scrolls, the PIN is not offered to password managers, and there is a way back to the app.
 * Steps: sign-in (shared with the app) -> /admin/me -> PIN (set or enter) -> the shell: a rail of sections, each drawn by sections-a/b/c.js.
 * Never shown here: anyone's links, folders or locked data.
 */
import { loadFirebase } from '../core/firebase-loader.js';
import { sessionPrefs } from '../core/local-prefs.js';
import { h } from '../core/dom.js';
import { setAuth, call, say } from './api.js';
import { btn, pinInput, run } from './kit.js';
import * as A from './sections-a.js';
import * as B from './sections-b.js';
import * as C from './sections-c.js';

const root = document.getElementById('adm-root');
document.documentElement.classList.add('adm-doc');
let fb = null, me = null, user = null, reportCount = 0, navCount = null;

/** [id, label, lowest level, draw function]. Levels: moderator < admin < owner. */
const SECTIONS = [['home', 'Overview', 'moderator', A.home], ['reports', 'Reports', 'moderator', A.reports], ['lists', 'Sensitive lists', 'moderator', A.lists], ['metadata', 'Shared metadata', 'moderator', B.metadata],
  ['accounts', 'Accounts', 'admin', A.accounts], ['defaults', 'Defaults and limits', 'admin', B.defaults], ['notices', 'Notices', 'admin', B.notices], ['team', 'Team', 'admin', C.team], ['audit', 'Audit log', 'admin', C.audit], ['backup', 'Backup', 'admin', C.backup], ['testing', 'Testing', 'admin', C.testing]];
const RANK = { moderator: 1, admin: 2, owner: 3 };
const allowed = () => SECTIONS.filter((s) => RANK[me.level] >= RANK[s[2]]);
const backTarget = () => { const t = sessionPrefs.get('admin.from', '/'); return typeof t === 'string' && t.startsWith('/') && !t.startsWith('//') && !t.startsWith('/admin') ? t : '/'; };

/** The same page the site shows for any address that does not exist. */
const notFound = () => { location.replace('/404'); };
const gateScreen = (...kids) => root.replaceChildren(h('main', { class: 'adm-gate' }, ...kids));
const retryScreen = (code) => gateScreen(h('h1', { class: 'adm-title', text: 'Could not load' }), h('p', { class: 'adm-lede', text: code === 'offline' ? 'You seem to be offline.' : 'The server did not answer. Try again in a moment.' }), btn('Try again', { kind: 'main', onClick: () => start() }));

function pinGate() {
  const first = !me.pinSet, pin = pinInput(first ? 'New admin PIN' : 'Admin PIN'), err = h('p', { class: 'adm-err', role: 'alert' });
  const go = btn(first ? 'Create PIN' : 'Open', { kind: 'main', type: 'submit' });
  const form = h('form', { class: 'adm-gate', style: 'margin:0;padding:0', on: { submit: async (e) => {
    e.preventDefault(); go.disabled = true; err.textContent = '';
    try { await call(first ? '/admin/pin' : '/admin/open', first ? { newPin: pin.value } : { pin: pin.value }); me.open = true; await shell(); }
    catch (x) { err.textContent = say(x.code); go.disabled = false; pin.value = ''; pin.focus(); }
  } } }, pin, go, err);
  gateScreen(h('p', { class: 'adm-eyebrow', text: 'Linkivo admin' }), h('h1', { class: 'adm-title', text: first ? 'Make your admin PIN' : 'Enter your admin PIN' }),
    h('p', { class: 'adm-lede', text: first ? 'A separate PIN, only for this panel. It is checked on the server; four to eight digits.' : 'The panel stays open for 30 minutes on this sign-in.' }), form,
    h('a', { href: backTarget(), class: 'adm-btn is-quiet', style: 'display:inline-grid;place-items:center;text-decoration:none', text: 'Back to Linkivo' }));
  pin.focus();
}

async function shell() {
  document.title = 'Linkivo admin';
  try { reportCount = (await call('/admin/overview')).reports || 0; } catch (e) { if (e.code === 'locked') { me.open = false; return pinGate(); } }
  const nav = h('nav', { class: 'adm-nav', 'aria-label': 'Admin sections' }), main = h('main', { class: 'adm-main', id: 'adm-main', tabindex: '-1' });
  const draw = () => nav.replaceChildren(...allowed().map(([id, label]) => h('a', { href: `#/${id}`, 'aria-current': current() === id ? 'page' : null }, label, id === 'reports' && reportCount ? h('span', { class: 'adm-n', text: String(reportCount) }) : null)));
  const current = () => { const id = location.hash.replace(/^#\//, ''); return allowed().some((s) => s[0] === id) ? id : 'home'; };
  const lock = btn('Lock', { kind: 'quiet', onClick: async () => { await run(lock, () => call('/admin/lock')); me.open = false; pinGate(); } });
  root.replaceChildren(h('div', { class: 'adm-app' }, h('aside', { class: 'adm-rail' }, h('div', { class: 'adm-brand' }, h('small', { text: 'Admin' }), 'Linkivo'), nav,
    h('div', { class: 'adm-foot' }, h('b', { text: user.email || user.uid }), h('span', { text: me.level }), h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, h('a', { class: 'adm-btn', href: backTarget(), style: 'display:inline-grid;place-items:center;text-decoration:none', text: 'Back to Linkivo' }), lock))), main));
  let token = 0;
  const show = async () => {
    const mine = ++token, id = current(), sec = allowed().find((s) => s[0] === id); draw();
    main.replaceChildren(h('p', { class: 'adm-empty', text: 'Loading...' }));
    try {
      const nodes = await sec[3]({ me, user, onCount: (n) => { reportCount = n; draw(); } });
      if (mine !== token) return; main.replaceChildren(...nodes.filter(Boolean)); main.focus({ preventScroll: true }); window.scrollTo(0, 0);
    } catch (e) {
      if (mine !== token) return;
      if (e.code === 'locked') { me.open = false; return pinGate(); }
      if (e.status === 401 || e.status === 403) return notFound();
      main.replaceChildren(h('p', { class: 'adm-note', text: say(e.code) }), btn('Try again', { kind: 'main', onClick: show }));
    }
  };
  window.addEventListener('hashchange', show); await show();
}

async function start() {
  root.replaceChildren(h('p', { class: 'adm-empty', style: 'margin:20vh auto;text-align:center', text: 'Loading...' }));
  try {
    fb = fb || await loadFirebase(); setAuth(fb);
    user = await new Promise((res) => { const off = fb.mods.auth.onAuthStateChanged(fb.auth, (u) => { off(); res(u); }); });
    if (!user) return notFound();
    me = await call('/admin/me');
    if (!me.open) return pinGate();
    await shell();
  } catch (e) {
    if (e.status === 401 || e.status === 403 || e.code === 'not_admin' || e.code === 'unauthorized') return notFound();
    retryScreen(e.code);
  }
}
start();

