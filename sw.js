/**
 * Linkivo — sw.js  (v2.1.2 update-safe service worker)
 * Rules (ARCHITECTURE section 8): users never run old code.
 *  - App files (same origin) are NETWORK-FIRST with a 3 s timeout, cache is only the offline fallback. Never cache-first.
 *  - Pinned third-party libraries (Firebase SDK, fonts) are cache-first: their URLs contain an exact version.
 *  - Worker API calls, Firebase calls and /__/ auth handler paths are never touched.
 *  - On activate every cache from older versions (including v1) is deleted and open pages are claimed.
 *  - skipWaiting: a new worker takes over at once; the page reloads itself (js/core/update.js).
 * KEEP `VERSION` identical to app.json "version" and PRECACHE complete (both checked by @ Creator/tools/check.mjs).
 */
const VERSION = '2.7.9';
const SHELL_CACHE = `linkivo-shell-${VERSION}`;
const LIB_CACHE = 'linkivo-libs-v1';
const NET_TIMEOUT_MS = 3000;
// v2.4.2: the pinned Firebase SDK is fetched at install time too, so an installed app can start offline right after its FIRST visit
// (before, a file was cached only after a page that the worker already controlled had asked for it). Keep FIREBASE_VERSION equal to js/core/firebase-loader.js.
const FIREBASE_VERSION = '12.19.0';
// v2.7.3: firebase-database.js is not cached any more: the app has not used the Realtime Database since the Supabase move (Firebase is only for sign-in; the admin list is read by the Worker)
const FIREBASE_FILES = ['firebase-app.js', 'firebase-auth.js'].map((f) => `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/${f}`);

