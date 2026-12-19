/**
 * Linkivo — js/core/router.js  (v2.1.3)
 * Purpose: path-based SPA router. ONE page is mounted at a time: the previous page is unmounted and its container is
 *          cleared before the next one mounts (the v1.4.x "pages overlap" bug can not happen).
 *          Back button = overlay layers first, then the route's parent chain, then the root exit rule (ARCHITECTURE s.7).
 * v2.2.4: Back/Forward are the browser's own (history entries are pushed per page). The old parent-chain back logic (back-logic.js, parentOf, rearm)
 *          is NOT used any more; it stays in the file for now (owner asked to switch it off first).
 * Route:   { id, pattern:'/folder/:fid', title: string|fn(params), parent: string|null|fn(params, env, state),
 *            guard: 'auth'|'public'|'open', redirect?: fn(session), tab?: string, shell?: boolean, load: () => import() }
 * Page module contract: export async function mount(container, ctx) -> unmount() | void
 *            ctx = { params, query, path, from, router }
 *            optional: export async function refresh(ctx) -> reload the page's data in place (pull-to-refresh, v2.1.3). Only routes with
 *            `refresh: true` take part; the page is NOT re-mounted, no splash, no reload.
 * API:     compileRoutes(table) resolveGuard(route, session) createRouter(options) -> router
 *   router: start() navigate(path, {from}) back() reevaluate() suspend() refreshCurrent() canRefresh() current() destroy() on(event, fn)   events: 'route' 'mounted'
 */
import { isPublicPath, openPublic } from './public-paths.js';
import { resolveBack } from './back-logic.js';
import { closeTopLayer, layerCount, resetLayers, handlePop, holdLayerBack } from './nav-stack.js';   // v2.3.1: handlePop lets Back close an open overlay first
import { closeAllOverlays } from './overlay-registry.js';   // v2.5.2: the lock must close every popup
import { createEmitter } from './events.js';
import { pageMeta, applyPageMeta } from './page-meta.js';
import { log } from './logger.js';
import { canLeavePage } from './leave-guard.js';
import { prefs } from './local-prefs.js';   // v2.6.7

const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

export function compileRoutes(table) {
  const compiled = table.filter((r) => r.pattern !== '*').map((route) => ({ route, parts: route.pattern.split('/').filter(Boolean) }));
  const fallback = table.find((r) => r.pattern === '*') || null;
  return {
    match(path) {
      const segs = path.split('/').filter(Boolean).map(safeDecode);
      for (const { route, parts } of compiled) {
        if (parts.length !== segs.length) continue;
        const params = {};
        let ok = true;
        for (let i = 0; i < parts.length; i++) {
          if (parts[i].startsWith(':')) params[parts[i].slice(1)] = segs[i];
          else if (parts[i] !== segs[i]) { ok = false; break; }
        }
        if (ok) return { route, params };
      }
      return fallback ? { route: fallback, params: {} } : null;
    }
  };
}

/** Returns a path to redirect to, or null when the route may open for this session. */
export function resolveGuard(route, session) {
  const signedIn = session.mode !== 'none';
  if (route.guard === 'open') return null;
  if (signedIn && session.status === 'deleted') return route.id === 'reactivate' ? null : '/reactivate';
  if (route.id === 'reactivate') return signedIn ? '/library' : '/login';
  if (route.guard === 'public') return signedIn ? '/library' : null;
  if (route.guard === 'auth') return signedIn ? null : '/login';
  return null;
}

export function parentOf(route, params, env = {}, state = {}) {
  const p = route.parent;
  return typeof p === 'function' ? p(params, env, state) : p || null;
}

