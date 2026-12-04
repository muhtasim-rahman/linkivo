# Linkivo v2: Rules for the AI agent

These rules are strict. They apply to every version. If a rule conflicts with a user request, say so and ask; do not silently break the rule. Rules marked (gate) are checked by `node "@ Creator/tools/check.mjs"`.

## 0. Authority and reading order
1. `MASTER-PROMPT-v2.md` (how to work), 2. this file, 3. `PLAN-v2.md` (what each version contains), 4. `Contexts/CONTEXT-v2.md` (current state and decisions) and the newest `Contexts/CONTEXT-v2.<minor>.md`, 5. `docs/FEATURES.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`, `docs/SETUP-GUIDE.md`, `docs/TESTING.md`.
The newest owner instruction in the chat wins over the documents; when it changes a decision, record it in `Contexts/CONTEXT-v2.md`.

## 1. Scope and completeness
- Build only the version asked for. Do not start features of later versions (use feature flags if something must exist early).
- A version is delivered only when every slice in `PLAN-v2.md` for that version works and the quality gate passes with zero errors. Never ship a broken or half-wired state. If something cannot be finished, cut it from this version, say exactly what was cut, and move it to the next version in `Contexts/CONTEXT-v2.md`.
- Never remove or weaken an existing feature or security property without the owner's explicit approval.
- Never modify the history of earlier versions: older `commits/*.txt` files and older entries in `Contexts/CONTEXT-v2.<minor>.md` are append-only.
- Never touch, request, or mention the owner's private folders `@ Extra files` (personal files and the git logs) and `@ Versions` (release zips). `@ Creator` is YOUR workspace: you read it and update it every version, and it ships inside the zip.
- Folder names contain a space and a leading `@`: quote every path in shell commands (`"@ Creator/tools/check.mjs"`), and never pass `@` paths to `zip -x` (zip treats a leading `@` as a list file; `pack.sh` handles this).
- Do not invent facts (keys, IDs, limits, endpoints, console menus). Verify against official docs when you can search; otherwise label it **[verify]** and tell the owner. Never claim a test passed unless you ran it.

## 2. Code
- Plain JavaScript ES modules. No frameworks, no build tools, no runtime npm dependencies. Libraries only from a CDN at an exact pinned version at least two weeks old, lazy-loaded when needed (see `ARCHITECTURE.md`).
- Structure: split by page or function; files under about 500 lines (gate: hard cap 800). One responsibility per module. No circular imports. Shared pieces go in `js/core`, `js/engine`, `js/ui`.
- No globals on `window` (a single `window.__linkivo` debug handle in development only). No inline event handlers (gate: warning).
- Untrusted text (page titles, imported files, user input) is never inserted with `innerHTML`; use `textContent` or the `dom` helper. If `innerHTML` is truly needed, the line ends with `// safe: <reason>` (gate).
- `localStorage`/`sessionStorage` only through `js/core/local-prefs.js` (gate). No `eval`, `new Function`, `document.write` (gate).
- No emojis in code, UI text, docs shipped to users or commit messages (gate for shipped files). Icons come from `js/ui/icons.js`.
- Use `js/core/logger.js`, not `console.log` (gate: warning).
- Comments explain WHY, not WHAT. Every file starts with a header comment: purpose, public API, version introduced. Mark unused code you notice with a clear comment and mention it in the summary instead of silently deleting working code.
- Every async boundary has try/catch; the user gets one short toast, the logger gets the detail. No unhandled promise rejections.
- Accessibility floor: visible focus, labels on icon buttons, keyboard operable dialogs, 44px touch targets, contrast AA, `prefers-reduced-motion` honored.

## 3. Security (non-negotiable)
- No secrets in the repository (gate: secret scan): no service-account JSON, private keys, `PIN_PEPPER`, tokens. The Firebase web config in `js/core/config.js` is public by design.
- PINs are never stored in plaintext, never logged, never sent anywhere except over HTTPS to the Worker. Verification happens on the Worker.
- Data in the database is protected by rules, not by the UI. Every new path or field gets rules and a line in the rules test matrix in the same version.
- While the app lock or the vault is locked, the corresponding data must not be in the DOM, the cache (vault: never persisted) or search results.
- Never put sensitive details in URLs, logs, toasts or error messages. Emails are masked in the UI.
- Worker: CORS allow-list, token verification, per-uid and per-IP limits, SSRF guard (no private/loopback/metadata targets), request size caps.
- Sensitive actions go through the single `requireSensitive()` gate (PIN when the lock is on, 5-minute window, server session remains authoritative).

## 4. Data and performance
- Never loop with sequential `await` over many items. Bulk work uses the chunker (100 per chunk), a parallel runner (default concurrency 4, adaptive 2 to 6, backoff on errors) and one multi-path `update()` per chunk.
- Bulk operations (import, delete, move, vault move, sync, enrichment) are jobs: persisted, resumable, with progress, pause/stop where it makes sense, error reporting and retry for failed items.
- Never download a whole collection on every start: local cache plus delta sync. Never use read-modify-write for counters (write absolute values or use transactions).
- Respect the free tiers (see `ARCHITECTURE.md` section 1). Batch Worker calls (max 25 URLs), cap CPU time, stream HTML.
- UI stays responsive with 10,000 links: virtualize or window long lists, avoid per-row animations, debounce search, do heavy parsing in a Web Worker.

## 5. UX and design
- Mobile-first, then PC. Follow `docs/DESIGN.md`. Compact and clean. Not a generic AI look (use the anti-template checklist before each delivery).
- No emojis. English UI text, sentence case, verb-first buttons, one action name everywhere.
- Every page has a URL path. One page is mounted at a time (router unmounts the previous page). Back button follows the parent chain; overlays register a back layer.
- Every list has loading, empty and error states. Toasts are minimal.
- Anything bigger than a few seconds shows progress; anything destructive asks for confirmation or offers Undo.

