/**
 * Linkivo — js/admin/admin.js  (v2.7.0 ... v2.7.3 "Layout A"; v2.7.4: views stay alive, details column in the page, idle lock, account menu)
 * Purpose: the shell of the admin panel (admin.html). Who may enter = a row in the Supabase admins table (the Worker checks it on every call), then the admin's own PIN.
 *          The panel locks after 10 minutes without activity. Anyone else is sent to the site's own "Page not found" page (/404).
 * Layout:  rail (logo, groups, account) | top bar (crumb, age + refresh, Ctrl K) over the page and, when a row is open, the details column beside it. Phone: bottom bar and sheets.
 * Views:   each tab is built ONCE and kept (hidden when not shown), so running work is never stopped by a tab switch and nothing is read again just because a tab was opened; a view is read again
 *          when its GROUP is opened after a while, on Refresh, and by the once-a-minute refresh while the admin is active.
 * v2.7.6 (owner): Back closes the top popup (question, sheet, details column) first; the details column can be made wider or narrower by its left edge;
 *          the phone sheets drag down like the app's; the More sheet lists every page it leads to.
 * Never shown here: anyone's links, folders or locked data.
 */
import { loadFirebase } from '../core/firebase-loader.js';
import { sessionPrefs, prefs } from '../core/local-prefs.js';
import { applyAppearance, resolvedTheme, KEYS } from '../core/appearance.js';
import { setTokenProvider } from '../core/worker-client.js';
import { isAdminHidden } from '../core/admin.js';
import { h } from '../core/dom.js';
import { setAuth, call, say, workerInfo } from './api.js';
import { btn, pinInput, iconBtn, tabs, emptyState, bones, askConfirm, mayLeave } from './kit.js';
import { openDialog, dragToClose } from './overlay.js';
import { emailNode, avatar as photo } from './people.js';
import { pushLayer, handlePop, leaveTo } from '../core/nav-stack.js';
import { ic } from './icons.js';
import * as V from './views.js';
import * as C from './control.js';
import * as T from './testing.js';
import { overview } from './dashboard.js';
import { watchActivity, refreshButton, AUTO_MS } from './session.js';
import { changeAdminPin, resetAdminPin } from './pin-tools.js';
import { clearShown, syncPanelVeil } from './panel.js';
import { askMediaTimer, clearMediaTimer, formatRemaining, isMediaShown, mediaRemaining, onMediaTimerChange } from './media-timer.js';
import { backup } from './backup.js';
import { swipeNav, slideIn } from './swipe.js';
import { initUpdates } from '../core/update.js';
import { showUpdateCard } from '../features/shell/update-card.js';
import { initPullRefresh } from '../ui/pull-refresh.js';

applyAppearance();
initUpdates({ onAvailable: showUpdateCard });   // v2.7.8: the panel says when it is an old copy, too
const root = document.getElementById('adm-root');
document.documentElement.classList.add('adm-doc');
let fb = null, me = null, user = null, worker = { ok: true, old: false, version: '', expected: '' }, life = null;
const badges = { moderate: 0 };

