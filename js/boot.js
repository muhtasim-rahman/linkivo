/**
 * Linkivo — js/boot.js  (v2.1.3, v2.2.2)
 * Purpose: the boot sequence (PLAN slice 4): install + update systems -> auth state -> account status -> data layer -> router and
 *          shell -> first page mounted -> splash ends. After that it keeps data, chrome and route guards in step with the session
 *          (login, logout, guest entry, deleted account).
 * API: boot() -> Promise<void>
 */
import { initOfflineNotice } from './features/shell/offline-notice.js';   // v2.5.5
import { log } from './core/logger.js';
import { getSession, setSession, subscribeSession } from './core/session.js';
import { createRouter } from './core/router.js';
import { initUpdates } from './core/update.js';
import { initData, teardownData, getQueue, getEngine, getSettingsSync } from './core/app-data.js';
import { loadFirebase } from './core/firebase-loader.js';
import { initAuth } from './features/auth/auth-service.js';
import { loadAccountStatus } from './features/auth/account-status.js';
import { ROUTES } from './features/shell/routes.js';
import { mountShell } from './features/shell/shell.js';
import { endSplash } from './features/splash/splash.js';
import { initTaskChip } from './ui/task-chip.js';
import { prefs } from './core/local-prefs.js';
import { listAccounts } from './core/known-accounts.js';
import { loadProfile, cachedProfile, applyProfileLook } from './core/profile-data.js';
import { ensureUnlocked, startLockWatch, installSensitiveGate } from './features/lock/lock-controller.js';   // v2.5.0 app lock
import { setRefreshHandler, refreshApp } from './core/refresh.js';
import { reloadLockSettings } from './core/lock.js';   // v2.6.12
import { initPullRefresh } from './ui/pull-refresh.js';
import { installGlobalDrop } from './ui/global-drop.js';   // v2.6.9: ONE full-page file drop for the whole app
import { sleep } from './core/utils.js';
import { toast } from './ui/toast.js';
import { initBackupReminder } from './features/export/backup-reminder.js';
import { initClipboardSuggest } from './features/import/clipboard-suggest.js';
import { forgetThumbs } from './ui/thumb.js';   // v2.5.6
import { refreshServerDefaults } from './core/app-defaults.js';   // v2.5.6
import { setNavigator } from './core/nav-bridge.js';   // v2.6.7
import { subscribeVault, closeStaleVaultSession } from './core/vault.js';   // v2.5.5

/**
 * v2.4.2: safety net for the start screen. If the app is still not on screen after 10 s (a service that never answers, a blocked file), a small card appears over the splash instead of leaving the person looking at it for ever.
 * v2.6.12 (owner, three fixes):
 *   1. the card has a third button, "Use offline": start the app now with what is on this device instead of waiting for the network (see boot() / offlineSession);
 *   2. the card never stays behind: it disappears by itself when the app has started (even late) and when the connection comes back (then the start is tried again once); a small close icon in its corner is the manual way;
 *   3. it is a plain DOM card on purpose (it must work when nothing else loaded).
 */
