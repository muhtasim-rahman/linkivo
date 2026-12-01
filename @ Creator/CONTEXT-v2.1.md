# Linkivo v2.1: version entries (v2.1.x)

One entry per release of the v2.1 line, newest at the bottom. Common state, rules, owner agreements and decisions live in `CONTEXT-v2.x.md`. Entries are append-only (copied unchanged from `CONTEXT-v2.0_to_v2.5.md`, which is now a frozen archive).

## v2.1.2 Foundation fixes (2026-10-22) Status: COMPLETE (tested in jsdom, mocked-network Worker tests and headless Chromium against a local server; not tested on a phone, against live Firebase or the real network)
Summary: everything from the owner's v2.1.0 feedback list plus the metadata rebuild.
Files added/changed: `index.html` (splash, SEO head), `css/core/*`, `css/components/nav.css`, `feedback.css`, `css/pages/auth.css`, `settings.css`, `splash.css`; `js/core/{router,page-meta,update,install,input-guards,appearance,worker-client,app-info}.js`; `js/ui/{pull-refresh,popover,empty-state,icons}.js`; `js/features/{splash,shell,auth,settings}`; `assets/art/*`, `assets/brand/logo-mark.svg`, `logo-tile.svg`; `robots.txt`, `sitemap.xml`; Worker; tests (`v212.test.mjs`, worker, ui-smoke); renamed planning files.
Decisions: D-050 to D-059. Verified facts: see above.
Owner actions: pending (see commit file).
Known issues: the OS-level splash of an installed app (white background and icon) appears before our splash and cannot be removed by a web page. Metadata results for protected sites depend on the live services (see open verifications). Terms, Privacy and Docs are still stubs.
Next: v2.2.0 Library and import.

## v2.1.3 Polish and metadata rescue (2026-10-23) Status: COMPLETE (tested in jsdom with fake network: 114 tests; NOT opened in a real browser, on a phone, against live Firebase or the live Worker)
Summary: sidebar redesign and compact UI, bottom-bar animation, splash (full by default, no grid, faster first paint), in-app pull-to-refresh layout, ticket install banner, separate developer section, mobile settings category bar, Menu quick settings, tooltips and long-press names, image right-click menu with selectable text, rate-limited password reset, uniform theme switch, device-side metadata rescue with a title-and-favicon floor, outdated-Worker warning.
Files added: `js/ui/tooltip.js`, `js/ui/image-menu.js`, `js/core/meta-fallback.js`, `js/core/send-limit.js`, `js/features/splash/splash-start.js`, `css/components/tooltip.css`, `@ Creator/tests/v213.test.mjs`, `@ Creator/worker/history/worker-v2.1.3.js`.
Files changed: index.html, css (tokens, base, layout, buttons, forms, feedback, nav, settings, pages, splash), router, boot, main, appearance, input-guards, worker-client, auth-service, login-page, shell, shell-parts, routes, install-banner, menu-page, settings (catalog, controls, custom-rows, about-card, settings-page), popover, pull-refresh, Worker (version only), docs.
Decisions: D-060 to D-067. Verified facts: Microlink 25 per day, Dub, Jina (see above).
Owner actions: pending (see commit file): paste the new worker.js, deploy, hard reload, run the checklist.
Known issues: native pull-to-refresh suppression, Android long-press text selection with the menu block, the View Transition cross-fade and the real appearance of the sidebar, bar and banner could only be checked in jsdom and by reading CSS. iOS Safari does not send the contextmenu event, so image long-press shows no menu there.
Next: v2.2.0 Library and import.

## v2.1.4 Fixes to v2.1.3 (2026-10-23) Status: COMPLETE (tested in jsdom with fakes: 125 tests; NOT opened in a real browser or on a phone)
Summary: (1) splash used the device theme instead of the stored one (dark splash in light mode); (2) pull-to-refresh redesigned, the loading ring no longer flies back up after release; (3) bottom-bar ring no longer overlaps the Menu icon on long moves and the Import button now shows when it is the current page; (4) the collapsed sidebar shows its logo again.
Files changed: index.html (inline appearance script), css/components/nav.css, css/components/feedback.css, js/features/shell/shell.js, js/ui/pull-refresh.js, version files, docs, tests (v212 pull curve, ui-smoke ring variables, v213 CSS contract), new `@ Creator/tests/v214.test.mjs`.
Decisions: D-068 to D-070. Worker unchanged (2.1.3). No rules change.
Owner actions: deploy hosting, hard reload; the Worker paste from v2.1.3 is still pending if not done yet.
Known issues: pull-to-refresh feel (resistance, thresholds) and the ring timing can only be judged on a phone; tune THRESHOLD, HOLD, MAX in js/ui/pull-refresh.js and the 230/380 ms values in shell.js if needed.
Next: v2.2.0 Library and import.