// Files needed to start offline. check.mjs verifies this list against the files on disk.
const PRECACHE = [
  '/',
  '/index.html',
  // v2.5.4: the public pages (separate from the app) are kept too, so they open offline
  '/docs',
  '/docs/start',
  '/docs/library',
  '/docs/import',
  '/docs/export',
  '/docs/preview',
  '/docs/search',
  '/docs/random',
  '/docs/history',
  '/docs/security',
  '/docs/account',
  '/docs/settings',
  '/docs/shortcuts',
  '/docs/install',
  '/privacy',
  '/terms',
  '/404',
  '/assets/promo/linkivo-intro.jpg',
  '/manifest.webmanifest',
  '/app.json',
  '/assets/brand/logo.svg',
  '/assets/brand/logo-mark.svg',
  '/assets/brand/logo-tile.svg',
  '/assets/art/auth-rings.svg',
  '/assets/art/library.svg',
  '/assets/art/import.svg',
  '/assets/art/random.svg',
  '/assets/art/search.svg',
  '/assets/art/menu.svg',
  '/assets/art/profile.svg',
  '/assets/art/settings.svg',
  '/assets/art/lost.svg',
  '/assets/art/error.svg',
  '/assets/icons/favicon.svg',
  '/assets/icons/favicon.ico',
  '/assets/icons/apple-touch-icon.png',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-384.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/icon-maskable-512.png',
  // BEGIN GENERATED (node "@ Creator/tools/gen-precache.mjs")
  '/css/admin/admin.css',
  '/css/admin/panel.css',
  '/css/admin/popups.css',
  '/css/admin/testing.css',
  '/css/components/buttons.css',
  '/css/components/feedback.css',
  '/css/components/forms.css',
  '/css/components/global-drop.css',
  '/css/components/kit.css',
  '/css/components/nav.css',
  '/css/components/selection-bar.css',
  '/css/components/sheet.css',
  '/css/components/skeleton.css',
  '/css/components/toast.css',
  '/css/components/tooltip.css',
  '/css/components/unlock-burst.css',
  '/css/components/update-card.css',
  '/css/core/base.css',
  '/css/core/layout.css',
  '/css/core/motion.css',
  '/css/core/tokens.css',
  '/css/pages/auth.css',
  '/css/pages/data.css',
  '/css/pages/duplicates.css',
  '/css/pages/history.css',
  '/css/pages/library.css',
  '/css/pages/lock.css',
  '/css/pages/notfound.css',
  '/css/pages/pages.css',
  '/css/pages/preview.css',
  '/css/pages/profile.css',
  '/css/pages/public.css',
  '/css/pages/random.css',
  '/css/pages/search.css',
  '/css/pages/settings.css',
  '/css/pages/share.css',
  '/css/pages/splash.css',
  '/js/admin/account.js',
  '/js/admin/admin.js',
  '/js/admin/api.js',
  '/js/admin/backup.js',
  '/js/admin/boot.js',
  '/js/admin/charts.js',
  '/js/admin/control.js',
  '/js/admin/dashboard.js',
  '/js/admin/icons.js',
  '/js/admin/kit.js',
  '/js/admin/media-timer.js',
  '/js/admin/overlay.js',
  '/js/admin/panel.js',
  '/js/admin/people.js',
  '/js/admin/pin-tools.js',
  '/js/admin/record.js',
  '/js/admin/roles.js',
  '/js/admin/session.js',
  '/js/admin/swipe.js',
  '/js/admin/table.js',
  '/js/admin/testing.js',
  '/js/admin/views.js',
  '/js/admin/why.js',
  '/js/boot.js',
  '/js/core/accent-surfaces.js',
  '/js/core/activity.js',
  '/js/core/admin.js',
  '/js/core/analytics.js',
  '/js/core/app-data.js',
  '/js/core/app-defaults.js',
  '/js/core/app-info.js',
  '/js/core/appearance.js',
  '/js/core/avatar.js',
  '/js/core/back-logic.js',
  '/js/core/blur.js',
  '/js/core/clear-local.js',
  '/js/core/clipboard-watch.js',
  '/js/core/config-watch.js',
  '/js/core/config.js',
  '/js/core/countries.js',
  '/js/core/crypto-box.js',
  '/js/core/css-loader.js',
  '/js/core/device-info.js',
  '/js/core/devices.js',
  '/js/core/dom.js',
  '/js/core/enter-next.js',
  '/js/core/events.js',
  '/js/core/extract.js',
  '/js/core/firebase-loader.js',
  '/js/core/flags.js',
  '/js/core/format.js',
  '/js/core/history.js',
  '/js/core/import-log.js',
  '/js/core/input-guards.js',
  '/js/core/input-mode.js',
  '/js/core/install.js',
  '/js/core/keyboard-safe.js',
  '/js/core/known-accounts.js',
  '/js/core/leave-guard.js',
  '/js/core/local-prefs.js',
  '/js/core/lock-resume.js',
  '/js/core/lock.js',
  '/js/core/lockout.js',
  '/js/core/logger.js',
  '/js/core/mask.js',
  '/js/core/meta-fallback.js',
  '/js/core/meta-key.js',
  '/js/core/microlink.js',
  '/js/core/nav-bridge.js',
  '/js/core/nav-stack.js',
  '/js/core/notice.js',
  '/js/core/overlay-registry.js',
  '/js/core/page-meta.js',
  '/js/core/page-state.js',
  '/js/core/profile-data.js',
  '/js/core/public-paths.js',
  '/js/core/rate-limiter.js',
  '/js/core/refresh.js',
  '/js/core/router.js',
  '/js/core/security-gate.js',
  '/js/core/send-limit.js',
  '/js/core/sensitive-lists.js',
  '/js/core/sensitive-reports.js',
  '/js/core/sensitive.js',
  '/js/core/seo-pages.js',
  '/js/core/session.js',
  '/js/core/settings-sync.js',
  '/js/core/shortcuts.js',
  '/js/core/site-scope.js',
  '/js/core/sync-choice.js',
  '/js/core/tag-merge.js',
  '/js/core/undo-stack.js',
  '/js/core/update.js',
  '/js/core/url-tools.js',
  '/js/core/utils.js',
  '/js/core/vault.js',
  '/js/core/wake-lock.js',
  '/js/core/worker-client.js',
  '/js/engine/chunker.js',
  '/js/engine/cloud-engine.js',
  '/js/engine/encrypted-db.js',
  '/js/engine/engine.js',
  '/js/engine/idb.js',
  '/js/engine/job-queue.js',
  '/js/engine/local-engine.js',
  '/js/engine/picker.js',
  '/js/engine/points.js',
  '/js/engine/schema.js',
  '/js/engine/supabase-adapter.js',
  '/js/engine/vault-layer.js',
  '/js/engine/words.js',
  '/js/features/auth/account-status.js',
  '/js/features/auth/action-page.js',
  '/js/features/auth/auth-service.js',
  '/js/features/auth/guest-transfer.js',
  '/js/features/auth/login-page.js',
  '/js/features/check/check-job.js',
  '/js/features/check/check-sheet.js',
  '/js/features/docs/docs-content.js',
  '/js/features/docs/docs-page.js',
  '/js/features/duplicates/dup-ignore.js',
  '/js/features/duplicates/duplicate-model.js',
  '/js/features/duplicates/duplicates-page.js',
  '/js/features/export/backup-crypto.js',
  '/js/features/export/backup-reminder.js',
  '/js/features/export/backup-settings.js',
  '/js/features/export/copy-clipboard.js',
  '/js/features/export/export-engine.js',
  '/js/features/export/export-sheet.js',
  '/js/features/export/formats/common.js',
  '/js/features/export/formats/copy.js',
  '/js/features/export/formats/csv.js',
  '/js/features/export/formats/html-bookmarks.js',
  '/js/features/export/formats/index.js',
  '/js/features/export/formats/json.js',
  '/js/features/export/formats/markdown.js',
  '/js/features/export/formats/opml.js',
  '/js/features/export/formats/page-render.js',
  '/js/features/export/formats/pdf.js',
  '/js/features/export/formats/print.js',
  '/js/features/export/formats/printable.js',
  '/js/features/export/formats/txt.js',
  '/js/features/export/formats/webpage.js',
  '/js/features/export/formats/xlsx.js',
  '/js/features/export/native-format.js',
  '/js/features/export/pdf-writer.js',
  '/js/features/export/zip-writer.js',
  '/js/features/history/history-page.js',
  '/js/features/import/backup-open.js',
  '/js/features/import/clipboard-suggest.js',
  '/js/features/import/import-backup.js',
  '/js/features/import/import-form.js',
  '/js/features/import/import-job.js',
  '/js/features/import/import-page.js',
  '/js/features/import/import-progress.js',
  '/js/features/import/import-review.js',
  '/js/features/import/import-sheet.js',
  '/js/features/import/native-import.js',
  '/js/features/import/parse-client.js',
  '/js/features/import/parsers.js',
  '/js/features/import/pdf-text.js',
  '/js/features/import/restore-popup.js',
  '/js/features/import/zip-reader.js',
  '/js/features/insights/activity-page.js',
  '/js/features/insights/stats-core.js',
  '/js/features/insights/stats-page.js',
  '/js/features/jobs/jobs-panel.js',
  '/js/features/legal/legal-page.js',
  '/js/features/library/domain-picker.js',
  '/js/features/library/fetch-missing.js',
  '/js/features/library/folder-actions.js',
  '/js/features/library/folder-page.js',
  '/js/features/library/folder-style.js',
  '/js/features/library/lib-prefs.js',
  '/js/features/library/library-page.js',
  '/js/features/library/link-actions.js',
  '/js/features/library/link-clip.js',
  '/js/features/library/link-row.js',
  '/js/features/library/merge-plan.js',
  '/js/features/library/pickers.js',
  '/js/features/library/recycle-bin-page.js',
  '/js/features/library/saved-later.js',
  '/js/features/library/saved-prefs.js',
  '/js/features/lock/account-confirm.js',
  '/js/features/lock/away-watch.js',
  '/js/features/lock/forgot-pin.js',
  '/js/features/lock/lock-actions.js',
  '/js/features/lock/lock-controller.js',
  '/js/features/lock/lock-screen.js',
  '/js/features/lock/pin-flow.js',
  '/js/features/lock/pin-pad.js',
  '/js/features/lock/pin-sheet.js',
  '/js/features/lock/security-popups.js',
  '/js/features/preview/preview-ctx.js',
  '/js/features/preview/preview-fullscreen.js',
  '/js/features/preview/preview-meta.js',
  '/js/features/preview/preview-model.js',
  '/js/features/preview/preview-page.js',
  '/js/features/preview/preview-queue.js',
  '/js/features/preview/preview-related.js',
  '/js/features/preview/preview-tabs.js',
  '/js/features/preview/report-flow.js',
  '/js/features/preview/sens-section.js',
  '/js/features/preview/video-gestures.js',
  '/js/features/preview/video-player.js',
  '/js/features/profile/banner-carousel.js',
  '/js/features/profile/country-picker.js',
  '/js/features/profile/image-crop.js',
  '/js/features/profile/profile-edit.js',
  '/js/features/profile/welcome-flow.js',
  '/js/features/public/legal-content.js',
  '/js/features/public/public-render.js',
  '/js/features/random/mini-card.js',
  '/js/features/random/random-filters.js',
  '/js/features/random/random-page.js',
  '/js/features/random/random-range.js',
  '/js/features/search/search-core.js',
  '/js/features/search/search-page.js',
  '/js/features/search/search-pages.js',
  '/js/features/search/search-store.js',
  '/js/features/settings/about-card.js',
  '/js/features/settings/account-card.js',
  '/js/features/settings/account-dialogs.js',
  '/js/features/settings/advanced-tools.js',
  '/js/features/settings/catalog.js',
  '/js/features/settings/controls.js',
  '/js/features/settings/custom-rows.js',
  '/js/features/settings/debug-log.js',
  '/js/features/settings/delete-account.js',
  '/js/features/settings/devices-sheet.js',
  '/js/features/settings/metadata-tester.js',
  '/js/features/settings/report-mail.js',
  '/js/features/settings/settings-page.js',
  '/js/features/settings/sync-picker.js',
  '/js/features/settings/tester-core.js',
  '/js/features/settings/tester-samples.js',
  '/js/features/settings/worker-status.js',
  '/js/features/share/share-model.js',
  '/js/features/share/share-page.js',
  '/js/features/shell/bin-card.js',
  '/js/features/shell/duplicates-card.js',
  '/js/features/shell/history-card.js',
  '/js/features/shell/hold-menu.js',
  '/js/features/shell/install-banner.js',
  '/js/features/shell/install-card.js',
  '/js/features/shell/offline-notice.js',
  '/js/features/shell/pages/menu-page.js',
  '/js/features/shell/pages/my-reports.js',
  '/js/features/shell/pages/not-found-page.js',
  '/js/features/shell/pages/profile-page.js',
  '/js/features/shell/pages/profile-thumbs.js',
  '/js/features/shell/pages/reactivate-page.js',
  '/js/features/shell/pages/stub-page.js',
  '/js/features/shell/routes.js',
  '/js/features/shell/settings-card.js',
  '/js/features/shell/shell-parts.js',
  '/js/features/shell/shell.js',
  '/js/features/shell/switch-account.js',
  '/js/features/shell/update-card.js',
  '/js/features/splash/splash-start.js',
  '/js/features/splash/splash.js',
  '/js/features/vault/lock-job.js',
  '/js/features/vault/share-notice.js',
  '/js/features/vault/unlock-card.js',
  '/js/features/vault/vault-code.js',
  '/js/features/vault/vault-flows.js',
  '/js/features/vault/vault-unlock.js',
  '/js/main.js',
  '/js/notfound.js',
  '/js/public.js',
  '/js/slow-start.js',
  '/js/ui/admin-badge.js',
  '/js/ui/admin-entry.js',
  '/js/ui/auto-motion.js',
  '/js/ui/browser-history-note.js',
  '/js/ui/confirm.js',
  '/js/ui/dock.js',
  '/js/ui/drag-select.js',
  '/js/ui/edge-fade.js',
  '/js/ui/empty-state.js',
  '/js/ui/flash-icon.js',
  '/js/ui/float-scroll.js',
  '/js/ui/global-drop.js',
  '/js/ui/icons.js',
  '/js/ui/image-menu.js',
  '/js/ui/img-fade.js',
  '/js/ui/keyed.js',
  '/js/ui/live.js',
  '/js/ui/lock-button.js',
  '/js/ui/long-press.js',
  '/js/ui/motion.js',
  '/js/ui/paged.js',
  '/js/ui/pick-tile.js',
  '/js/ui/popover.js',
  '/js/ui/pull-refresh.js',
  '/js/ui/refresh-button.js',
  '/js/ui/resize-box.js',
  '/js/ui/scroll-fade.js',
  '/js/ui/scroll-row.js',
  '/js/ui/secret-field.js',
  '/js/ui/sel-bar.js',
  '/js/ui/sel-guard.js',
  '/js/ui/select.js',
  '/js/ui/selection-bar.js',
  '/js/ui/settings-shortcut.js',
  '/js/ui/sheet.js',
  '/js/ui/shortcut-help.js',
  '/js/ui/skeleton.js',
  '/js/ui/smooth-details.js',
  '/js/ui/sticky-fade.js',
  '/js/ui/tag-input.js',
  '/js/ui/task-chip.js',
  '/js/ui/thumb.js',
  '/js/ui/toast.js',
  '/js/ui/tooltip.js',
  '/js/ui/touch-range.js',
  '/js/ui/unlock-burst.js',
  '/js/ui/virtual-list.js',
  '/js/workers/parse.worker.js',
  // END GENERATED
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // allSettled: one missing file must never make the whole update fail to install
    await Promise.allSettled(PRECACHE.map(async (url) => { const res = await fetch(new Request(url, { cache: 'reload' })); if (!res.ok) throw new Error(`precache ${url} ${res.status}`); await cache.put(url, await plain(res)); }));   // v2.7.3: not cache.add: it keeps the redirect flag of /index.html
    const libs = await caches.open(LIB_CACHE);
    await Promise.allSettled(FIREBASE_FILES.map((url) => libs.match(url).then((hit) => hit || libs.add(url))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, LIB_CACHE]);
    for (const k of await caches.keys()) if (!keep.has(k)) await caches.delete(k);
    await self.clients.claim();
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'SW_ACTIVATED', version: VERSION });
  })());
});

