/**
 * Linkivo — js/admin/admin.js  (v2.7.0, v2.7.1, v2.7.2; rebuilt in v2.7.3 as "Layout A": slim icon rail + top bar + a detail panel on the right, bottom bar on a phone)
 * Purpose: the admin panel (admin.html). Who may enter = in Firebase admins/<uid> AND in the Supabase admins table (the Worker checks both on every call), then the admin's own PIN (30 minutes per sign-in).
 *          Anyone else is sent to the site's own "Page not found" page (/404).
 * Layout:  six GROUPS in the rail (Overview, Moderate, Data, People, Control, Testing), each with a few tabs. A list row opens in the right-hand panel (a bottom sheet on a phone). Ctrl K jumps anywhere.
 *          Icons carry the meaning, words are kept few (the name of every icon is its tooltip and accessible name). Views come from views.js and testing.js; the pieces they are built from are in kit.js.
 * Worker:  the panel needs the newest Cloudflare Worker (EXPECTED_WORKER). An older one is detected from /health and from a `not_found` answer of any /admin/ route and said once, with an icon: "Update the Worker".
 * Never shown here: anyone's links, folders or locked data.
 */
import { loadFirebase } from '../core/firebase-loader.js';
import { sessionPrefs, prefs } from '../core/local-prefs.js';
import { applyAppearance, resolvedTheme, KEYS } from '../core/appearance.js';
import { setTokenProvider } from '../core/worker-client.js';
import { h } from '../core/dom.js';
import { setAuth, call, say, workerInfo } from './api.js';
import { btn, pinInput, run, iconBtn, tabs, emptyState, statusLine } from './kit.js';
import { ic } from './icons.js';
import * as V from './views.js';
import * as T from './testing.js';
import { changeAdminPin, resetAdminPin } from './pin-tools.js';   // v2.7.3: change or reset the admin PIN

const root = document.getElementById('adm-root');
document.documentElement.classList.add('adm-doc');
let fb = null, me = null, user = null, worker = { ok: true, old: false, version: '', expected: '' };
const badges = { moderate: 0 };

/** [tab id, icon, label, draw function, lowest level]. Levels: moderator < admin < owner. */
const GROUPS = [
  { id: 'overview', icon: 'home', name: 'Overview', tabs: [['home', 'home', 'Overview', V.overview, 'moderator']] },
  { id: 'moderate', icon: 'flag', name: 'Moderate', tabs: [['reports', 'flag', 'Reports', V.reports, 'moderator'], ['lists', 'eyeoff', 'Sensitive lists', V.lists, 'moderator']] },
  { id: 'data', icon: 'db', name: 'Data', tabs: [['metadata', 'file', 'Shared pages', V.metadata, 'moderator'], ['audit', 'clock', 'Audit log', V.audit, 'admin'], ['backup', 'download', 'Backup', V.backup, 'admin']] },
  { id: 'people', icon: 'users', name: 'People', tabs: [['accounts', 'users', 'Accounts', V.accounts, 'admin'], ['team', 'key', 'Team', V.team, 'admin']] },
  { id: 'control', icon: 'sliders', name: 'Control', tabs: [['defaults', 'sliders', 'Defaults and limits', V.defaults, 'admin'], ['notices', 'mega', 'Notices', V.notices, 'admin']] },
  { id: 'testing', icon: 'flask', name: 'Testing', tabs: [['tester', 'flask', 'Metadata tester', T.tester, 'admin'], ['services', 'pulse', 'Services', T.services, 'admin'], ['log', 'bug', 'Debug log', T.log, 'admin'], ['points', 'gem', 'Points', T.points, 'admin']] }
];
const OLD_HASH = { home: ['overview', 'home'], reports: ['moderate', 'reports'], lists: ['moderate', 'lists'], metadata: ['data', 'metadata'], accounts: ['people', 'accounts'], defaults: ['control', 'defaults'], notices: ['control', 'notices'], team: ['people', 'team'], audit: ['data', 'audit'], backup: ['data', 'backup'], testing: ['testing', 'tester'] };
const RANK = { moderator: 1, admin: 2, owner: 3 };
const tabsOf = (g) => g.tabs.filter((t) => RANK[me.level] >= RANK[t[4]]);
const groups = () => GROUPS.filter((g) => tabsOf(g).length);
const backTarget = () => { const t = sessionPrefs.get('admin.from', '/'); return typeof t === 'string' && t.startsWith('/') && !t.startsWith('//') && !t.startsWith('/admin') ? t : '/'; };
const notFound = () => { location.replace('/404'); };
const gateScreen = (...kids) => root.replaceChildren(h('main', { class: 'adm-gate' }, ...kids));
const retryScreen = (code) => gateScreen(emptyState('cloud', code === 'offline' ? 'You seem to be offline.' : 'The server did not answer.', btn('Try again', { kind: 'main', onClick: () => start() })));
const link = (href, label, name) => h('a', { class: 'adm-ib', href, title: label, 'aria-label': label }, ic(name, 18));