const offlineWish = (() => { let go = null; const promise = new Promise((res) => { go = res; }); return { promise, go: () => go && go() }; })();
function startWatchdog() {
  let card = null;
  const dismiss = () => { clearInterval(poll); window.removeEventListener('online', onOnline); if (card) { card.remove(); card = null; } };
  const onOnline = () => { const was = !!card; dismiss(); if (was && document.documentElement.dataset.boot !== 'ok') location.reload(); };   // the connection is back: the card goes and the start is tried once more
  const poll = setInterval(() => { if (document.documentElement.dataset.boot === 'ok' || document.documentElement.dataset.locked) dismiss(); }, 400);
  const t = setTimeout(() => {
    if (document.documentElement.dataset.boot === 'ok' || document.documentElement.dataset.locked) return dismiss();   // v2.5.0: waiting at the lock screen is not a slow start
    log.error('boot', 'start took more than 10 seconds');
    card = document.createElement('div');
    card.setAttribute('role', 'alert');
    card.style.cssText = 'position:fixed;inset:auto 16px 24px;z-index:99999;max-width:440px;margin:0 auto;padding:14px 44px 14px 16px;border-radius:16px;background:#fff;color:#111;box-shadow:0 8px 30px rgba(0,0,0,.25);font:500 14px/1.4 system-ui,sans-serif;display:flex;flex-direction:column;gap:10px';
    const msg = document.createElement('span'); msg.textContent = navigator.onLine === false ? 'You seem to be offline, so Linkivo cannot finish starting.' : 'Linkivo is taking longer than usual to start.';
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
    const mk = (label, primary, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = `min-height:44px;padding:0 16px;border-radius:12px;border:${primary ? '0' : '1px solid #c9d1de'};background:${primary ? '#2563eb' : '#fff'};color:${primary ? '#fff' : '#111'};font:600 14px system-ui,sans-serif;cursor:pointer`; b.addEventListener('click', fn); return b; };
    const x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', 'Close this message'); x.textContent = '\u00d7'; x.style.cssText = 'position:absolute;top:2px;right:2px;width:44px;height:44px;border:0;background:none;color:#555;font:400 26px/1 system-ui,sans-serif;cursor:pointer';
    x.addEventListener('click', dismiss);
    row.append(mk('Reload', true, () => location.reload()), mk('Use offline', false, () => { dismiss(); offlineWish.go(); }));
    card.append(msg, row, x); document.body.appendChild(card);
    window.addEventListener('online', onOnline);
  }, 10000);   // v2.6.13 (owner): the network notice when the skeleton is still not replaced
  return () => { clearTimeout(t); };   // the card (if shown) stays until the app has started, the connection returns or it is closed
}

/** v2.6.12: what "Use offline" starts when the sign-in service never answered: this device's last account (its copy of the data is on the device) or, with none, the login page in its offline state. A guest never waits for the service. */
function offlineSession() {
  const last = listAccounts(prefs)[0];
  if (last) setSession({ mode: 'account', user: { uid: last.uid, email: last.email, name: last.name || last.email.split('@')[0], emailVerified: true, providers: last.providers || [], googleEmail: '', photo: last.photo || '' }, status: 'active', ready: true, offline: true });
  else setSession({ mode: 'none', user: null, ready: true, error: 'offline' });
}

/** v2.6.10 (owner): the Preview in its own small window (?popup=1) starts light: no update prompt, no drop overlay, no welcome / guest offers, no backup reminder, no clipboard suggestion, no share prompt. */
const POPUP = typeof location !== 'undefined' && /(^|[?&])popup=1(&|$)/.test(location.search || '') && /^\/link\//.test(location.pathname || '');

