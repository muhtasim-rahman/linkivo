/**
 * Linkivo — js/admin/admin.js  (v2.7.0, v2.7.1)
 * Purpose: the admin panel (admin.html). Who may enter = in Firebase admins/<uid> AND in the Supabase admins table; the Worker checks it on every call. v2.7.1: anyone else only sees "Page not found". After that the admin's own PIN opens a 30 minute session.
 *          The panel only shows COUNTS and the user list (email, dates, status): it never reads anyone's folders, links or locked data (row level security gives admins no access to them).
 * Steps: sign-in (shared with the app) -> /admin/me -> PIN (set or enter) -> numbers + users.
 */
import { loadFirebase } from '../core/firebase-loader.js';
import { WORKER_URL } from '../core/config.js';
import { h } from '../core/dom.js';

const root = document.getElementById('adm-root');
const ERR = { wrong_pin: 'Wrong PIN.', locked_out: 'Too many tries. Wait a moment.', bad_pin: 'Use 4 to 8 digits.', stale_login: 'Sign out and sign in again in the app, then come back: a fresh sign-in is needed to create the PIN.', locked: 'The admin session ended. Enter the PIN again.' };
const say = (code) => ERR[code] || `Something went wrong (${code || 'offline'}).`;
let fb = null;

async function call(path, body = {}) {
  const user = fb.auth.currentUser;
  const res = await fetch(`${WORKER_URL}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) { const e = new Error(data.error || `http_${res.status}`); e.code = data.error; throw e; }
  return data;
}
const top = (user, level) => h('header', { class: 'adm-top' }, h('div', { class: 'adm-brand' }, h('b', { text: 'Linkivo' }), ' / admin'),
  h('div', { class: 'adm-who' }, user ? h('span', { text: `${user.email || user.uid} · ${level || ''}` }) : null, level ? h('button', { class: 'adm-btn is-quiet', type: 'button', on: { click: async () => { await call('/admin/lock').catch(() => {}); start(); } } }, 'Lock') : null));
const screen = (...kids) => root.replaceChildren(...kids);
/** The same answer for a visitor, a normal account and a broken server: nothing says there is a panel here. `ref` helps the owner find a server problem. */
const notFound = (ref) => { document.title = 'Page not found'; screen(h('h1', { class: 'adm-h', text: 'Page not found' }), h('p', { class: 'adm-sub', text: 'There is nothing at this address.' }),
  h('p', {}, h('a', { class: 'adm-home', href: '/', text: 'Open Linkivo' })), ref ? h('p', { class: 'adm-ref', text: `ref: ${ref}` }) : null); };

function pinScreen(user, me) {
  const first = !me.pinSet, pin = h('input', { class: 'adm-in', type: 'password', inputmode: 'numeric', autocomplete: first ? 'new-password' : 'current-password', maxlength: '8', 'aria-label': first ? 'New admin PIN' : 'Admin PIN' });
  const err = h('p', { class: 'adm-err', role: 'alert' }), go = h('button', { class: 'adm-btn is-main', type: 'button' }, first ? 'Create PIN' : 'Open');
  const submit = async () => {
    go.disabled = true; err.textContent = '';
    try { await call(first ? '/admin/pin' : '/admin/open', first ? { newPin: pin.value } : { pin: pin.value }); start(); }
    catch (e) { err.textContent = say(e.code); go.disabled = false; pin.value = ''; pin.focus(); }
  };
  go.addEventListener('click', submit); pin.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  screen(top(user, me.level), h('h1', { class: 'adm-h', text: first ? 'Make your admin PIN' : 'Enter your admin PIN' }),
    h('p', { class: 'adm-sub', text: first ? 'A separate PIN, only for this panel. It is checked on the server; four to eight digits.' : 'The panel stays open for 30 minutes on this sign-in.' }),
    h('div', { class: 'adm-pin' }, pin, go, err));
  pin.focus();
}

const fmt = (n) => Number(n || 0).toLocaleString('en');
const when = (iso) => { if (!iso) return ''; const d = (Date.now() - new Date(iso).getTime()) / 86400000; return d < 1 ? 'today' : d < 2 ? 'yesterday' : `${Math.floor(d)} d ago`; };
const FREE_DB = 500 * 1024 * 1024;

async function dashboard(user, me) {
  const { stats: s } = await call('/admin/stats');
  const num = (label, v, bar) => h('div', { class: 'adm-num' }, h('b', { text: v }), h('span', { text: label }), bar != null ? h('div', { class: 'adm-bar' }, h('i', { style: `width:${Math.min(100, bar)}%` })) : null);
  const body = h('tbody'), more = h('button', { class: 'adm-btn is-quiet', type: 'button', hidden: true }, 'More'), find = h('input', { class: 'adm-in adm-find', type: 'search', placeholder: 'Search by email', 'aria-label': 'Search users by email' });
  let page = 0, query = '';
  const load = async (reset) => {
    if (reset) { page = 0; body.replaceChildren(); }
    const r = await call('/admin/users', { page, q: query });
    for (const u of r.users) body.append(h('tr', {}, h('td', { text: u.email || u.uid }), h('td', { class: 'm', text: when(u.seen) }), h('td', { class: 'm', text: when(u.created) }),
      h('td', {}, u.disabled ? h('span', { class: 'adm-tag bad', text: 'disabled' }) : u.deleteAt ? h('span', { class: 'adm-tag warn', text: 'deleting' }) : h('span', { class: 'm', text: 'active' }))));
    more.hidden = !r.more; page += 1;
  };
  more.addEventListener('click', () => load(false).catch(() => {}));
  let t = 0; find.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { query = find.value.trim(); load(true).catch(() => {}); }, 300); });
  screen(top(user, me.level), h('h1', { class: 'adm-h', text: 'The numbers today' }), h('p', { class: 'adm-sub', text: 'Counts only. Nobody’s links or folders are shown here, by design.' }),
    h('div', { class: 'adm-nums' }, num('Accounts', fmt(s.users)), num('Active, 7 days', fmt(s.active7d)), num('Links', fmt(s.links)), num('Folders', fmt(s.folders)),
      num('Database', `${(s.dbBytes / 1048576).toFixed(1)} MB`, (s.dbBytes / FREE_DB) * 100), num('Deleting / disabled', `${fmt(s.deleting)} / ${fmt(s.disabled)}`)),
    h('div', { class: 'adm-sec' }, h('h2', { text: 'Accounts' }), find),
    h('div', { class: 'adm-scroll' }, h('table', { class: 'adm-tbl' }, h('thead', {}, h('tr', {}, ...['Email', 'Last seen', 'Joined', 'Status'].map((x) => h('th', { text: x })))), body)), h('p', {}, more));
  await load(true);
}

async function start() {
  try {
    fb = fb || await loadFirebase();
    const user = await new Promise((res) => { const off = fb.mods.auth.onAuthStateChanged(fb.auth, (u) => { off(); res(u); }); });
    if (!user) return notFound();
    const me = await call('/admin/me');
    document.title = 'Linkivo admin';
    if (!me.open) return pinScreen(user, me);
    await dashboard(user, me);
  } catch (e) {
    notFound(['not_admin', 'unauthorized'].includes(e.code) ? '' : e.code || 'offline');
  }
}
start();