export function createRouter({ routes, container, getSession, isWide = () => false, onHint = () => {} }) {
  const compiled = compileRoutes(routes);
  const bus = createEmitter();
  let current = null;
  let seq = 0;
  let lastRootBackAt = 0;

  const fullPath = () => (current ? current.path + current.search : '/');
  const parentPath = () => (current ? parentOf(current.route, current.params, { isWide: isWide() }, { from: current.from }) : null);

  let enterTimer = 0;
  function rearm() {
    history.replaceState({ lk: 'base' }, '', fullPath());
    history.pushState({ lk: 'top', from: current?.from || null }, '', fullPath());
  }

  /** A new page always starts at its top. #page-root has scroll-behavior: smooth (for in-page anchors), so switch it off for the jump. */
  function resetScroll() {
    container.style.scrollBehavior = 'auto';
    container.scrollTop = 0; container.scrollLeft = 0;
    requestAnimationFrame(() => { container.style.scrollBehavior = ''; });
  }

  // v2.5.1 (owner: "after unlocking I land on some random place" and "after changing the PIN the page jumps"): suspend() remembers the page AND its scroll position; reevaluate()
  // mounts the same page again and puts the scroll back. { keepScroll: true } does the same when the page is re-mounted without a suspend (PIN set, changed or removed).
  let parked = null;
  const scrollMemo = new Map();   // path+search -> scrollTop when the page was left (kept for this tab only)
  // v2.6.9 (owner: a glitch right after unlocking): it returns a promise that resolves when the scroll is back, so the lock screen can wait for it before it fades (the list used to jump while it faded)
  function restoreScroll(target) {
    if (!(target > 0)) return Promise.resolve();
    return new Promise((done) => {
      let frames = 0;
      const step = () => {
        container.style.scrollBehavior = 'auto'; container.scrollTop = target;
        if (Math.abs(container.scrollTop - target) < 2 || ++frames > 40) { requestAnimationFrame(() => { container.style.scrollBehavior = ''; done(); }); return; }
        requestAnimationFrame(step);   // the page may still be filling with rows: try again until it is tall enough (about 0.6 s at most)
      };
      requestAnimationFrame(step);
    });
  }
  async function reevaluateKeeping({ keepScroll = false } = {}) {
    const p = parked; parked = null;
    const target = p ? p.scroll : keepScroll ? container.scrollTop : 0;
    const path = p ? p.path : current ? fullPath() : location.pathname + location.search;
    await go(path, { force: true });
    await restoreScroll(target);
  }

  function unmountCurrent() {
    const c = current;
    if (c && c.unmount) { try { const r = c.unmount(); if (r && r.catch) r.catch((e) => log.warn('router', 'unmount failed', e)); } catch (e) { log.warn('router', 'unmount failed', e); } }
  }

  /** v2.6.8: every navigation holds the back entry of a closing menu or popup until it is finished (see nav-stack.js holdLayerBack). */
  async function go(raw, opts = {}) { const release = holdLayerBack(); try { return await goInner(raw, opts); } finally { release(); } }
  async function goInner(raw, { from = null, force = false, depth = 0, pop = false, replace = false, initial = false } = {}) {
    const url = new URL(raw, location.origin);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    log.info('route', `open ${path}`);   // v2.6.4: the page path only (never the query or hash)
    // v2.5.4 (owner): Documentation, Privacy and Terms are separate static pages (no lock, no splash, no sidebar). Opened from the app they get a new tab; a start ON one of them goes to the real page.
    if (isPublicPath(path)) { if (initial) location.replace(url.pathname + url.search + url.hash); else if (!pop) openPublic(url.pathname + url.search + url.hash); return; }
    const match = compiled.match(path);
    if (!match) { log.error('router', 'no route table match', { path }); return; }
    const { route, params } = match;
    const rd = route.redirect ? route.redirect(getSession()) : null;   // v2.5.3: a redirect function may answer null = no redirect (the home page opens for a signed-out visitor)
    if (rd) return go(rd, { from, depth: depth + 1 });
    const redirect = resolveGuard(route, getSession());
    if (redirect && redirect !== path) {
      if (depth > 5) { log.error('router', 'redirect loop', { path, redirect }); return; }
      return go(redirect, { from, depth: depth + 1 });
    }
    if (!force && current && current.path === path && current.search === url.search) return;
    if (current && !force && !pop && !initial && !(await canLeavePage(path))) return;   // v2.6.7 (owner): a page with unsaved picks (selection mode) asks before another page opens

    const mySeq = ++seq;
    // Load the page module FIRST and keep the old page on screen meanwhile: no blank flash between pages (v2.1.2).
    let mod = null, loadError = null;
    try { mod = await route.load(); } catch (e) { loadError = e; }
    if (mySeq !== seq) return;

    if (current) scrollMemo.set(current.path + current.search, container.scrollTop);   // v2.5.1 (owner): remember where the page was left, for Back
    unmountCurrent();
    resetLayers(); // overlays belong to the page that is leaving
    container.replaceChildren();
    resetScroll();
    // v2.6.8 (owner: refresh, unlock and Back from a preview made the header and the filters appear again like a new page): a page that is built AGAIN (same address, refresh, unlock, Back)
    // does not fade and rise in; it just appears where it was (css/core/motion.css .is-still). A genuinely new page keeps its entrance.
    const still = force || pop || (current && current.path === path && current.search === url.search);
    container.classList.toggle('is-still', !!still);
    if (!still) { container.classList.add('is-entering'); clearTimeout(enterTimer); enterTimer = setTimeout(() => container.classList.remove('is-entering'), 420); }   // v2.4.2: see layout.css
    applyPageMeta(pageMeta(route, params));
    // v2.2.4 (owner): NATIVE history. A new page is a new history entry (pushState), so the browser's own Back and Forward buttons behave as in any website.
    //   Replace only for the first page, a reload of the same page, or when the browser itself moved (pop).
    const same = current && current.path === path && current.search === url.search;
    const hist = { lk: 'page', from };
    // v2.4.1: `replace` swaps the current entry (a preview that jumps to a related link must not add one more step to Back)
    if (pop || replace || !current || same) history.replaceState(hist, '', path + url.search + url.hash); else history.pushState(hist, '', path + url.search + url.hash);
    const query = Object.fromEntries(url.searchParams);
    current = { route, params, path, search: url.search, from, unmount: null, mod: null };
    bus.emit('route', { route, params, path, query });

    try {
      if (loadError) throw loadError;
      const unmount = await mod.mount(container, { params, query, path, from, router, pop });
      if (mySeq !== seq) { try { if (typeof unmount === 'function') unmount(); } catch { /* ignore */ } return; }
      current.unmount = typeof unmount === 'function' ? unmount : null;
      current.mod = mod;
      container.firstElementChild?.classList.add('page-enter');
      if (pop) restoreScroll(scrollMemo.get(path + url.search));   // v2.5.1 (owner): Back from a preview lands on the same spot of the folder list
      bus.emit('mounted', { route, params, path });
    } catch (e) {
      log.error('router', 'page failed to load', { path, error: e });
      if (mySeq === seq) {
        const { renderLoadError, isStaleFileError } = await import('../ui/empty-state.js');
        if (isStaleFileError(e) && navigator.onLine !== false && Date.now() - Number(prefs.get('boot.recovered', 0)) > 600000) {   // v2.7.2: once per 10 minutes at most
          prefs.set('boot.recovered', Date.now());
          const { clearCachesAndReload } = await import('./update.js'); await clearCachesAndReload(); return;
        }
        renderLoadError(container, () => go(path, { from, force: true }), e);
        bus.emit('mounted', { route, params, path, failed: true });
      }
    }
  }

  /** v2.2.4: the browser moved through its history (Back, Forward, swipe): just show the page of the address bar. No custom back rules any more. */
  // v2.3.1: an open menu, sheet or dialog owns one history entry: Back closes it (and nothing else changes)
  function onPop() { if (handlePop()) return; go(location.pathname + location.search, { from: null, pop: true }); }

  function onClick(e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.hasAttribute('data-native')) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || u.pathname.startsWith('/__/')) return;
    e.preventDefault();
    if (isPublicPath(u.pathname)) { openPublic(u.pathname + u.search + u.hash); return; }   // v2.5.4: a new tab, the app page stays as it is
    go(u.pathname + u.search, { from: current ? fullPath() : null, replace: a.hasAttribute('data-replace') });   // v2.5.4: from keeps the search part too (Favourites, filters), so a preview returns to exactly that page
  }

  const router = {
    start() {
      document.addEventListener('click', onClick);
      window.addEventListener('popstate', onPop);
      const first = location.pathname + location.search;
      return go(first, { initial: true });
    },
    navigate(path, opts = {}) { return go(path, { from: current ? fullPath() : null, ...opts }); },
    back() { history.back(); },
    reevaluate(opts = {}) { return reevaluateKeeping(opts); },
    /** v2.5.0 (app lock): removes the page on screen from the DOM at once (nothing of the library may stay in it while the app is locked). The path is kept: reevaluate() after the
     *  unlock mounts the same page again. Loads that are still running are cancelled. */
    suspend() { closeAllOverlays(); parked = { path: current ? fullPath() : location.pathname + location.search, scroll: container.scrollTop }; ++seq; unmountCurrent(); if (current) current.unmount = null; resetLayers(); container.replaceChildren(); },
    /** Does the page on screen take part in pull-to-refresh? (route flag `refresh: true`) */
    canRefresh() { return !!(current && current.route.refresh === true); },
    /** In-app refresh for pull-to-refresh: asks the page module to reload its own data. Resolves 'unsupported' | 'nothing' | 'refreshed' | 'error'. */
    async refreshCurrent() {
      const c = current;
      if (!c || c.route.refresh !== true) return 'unsupported';
            try {
        let inPlace = false;
        if (c.mod && typeof c.mod.refresh === 'function') inPlace = (await c.mod.refresh({ params: c.params, query: Object.fromEntries(new URLSearchParams(c.search)), path: c.path, from: c.from, router })) === true;   // v2.6.8: `true` = the page refreshed itself in place (header and filters stay untouched)
        if (!inPlace) await reevaluateKeeping({ keepScroll: true });   // v2.5.3 (owner): the page is built again from the current data, exactly like a reload of this page (a page that only re-read some of its data kept stale parts)
        return 'refreshed';
      } catch (e) { log.warn('router', 'refresh failed', e); return 'error'; }
    },
    current: () => current,
    parentPath,
    /** Removes the listeners (tests and hot restarts); the app itself creates exactly one router. */
    destroy() { document.removeEventListener('click', onClick); window.removeEventListener('popstate', onPop); unmountCurrent(); current = null; bus.clear(); },
    on: bus.on
  };
  return router;
}