/** [tab id, icon, label, build function, lowest level]. Levels: moderator < admin < owner. */
const GROUPS = [
  { id: 'overview', icon: 'home', name: 'Overview', tabs: [['home', 'home', 'Overview', overview, 'moderator']] },
  { id: 'moderate', icon: 'flag', name: 'Moderate', tabs: [['reports', 'flag', 'Reports', V.reports, 'moderator']] },   // v2.7.7 (owner): report work only
  { id: 'data', icon: 'db', name: 'Data', tabs: [['metadata', 'file', 'Shared pages', V.metadata, 'moderator'], ['lists', 'eyeoff', 'Rules', V.lists, 'moderator'], ['audit', 'clock', 'Audit log', V.audit, 'admin'], ['backup', 'download', 'Backup', backup, 'admin']] },
  { id: 'people', icon: 'users', name: 'People', tabs: [['accounts', 'users', 'Accounts', V.accounts, 'admin'], ['team', 'key', 'Team', V.team, 'admin']] },
  { id: 'control', icon: 'sliders', name: 'Control', tabs: [['defaults', 'sliders', 'Defaults and limits', C.defaults, 'admin'], ['notices', 'mega', 'Notices', C.notices, 'admin'], ['analytics', 'pulse', 'Statistics', C.analytics, 'admin']] },
  { id: 'testing', icon: 'flask', name: 'Testing', tabs: [['tester', 'flask', 'Metadata tester', T.tester, 'admin'], ['services', 'pulse', 'Services', T.services, 'admin'], ['log', 'bug', 'Debug log', T.log, 'admin']] }
];
const OLD_HASH = { home: ['overview', 'home'], reports: ['moderate', 'reports'], lists: ['data', 'lists'], metadata: ['data', 'metadata'], accounts: ['people', 'accounts'], defaults: ['control', 'defaults'], notices: ['control', 'notices'], team: ['people', 'team'], audit: ['data', 'audit'], backup: ['data', 'backup'] };
const RANK = { moderator: 1, admin: 2, owner: 3 };
const WIDTH_KEY = 'admin.detailWidth', MIN_W = 320;
const tabsOf = (g) => g.tabs.filter((t) => RANK[me.level] >= RANK[t[4]]);
const groups = () => GROUPS.filter((g) => tabsOf(g).length);
const backTarget = () => { const t = sessionPrefs.get('admin.from', '/'); return typeof t === 'string' && t.startsWith('/') && !t.startsWith('//') && !t.startsWith('/admin') ? t : '/'; };
const notFound = () => { location.replace('/404'); };
const stop = () => { if (life) life.abort(); life = null; };
// v2.7.5 (owner): the grey bar under the logo said nothing. The start screen is the logo alone with a light sweep across it (css/admin/admin.css .adm-loader).
const loader = () => h('main', { class: 'adm-gate' }, h('span', { class: 'adm-loader', role: 'status', 'aria-label': 'Loading' }, h('span', { class: 'logo-mark adm-boot' })));
const gateScreen = (...kids) => { stop(); for (const d of document.querySelectorAll('dialog')) d.remove(); root.replaceChildren(h('main', { class: 'adm-gate' }, ...kids)); };
/* v2.7.7 (owner: "the server did not answer" told nothing): a known cause is named, with the status the Worker got */
const WHY = ['token_failed', 'db_failed', 'not_configured'];
const retryScreen = (code, detail = '') => gateScreen(emptyState('cloud', code === 'offline' ? 'You seem to be offline.' : WHY.includes(code) ? `${say(code)}${detail ? ` (${detail})` : ''}` : 'The server did not answer.', btn('Try again', { kind: 'main', onClick: () => start() })));

