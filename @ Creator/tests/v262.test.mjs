// v2.6.2 (owner round): pure logic and DOM behaviour of the new pieces. Nothing here touches a network. Real-device behaviour (touch drag, fullscreen, Android notice, clipboard) is listed in TESTING.md as owner tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom, tick } from './helpers/dom-env.mjs';
import { createRulesEngine } from './helpers/rules-eval.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url)), root = path.join(dir, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
setupDom();
const imp = (p) => import('../../' + p);

test('sheet drag: the scrim fades while the sheet goes down, and a pull up is a short rubber band', async () => {
  const { scrimOpacity, pullUp, dragOutcome } = await imp('js/ui/sheet.js');
  assert.equal(scrimOpacity(0, 400), 1); assert.ok(scrimOpacity(180, 400) < 0.55 && scrimOpacity(180, 400) > 0.4); assert.equal(scrimOpacity(400, 400), 0); assert.equal(scrimOpacity(9999, 400), 0); assert.equal(scrimOpacity(10, 0) <= 1, true);
  assert.equal(pullUp(0), 0); assert.ok(pullUp(40) < 40 && pullUp(40) > 0, 'moves less than the finger'); assert.equal(pullUp(1000), 44, 'never more than 44px');
  assert.equal(typeof dragOutcome, 'function');
  const css = read('css/components/sheet.css'); assert.match(css, /\.overlay::before \{[^}]*var\(--scrim-o, 1\)/); assert.match(css, /\.sheet::after \{[^}]*top: calc\(100% - 1px\)/);
  const js = read('js/ui/sheet.js'); assert.match(js, /pointerdown: \(e\) => \{ if \(e\.target === overlay/, 'a touch outside closes it at once'); assert.doesNotMatch(js, /overlay\.style\.opacity = String\(Math\.max\(0\.35/);
  assert.match(read('js/ui/popover.js'), /pointerdown: \(e\) => \{ e\.preventDefault\(\); close\(true\); \}/, 'menu: first touch outside closes it, a shield swallows the click after');
});

test('virtual list: a repaint keeps the picture element (no blink) and sameItem compares by id or heading', async () => {
  const { createVirtualList, sameItem } = await imp('js/ui/virtual-list.js');
  assert.equal(sameItem({ id: 'a' }, { id: 'a', x: 1 }), true); assert.equal(sameItem({ id: 'a' }, { id: 'b' }), false); assert.equal(sameItem({ head: 'Today' }, { head: 'Today' }), true); assert.equal(sameItem(null, { id: 'a' }), false);
  const host = document.createElement('div'); document.body.appendChild(host);
  const scroller = document.createElement('div'); document.body.appendChild(scroller);
  const items = [{ id: 'a' }, { id: 'b' }]; let sel = false;
  const render = (it) => { const row = document.createElement('div'); row.className = 'row' + (sel ? ' is-on' : ''); const t = document.createElement('span'); t.className = 'thb'; row.appendChild(t); return row; };
  Object.defineProperty(scroller, 'clientHeight', { value: 600 });   // jsdom has no layout: give the scroller a height so rows are "in view"
  const vl = createVirtualList({ scroller, rowHeight: 60, render, gap: 0 }); host.appendChild(vl.el); vl.setItems(items);
  await tick(30);
  const before = [...host.querySelectorAll('.thb')]; assert.ok(before.length >= 1, 'rows are drawn');
  sel = true; vl.refresh(); await tick(5);
  const after = [...host.querySelectorAll('.thb')];
  assert.equal(after.length, before.length); assert.ok(after.every((n, i) => n === before[i]), 'the SAME .thb elements: the thumbnail is not created again');
  assert.ok([...host.querySelectorAll('.row')].every((r) => r.classList.contains('is-on')), 'but the row itself shows the new state');
  vl.destroy();
});

test('undo stack: Ctrl+Z restores a delete, Ctrl+Shift+Z deletes again, one entry is never undone twice', async () => {
  const U = await imp('js/core/undo-stack.js'); U.clearUndo();
  const log = []; const e1 = U.pushUndo({ label: 'deleted 2 links', undo: async () => log.push('undo1'), redo: async () => log.push('redo1') });
  U.pushUndo({ label: 'deleted folder "X"', undo: async () => log.push('undo2'), redo: async () => log.push('redo2') });
  assert.equal(U.undoDepth(), 2);
  assert.equal(await U.undoLast(), true); assert.deepEqual(log, ['undo2']);
  assert.equal(await U.redoLast(), true); assert.deepEqual(log, ['undo2', 'redo2']);
  assert.equal(await U.undoEntry(e1), true); assert.equal(await U.undoEntry(e1), false, 'the toast Undo and Ctrl+Z share one entry');
  U.clearUndo(); assert.equal(await U.undoLast(), false); assert.equal(await U.redoLast(), false);
  const shell = read('js/features/shell/shell.js'); assert.match(shell, /keys: 'mod\+z'/); assert.match(shell, /keys: 'mod\+shift\+z'/); assert.match(shell, /keys: 'mod\+y'/);
  assert.match(read('js/features/library/link-actions.js'), /pushUndo\(\{ label: `deleted \$\{plural\(ids\.length, 'link'\)\}`/); assert.match(read('js/features/library/folder-actions.js'), /pushUndo\(\{ label: `deleted folder/);
});

test('points v2.6.2: the stepper moves by 20 and updates in place; a blocked link is 0 and both buttons are disabled; no toast for one link', async () => {
  const { pointsStepper, bulk } = await imp('js/features/library/link-actions.js');
  let l = { id: 'l1', pt: 100 }; const subs = [];
  const engine = { getLink: () => l, listLinks: () => [l], subscribe: (f) => { subs.push(f); return () => {}; }, updateLinks: async (ids, fn) => { l = { ...l, ...fn(l) }; for (const f of subs) f({ type: 'change', links: ['l1'] }); } };
  document.getElementById('toast-host')?.replaceChildren();   // toasts of the tests before this one
  const st = pointsStepper(engine, 'l1'); document.body.appendChild(st);
  assert.equal(st.querySelector('.pts-n').textContent, '100');
  st.querySelector('[aria-label="Point up"]').click(); await tick(10); assert.equal(st.querySelector('.pts-n').textContent, '120', 'the number changes right there');
  st.querySelector('[aria-label="Point down"]').click(); await tick(10); st.querySelector('[aria-label="Point down"]').click(); await tick(10); assert.equal(st.querySelector('.pts-n').textContent, '80');
  assert.equal(document.querySelectorAll('.toast').length, 0, 'no toast: the stepper itself is the feedback');
  l = { id: 'l1', pt: 0, bl: true }; st.paint(); assert.equal(st.querySelector('.pts-n').textContent, '0'); assert.ok(st.querySelector('[aria-label="Point up"]').disabled && st.querySelector('[aria-label="Point down"]').disabled, 'blocked from Random: no points up or down');
  l = { id: 'l1', pt: 1000 }; st.paint(); assert.ok(st.querySelector('[aria-label="Point up"]').disabled, 'cap'); assert.ok(!st.querySelector('[aria-label="Point down"]').disabled);
  assert.equal(typeof bulk.like, 'function');
  const m = read('js/features/library/link-actions.js'); assert.match(m, /quiet === true \|\| \(quiet === null && patches\.size === 1\)/);
});

test('security gate: 3 minutes, the app PIN is remembered only in memory for the window and forgotten on reset', async () => {
  const G = await imp('js/core/security-gate.js'); G.resetSecurityGate();
  assert.equal(G.GATE_MS, 180000); assert.equal(G.verifiedPin(), null);
  G.markSecurityVerified('123456'); assert.equal(G.verifiedPin(), '123456'); assert.equal(G.securityVerifiedRecently(G.GATE_MS), true);
  G.markSecurityVerified('abc'); assert.equal(G.verifiedPin(), null, 'not a PIN: never kept'); G.markSecurityVerified('4321'); G.forgetVerifiedPin(); assert.equal(G.verifiedPin(), null, 'used: gone');
  G.markSecurityVerified('4321'); const real = Date.now; Date.now = () => real() + 181000; assert.equal(G.verifiedPin(), null, 'window over: gone'); Date.now = real;
  G.markVaultVerified(); assert.equal(G.vaultVerifiedRecently(), true); G.resetSecurityGate(); assert.equal(G.vaultVerifiedRecently(), false);
  const sp = read('js/features/lock/security-popups.js'); assert.match(sp, /openFolderLock/); assert.match(sp, /ensureVaultOpen\(\{ title: 'Enter your folder lock code' \}\)/);
});

test('folder lock setup: two steps, no second app PIN, Start over in the confirm step, share notice only once, normal-theme turn-off popup', async () => {
  const f = read('js/features/vault/vault-flows.js'); const i = f.indexOf('export async function setupVaultFlow'); const body = f.slice(i, f.indexOf('export async function changeVaultCodeFlow'));
  assert.match(body, /Step 1 of 2/); assert.match(body, /Step 2 of 2/); assert.ok(body.indexOf('stageCreate') < body.indexOf("'Choose a symbol'"), 'code first, then the symbol'); assert.match(body, /verifiedPin\(GATE_MS\)/);
  assert.ok(body.indexOf("vaultCall('/vault/set'") > body.indexOf('Step 2 of 2'), 'nothing is saved before the last step');
  const P = await imp('js/features/lock/pin-flow.js'); assert.equal(typeof P.PAD_BACK, 'string'); assert.match(read('js/features/lock/pin-flow.js'), /back: 'Start over'/);
  const sp = read('js/features/lock/security-popups.js'); assert.match(sp, /false, \(\) => guard\(async \(\) => \{ if \(await setupVaultFlow\(\)\)/, 'turning folder lock on does not call requireSensitive again');
  const prefs = (await imp('js/core/local-prefs.js')).prefs; prefs.remove('meta.shareVaultAsked'); prefs.set('meta.share', true); prefs.set('meta.shareVault', true);
  const { offerShareVault: showShareNotice } = await imp('js/features/vault/share-notice.js'); const first = showShareNotice();   // v2.6.3: renamed; with the locked-folder sharing ON it is the same one-time notice assert.ok(first && typeof first.then === 'function'); await tick(5);
  assert.equal(prefs.get('meta.shareVaultAsked', false), true, 'remembered'); assert.equal(await showShareNotice(), false, 'asked once: never again after off and on');
  document.querySelectorAll('.overlay').forEach((n) => n.remove());
});

test('settings: a switch with `needs` shows OFF and disabled while its parent is off, keeps its own value, and is gone from the skip-saved setting', async () => {
  const { setSession } = await imp('js/core/session.js'); setSession({ mode: 'guest', user: null });
  const { CATALOG } = await imp('js/features/settings/catalog.js'); const { renderControl } = await imp('js/features/settings/controls.js'); const prefs = (await imp('js/core/local-prefs.js')).prefs;
  const e = CATALOG.find((x) => x.id === 'shareVault'); assert.deepEqual(e.needs, { key: 'meta.share', default: true });
  prefs.set('meta.share', true); prefs.set('meta.shareVault', true);
  const node = renderControl(e); document.body.appendChild(node); const sw = () => node.querySelector('[role="switch"]');
  assert.equal(sw().getAttribute('aria-checked'), 'true');
  prefs.set('meta.share', false); await tick(10); assert.equal(sw().getAttribute('aria-checked'), 'false', 'shows off'); assert.equal(sw().disabled, true, 'disabled'); sw().click(); assert.equal(prefs.get('meta.shareVault', true), true, 'its own value is untouched');
  prefs.set('meta.share', true); await tick(10); assert.equal(sw().getAttribute('aria-checked'), 'true', 'back as it was'); assert.equal(sw().disabled, false);
  assert.equal(CATALOG.find((x) => x.id === 'impDedupe'), undefined, 'skip links already saved: removed');
  const L = await imp('js/features/library/lib-prefs.js'); assert.equal(L.LIB_DEFAULTS ? L.LIB_DEFAULTS[L.LIB.impDedupe] : false, false); assert.equal(L.LIB.impIcons && true, true);
  assert.match(read('js/features/import/import-form.js'), /dedupe: false,/);
  const lay = read('js/features/settings/catalog.js'); assert.match(lay, /library: \['libView', 'folderView', 'libSort', 'gridCols', 'openIn', 'openTarget', 'uiThumbs', 'blurSensitive'/);   // v2.6.6: openTarget joined the list
});

test('sensitive lists: whole-word matching, domains with sub-domains, safe overrides, report counting, refresh', async () => {
  const S = await imp('js/core/sensitive-lists.js'); const { prefs } = await imp('js/core/local-prefs.js'); prefs.remove('sensitive.safe'); prefs.remove('sensitive.lists');
  assert.deepEqual(S.parseEntries({ 0: 'A.com', 1: 'v:Gore', 2: 'a.com', 3: '', 4: 7 }), { a: ['a.com'], v: ['gore'] }); assert.deepEqual(S.parseEntries('x.com, v:y\nz').a, ['x.com', 'z']);
  const m = S.buildMatcher({ domains: ['bad.com', 'v:shock.net'], words: ['porn', 'v:gore', 'nude photos', 'পর্ন'] });
  assert.equal(m.hostFlags('www.bad.com'), 'a'); assert.equal(m.hostFlags('cdn.x.bad.com'), 'a', 'sub-domains match'); assert.equal(m.hostFlags('notbad.com'), '', 'a longer name is a different site'); assert.equal(m.hostFlags('shock.net'), 'v');
  assert.equal(m.textFlags('Free PORN here'), 'a'); assert.equal(m.textFlags('pornography'), '', 'whole words only'); assert.equal(m.textFlags('Sussex cocktail'), ''); assert.equal(m.textFlags('Nude   photos'), 'a', 'phrases, any spacing'); assert.equal(m.textFlags('gore and porn'), 'av'); assert.equal(m.textFlags('বাংলা পর্ন ভিডিও'), 'a', 'Bangla words');
  assert.equal(S.flagsOf({ url: 'https://www.pornhub.com/x', title: 'a' }), 'a'); assert.equal(S.flagsOf({ url: 'https://example.com/a', title: 'Sussex weather' }), ''); assert.equal(S.flagsOf({ url: 'https://example.com/xxx-movies', title: 'm' }), 'a', 'words of the address count'); assert.equal(S.flagsOf({ url: 'https://example.com/', title: 'x', fl: 'v' }), 'v', 'the Worker flag counts');
  const l = { url: 'https://pornhub.com/q?utm_source=x', title: 't' }; assert.equal(S.sensKey(l.url), S.sensKey('https://www.pornhub.com/q')); assert.match(S.sensKey(l.url), /^[a-z0-9]{6,16}$/); assert.notEqual(S.sensKey('https://a.com/1'), S.sensKey('https://a.com/2'));
  assert.equal(S.isSensitiveLink(l), true); S.markSafeLocal(l); assert.equal(S.isSensitiveLink(l), false, 'Not a sensitive URL: applied at once');
  const written = []; const mk = (n, fail) => ({ get: async () => n, update: async (m) => { if (fail) throw new Error('denied'); written.push(m); } });
  const l2 = { url: 'https://adult.example/x', title: 'a' };
  let r = await S.reportNotSensitive({ link: l2, adapter: mk(0), uid: 'u1' }); assert.deepEqual([r.local, r.sent, r.shared], [true, true, false]); const key = S.sensKey(l2.url);
  assert.deepEqual(written[0], { [`sensitiveReports/${key}/by/u1`]: true, [`sensitiveReports/${key}/n`]: 1 });
  const l3 = { url: 'https://adult.example/y', title: 'a' }; r = await S.reportNotSensitive({ link: l3, adapter: mk(4), uid: 'u9' }); assert.equal(r.shared, true, 'the 5th report adds it to the shared whitelist'); assert.ok(written.some((m) => m[`sensitiveSafe/${S.sensKey(l3.url)}`] === true));
  r = await S.reportNotSensitive({ link: { url: 'https://adult.example/z' }, adapter: mk(0, true), uid: 'u1' }); assert.deepEqual([r.local, r.sent], [true, false], 'a denied or offline report still keeps the local choice');
  r = await S.reportNotSensitive({ link: { url: 'https://adult.example/g' } }); assert.deepEqual([r.local, r.sent], [true, false], 'a guest: this device only');
  const calls = []; const fetchFn = async (u) => { calls.push(u); return { ok: true, json: async () => (u.includes('sensitiveLists') ? { domains: ['newbad.org'], words: ['v:newword'] } : { abc12345: true, bad: 1 }) }; };
  let rr = await S.refreshLists({ fetchFn, force: true }); assert.equal(rr.ok, true); assert.equal(S.flagsOf({ url: 'https://newbad.org/', title: 'x' }), 'a', 'a list entry added in the database works without a new release'); assert.equal(S.flagsOf({ url: 'https://q.com', title: 'a newword b' }), 'v');
  rr = await S.refreshLists({ fetchFn }); assert.equal(rr.cached, true, 'at most every 12 hours'); rr = await S.refreshSafe({ fetchFn, force: true }); assert.equal(rr.count, 1, 'only valid keys with true');
  assert.match(calls[0], /\/sensitiveLists\.json$/);
  assert.match(read('js/features/preview/preview-page.js'), /class: 'pv-veil'/); assert.match(read('js/features/preview/preview-tabs.js'), /Not a sensitive URL/);
  const css = read('css/core/base.css'); assert.doesNotMatch(css, /scale\(1\.\d/, 'no zoom in the blur rules'); assert.match(css, /\.thb\[data-sx\] \.thb-img/);
});

test('sensitive lists: the seed has only valid, lower case entries, the console import file matches it, nothing is duplicated', async () => {
  const { SEED_DOMAINS, SEED_WORDS } = await imp('js/core/sensitive-seed.js');
  for (const d of SEED_DOMAINS) assert.match(d, /^(v:)?[a-z0-9.-]+\.[a-z]{2,}$/, d);
  for (const w of SEED_WORDS) assert.ok(w === w.toLowerCase() && w.length <= 80 && w.trim() === w, w);
  assert.equal(new Set(SEED_DOMAINS).size, SEED_DOMAINS.length, 'no duplicate domain'); assert.equal(new Set(SEED_WORDS).size, SEED_WORDS.length, 'no duplicate word');
  assert.ok(SEED_DOMAINS.length >= 90 && SEED_WORDS.length >= 120);
  const file = JSON.parse(read('@ Creator/data/sensitive-lists.json')); assert.deepEqual(file.domains, SEED_DOMAINS); assert.deepEqual(file.words, SEED_WORDS);
});

test('rules v2.6.2: sensitiveLists is read-only, reports are one vote per person, the whitelist needs 5 reports', () => {
  const R = createRulesEngine(JSON.parse(read('@ Creator/rules/database.rules.json'))); const NOW = 1_800_000_000_000, as = (auth, data) => ({ auth, now: NOW, data }), u1 = { uid: 'u1' }, u2 = { uid: 'u2' }, anon = null;
  assert.equal(R.read('sensitiveLists', as(anon, {})), true, 'public read (guests too)'); assert.equal(R.write('sensitiveLists/domains/0', 'x.com', as(u1, {})), false, 'nobody can write the lists from the app'); assert.equal(R.read('sensitiveSafe', as(anon, {})), true);
  const K = 'abc12345';
  assert.equal(R.write(`sensitiveReports/${K}/by/u1`, true, as(u1, {})), true, 'own vote'); assert.equal(R.write(`sensitiveReports/${K}/by/u2`, true, as(u1, {})), false, 'not for someone else'); assert.equal(R.write(`sensitiveReports/${K}/by/u1`, true, as(u1, { sensitiveReports: { [K]: { by: { u1: true }, n: 1 } } })), false, 'one vote only');
  assert.equal(R.write(`sensitiveReports/${K}/by/u1`, true, as(anon, {})), false, 'guests can not report to the server');
  // the counter and the vote are written together (one multi-path update); the evaluator judges the merged record
  const vote = (who, n, data) => R.update({ [`sensitiveReports/${K}/by/${who.uid}`]: true, [`sensitiveReports/${K}/n`]: n }, as(who, data));
  assert.equal(vote(u1, 1, {}), true, 'first vote: n = 1 together with the vote');
  assert.equal(vote(u1, 3, {}), false, 'n can not jump by 2');
  assert.equal(R.update({ [`sensitiveReports/${K}/n`]: 1 }, as(u1, {})), false, 'n without the person\'s own vote is refused');
  assert.equal(vote(u2, 3, { sensitiveReports: { [K]: { n: 2, by: { u1: true } } } }), true, 'a second person: 2 -> 3 with their own vote');
  assert.equal(vote(u1, 3, { sensitiveReports: { [K]: { n: 2, by: { u1: true } } } }), false, 'the same person can not push the counter again');
  assert.equal(R.read(`sensitiveReports/${K}`, as(u1, { sensitiveReports: { [K]: { n: 3 } } })), false, 'the votes are not readable by users'); assert.equal(R.read(`sensitiveReports/${K}/n`, as(u1, { sensitiveReports: { [K]: { n: 3 } } })), true, 'the count is');
  assert.equal(R.read(`sensitiveReports/${K}`, as(u1, { admins: { u1: true }, sensitiveReports: { [K]: { n: 3 } } })), true, 'admins read all');
  assert.equal(R.write(`sensitiveSafe/${K}`, true, as(u1, { sensitiveReports: { [K]: { n: 4 } } })), false, '4 reports: not yet'); assert.equal(R.write(`sensitiveSafe/${K}`, true, as(u1, { sensitiveReports: { [K]: { n: 5 } } })), true, '5 reports: yes');
  assert.equal(R.write(`sensitiveSafe/${K}`, true, as(u2, { admins: { u2: true } })), true, 'an admin can always'); assert.equal(R.write(`sensitiveSafe/${K}`, false, as(u1, { sensitiveReports: { [K]: { n: 9 } } })), false, 'only true'); assert.equal(R.write('sensitiveSafe/BAD KEY', true, as(u1, { sensitiveReports: { 'BAD KEY': { n: 9 } } })), false, 'key format');
});

test('recycle bin, folder page, jobs popup, search: the owner round is in the source', () => {
  const bin = read('js/features/library/recycle-bin-page.js'); assert.match(bin, /class: 'icon-btn is-sm bin-del'/); assert.match(bin, /purgeOne/); assert.match(bin, /selecting: false/); assert.match(bin, /bin-titles/);
  const fp = read('js/features/library/folder-page.js'); assert.match(fp, /class: 'fp-top'/); assert.match(fp, /TOP_AT = 700/); /* v2.6.5: one limit, 700px */ assert.match(read('css/pages/library.css'), /\.fp-head \{ position: sticky; top: 0;/);
  const jp = read('js/features/jobs/jobs-panel.js'); assert.doesNotMatch(jp, /Keep going in the background'/); assert.match(jp, /jobs-empty-t/); assert.match(read('css/components/feedback.css'), /\.jobs-empty \{ display: grid/); assert.doesNotMatch(read('css/pages/pages.css'), /^\.jobs-/m);
  const sp = read('js/features/search/search-page.js'); assert.match(sp, /'\/settings\/recycle-bin'/); assert.match(sp, /onSearchTab/);
  const pk = read('css/components/kit.css'); assert.doesNotMatch(pk, /\.pk\.is-selecting \.pk-box, \.pk\.is-on \.pk-box/); assert.match(pk, /\.pk\.is-corner \.pk-box \{ width: 18px/);
  assert.match(read('css/pages/splash.css'), /\.sp-expand \{[^}]*background: var\(--bg\)/);
  assert.match(read('css/components/kit.css'), /\.srow-btn \{ position: relative; top: -2px;/);
  assert.match(read('css/components/toast.css'), /html\[data-pv='random'\] \.toast-host/);
});

test('preview + random: suggested tab, side column hide/show, open in new tab first, previous random, block goes to next', () => {
  const pv = read('js/features/preview/preview-page.js'); assert.match(pv, /relTab\(\) \? \['related'\] : \[\]/); assert.match(pv, /K_SIDE/); assert.match(pv, /pv-tab-open/); assert.match(pv, /emb\.onBlocked/); assert.match(read('js/features/preview/preview-fullscreen.js'), /requestFullscreen/); assert.match(pv, /mq\('\(pointer: coarse\)'\)/, 'v2.6.3: the plan decides (installed phone app: no button; phone browser: real fullscreen)');
  const rp = read('js/features/random/random-page.js'); assert.match(rp, /Previous random link/); assert.doesNotMatch(rp, /rnd-fab-open/); /* v2.6.3 (owner): no open in new tab in the floating group */ assert.match(rp, /trail\.length = 0/); assert.match(rp, /onBlocked: \(\) => next\(\)/);
  assert.match(read('css/pages/preview.css'), /\.pv\.side-collapsed \.pv-main/);
});

test('check link: one link runs in the background (no popup); several open a popup that closes itself 3 s after a clean finish', () => {
  const c = read('js/features/check/check-sheet.js'); assert.match(c, /live\.length === 1/); assert.match(c, /AUTO_CLOSE_S = 5/); assert.match(c, /setInterval\(\(\) => \{ left -= 1;/); /* v2.6.3: counts 5 to 1 on the Done button */
});

test('gen-sensitive --check agrees with the seed', async () => {
  const { spawnSync } = await import('node:child_process'); const r = spawnSync(process.execPath, [path.join(root, '@ Creator/tools/gen-sensitive.mjs'), '--check']); assert.equal(r.status, 0, String(r.stdout));
});