/** The route is #/<group>/<tab>. Old links (#/reports) still work. */
function route() {
  const [a, b] = location.hash.replace(/^#\//, '').split('/'), all = groups();
  let g = all.find((x) => x.id === a), t = g && tabsOf(g).find((x) => x[0] === b);
  if (!g && OLD_HASH[a]) { g = all.find((x) => x.id === OLD_HASH[a][0]); t = g && tabsOf(g).find((x) => x[0] === OLD_HASH[a][1]); }
  g = g || all[0]; t = t || tabsOf(g)[0]; return [g, t];
}
const go = (g, t) => { const next = `#/${g}/${t || tabsOf(GROUPS.find((x) => x.id === g))[0][0]}`; if (location.hash === next) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = next; };

function pinGate() {
  const first = !me.pinSet, pin = pinInput(first ? 'New admin PIN' : 'Admin PIN'), err = h('p', { class: 'adm-err', role: 'alert' });
  const go2 = btn(first ? 'Create PIN' : 'Open', { kind: 'main', type: 'submit' });
  const form = h('form', { class: 'adm-gateform', on: { submit: async (e) => {
    e.preventDefault(); go2.disabled = true; err.textContent = '';
    try { await call(first ? '/admin/pin' : '/admin/open', first ? { newPin: pin.value } : { pin: pin.value }); me.open = true; await shell(); }
    catch (x) { err.textContent = say(x.code); go2.disabled = false; pin.value = ''; pin.focus(); }
  } } }, pin, go2, err);
  gateScreen(h('div', { class: 'adm-gate-ic' }, ic('lock', 28)), h('h1', { class: 'adm-title', text: first ? 'Make your admin PIN' : 'Admin PIN' }),
    h('p', { class: 'adm-lede', text: first ? 'A separate PIN, only for this panel. Four to eight digits, checked on the server.' : 'Open for 30 minutes on this sign-in.' }), form,
    first ? null : h('button', { type: 'button', class: 'adm-btn is-quiet', text: 'Forgot PIN?', on: { click: async () => { if (await resetAdminPin(fb)) { me.open = true; me.pinSet = true; await shell(); } } } }),
    h('a', { href: backTarget(), class: 'adm-ib adm-gate-back', title: 'Back to Linkivo', 'aria-label': 'Back to Linkivo' }, ic('back', 18)));
  pin.focus();
}

async function shell() {
  document.title = 'Linkivo admin'; applyAppearance();
  worker = await workerInfo();
  if (!worker.old) { try { badges.moderate = (await call('/admin/overview')).reports || 0; } catch (e) { if (e.code === 'locked') { me.open = false; return pinGate(); } if (e.code === 'worker_old') worker.old = true; } }
  let token = 0, detailOpen = false;
  const rail = h('nav', { class: 'adm-rail', 'aria-label': 'Admin sections' }), bar = h('nav', { class: 'adm-bar', 'aria-label': 'Admin sections' }), crumb = h('h1', { class: 'adm-crumb' });
  const main = h('main', { class: 'adm-main', id: 'adm-main', tabindex: '-1' }), detail = h('aside', { class: 'adm-detail', 'aria-label': 'Details' }), scrim = h('div', { class: 'adm-scrim' });
  const chip = h('span', { class: 'adm-chip-w' });
  const app = h('div', { class: 'adm-app' });
  const themeBtn = iconBtn(resolvedTheme() === 'dark' ? 'sun' : 'moon', 'Switch theme', () => { prefs.set(KEYS.theme, resolvedTheme() === 'dark' ? 'light' : 'dark'); applyAppearance(); themeBtn.replaceChildren(ic(resolvedTheme() === 'dark' ? 'sun' : 'moon', 18)); });
  const pinBtn = iconBtn('key', 'Admin PIN: change it, or reset it if you forgot', () => pinMenu());
  const lockBtn = iconBtn('lock', 'Lock the panel', async () => { await run(lockBtn, () => call('/admin/lock')); me.open = false; pinGate(); });

  const ctx = {
    me, worker, setBadge: (g, n) => { badges[g] = n; drawNav(); }, go,
    openDetail: (node) => { detail.replaceChildren(iconBtn('x', 'Close the details (Esc)', () => closeDetail(), { kind: 'close' }), node); app.classList.add('has-detail'); detailOpen = true; },
    closeDetail: () => { if (!detailOpen) return; detail.replaceChildren(); app.classList.remove('has-detail'); detailOpen = false; },
    fail: (e) => { if (e && e.code === 'locked') { me.open = false; pinGate(); } else if (e && e.code === 'worker_old') { worker.old = true; main.replaceChildren(outdated()); drawNav(); } }
  };
  const closeDetail = ctx.closeDetail;

  const outdated = () => emptyState('cloudup', 'Update the Worker', h('div', { class: 'adm-es-more' },
    h('p', { class: 'adm-fine', text: `This panel needs Worker ${worker.expected || ''}. Running: ${worker.version || 'unknown'}. Paste the new worker.js in Cloudflare and press Deploy.` }),
    btn('Check again', { kind: 'main', onClick: () => start() })));

  function drawNav() {
    const [g, t] = route(), all = groups();
    const item = (x, cls) => h('a', { class: cls, href: `#/${x.id}/${tabsOf(x)[0][0]}`, 'aria-current': g.id === x.id ? 'page' : null, title: x.name, 'aria-label': x.name, on: { click: (e) => { e.preventDefault(); go(x.id); } } }, ic(x.icon, cls === 'adm-bar-i' ? 22 : 20), cls === 'adm-bar-i' ? h('span', { text: x.name }) : null, badges[x.id] ? h('b', { class: 'adm-n', text: String(badges[x.id]) }) : null);
    rail.replaceChildren(link(backTarget(), 'Back to Linkivo', 'back'), h('span', { class: 'adm-rail-gap' }), ...all.map((x) => item(x, 'adm-rail-i')), h('span', { class: 'adm-sp' }), themeBtn, pinBtn, lockBtn, h('span', { class: 'adm-avatar', title: `${user.email || user.uid} · ${me.level}` }, (user.email || '?').charAt(0).toUpperCase()));
    const first4 = all.slice(0, 4), more = all.slice(4);
    bar.replaceChildren(...first4.map((x) => item(x, 'adm-bar-i')), h('button', { type: 'button', class: 'adm-bar-i', 'aria-label': 'More', title: 'More', on: { click: () => moreSheet(more) } }, ic('more', 22), h('span', { text: 'More' })));
    crumb.replaceChildren(h('b', { text: g.name }), tabsOf(g).length > 1 ? h('span', { class: 'adm-crumb-s', text: ` / ${t[2]}` }) : null);
    chip.replaceChildren(worker.old ? h('button', { type: 'button', class: 'adm-wchip is-bad', title: 'Update the Worker', 'aria-label': 'Update the Worker', on: { click: () => go('testing', 'services') } }, statusLine('bad', worker.version || '?')) : statusLine('good', worker.version || ''));
  }
  /** Admin PIN: two choices in one small dialog. */
  function pinMenu() {
    const dlg = h('dialog', { class: 'adm-dlg', 'aria-label': 'Admin PIN' });
    const row = (icon, label, fn) => h('button', { type: 'button', class: 'adm-act', on: { click: async () => { dlg.close(); await fn(); } } }, ic(icon, 16), h('span', { text: label }));
    dlg.append(h('h2', { class: 'adm-dlg-t', text: 'Admin PIN' }), h('div', { class: 'adm-dt-a' }, row('key', 'Change the PIN', changeAdminPin), row('refresh', 'Forgot it: reset', async () => { if (await resetAdminPin(fb)) { me.open = true; await shell(); } })), h('div', { class: 'adm-dlg-row' }, btn('Close', { kind: 'quiet', onClick: () => dlg.close() })));
    dlg.addEventListener('close', () => dlg.remove()); document.body.appendChild(dlg); dlg.showModal();
  }
  function moreSheet(more) {
    const dlg = h('dialog', { class: 'adm-sheet', 'aria-label': 'More' });
    const cell = (icon, label, fn) => h('button', { type: 'button', class: 'adm-sheet-i', on: { click: () => { dlg.close(); fn(); } } }, ic(icon, 20), h('span', { text: label }));
    dlg.append(h('div', { class: 'adm-grab' }), h('div', { class: 'adm-sheet-g' }, ...more.map((x) => cell(x.icon, x.name, () => go(x.id))), cell('key', 'Admin PIN', () => pinMenu()), cell('lock', 'Lock the panel', () => lockBtn.click()), cell(resolvedTheme() === 'dark' ? 'sun' : 'moon', 'Theme', () => themeBtn.click()), cell('back', 'Back to Linkivo', () => location.assign(backTarget()))));
    dlg.addEventListener('close', () => dlg.remove()); dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    document.body.appendChild(dlg); dlg.showModal();
  }
  function palette() {
    const dlg = h('dialog', { class: 'adm-pal', 'aria-label': 'Jump to' }), input = h('input', { class: 'adm-search', type: 'search', placeholder: 'Jump to...', 'aria-label': 'Jump to', autocomplete: 'off' }), list = h('div', { class: 'adm-pal-l', role: 'listbox' });
    const targets = [...groups().flatMap((g) => tabsOf(g).map((t) => ({ icon: t[1], label: tabsOf(g).length > 1 ? `${g.name} / ${t[2]}` : g.name, run: () => go(g.id, t[0]) }))), { icon: 'key', label: 'Admin PIN', run: () => pinMenu() }, { icon: 'lock', label: 'Lock the panel', run: () => lockBtn.click() }, { icon: 'back', label: 'Back to Linkivo', run: () => location.assign(backTarget()) }, { icon: 'moon', label: 'Switch theme', run: () => themeBtn.click() }];
    let shown = targets, at = 0;
    const draw = () => { list.replaceChildren(...shown.map((x, i) => h('button', { type: 'button', role: 'option', class: 'adm-pal-i', 'aria-selected': String(i === at), on: { click: () => { dlg.close(); x.run(); } } }, ic(x.icon, 18), h('span', { text: x.label })))); };
    input.addEventListener('input', () => { const q = input.value.trim().toLowerCase(); shown = targets.filter((x) => x.label.toLowerCase().includes(q)); at = 0; draw(); });
    input.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(shown.length - 1, at + 1); draw(); } else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at - 1); draw(); } else if (e.key === 'Enter' && shown[at]) { e.preventDefault(); dlg.close(); shown[at].run(); } });
    dlg.addEventListener('close', () => dlg.remove()); dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.append(h('label', { class: 'adm-searchbox is-big' }, ic('search', 18), input), list); draw(); document.body.appendChild(dlg); dlg.showModal(); input.focus();
  }

  const top = h('header', { class: 'adm-top' }, crumb, h('span', { class: 'adm-sp' }), chip, iconBtn('refresh', 'Refresh: read the latest from the database', () => show()), h('button', { type: 'button', class: 'adm-jump', title: 'Jump to (Ctrl K)', 'aria-label': 'Jump to', on: { click: palette } }, ic('search', 16), h('span', { text: 'Ctrl K' })));
  app.append(rail, h('div', { class: 'adm-stage' }, top, h('div', { class: 'adm-body' }, main, detail)), bar, scrim);
  scrim.addEventListener('click', closeDetail); root.replaceChildren(app);
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!document.querySelector('dialog[open]')) palette(); } else if (e.key === 'Escape' && detailOpen && !document.querySelector('dialog[open]')) closeDetail(); });

  const show = async () => {
    const mine = ++token, [g, t] = route(); drawNav(); closeDetail();
    main.replaceChildren(h('div', { class: 'adm-load', 'aria-label': 'Loading', role: 'status' }, h('i'), h('i'), h('i')));
    if (worker.old && g.id !== 'testing') { main.replaceChildren(outdated()); return; }
    try {
      const r = await t[3](ctx); if (mine !== token) return;
      const node = r && r.el ? r.el : r, ts = tabsOf(g);
      main.replaceChildren(...(ts.length > 1 ? [tabs(ts.map((x) => [x[0], x[1], x[2]]), t[0], (id) => go(g.id, id), `${g.name} views`)] : []), node);
      main.focus({ preventScroll: true });
    } catch (e) {
      if (mine !== token) return; if (e.code === 'locked') { me.open = false; return pinGate(); } if (e.status === 401 || e.status === 403) return notFound();
      if (e.code === 'worker_old') { worker.old = true; drawNav(); main.replaceChildren(outdated()); return; }
      main.replaceChildren(emptyState('alert', say(e.code), btn('Try again', { kind: 'main', onClick: show })));
    }
  };
  window.addEventListener('hashchange', show); await show();
}

async function start() {
  root.replaceChildren(h('div', { class: 'adm-load is-page', 'aria-label': 'Loading', role: 'status' }, h('i'), h('i'), h('i')));
  try {
    fb = fb || await loadFirebase(); setAuth(fb); setTokenProvider(async () => (fb.auth.currentUser ? fb.auth.currentUser.getIdToken() : null));   // v2.7.3: the Testing tools use the app's Worker client with the admin's token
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