self.addEventListener('message', (event) => { if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting(); });

const isLib = (url) => url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/') || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

/**
 * v2.7.3 (owner console error: "The FetchEvent for /settings resulted in a network error response: a redirected response was used for a request whose redirect mode is not 'follow'").
 * Firebase Hosting has cleanUrls on, so it answers /index.html with a redirect to /. The install step fetched /index.html (redirects followed) and stored that answer, whose `redirected` flag stays
 * true in the cache. A page navigation has redirect mode "manual", and the browser refuses a redirected response for it, so every navigation answered from the saved shell failed (offline, slow
 * network, and the 3 s race). Fix: every response that is stored or handed to a navigation is first rebuilt as a plain response (same body, status and headers, `redirected` false).
 */
async function plain(res) {
  if (!res || !res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

/** v2.5.5 (owner: offline the app stayed on the splash). With Wi-Fi but no internet a request does not fail, it hangs, and every file of the app waited the full timeout one after the other
 *  (about 100 files in a chain of imports). Now: when the browser says it is offline, or a request timed out in the last 30 s, a saved copy is answered at once and refreshed in the background. */
let netBadUntil = 0;
async function networkFirst(request, cacheKey) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(cacheKey || request, { ignoreSearch: false });
  if (cached && ((self.navigator && self.navigator.onLine === false) || Date.now() < netBadUntil)) {
    fetch(request).then(async (res) => { if (res.ok) cache.put(cacheKey || request, await plain(res.clone())).catch(() => {}); }).catch(() => {});   // refresh quietly; the answer does not wait for it
    return plain(cached);
  }
  const network = fetch(request).then(async (res) => {
    // never cache an HTML page that answered a script/style request (hosting rewrite of a missing file)
    const type = res.headers.get('content-type') || '';
    const wrong = request.destination !== 'document' && /text\/html/.test(type) && ['script', 'style'].includes(request.destination);
    if (res.ok && !wrong) plain(res.clone()).then((copy) => cache.put(cacheKey || request, copy)).catch(() => {});
    return res;
  });
  if (!cached) return network;
  // with a cached copy, do not make the user wait longer than the timeout for a slow network
  return Promise.race([network, new Promise((resolve) => setTimeout(() => { netBadUntil = Date.now() + 30000; resolve(plain(cached)); }, NET_TIMEOUT_MS))]).catch(() => plain(cached));
}

/** v2.5.4: Documentation, Privacy and Terms are static pages of their own. They are kept under their OWN address (the app shell is kept under /index.html), network first like everything else.
 *  When offline and a page was never opened, a tiny page says so; it must NOT fall back to the app shell, which would send the person back here in a loop. */
const PUBLIC_PAGE = /^\/(docs(\/[a-z0-9-]+)?|privacy|terms|404)\/?$/;   // v2.5.5: /404 is a page of its own too
async function publicPage(request, url) {
  const key = url.pathname.replace(/\/$/, '');
  try { return await networkFirst(request, key); }
  catch {
    const hit = (await caches.match(key)) || (await caches.match(request));
    if (hit) return plain(hit);
    return new Response('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline - Linkivo</title><body style="font:16px/1.6 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 20px"><h1>You are offline</h1><p>This page was not saved on this device yet. Connect to the internet and open it once; after that it opens offline.</p><p><a href="/">Open Linkivo</a></p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(LIB_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === 'opaque') cache.put(request, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (isLib(url)) { event.respondWith(cacheFirst(request)); return; }
  if (url.origin !== self.location.origin) return;                 // Worker API, Firebase, anything else: straight to the network
  if (url.pathname === '/sw.js' || url.pathname.startsWith('/__/')) return;
  if (/^\/admin(\.html)?\/?$/.test(url.pathname)) return;   // v2.7.0: the admin panel is its own page, always from the network (never the app shell)
  if (request.mode === 'navigate' && PUBLIC_PAGE.test(url.pathname)) { event.respondWith(publicPage(request, url)); return; }   // v2.5.4: Documentation, Privacy, Terms are their own pages, not the app shell
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, '/index.html').catch(async () => (await plain(await caches.match('/index.html'))) || Response.error()));
    return;
  }
  event.respondWith(networkFirst(request));
});

// v2.7.2: a tap on the backup reminder notification opens (or focuses) the app
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => { const c = list.find((w) => 'focus' in w); return c ? c.focus() : self.clients.openWindow('/'); }));
});
