/**
 * Linkivo — js/admin/admin.js  (v2.7.0 ... v2.7.3 "Layout A"; v2.7.4: views stay alive, details column in the page, idle lock, account menu)
 * Purpose: the shell of the admin panel (admin.html). Who may enter = in Firebase admins/<uid> AND in the Supabase admins table (the Worker checks both on every call), then the admin's own PIN.
 *          The panel locks after 10 minutes without activity. Anyone else is sent to the site's own "Page not found" page (/404).
 * Layout:  rail (logo, groups, account) | top bar (crumb, age + refresh, Ctrl K) over the page and, when a row is open, the details column beside it. Phone: bottom bar and sheets.
 * Views:   each tab is built ONCE and kept (hidden when not shown), so running work is never stopped by a tab switch and nothing is read again just because a tab was opened; a view is read again
 *          when its GROUP is opened after a while, on Refresh, and by the once-a-minute refresh while the admin is active.
 * Never shown here: anyone's links, folders or locked data.
 */
import { loadFirebase } from '../core/firebase-loader.js';
import { sessionPrefs, prefs } from '../core/local-prefs.js';
import { applyAppearance, resolvedTheme, KEYS } from '../core/appearance.js';
import { setTokenProvider } from '../core/worker-client.js';
import { isAdminHidden } from '../core/admin.js';
import { h } from '../core/dom.js';
import { setAuth, call, say, workerInfo } from './api.js';
import { btn, pinInput, iconBtn, tabs, emptyState, bones, askConfirm } from './kit.js';
import { ic } from './icons.js';
import * as V from './views.js';
import * as C from './control.js';
import * as T from './testing.js';
import { overview } from './dashboard.js';
import { watchActivity, refreshButton } from './session.js';
import { changeAdminPin, resetAdminPin } from './pin-tools.js';

applyAppearance();
const root = document.getElementById('adm-root');
document.documentElement.classList.add('adm-doc');
let fb = null, me = null, user = null, worker = { ok: true, old: false, version: '', expected: '' }, life = null;
const badges = { moderate: 0 };

/** [tab id, icon, label, build function, lowest level]. Levels: moderator < admin < owner. */
const GROUPS = [
  { id: 'overview', icon: 'home', name: 'Overview', tabs: [['home', 'home', 'Overview', overview, 'moderator']] },
  { id: 'moderate', icon: 'flag', name: 'Moderate', tabs: [['reports', 'flag', 'Reports', V.reports, 'moderator'], ['lists', 'eyeoff', 'Sensitive lists', V.lists, 'moderator']] },
  { id: 'data', icon: 'db', name: 'Data', tabs: [['metadata', 'file', 'Shared pages', V.metadata, 'moderator'], ['audit', 'clock', 'Audit log', V.audit, 'admin'], ['backup', 'download', 'Backup', V.backup, 'admin']] },
  { id: 'people', icon: 'users', name: 'People', tabs: [['accounts', 'users', 'Accounts', V.accounts, 'admin'], ['team', 'key', 'Team', V.team, 'admin']] },
  { id: 'control', icon: 'sliders', name: 'Control', tabs: [['defaults', 'sliders', 'Defaults and limits', C.defaults, 'admin'], ['notices', 'mega', 'Notices', C.notices, 'admin'], ['analytics', 'pulse', 'Statistics', C.analytics, 'admin']] },
  { id: 'testing', icon: 'flask', name: 'Testing', tabs: [['tester', 'flask', 'Metadata tester', T.tester, 'admin'], ['services', 'pulse', 'Services', T.services, 'admin'], ['log', 'bug', 'Debug log', T.log, 'admin'], ['points', 'gem', 'Points', T.points, 'admin']] }
];
const OLD_HASH = { home: ['overview', 'home'], reports: ['moderate', 'reports'], lists: ['moderate', 'lists'], metadata: ['data', 'metadata'], accounts: ['people', 'accounts'], defaults: ['control', 'defaults'], notices: ['control', 'notices'], team: ['people', 'team'], audit: ['data', 'audit'], backup: ['data', 'backup'] };
const RANK = { moderator: 1, admin: 2, owner: 3 };
const tabsOf = (g) => g.tabs.filter((t) => RANK[me.level] >= RANK[t[4]]);
const groups = () => GROUPS.filter((g) => tabsOf(g).length);
const backTarget = () => { const t = sessionPrefs.get('admin.from', '/'); return typeof t === 'string' && t.startsWith('/') && !t.startsWith('//') && !t.startsWith('/admin') ? t : '/'; };
const notFound = () => { location.replace('/404'); };
const stop = () => { if (life) life.abort(); life = null; };
// v2.7.5 (owner): the grey bar under the logo said nothing. The start screen is the logo alone with a light sweep across it (css/admin/admin.css .adm-loader).
const loader = () => h('main', { class: 'adm-gate' }, h('span', { class: 'adm-loader', role: 'status', 'aria-label': 'Loading' }, h('span', { class: 'logo-mark adm-boot' })));
const gateScreen = (...kids) => { stop(); for (const d of document.querySelectorAll('dialog')) d.remove(); root.replaceChildren(h('main', { class: 'adm-gate' }, ...kids)); };
const retryScreen = (code) => gateScreen(emptyState('cloud', code === 'offline' ? 'You seem to be offline.' : 'The server did not answer.', btn('Try again', { kind: 'main', onClick: () => start() })));

