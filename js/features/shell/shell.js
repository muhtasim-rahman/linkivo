/**
 * Linkivo — js/features/shell/shell.js  (v2.1.4)
 * Purpose: the persistent chrome around the page area: mobile floating glass bottom bar (Library, Random, Import, Search, Menu),
 *          PC collapsible sidebar (Import, Library, Random, Search, Settings) with theme toggle and profile badge, install banner.
 *          Built once; the router only swaps what is inside #page-root.
 * Sidebar rules (owner, v2.1.2 / v2.1.3): collapsed = rounded-square icons, the logo turns into an "expand" icon on hover;
 *          expanded = full rows (icon + text), logo and name open the Library, hovering the logo does nothing.
 *          v2.4.1 (owner): ONE toggle button always sits in the first 44px slot (the logo while collapsed, the panel icon while expanded);
 *          expanding reveals a thin divider and the logo with its name to the RIGHT of the button, collapsing hides them again.
 *          v2.1.3: every row keeps a fixed 44px icon slot, so collapsing only fades labels and nothing jumps (see css/components/nav.css).
 * Mobile bar: the active-tab ring is defined by its two edges (--l, --r): the edge facing the new tab moves first, the other follows (css/components/nav.css).
 * API: mountShell({ router }) -> { setSession(session), isWide() }
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { openMenu } from '../../ui/popover.js';
import { attachHoldMenu } from './hold-menu.js';
import { openAdminPanel } from '../../ui/admin-entry.js';   // v2.7.2
import { isAdminAccount } from '../../core/admin.js';
import { prefs } from '../../core/local-prefs.js';
import { resolvedTheme } from '../../core/appearance.js';
import { maskEmail } from '../../core/mask.js';
import { getSession } from '../../core/session.js';
import { avatar, logOut, toggleTheme } from './shell-parts.js';
import { registerShortcuts } from '../../core/shortcuts.js';
import { undoLast, redoLast } from '../../core/undo-stack.js';   // v2.6.2
import { subscribeAdmin } from '../../core/admin.js';
import { getLock, subscribeLock, lockNow } from '../../core/lock.js';   // v2.5.1: the sidebar's Lock now row
import { vaultOn, getVault, closeVault } from '../../core/vault.js';   // v2.7.7: Unlock / Lock folders in the account menu
import { shownUser } from '../../core/profile-data.js';   // v2.5.0: the saved profile photo and name win over the sign-in provider's
// ! Unused since v2.2.3: the install banner above every page was removed (owner). Library shows a floating suggestion instead (install-card.js mountInstallSuggest).
// import { mountInstallBanner } from './install-banner.js';

// Import links uses the plus icon on purpose (it is the "add" action), in the bar and in the sidebar.
const SIDE = [
  { tab: 'import', label: 'Import links', href: '/import', icon: 'plus', primary: true },
  { tab: 'library', label: 'Library', href: '/library', icon: 'library' },
  { tab: 'random', label: 'Random Discover', href: '/random', icon: 'random' },
  { tab: 'search', label: 'Search', href: '/search', icon: 'search' },
  { tab: 'settings', label: 'Settings', href: '/settings', icon: 'settings' }
];
const BAR = [
  { tab: 'library', label: 'Library', href: '/library', icon: 'library' },
  { tab: 'random', label: 'Random Discover', href: '/random', icon: 'random' },
  { tab: 'import', label: 'Import links', href: '/import', icon: 'plus', primary: true },
  { tab: 'search', label: 'Search', href: '/search', icon: 'search' },
  { tab: 'menu', label: 'Menu', href: '/menu', icon: 'menu' }
];
const wide = typeof matchMedia === 'function' ? matchMedia('(min-width: 900px)') : { matches: false };

export function mountShell({ router }) {
  const app = document.getElementById('app');
  const sidebar = document.getElementById('sidebar');
  const bar = document.getElementById('bar');
  const root = document.getElementById('page-root');
  // ! Unused since v2.2.3: the install banner host (banner-host + mountInstallBanner) was removed here, see the import note above.

  // ---- sidebar -------------------------------------------------------------------------------------------------------
  const setCollapsed = (v) => {
    app.dataset.collapsed = String(v); prefs.set('ui.sidebarCollapsed', v);
    slotBtn.setAttribute('aria-expanded', String(!v));
    const label = v ? 'Expand sidebar' : 'Collapse sidebar';
    slotBtn.setAttribute('aria-label', label); slotBtn.setAttribute('data-tip', label);
    brand.tabIndex = v ? -1 : 0;
    // tooltips on rows only while collapsed (expanded rows already show their name); data-tip-c holds the text meanwhile
    for (const el of sidebar.querySelectorAll('[data-tip-c]')) { if (v) el.setAttribute('data-tip', el.dataset.tipC); else el.removeAttribute('data-tip'); }
  };
  // v2.4.1: one button for both directions. Its slot shows the logo while collapsed (the panel icon replaces it on hover or focus) and the panel icon while
  // expanded. The divider, logo and name sit to its right and appear only when the sidebar is open (CSS fades and clips them), so the button never moves.
  const slotBtn = h('button', { type: 'button', class: 'sb-slotbtn', 'aria-label': 'Collapse sidebar', 'aria-expanded': 'true', 'data-tip': 'Collapse sidebar', on: { click: () => setCollapsed(app.dataset.collapsed !== 'true') } },
    h('span', { class: 'logo-mark', style: { '--w': '28px' }, 'aria-hidden': 'true' }), icon('panel', { size: 20 }));
  const brand = h('a', { class: 'sb-brand', href: '/library', 'aria-label': 'Linkivo, open Library' },
    h('span', { class: 'sb-slot' }, h('span', { class: 'logo-mark', style: { '--w': '28px' } })), h('span', { class: 'wordmark sb-word' }, 'l', h('i', { text: 'i' }), 'nk', h('i', { text: 'i' }), 'vo'));
  const sep = h('span', { class: 'sb-sep', 'aria-hidden': 'true' });

  const navLink = (it) => h('a', { class: ['nav-item', it.primary && 'is-primary'], href: it.href, 'data-tab': it.tab, 'data-tip-c': it.label },
    h('span', { class: 'nav-ic' }, icon(it.icon, { size: 20 })), h('span', { class: 'nav-label', text: it.label }));

  // ! old (v2.6.10): a "Dark mode" switch row (themeSwitch / themeIcon / themeRow) sat in the sidebar above the profile badge. v2.6.11 (owner): the theme switch moved into the profile hover / three-dot menu below.

  // v2.5.1 (owner): on a PC the lock button lives in the sidebar (phones have an icon at the top of Library, Random and Menu). Shown only while the app lock is on.
  const lockRow = h('button', { type: 'button', class: 'nav-item lock-row', 'data-tip-c': 'Lock now', hidden: true, on: { click: () => { lockNow().catch(() => {}); } } }, h('span', { class: 'nav-ic' }, icon('lock', { size: 20 })), h('span', { class: 'nav-label', text: 'Lock now' }));
  const syncLock = () => { lockRow.hidden = !getLock().enabled; }; syncLock(); subscribeLock(syncLock);

  // profile badge: avatar + name + masked email + three-dot menu (collapsed: only the round avatar)
  const pfAvatar = h('span', { class: 'pf-avatar' }); const pfName = h('span', { class: 'pf-name' }); const pfMail = h('span', { class: 'pf-mail' });
  const pfLink = h('a', { class: 'pf-link', href: '/profile', 'aria-label': 'Profile' }, pfAvatar, h('span', { class: 'pf-text' }, pfName, pfMail));
  let menuHandle = null;
  // v2.5.2 (owner 5): one function opens the account menu from either anchor (the three-dot button, or since v2.6.4 the hover on the collapsed photo).
  const toggleAccountMenu = (anchor) => {
    // second press closes the menu (it used to close and re-open at once)
    if (menuHandle && menuHandle.isOpen()) { menuHandle.close(); menuHandle = null; return; }
    menuHandle = openMenu(anchor, [
      { label: 'Profile', icon: 'user', onSelect: () => router.navigate('/profile') },
      { label: 'Settings', icon: 'settings', onSelect: () => router.navigate('/settings') },
      // v2.7.7 (owner): the way into the locked folders (the search box no longer unlocks)
      ...(!vaultOn() ? [] : getVault().open && !getVault().quiet ? [{ label: 'Lock folders now', icon: 'lock', onSelect: () => closeVault() }] : [{ label: 'Unlock folders', icon: 'unlock', onSelect: () => import('../vault/vault-unlock.js').then((m) => m.unlockFlow()) }]),
      ...(isAdminAccount() ? [{ label: 'Admin panel', icon: 'shield', onSelect: openAdminPanel }] : []),   // v2.7.2
      ...(getSession().mode === 'account' ? [{ label: 'Switch account', icon: 'users', onSelect: () => import('./switch-account.js').then((m) => m.openSwitchAccount(router)) }] : []),   // v2.3.1
      // v2.6.11 (owner): the light / dark switch lives in this menu now (it was a row in the sidebar). The label and icon show what a click will switch TO.
      { label: resolvedTheme() === 'dark' ? 'Light mode' : 'Dark mode', icon: resolvedTheme() === 'dark' ? 'sun' : 'moon', onSelect: toggleTheme },
      { separator: true },
      { label: 'Log out', icon: 'logout', danger: true, onSelect: () => logOut(router) }
    ], { align: 'start' });
  };
  let byHover = false;
  const more = h('button', { type: 'button', class: 'pf-more', 'aria-label': 'Account menu', 'aria-haspopup': 'menu', on: { click: () => { if (byHover && menuHandle && menuHandle.isOpen()) { byHover = false; return; } byHover = false; toggleAccountMenu(more); } } }, icon('more', { size: 18 }));   // a click keeps the menu that hover opened
  // v2.6.4 (owner): while the sidebar is collapsed, pointing at the round photo opens the account menu (after a short pause, and it stays open while the
  // pointer is on the photo or the menu); CLICKING the photo goes to the Profile page like any link. (v2.5.2 had the click open the menu instead.) Mouse only.
  let hoverT = 0, leaveT = 0;
  const inside = () => pfLink.matches(':hover') || more.matches(':hover') || !!(menuHandle && menuHandle.isOpen() && menuHandle.el.matches(':hover'));
  const leaveSoon = () => { clearTimeout(leaveT); leaveT = setTimeout(() => { if (menuHandle && menuHandle.isOpen() && !inside()) { menuHandle.close(); menuHandle = null; byHover = false; } }, 260); };
  /* v2.7.7 (owner): collapsed = pointing at the photo; expanded = pointing at the three dots. The same menu either way. Mouse only. */
  const hoverOpens = (anchor, wanted) => {
    anchor.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse' || !wanted()) return;
      clearTimeout(leaveT); clearTimeout(hoverT);
      hoverT = setTimeout(() => {
        if (!wanted() || !anchor.matches(':hover') || (menuHandle && menuHandle.isOpen())) return;
        toggleAccountMenu(anchor); byHover = true;
        if (menuHandle && menuHandle.el) menuHandle.el.addEventListener('pointerleave', leaveSoon);
      }, 140);
    });
    anchor.addEventListener('pointerleave', () => { clearTimeout(hoverT); leaveSoon(); });
  };
  hoverOpens(pfLink, () => app.dataset.collapsed === 'true');
  hoverOpens(more, () => app.dataset.collapsed !== 'true');
  const badge = h('div', { class: 'pf-badge' }, pfLink, more);

  sidebar.replaceChildren(
    h('div', { class: 'sb-head' }, slotBtn, sep, brand),
    h('nav', { class: 'sb-nav', 'aria-label': 'Main navigation' }, ...SIDE.map(navLink)),
    h('div', { class: 'sb-spacer' }), lockRow, badge);

  // ---- bottom bar ----------------------------------------------------------------------------------------------------
  const ring = h('span', { class: 'bar-ring' });
  const marker = h('span', { class: 'bar-marker', 'data-hidden': 'true', 'aria-hidden': 'true' }, ring);
  bar.replaceChildren(marker, ...BAR.map((it) => h('a', { class: ['bar-item', it.primary && 'bar-import'], href: it.href, 'data-tab': it.tab, 'aria-label': it.label, 'data-tip': it.label }, it.primary ? h('span', null, icon(it.icon, { size: 22 })) : icon(it.icon, { size: 22 }))));

  const holdItem = bar.querySelector('[data-tab="menu"]'); if (holdItem) attachHoldMenu(holdItem, { router });   // v2.7.8 (owner): hold Menu for a chosen action

  // The ring: both edges go to the new tab's column, the leading edge quickly and the trailing edge a little later (timings in CSS variables).
  // If the ring was hidden (Import page) or not placed yet, it jumps to the new tab without animation and fades in.
  let markerAt = -1;
  function moveMarker(idx) {
    const shown = idx >= 0 && BAR[idx].primary !== true;
    const wasHidden = marker.dataset.hidden === 'true';
    marker.dataset.hidden = String(!shown);
    if (!shown) return;
    const place = () => { marker.style.setProperty('--l', String(idx)); marker.style.setProperty('--r', String(idx)); };
    if (markerAt < 0 || wasHidden) {
      marker.classList.remove('is-ready'); place(); void marker.offsetWidth; marker.classList.add('is-ready');
    } else if (idx !== markerAt) {
      const fwd = idx > markerAt;
      const t = (lead, trail) => { marker.style.setProperty(fwd ? '--tr' : '--tl', lead + 'ms'); marker.style.setProperty(fwd ? '--dr' : '--dl', '0ms'); marker.style.setProperty(fwd ? '--tl' : '--tr', trail + 'ms'); marker.style.setProperty(fwd ? '--dl' : '--dr', '45ms'); };
      t(230, 380); place();
    }
    markerAt = idx;
  }

  // hide the bar while scrolling down, bring it back on the way up (transform + opacity only: no layout shift)
  let last = 0;
  root.addEventListener('scroll', () => {
    const y = root.scrollTop, d = y - last;
    if (Math.abs(d) < 8) return;
    const hide = d > 0 && y > 80 && prefs.get('ui.hideBar', true);
    bar.classList.toggle('is-hidden', hide);
    document.documentElement.classList.toggle('bar-hidden', hide);   // v2.2.2: fixed action bars (docks) slide down with the bottom bar
    last = y;
  }, { passive: true });

  // ! old (v2.6.10): renderTheme() repainted the sidebar theme row on every data-theme change; the row is gone (v2.6.11), the account menu reads the theme when it opens.

  setCollapsed(prefs.get('ui.sidebarCollapsed', false));
  // the Appearance setting "Collapse the sidebar" writes the same pref: follow it live
  prefs.onChange('ui.sidebarCollapsed', (v) => { if (String(!!v) !== app.dataset.collapsed) setCollapsed(!!v); });

  // v2.3.0: Ctrl or Cmd + K opens global search from anywhere (the Search page itself focuses its field)
  // v2.6.2 (owner): Ctrl+Z brings back what was deleted, Ctrl+Shift+Z (or Ctrl+Y) deletes it again; not while typing in a field (the field keeps its own undo)
  registerShortcuts([{ keys: 'mod+z', desc: 'Undo the last delete', run: () => { undoLast(); } }, { keys: 'mod+shift+z', desc: 'Redo the delete', run: () => { redoLast(); } }, { keys: 'mod+y', desc: 'Redo the delete', run: () => { redoLast(); } }]);
  registerShortcuts([{ keys: 'mod+k', desc: 'Search', inInput: true, run: (e) => { const cur = router.current(); if (cur && cur.route.id === 'search') return; if (document.documentElement.dataset.mode === 'none') return; e.preventDefault(); router.navigate('/search'); } }]);

  // v2.4.3 (owner): pressing the nav item of the page you are already on scrolls that page to its top (no new navigation)
  const toTopOnActive = (e) => {
    const a = e.target.closest && e.target.closest('a.nav-item, a.bar-item'); if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const cur = router.current(); let path = ''; try { path = new URL(a.href, location.href).pathname; } catch { return; }
    if (!cur || cur.path !== path) return;
    e.preventDefault(); e.stopPropagation();
    const sc = document.getElementById('page-root'); if (!sc) return;
    const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    sc.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
  };
  sidebar.addEventListener('click', toTopOnActive, true); bar.addEventListener('click', toTopOnActive, true);
  // v2.4.3 (owner): the Admin / Normal user switch applies at once: the page on screen is drawn again (scroll position kept), no reload
  let adminKey = null;
  subscribeAdmin((v) => {
    const k = v && v.listed ? 'admin' : 'off';
    if (adminKey && k !== adminKey) { const sc = document.getElementById('page-root'), top = sc ? sc.scrollTop : 0; Promise.resolve(router.reevaluate()).then(() => requestAnimationFrame(() => { if (sc) sc.scrollTop = top; })); }
    adminKey = k;
  });

  router.on('route', ({ route }) => {
    const chrome = route.shell !== false;
    app.dataset.chrome = chrome ? '' : 'none';
    app.dataset.nobar = route.nobar ? '1' : '';   // v2.3.0: Preview is full screen on phones (the sidebar of wide screens stays)
    for (const a of [...sidebar.querySelectorAll('.nav-item'), ...bar.querySelectorAll('.bar-item')]) {
      if (a.dataset.tab === route.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    const idx = BAR.findIndex((b) => b.tab === route.tab);
    moveMarker(idx);
    bar.classList.remove('is-hidden'); document.documentElement.classList.remove('bar-hidden'); last = 0;
  });

  return {
    isWide: () => wide.matches,
    setSession(s) {
      const guest = s.mode === 'guest';
      const shown = s.user ? shownUser(s.user) : { name: '', photo: '' };
      const name = guest ? 'Guest' : shown.name;
      app.dataset.mode = s.mode; document.documentElement.dataset.mode = s.mode;
      pfAvatar.replaceChildren(avatar(name, false, shown.photo, s.mode === 'account'));
      pfName.textContent = name;
      pfMail.textContent = guest ? 'This device only' : s.user ? maskEmail(s.user.email) : '';
    }
  };
}