export async function boot() {
  const stopWatchdog = startWatchdog();
  if (!POPUP) initUpdates({ isBusy: () => !!(getQueue() && getQueue().isBusy()), onAvailable: (v) => import('./features/shell/update-prompt.js').then((m) => m.showUpdatePrompt(v)) });
  await Promise.race([initAuth(), offlineWish.promise.then(offlineSession)]);   // v2.6.12: "Use offline" on the slow-start card does not wait for the sign-in service any more

  let router = null, shell = null, checkedUid = null, destroyChip = null, lastKey = '';
  const keyOf = (s) => `${s.mode}:${s.user ? s.user.uid : ''}:${s.status}`;

  async function applySession(s) {
    if (shell) shell.setSession(s);
    if (s.mode === 'account' && checkedUid !== s.user.uid) {
      checkedUid = s.user.uid;
      try { const status = await loadAccountStatus(await loadFirebase(), s.user); if (status !== s.status) { setSession({ status }); s = getSession(); } }
      catch (e) { log.warn('boot', 'account status unavailable', e); }
    }
    if (s.mode === 'none') checkedUid = null;
    if (s.mode === 'guest' || (s.mode === 'account' && s.status === 'active')) {
      if (!(await ensureUnlocked(s))) { lastKey = keyOf(getSession()); return; }   // v2.5.0: with the app lock on nothing starts before the PIN (every page load asks)
      try { await initData(s); destroyChip?.(); destroyChip = getQueue() ? initTaskChip({ queue: getQueue(), onOpen: (job) => job.type === 'check' ? import('./features/check/check-sheet.js').then((m) => m.openCheckSheet({ queue: getQueue(), engine: getEngine(), router, jobId: job.id })) : job.type !== 'import' ? import('./features/jobs/jobs-panel.js').then((m) => m.openJobsPanel({ queue: getQueue(), engine: getEngine() })) : import('./features/import/import-progress.js').then((m) => m.openJobDetails({ queue: getQueue(), engine: getEngine(), router, jobId: job.id, autoClose: true })) }) : null; }
      catch (e) { toast('Storage could not start. Reload the page.', { type: 'error' }); }
    } else { destroyChip?.(); destroyChip = null; await teardownData(); await ensureUnlocked(s); }   // (the last call only forgets the lock when signed out)
    lastKey = keyOf(getSession());
  }

  /** v2.5.0 (owner): the saved profile (photo, ring colour, admin shield colour) is applied at start, not only when the Profile page is open, and again whenever it changes
   *  (the Edit popup writes the copy on this device, which also triggers the repaint of the sidebar). */
  let offProfile = null;
  async function startProfileLook(s) {
    offProfile?.(); offProfile = null;
    if (s.mode !== 'account') { applyProfileLook({}); return; }
    const uid = s.user.uid;
    applyProfileLook(cachedProfile(uid));
    offProfile = prefs.onChange(`profile.cache.${uid}`, (p) => { applyProfileLook(p || {}); if (shell) shell.setSession(getSession()); });
    const e = getEngine();
    if (e && e.adapter) loadProfile(e.adapter, uid).then((p) => { if (getSession().user && getSession().user.uid === uid) { applyProfileLook(p); if (shell) shell.setSession(getSession()); } }).catch(() => {});
  }

  await applySession(getSession());
  startProfileLook(getSession());

  const container = document.getElementById('page-root');
  router = createRouter({ routes: ROUTES, container, getSession, isWide: () => (shell ? shell.isWide() : false), onHint: (m) => toast(m, { duration: 2000 }) });
  setNavigator((p) => router.navigate(p));   // v2.6.7: code without a router in hand (link menu Move / Copy) can open a page
  shell = mountShell({ router });
  installSensitiveGate();
  startLockWatch({ router, reinit: async () => { await applySession(getSession()); startProfileLook(getSession()); await router.reevaluate({ keepScroll: true }); } });
  shell.setSession(getSession());

  // keep everything in step when the session changes later (sign-in, sign-out, guest entry, deleted status)
  let chain = Promise.resolve();
  subscribeSession((s) => {
    if (keyOf(s) === lastKey) return;
    chain = chain.then(async () => { await applySession(getSession()); startProfileLook(getSession()); await router.reevaluate(); }).catch((e) => log.error('boot', 'session change failed', e));
  });

  // Pull down at the top of a page that can change (library, folder, history, profile: route flag `refresh`) = in-app refresh of that page's
  // data. No setting, no app reload, no splash, no update check (updates have their own checks). Pages without the flag ignore the gesture.
  if (!POPUP) installGlobalDrop({ router });   // v2.6.9 (owner): drag files over any page = one overlay; supported files open the Import page (Files tab)
  initPullRefresh({ scroller: container, enabled: () => router.canRefresh() && (getSession().mode !== 'none' || router.current()?.route?.guard === 'open'),   // v2.6.12 (owner): the open pages (Docs, Terms, Privacy, 404) pull-refresh without a login too
    onRefresh: () => refreshApp(), reloadEnabled: () => prefs.get('ui.pullReload', true) !== false });   // v2.5.7: the reload stage has a setting (v2.6.9: no more hold)
  // v2.5.3 (owner): ONE refresh for the gesture, the header icon and the menus: sync the account, then rebuild the page from the current data (like a reload of that page)
  setRefreshHandler(async () => {
    forgetThumbs();   // v2.5.7 (owner): a refresh makes every row ask for its saved picture and page data again (a picture that did not load, or an old one, comes back right)
    await Promise.all([(async () => { const e = getEngine(); if (e && e.syncNow) await e.syncNow().catch(() => {}); })(), (async () => { try { const e = getEngine(); if (e && e.adapter) await reloadLockSettings(e.adapter); } catch { /* ignore */ } })(), /* v2.6.12: the auto-lock time and the vault choices, saved with the account, are read again */ (async () => { try { await getSettingsSync()?.pull(); } catch { /* ignore */ } })(), sleep(450)]);   // v2.5.7: a refresh also reads the account's settings
    if (router.canRefresh()) await router.refreshCurrent();
  });

  // v2.6.12 (owner: "some settings do not sync"): when the tab or the installed app comes back to the front, the account's lock settings (auto-lock time, vault code symbol) are read again, so a change made on another device is used here
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { const e = getEngine(); if (e && e.adapter) reloadLockSettings(e.adapter).catch(() => {}); } });

  let stopClip = null, stopRemind = null;
  // v2.5.5 (owner): the vault has no timer setting; say once when the 15 minute rule (app lock off) closed it, and end a server session that a reload left open
  subscribeVault((v, prev) => { if (prev && !!prev.open !== !!v.open) forgetThumbs();   // v2.5.6: pictures of locked links are not kept in memory after the lock; no stale "no picture" after the unlock
    if (prev && prev.open && !v.open && v.reason === 'idle') toast('Locked folders were locked again after 15 minutes without use.', { duration: 4000 }); });
  closeStaleVaultSession();
  // v2.5.6 (owner): default settings from the database (appDefaults). Background, after the first screen is up; then again when the tab comes back after 30 minutes.
  let defaultsAt = 0;
  const loadDefaults = async () => { defaultsAt = Date.now(); try { const { CATALOG } = await import('./features/settings/catalog.js'); await refreshServerDefaults({ catalog: CATALOG }); } catch (e) { log.warn('boot', 'server defaults failed', e); } };
  setTimeout(loadDefaults, 1500);
  // v2.6.2 (owner): the sensitive-content lists (domains, words) and the shared "not sensitive" whitelist, in the background, at most every 12 hours; the built-in lists work without them
  setTimeout(() => { import('./core/sensitive-lists.js').then((m) => { m.refreshLists(); m.refreshSafe(); }).catch((e) => log.warn('boot', 'sensitive lists failed', e)); }, 4000);
  // v2.6.3 (owner): the person's own "blur / do not blur this link" choices live in the account: read them once the library is up (a guest keeps them on the device)
  if (!POPUP) setTimeout(() => { import('./features/vault/share-notice.js').then((m) => m.resumeShareVaultPrompt()).catch((e) => log.warn('boot', 'share prompt failed', e)); }, 6000);   // v2.6.3: a permission popup that was reloaded away comes back once
  setTimeout(() => { import('./core/app-data.js').then(async (d) => { const e = d.getEngine && d.getEngine(); if (e && e.uid && e.adapter) { const m = await import('./core/sensitive-reports.js'); await m.loadOverrides({ adapter: e.adapter, uid: e.uid }); } }).catch((e) => log.warn('boot', 'personal sensitive choices failed', e)); }, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - defaultsAt > 30 * 60 * 1000) loadDefaults(); });
  router.on('mounted', () => {
    document.documentElement.dataset.boot = 'ok'; stopWatchdog(); endSplash();
    if (POPUP) return;   // v2.6.10: nothing below belongs in the small preview window
    // v2.5.4 (owner): a brand-new account first gets the welcome flow (profile, then the intro video), and only after it the offer to move guest links
    if (getSession().mode === 'account') import('./features/profile/welcome-flow.js').then((w) => w.maybeWelcome({ getEngine, getSession })).catch(() => {}).then(() => import('./features/auth/guest-transfer.js')).then((m) => m.offerGuestTransfer()).catch(() => {});   // v2.5.1: offer to move the guest links into the account (once per sign-in)
    if (!stopRemind) stopRemind = initBackupReminder({ engine: getEngine });   // v2.5.3: once per app start, after the page is up
    if (!stopClip) stopClip = initClipboardSuggest({ router });   // v2.2.2: after the app has loaded, suggest importing links found in the clipboard (needs the browser's permission)
  });
  initOfflineNotice();   // v2.5.5: the offline toast with "What works?" and the notice when the app starts offline
  // ! v2.5.4 offline toast, replaced by initOfflineNotice(): window.addEventListener('offline', () => toast('You are offline. Changes are saved on this device.', { duration: 3500 }));
  // ! v2.6.1: the offline banner (offline-notice.js) already disappears when the connection is back, so no 'Back online.' toast:
  // window.addEventListener('online', () => toast('Back online.'));
  await router.start();
}