/** The route is #/<group>/<tab>. Old links (#/reports) still work. */
function route() {
  const [a, b] = location.hash.replace(/^#\//, '').split('/'), all = groups();
  let g = all.find((x) => x.id === a), t = g && tabsOf(g).find((x) => x[0] === b);
  if (!g && OLD_HASH[a]) { g = all.find((x) => x.id === OLD_HASH[a][0]); t = g && tabsOf(g).find((x) => x[0] === OLD_HASH[a][1]); }
  g = g || all[0]; t = t || tabsOf(g)[0]; return [g, t];
}
const go = (g, t) => { location.hash = `#/${g}/${t || tabsOf(GROUPS.find((x) => x.id === g))[0][0]}`; };

function pinGate() {
  const first = !me.pinSet, pin = pinInput(first ? 'New admin PIN' : 'Admin PIN'), err = h('p', { class: 'adm-err', role: 'alert' });
  const ok = btn(first ? 'Create PIN' : 'Open', { kind: 'main', type: 'submit' });
  const form = h('form', { class: 'adm-gateform', on: { submit: async (e) => {
    e.preventDefault(); ok.disabled = true; err.textContent = '';
    try { await call(first ? '/admin/pin' : '/admin/open', first ? { newPin: pin.value } : { pin: pin.value }); me.open = true; me.pinSet = true; await shell(); }
    catch (x) { err.textContent = say(x.code); ok.disabled = false; pin.value = ''; pin.focus(); }
  } } }, pin, ok, err);
  gateScreen(h('div', { class: 'adm-gate-ic' }, ic('lock', 28)), h('h1', { class: 'adm-title', text: first ? 'Make your admin PIN' : 'Admin PIN' }),
    h('p', { class: 'adm-lede', text: first ? 'A separate PIN, only for this panel. Four to eight digits, checked on the server.' : 'The panel locks after 10 minutes without activity.' }), form,
    first ? null : h('button', { type: 'button', class: 'adm-btn is-quiet', text: 'Forgot PIN?', on: { click: async () => { if (await resetAdminPin(fb)) { me.open = true; me.pinSet = true; await shell(); } } } }),
    h('a', { href: backTarget(), class: 'adm-ib adm-gate-back', title: 'Back to Linkivo', 'aria-label': 'Back to Linkivo' }, ic('back', 18)));
  pin.focus();
}

async function lockNow() {
  try { await call('/admin/lock'); } catch { /* the server session ends by itself */ }
  me.open = false; pinGate();
}

async function shell() {
  stop(); life = new AbortController(); const { signal } = life;
  document.title = 'Linkivo admin'; applyAppearance();
  worker = await workerInfo();
  if (!worker.old) { try { badges.moderate = (await call('/admin/overview')).reports || 0; } catch (e) { if (e.code === 'locked') { me.open = false; return pinGate(); } if (e.code === 'worker_old') worker.old = true; } }

  const views = new Map(); let currentKey = '', currentGroup = '', shownHash = '';
  const rail = h('nav', { class: 'adm-rail', 'aria-label': 'Admin sections' }), bar = h('nav', { class: 'adm-bar', 'aria-label': 'Admin sections' }), crumb = h('h1', { class: 'adm-crumb' });
  const main = h('main', { class: 'adm-main', id: 'adm-main', tabindex: '-1' }), tabHost = h('div', { class: 'adm-page adm-tabhost' }), detail = h('aside', { class: 'adm-detail', 'aria-label': 'Details' }), scrim = h('div', { class: 'adm-scrim' });
  const chip = h('span', { class: 'adm-chip-w' }), app = h('div', { class: 'adm-app' });
  main.append(tabHost);

  /* ---- the details column: it belongs to the view that is on screen */
  const detailOpen = () => app.classList.contains('has-detail');
  function openDetail(node, { quiet = false } = {}) {
    const old = detail.querySelector('.adm-pb'), at = quiet && old ? old.scrollTop : 0;
    if (quiet && old && app.classList.contains('has-detail') && node.dataset.sig && detail.firstElementChild?.dataset.sig === node.dataset.sig) return;   // v2.7.5: nothing changed
    if (!quiet) node.classList.add('is-in');
    detail.replaceChildren(node); app.classList.add('has-detail');
    const body = detail.querySelector('.adm-pb'); if (body) body.scrollTop = at;
  }
  function closeDetail() {
    if (!detailOpen()) return;
    app.classList.remove('has-detail');
    for (const m of detail.querySelectorAll('video, audio, iframe')) m.remove();
  }
  const fail = (e) => { if (e && e.code === 'locked') { me.open = false; pinGate(); } else if (e && e.code === 'worker_old') { worker.old = true; drawNav(); } };

  const outdated = () => emptyState('cloudup', 'Update the Worker', h('div', { class: 'adm-es-more' },
    h('p', { class: 'adm-fine', text: `This panel needs Worker ${worker.expected || ''}. Running: ${worker.version || 'unknown'}. Paste the new worker.js in Cloudflare and press Deploy.` }),
    btn('Check again', { kind: 'main', onClick: () => start() })));

  /* ---- navigation and the account menu */
  const accountItems = (close) => {
    const act = (icon, text, fn) => h('button', { type: 'button', class: 'adm-menu-i', role: 'menuitem', on: { click: () => { close(); fn(); } } }, ic(icon, 16), h('span', { text }));
    const theme = h('div', { class: 'adm-seg', role: 'radiogroup', 'aria-label': 'Theme' }, ...[['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']].map(([id, text, icon]) => h('button', { type: 'button', role: 'radio', class: 'adm-seg-b', 'aria-checked': String(resolvedTheme() === id), on: { click: (e) => { prefs.set(KEYS.theme, id); applyAppearance(); for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); } } }, ic(icon, 14), h('span', { text }))));
    return [h('div', { class: 'adm-menu-h' }, h('b', { text: user.displayName || user.email }), user.displayName ? h('span', { text: user.email }) : null, h('span', { class: 'adm-tag', text: me.level })), theme,
      act('key', 'Change admin PIN', changeAdminPin), act('refresh', 'Forgot admin PIN', async () => { if (await resetAdminPin(fb)) me.pinSet = true; }), act('lock', 'Lock the panel', lockNow), act('back', 'Back to Linkivo', () => location.assign(backTarget()))];
  };
  const face = () => (user.photoURL ? h('img', { src: user.photoURL, alt: '', referrerpolicy: 'no-referrer' }) : h('span', { text: (user.displayName || user.email || 'A').charAt(0).toUpperCase() }));
  const menu = h('div', { class: 'adm-menu', role: 'menu', 'aria-label': 'Account' });
  const avatar = h('button', { type: 'button', class: 'adm-avatar', 'aria-label': 'Account and quick settings', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, face());
  const account = h('div', { class: 'adm-account' }, avatar, menu);
  let closing = 0;
  const setMenu = (open) => { clearTimeout(closing); if (open && !account.classList.contains('is-open')) menu.replaceChildren(...accountItems(() => setMenu(false))); account.classList.toggle('is-open', open); avatar.setAttribute('aria-expanded', String(open)); };
  avatar.addEventListener('click', () => setMenu(!account.classList.contains('is-open')));
  account.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') setMenu(true); });
  account.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') closing = setTimeout(() => setMenu(false), 250); });
  document.addEventListener('pointerdown', (e) => { if (!account.contains(e.target)) setMenu(false); }, { signal });

  const item = (x, cls, current) => h('a', { class: cls, href: `#/${x.id}/${tabsOf(x)[0][0]}`, 'data-g': x.id, 'aria-current': current ? 'page' : null, title: cls === 'adm-bar-i' ? x.name : null, 'aria-label': x.name }, ic(x.icon, 20), cls === 'adm-bar-i' ? h('span', { text: x.name }) : null, x.id === 'moderate' && badges.moderate ? h('span', { class: 'adm-n', text: badges.moderate > 99 ? '99+' : String(badges.moderate) }) : null);
  /* v2.7.5 (owner): pointing at a sidebar icon shows its name; a page with sub-pages lists them, and a click opens that one. */
  const railItem = (x, g, t) => {
    const subs = tabsOf(x), quiet = (e) => { rail.classList.add('is-quiet'); e.currentTarget.blur(); };
    return h('div', { class: 'adm-rail-w' }, item(x, 'adm-rail-i', g.id === x.id), h('div', { class: 'adm-fly' }, h('div', { class: 'adm-fly-b' }, h('b', { text: x.name }),
      ...(subs.length > 1 ? subs.map((s) => h('a', { class: 'adm-fly-i', href: `#/${x.id}/${s[0]}`, 'aria-current': g.id === x.id && t[0] === s[0] ? 'page' : null, on: { click: quiet } }, ic(s[1], 15), h('span', { text: s[2] }))) : []))));
  };
  rail.addEventListener('pointerleave', () => rail.classList.remove('is-quiet'));
  function moreSheet(more) {
    const dlg = h('dialog', { class: 'adm-sheet', 'aria-label': 'More' });
    const cell = (x) => h('button', { type: 'button', class: 'adm-menu-i', on: { click: () => { dlg.close(); go(x.id); } } }, ic(x.icon, 18), h('span', { text: x.name }));
    dlg.append(h('div', { class: 'adm-grab' }), h('div', { class: 'adm-sheet-g' }, ...more.map(cell)), ...accountItems(() => dlg.close()));
    dlg.addEventListener('close', () => dlg.remove()); dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    document.body.appendChild(dlg); dlg.showModal();
  }
  function drawNav() {
    const [g, t] = route(), all = groups();
    rail.replaceChildren(h('a', { class: 'adm-logo', href: '#/overview/home', title: 'Linkivo admin', 'aria-label': 'Overview' }, h('span', { class: 'logo-mark' })), ...all.map((x) => railItem(x, g, t)), h('span', { class: 'adm-sp' }), account);
    const first4 = all.slice(0, 4), more = all.slice(4);
    bar.replaceChildren(...first4.map((x) => item(x, 'adm-bar-i', g.id === x.id)), h('button', { type: 'button', class: 'adm-bar-i', 'aria-label': 'More', on: { click: () => moreSheet(more) } }, ic('more', 20), h('span', { text: 'More' })));
    crumb.replaceChildren(h('b', { text: g.name }), tabsOf(g).length > 1 ? h('span', { class: 'adm-crumb-s', text: ` / ${t[2]}` }) : null);
    chip.replaceChildren(worker.old ? h('button', { type: 'button', class: 'adm-wchip is-bad', title: 'Update the Worker', 'aria-label': 'Update the Worker', on: { click: () => go('testing', 'services') } }, ic('cloudup', 18)) : h('span', { class: 'adm-st is-good', title: 'Worker' }, h('i', { class: 'adm-dot' }), worker.version));
  }

  function palette() {
    const dlg = h('dialog', { class: 'adm-pal', 'aria-label': 'Jump to' }), input = h('input', { class: 'adm-search', type: 'search', placeholder: 'Jump to...', 'aria-label': 'Jump to', autocomplete: 'off' }), list = h('div', { class: 'adm-pal-l', role: 'listbox' });
    const targets = [...groups().flatMap((g) => tabsOf(g).map((t) => ({ icon: t[1], label: tabsOf(g).length > 1 ? `${g.name} / ${t[2]}` : g.name, run: () => go(g.id, t[0]) }))), { icon: 'key', label: 'Change admin PIN', run: changeAdminPin }, { icon: 'lock', label: 'Lock the panel', run: lockNow }];
    let shown = targets, at = 0;
    const draw = () => { list.replaceChildren(...shown.map((x, i) => h('button', { type: 'button', role: 'option', class: 'adm-pal-i', 'aria-selected': String(i === at), on: { click: () => { dlg.close(); x.run(); } } }, ic(x.icon, 18), h('span', { text: x.label })))); if (list.children[at]) list.children[at].scrollIntoView({ block: 'nearest' }); };
    input.addEventListener('input', () => { const q = input.value.trim().toLowerCase(); shown = targets.filter((x) => x.label.toLowerCase().includes(q)); at = 0; draw(); });
    input.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(shown.length - 1, at + 1); draw(); } else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at - 1); draw(); } else if (e.key === 'Enter') { e.preventDefault(); const x = shown[at]; if (x) { dlg.close(); x.run(); } } });
    dlg.addEventListener('close', () => dlg.remove()); dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.append(h('label', { class: 'adm-searchbox is-big' }, ic('search', 18), input), list); draw(); document.body.appendChild(dlg); dlg.showModal(); input.focus();
  }

  /* ---- views */
  const current = () => views.get(currentKey);
  const refresh = refreshButton(async () => {
    const v = current(); if (!v || !v.view || !v.view.refresh) return;
    try { await v.view.refresh(); v.at = Date.now(); } catch (e) { fail(e); }
  }, signal);

  async function build(entry, key, tab) {
    const ctx = {
      me, worker, go, fail,
      setBadge: (g, n) => { if (badges[g] === n) return; badges[g] = n; drawNav(); },
      openDetail: (node, o) => { if (currentKey === key) openDetail(node, o); },
      closeDetail: () => { if (currentKey === key) closeDetail(); },
      detailOpen: () => currentKey === key && detailOpen()
    };
    entry.el.replaceChildren(bones(40, 100, 100, 70));
    try {
      const view = await tab[3](ctx);
      entry.view = view; entry.at = Date.now();
      entry.el.replaceChildren(view && view.el ? view.el : view);
    } catch (e) {
      views.delete(key);
      if (e.code === 'locked') { me.open = false; pinGate(); return; }
      if (e.status === 401 || e.status === 403) { notFound(); return; }
      if (e.code === 'worker_old') { worker.old = true; drawNav(); entry.el.replaceChildren(outdated()); return; }
      entry.el.replaceChildren(emptyState('alert', say(e.code), btn('Try again', { kind: 'main', onClick: () => { entry.el.remove(); currentKey = ''; show(); } })));
    }
  }

  const unsaved = () => { const v = current(); return v && v.view && v.view.dirty ? v.view.dirty() : 0; };
  async function show() {
    const [g, t] = route(), key = `${g.id}/${t[0]}`;
    if (key === currentKey) { drawNav(); return; }
    if (unsaved()) {
      const want = location.hash; history.replaceState(null, '', shownHash);
      const leave = await askConfirm({ title: 'Leave without saving?', text: 'A value you typed is not saved yet. Press the tick beside it to keep it.', action: 'Leave', danger: true });
      if (!leave) return;
      views.get(currentKey).el.remove(); views.delete(currentKey); currentKey = ''; location.hash = want; return;
    }
    closeDetail();
    const groupChanged = g.id !== currentGroup;
    currentKey = key; currentGroup = g.id; shownHash = `#/${key}`;
    drawNav();
    const ts = tabsOf(g), sameTabs = tabHost.dataset.g === g.id;
    if (ts.length < 2) tabHost.replaceChildren();
    else if (sameTabs) for (const b of tabHost.querySelectorAll('.adm-tab')) b.setAttribute('aria-selected', String(b.dataset.id === t[0]));
    else tabHost.replaceChildren(tabs(ts.map((x) => [x[0], x[1], x[2]]), t[0], (id) => go(g.id, id), `${g.name} views`));
    tabHost.dataset.g = g.id;
    for (const v of views.values()) v.el.hidden = true;
    main.querySelector('.adm-old')?.remove();
    if (worker.old && g.id !== 'testing') { main.append(h('div', { class: 'adm-page adm-old' }, outdated())); return; }
    let entry = views.get(key);   // (a tab switch inside one group keeps a tab as it was; the minute refresh keeps it current)
    if (!entry) {
      entry = { el: h('div', { class: 'adm-page adm-view' }), view: null, at: Date.now() };
      views.set(key, entry); main.append(entry.el);
      refresh.stamp(Date.now());
      await build(entry, key, t);
    } else {
      entry.el.hidden = false;
      refresh.stamp(entry.at);
      if (entry.view && entry.view.reopen) entry.view.reopen();
      if (groupChanged && Date.now() - entry.at > 20000) await refresh.run();
    }
    main.focus({ preventScroll: true });
  }

  const top = h('header', { class: 'adm-top' }, crumb, h('span', { class: 'adm-sp' }), chip, refresh.el, h('button', { type: 'button', class: 'adm-jump', 'aria-label': 'Jump to (Ctrl K)', on: { click: palette } }, ic('search', 14), h('span', { text: 'Ctrl K' })));
  app.append(rail, h('div', { class: 'adm-stage' }, top, main), detail, scrim, bar);
  scrim.addEventListener('click', closeDetail); root.replaceChildren(app);
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!document.querySelector('dialog[open]')) palette(); }
    else if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { setMenu(false); closeDetail(); }
  }, { signal });
  window.addEventListener('hashchange', show, { signal });
  window.addEventListener('beforeunload', (e) => { if ([...views.values()].some((v) => v.view && v.view.dirty && v.view.dirty())) { e.preventDefault(); e.returnValue = ''; } }, { signal });
  watchActivity({ signal, onLock: lockNow, onTouch: () => { call('/admin/touch').catch(fail); }, onAuto: () => { if (!unsaved() && !document.querySelector('dialog[open]')) refresh.run(); } });
  await show();
}

async function start() {
  stop();
  if (isAdminHidden()) return notFound();   // v2.7.5 (owner): while "View as a normal user" is on, this device gets what a normal user gets
  root.replaceChildren(loader());
  try {
    fb = fb || await loadFirebase(); setAuth(fb); setTokenProvider(async () => (fb.auth.currentUser ? fb.auth.currentUser.getIdToken() : null));   // the Testing tools use the app's Worker client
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