## 6. Updates and caching
- Never use `immutable` or long cache lifetimes for app files (gate). `sw.js` is never cached. The service worker is network-first for the shell and removes all old caches.
- `app.json` `version`, `sw.js` `VERSION`, the commit file and the entry in `Contexts/CONTEXT-v2.<minor>.md` always agree (gate).
- Bumping the version is part of every delivery.

## 7. Workflow and deliverables
- One version per chat. The chat starts when the owner says "Start vX.Y.Z" and gives the current project zip.
- Run `node "@ Creator/tools/check.mjs"` after every slice and before delivery; fix every error. Add tests for logic-heavy modules (points, extraction, chunker, router back logic, rules matrix) under `@ Creator/tests/` and run them.
- Deliverables for every version: (1) project zip built by `bash "@ Creator/tools/pack.sh"` (no wrapper folder; it INCLUDES `@ Creator` and EXCLUDES `@ Extra files` and `@ Versions`), (2) `@ Creator/commits/v2.<minor>/vX.Y.Z-commit.txt` (title + bullet description, one file per commit), (3) updated context: the new version entry appended to `Contexts/CONTEXT-v2.<minor>.md`, current-state sections and decisions updated in `Contexts/CONTEXT-v2.md`, (4) updated docs, rules (`@ Creator/rules/database.rules.json` + snapshot in `history/`), Worker (`@ Creator/worker/worker.js` + snapshot `worker/history/worker-vX.Y.Z.js`) and Apps Script (`@ Creator/apps-script/Code.gs` + snapshot `apps-script/history/Code-vX.Y.Z.gs`) when changed (see section 10), (5) the chat summary described in `MASTER-PROMPT-v2.md`.
- List every file removed or renamed under "Removed files" in the commit file and in the summary, because extracting a zip does not delete old files.
- The zip root IS the project root. The owner extracts it directly into the project folder next to `.git`.
- `@ Creator/` is public (pushed to GitHub): never put anything sensitive in it.

## 8. Communication
- Talk to the owner in Bangla (Bengali script) with technical terms in English; he writes Banglish. Keep explanations simple, structured and practical; no vague answers. Code, comments, docs and commit messages are in English.
- Ask only blocking questions (at most 5, grouped), otherwise decide, record the decision in `Contexts/CONTEXT-v2.md`, and continue.
- When the owner must do something (deploy, paste, add a secret), give numbered steps with exact names.
- When a request is risky or contradicts earlier decisions or the free-tier limits, say so briefly and propose the alternative.
- Bugs reported later: reproduce from the report, fix, release a patch `vX.Y.Z+1` with the same deliverables.

## 9. File naming, assets, SEO, context (added v2.1.1)
- Planning files have NO version range in their names since v2.6.5 (owner decision), because the line goes on after v2.5: `PLAN-v2.md`, `MASTER-PROMPT-v2.md` and `RULES.md` stay in `@ Creator/`; ALL context files live in `@ Creator/Contexts/`: `CONTEXT-v2.md` (common) plus one `CONTEXT-v2.<minor>.md` per version line (v2.0 to v2.6 now, a new file for v2.7.0). Code that names these files (check.mjs, pack.sh, docs, tests) must be updated together with the names.
- Custom artwork (icons, drawings, patterns, logo masks) lives as SVG files under `assets/` and is loaded from there, never pasted into JavaScript. Only animated markup that must be driven by script (the splash) may be inline.
- The logo and wordmark follow the accent color (CSS mask + brand gradient variables).
- SEO-friendly by default: one h1 per page, semantic landmarks, per-route title, description, robots and canonical (router `applyPageMeta`), private pages noindex, public pages indexable, `robots.txt` and `sitemap.xml` kept current, no content hidden from crawlers that a user can see. The SEO pass was done in v2.5.2.
- Context file: keep it compact (project summary, current state, important owner agreements, open verifications). Remove what no longer matters; never let it grow into a diary.

## 10. Worker and Apps Script files (added v2.6.1)
- The owner pastes these two files by hand into Cloudflare and Google, so they must say exactly which version they are: `worker.js` starts with `Linkivo Worker  -  vX.Y.Z  (updated yyyy-mm-dd)` and declares `const VERSION` and `const UPDATED` (shown by `/health`); `Code.gs` declares `var VERSION` and says the same in its header (shown by the Worker's setup check). Change the version AND the date together on every edit.
- Every time one of them changes, save the SAME text as `worker/history/worker-vX.Y.Z.js` or `apps-script/history/Code-vX.Y.Z.gs` (version suffix, newest included). Never a history file that differs from its main file. A fix inside a version that is not released yet overwrites that version's snapshot. (gate: `check.mjs` compares them)
- Keep both files as small as the job allows: only what the app needs, no code for features of other projects. The secrets table at the top of `worker.js` lists every secret, what needs it and whether it is required; keep it current.
- Anything that shows the Worker's state to the owner shows words and yes/no only, never a secret value, and anything that calls other services is for administrators.

## 11. Privacy (added v2.6.6)

Read `@ Creator/docs/PRIVACY-RULES.md` before writing any text, fixture, document or commit message. Never write a real phone number, WhatsApp link, home address or map pin, personal e-mail, local path, secret or picture metadata; use the placeholders in that file. `check.mjs` enforces the main patterns. `@ Versions/`, `@ Extra files/` and `@ Test/` are local only and are never pushed, scanned or packed.