/** The route is #/<group>/<tab>. Old links (#/reports) still work. */
function route() {
  const [a, b] = location.hash.replace(/^#\//, '').split('/'), all = groups();
  if (a === 'moderate' && b === 'lists') { const data = all.find((x) => x.id === 'data'), t2 = data && tabsOf(data).find((x) => x[0] === 'lists'); if (t2) return [data, t2]; }   // v2.7.7: the lists moved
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
  clearShown(); clearMediaTimer({ silent: true });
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
  let onClosed = null, layer = null, turn = null;
  function openDetail(node, { quiet = false, onClose = null } = {}) {
    if (onClose) onClosed = onClose;
    const old = detail.querySelector('.adm-pb'), at = quiet && old ? old.scrollTop : 0;
    if (quiet && old && app.classList.contains('has-detail') && node.dataset.sig && detail.firstElementChild?.dataset.sig === node.dataset.sig) return;   // v2.7.5: nothing changed
    const enter = !quiet && turn && performance.now() - turn.at < 4000 ? turn.dir : 0; if (!quiet) turn = null;
    if (!quiet && !enter) node.classList.add('is-in');
    if (!detailOpen()) layer = pushLayer(() => closeDetail());   // v2.7.6: Back closes the column
    detail.replaceChildren(node); app.classList.add('has-detail');
    const body = detail.querySelector('.adm-pb'); if (body) body.scrollTop = at;
    if (enter) slideIn(body, enter);
  }
  function closeDetail() {
    if (!detailOpen()) return;
    clearShown();
    app.classList.remove('has-detail');
    for (const m of detail.querySelectorAll('video, audio, iframe')) m.remove();
    layer?.remove(); layer = null;
    const tell = onClosed; onClosed = null; tell?.();   // v2.7.6 (owner): closed by the dark area, Back or a drag, the row is no longer marked either
  }
  dragToClose(detail, '.adm-ph', closeDetail);
  /* v2.7.7 (owner): on a phone, a sideways swipe over the column's body shows the next or previous record; the row in the table follows. */
  const navNow = () => detail.querySelector('.adm-dt')?._nav;
  swipeNav(detail, { signal, pane: () => detail.querySelector('.adm-pb'), can: (dir) => { const n = navNow(); return !!n && n.total > 1 && (dir > 0 ? n.pos < n.total : n.pos > 1); },
    go: (dir) => { const n = navNow(); if (!n) return; turn = { dir, at: performance.now() }; if (dir > 0) n.next(); else n.prev(); } });
  /* v2.7.6 (owner): the left edge of the column drags; at most half of the window, at least 320 px; remembered on this device. */
  const grip = h('div', { class: 'adm-resize', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Width of the details column (arrow keys)', tabindex: '0' });
  const setWidth = (px, keep = true) => {
    if (!px) { app.style.removeProperty('--dw-user'); if (keep) prefs.remove(WIDTH_KEY); return; }
    const w = Math.round(Math.max(MIN_W, Math.min(px, window.innerWidth / 2)));
    app.style.setProperty('--dw-user', `${w}px`); if (keep) prefs.set(WIDTH_KEY, w);
  };
  const width = () => detail.getBoundingClientRect().width;
  grip.addEventListener('pointerdown', (e) => { e.preventDefault(); grip.setPointerCapture?.(e.pointerId); app.classList.add('is-sizing'); });
  grip.addEventListener('pointermove', (e) => { if (app.classList.contains('is-sizing')) setWidth(app.getBoundingClientRect().right - e.clientX, false); });
  const sized = () => { if (!app.classList.contains('is-sizing')) return; app.classList.remove('is-sizing'); setWidth(width()); };
  grip.addEventListener('pointerup', sized); grip.addEventListener('pointercancel', sized);
  grip.addEventListener('dblclick', () => setWidth(0));
  grip.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setWidth(width() + (e.key === 'ArrowLeft' ? 24 : -24)); } });
  setWidth(prefs.get(WIDTH_KEY, 0), false);
  window.addEventListener('resize', () => setWidth(prefs.get(WIDTH_KEY, 0), false), { signal });
  const fail = (e) => { if (e && e.code === 'locked') { me.open = false; pinGate(); } else if (e && e.code === 'worker_old') { worker.old = true; drawNav(); } };

  const outdated = () => emptyState('cloudup', 'Update the Worker', h('div', { class: 'adm-es-more' },
    h('p', { class: 'adm-fine', text: `This panel needs Worker ${worker.expected || ''}. Running: ${worker.version || 'unknown'}. Paste the new worker.js in Cloudflare and press Deploy.` }),
    btn('Check again', { kind: 'main', onClick: () => start() })));

  /* ---- navigation and the account menu */
  const mediaRowEl = (close, { sheet = false } = {}) => {
    const state = h('span', { class: ['adm-tag', 'adm-menu-st', isMediaShown() && 'is-warn'], text: isMediaShown() ? formatRemaining(mediaRemaining()) : 'Off' });
    const iconBox = h('span', { class: 'adm-menu-ic' }, ic(isMediaShown() ? 'eye' : 'eyeoff', 16));
    const paint = () => {
      const on = isMediaShown();
      state.textContent = on ? formatRemaining(mediaRemaining()) : 'Off';
      state.classList.toggle('is-warn', on);
      iconBox.replaceChildren(ic(on ? 'eye' : 'eyeoff', 16));
    };
    const row = h('button', { type: 'button', class: ['adm-menu-i', 'adm-menu-set', sheet && 'is-sheet'], role: 'menuitem', on: { click: () => { close(); askMediaTimer(); } } },
      iconBox, h('span', { class: 'adm-menu-l', text: 'Show sensitive media' }), state);
    row._paintMedia = paint;
    return row;
  };
  const accountItems = (close, { sheet = false } = {}) => {
    const act = (icon, text, fn) => h('button', { type: 'button', class: 'adm-menu-i', role: 'menuitem', on: { click: () => { close(); fn(); } } }, ic(icon, 16), h('span', { text }));
    const theme = h('div', { class: 'adm-seg', role: 'radiogroup', 'aria-label': 'Theme' }, ...[['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']].map(([id, text, icon]) => h('button', { type: 'button', role: 'radio', class: 'adm-seg-b', 'aria-checked': String(resolvedTheme() === id), on: { click: (e) => { prefs.set(KEYS.theme, id); applyAppearance(); for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); } } }, ic(icon, 14), h('span', { text }))));
    return [h('div', { class: 'adm-menu-h' }, h('b', { text: user.displayName || 'Admin' }), emailNode(user.email), h('span', { class: 'adm-tag', text: me.level })), theme, mediaRowEl(close, { sheet }),
      act('key', 'Change admin PIN', changeAdminPin), act('refresh', 'Forgot admin PIN', async () => { if (await resetAdminPin(fb)) me.pinSet = true; }), act('lock', 'Lock the panel', lockNow), act('back', 'Back to Linkivo', () => leaveTo(backTarget()))];
  };
  const face = () => (user.photoURL ? h('img', { src: user.photoURL, alt: '', referrerpolicy: 'no-referrer' }) : h('span', { text: (user.displayName || 'A').charAt(0).toUpperCase() }));
  const menu = h('div', { class: 'adm-menu', role: 'menu', 'aria-label': 'Account' });
  const avatar = h('button', { type: 'button', class: 'adm-avatar', 'aria-label': 'Account and quick settings', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, face());
  const account = h('div', { class: 'adm-account' }, avatar, menu);
  let closing = 0, menuTick = 0;
  const syncMenuMedia = () => { const r = menu.querySelector('.adm-menu-set'); if (r && r._paintMedia) r._paintMedia(); };
  const setMenu = (open) => {
    clearTimeout(closing); clearInterval(menuTick); menuTick = 0;
    if (open && !account.classList.contains('is-open')) menu.replaceChildren(...accountItems(() => setMenu(false)));
    account.classList.toggle('is-open', open); avatar.setAttribute('aria-expanded', String(open));
    if (open) { syncMenuMedia(); menuTick = setInterval(syncMenuMedia, 1000); }
  };
  const offTimer = onMediaTimerChange(() => { syncPanelVeil(detail); syncMenuMedia(); });
  signal.addEventListener('abort', () => { clearInterval(menuTick); offTimer(); });
  avatar.addEventListener('click', () => setMenu(!account.classList.contains('is-open')));
  account.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') setMenu(true); });
  account.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') closing = setTimeout(() => setMenu(false), 250); });
  document.addEventListener('pointerdown', (e) => { if (!account.contains(e.target)) setMenu(false); }, { signal });

  const item = (x, cls, current) => h('a', { class: cls, href: `#/${x.id}/${tabsOf(x)[0][0]}`, 'data-g': x.id, 'aria-current': current ? 'page' : null, title: cls === 'adm-bar-i' ? x.name : null, 'aria-label': x.name }, ic(x.icon, 20), cls === 'adm-bar-i' ? h('span', { text: x.name }) : null, x.id === 'moderate' && badges.moderate ? h('span', { class: 'adm-n', text: badges.moderate > 99 ? '99+' : String(badges.moderate) }) : null);
  /* v2.7.5 (owner): pointing at a sidebar icon shows its name; a page with sub-pages lists them, and a click opens that one. */
  const railItem = (x, g, t) => {
    const subs = tabsOf(x), quiet = (e) => { rail.classList.add('is-quiet'); e.currentTarget.blur(); };
    return h('div', { class: ['adm-rail-w', subs.length < 2 && 'is-one'] }, item(x, 'adm-rail-i', g.id === x.id), h('div', { class: 'adm-fly' }, h('div', { class: 'adm-fly-b' }, h('b', { text: x.name }),
      ...(subs.length > 1 ? subs.map((s) => h('a', { class: 'adm-fly-i', href: `#/${x.id}/${s[0]}`, 'aria-current': g.id === x.id && t[0] === s[0] ? 'page' : null, on: { click: quiet } }, ic(s[1], 15), h('span', { text: s[2] }))) : []))));
  };
  rail.addEventListener('pointerleave', () => rail.classList.remove('is-quiet'));
  /* v2.7.6 (owner: the sheet was not friendly): who is signed in, then every page the other sections hold (one tap each), then the theme and the panel's own actions at thumb height. */
  function moreSheet(more) {
    const dlg = h('dialog', { class: 'adm-sheet', 'aria-label': 'More' });
    const [g] = route(), close = () => dlg.close();
    const who = h('div', { class: 'adm-more-who' }, photo(user.photoURL, user.displayName || 'A'), h('div', null, h('b', { text: user.displayName || 'Admin' }), emailNode(user.email)), h('span', { class: 'adm-tag', text: me.level }));
    // v2.7.7 (owner): one row per section; its sub-pages are tabs on the page itself (and a swipe apart)
    const sections = more.length ? [h('nav', { class: 'adm-more-rows', 'aria-label': 'More sections' }, ...more.map((x) => h('button', { type: 'button', class: 'adm-more-row', 'aria-current': g.id === x.id ? 'page' : null, on: { click: () => { close(); go(x.id); } } }, ic(x.icon, 20), h('span', { text: x.name }), ic('chev', 14))))] : [];
    const [, theme, mediaRow, ...acts] = accountItems(close, { sheet: true });
    const sheetTick = setInterval(() => mediaRow._paintMedia?.(), 1000);
    const offSheet = onMediaTimerChange(() => mediaRow._paintMedia?.());
    dlg.append(h('div', { class: 'adm-grab' }), who, ...sections, theme, mediaRow, h('div', { class: 'adm-more-acts' }, ...acts));
    dlg.tabIndex = -1; openDialog(dlg, { beside: false }); dlg.focus({ preventScroll: true }); dragToClose(dlg, '.adm-grab, .adm-more-who', close);   // focus on the sheet, not on the e-mail's eye
    dlg.addEventListener('close', () => { clearInterval(sheetTick); offSheet(); dlg.remove(); }); dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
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
    dlg.append(h('label', { class: 'adm-searchbox is-big' }, ic('search', 18), input), list); draw(); openDialog(dlg, { beside: false }); input.focus();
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
      signal,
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
  let pageTurn = 0;
  async function show() {
    const [g, t] = route(), key = `${g.id}/${t[0]}`;
    if (key === currentKey) { drawNav(); return; }
    if (currentKey && !mayLeave()) { history.replaceState(null, '', shownHash); return; }   // v2.7.8: an import or export is running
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
    const strip = tabHost.querySelector('.adm-tabs'), on = strip?.querySelector('[aria-selected="true"]');   // v2.7.8: on a narrow screen the active tab (and its line) must be in view
    if (on) requestAnimationFrame(() => strip.scrollTo({ left: on.offsetLeft - strip.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' }));
    for (const v of views.values()) v.el.hidden = true;
    main.querySelector('.adm-old')?.remove();
    if (worker.old && g.id !== 'testing') { main.append(h('div', { class: 'adm-page adm-old' }, outdated())); return; }
    let entry = views.get(key);   // (a tab switch inside one group keeps a tab as it was; the minute refresh keeps it current)
    if (!entry) {
      entry = { el: h('div', { class: 'adm-page adm-view' }), view: null, at: Date.now() };
      views.set(key, entry); main.append(entry.el);
      refresh.stamp(Date.now());
      if (pageTurn) { slideIn(entry.el, pageTurn); pageTurn = 0; }
      await build(entry, key, t);
    } else {
      entry.el.hidden = false;
      refresh.stamp(entry.at);
      if (pageTurn) { slideIn(entry.el, pageTurn); pageTurn = 0; }
      if (entry.view && entry.view.reopen) entry.view.reopen();
      if (groupChanged && Date.now() - entry.at > AUTO_MS) await refresh.run();
    }
    main.focus({ preventScroll: true });
  }

  const top = h('header', { class: 'adm-top' }, crumb, h('span', { class: 'adm-sp' }), chip, refresh.el, h('button', { type: 'button', class: 'adm-jump', 'aria-label': 'Jump to (Ctrl K)', on: { click: palette } }, ic('search', 14), h('span', { text: 'Ctrl K' })));
  app.append(rail, h('div', { class: 'adm-stage' }, top, main), detail, grip, scrim, bar);
  scrim.addEventListener('click', closeDetail); root.replaceChildren(app);
  /* v2.7.8 (owner): a sideways swipe on a phone walks every page in order: through a section's sub-pages, then on into the next section */
  const neighbour = (dir) => { const [g, t] = route(), flat = groups().flatMap((x) => tabsOf(x).map((tab) => [x.id, tab[0]])), i = flat.findIndex((p) => p[0] === g.id && p[1] === t[0]) + dir; return flat[i] || null; };
  swipeNav(main, { signal, pane: () => current()?.el || null, can: (dir) => !!neighbour(dir), go: (dir) => { const to = neighbour(dir); if (to) { pageTurn = dir; go(to[0], to[1]); } } });
  /* v2.7.7 (owner): the app's own pull to refresh here too: a pull does what the header's Refresh does (they move together), a long pull reloads the page */
  const endPull = initPullRefresh({ scroller: main, onRefresh: () => refresh.run(), onReload: () => location.reload(), enabled: () => !detailOpen() && !document.querySelector('dialog[open]'), reloadEnabled: () => prefs.get('ui.pullReload', true) !== false });
  signal.addEventListener('abort', () => endPull?.());
  const typing = (el) => !!(el && el.closest && el.closest('input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"]'));
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!document.querySelector('dialog[open]')) palette(); }
    else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target) && !document.querySelector('dialog[open]')) {
      const box = current()?.el.querySelector('input[type="search"]'); if (box && box.offsetParent) { e.preventDefault(); box.focus(); box.select(); }
    }
    else if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
      if (e.target.matches?.('input[type="search"]') && !detailOpen()) e.target.blur(); else { setMenu(false); closeDetail(); }
    }
  }, { signal });
  window.addEventListener('popstate', () => { handlePop(); }, { signal });   // v2.7.6: the top popup takes the Back press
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
    retryScreen(e.code, e.detail);
  }
}
start();
