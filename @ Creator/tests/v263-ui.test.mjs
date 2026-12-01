// v2.6.3 (owner round): slices B, D, E, F, G. Pure logic and DOM behaviour; nothing touches a network. Real-device behaviour (floating scrollbar drag, real fullscreen, touch layouts,
// the lock screen on a phone, animations) is listed in the owner test checklist.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom, tick } from './helpers/dom-env.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url)), root = path.join(dir, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
setupDom();
const imp = (p) => import('../../' + p);

test('B: folder cards are folder-shaped, the color follows the accent when the folder has none', async () => {
  const { colorOf, followsAccent, ACCENT_COLOR, DEFAULT_COLOR, folderTile } = await imp('js/features/library/folder-style.js');
  assert.equal(DEFAULT_COLOR, ''); assert.equal(followsAccent({ color: '' }), true); assert.equal(followsAccent({ color: '#16a34a' }), false);
  assert.equal(colorOf({ color: '' }), ACCENT_COLOR); assert.equal(colorOf({ color: '#16a34a' }), '#16a34a'); assert.equal(colorOf(null), ACCENT_COLOR);
  assert.ok(folderTile({ color: '', icon: 'folder' }, 40).classList.contains('is-accent')); assert.ok(!folderTile({ color: '#16a34a', icon: 'folder' }, 40).classList.contains('is-accent'));
  const p = read('js/features/library/pickers.js'); assert.match(p, /\[\['', 'Accent \(follows your accent color\)'\], \.\.\.FOLDER_COLORS\]/);
  const css = read('css/pages/library.css'); for (const c of ['.fd-back', '.fd-sheet', '.fd-front', '.fd-row', '.fd-mini']) assert.ok(css.includes(c), c);
  assert.match(css, /\.lib-add \{ background: var\(--accent-strong\)/);
  const lp = read('js/features/library/library-page.js'); assert.match(lp, /createAndOpen/); assert.match(lp, /router\.navigate\(`\/folder\/\$\{f\.id\}`\)/); assert.match(lp, /n > 0 && h\('i', \{ class: 'fd-sheet s1' \}\)/);
});

test('B: card layout for small screens, with the one-or-two setting', async () => {
  const { cardLayout, CARD_HEIGHT, CARD_MIN_WIDTH } = await imp('js/features/library/link-row.js');
  assert.deepEqual(cardLayout('1', false), { height: CARD_HEIGHT, minW: CARD_MIN_WIDTH, cover: 104 }, 'larger screens unchanged');
  assert.deepEqual(cardLayout('2', false), { height: CARD_HEIGHT, minW: CARD_MIN_WIDTH, cover: 104 }, 'the setting is only for small screens');
  const one = cardLayout('1', true), two = cardLayout('2', true);
  assert.ok(one.height > CARD_HEIGHT && one.cover > 104, 'one wide card: taller picture'); assert.ok(one.minW >= 480, 'one column');
  assert.ok(two.minW <= 160, 'two columns fit a 360px phone: 2 x 140 + gaps'); assert.equal(two.height, CARD_HEIGHT);
  const { CATALOG } = await imp('js/features/settings/catalog.js'); const e = CATALOG.find((x) => x.id === 'gridCols'); assert.ok(e && e.default === '2' && e.options.length === 2   /* v2.6.4: two per row by default */);
  const { LIB, LIB_DEFAULTS } = await imp('js/features/library/lib-prefs.js').catch(() => ({})); if (LIB) assert.equal(LIB.gridCols, 'lib.gridCols');
});

test('B: selecting patches rows in place (no rebuild, no flicker): link rows, pick tiles', async () => {
  const { patchRowSelection } = await imp('js/features/library/link-row.js'); const { syncPick } = await imp('js/ui/pick-tile.js');
  const row = document.createElement('div'); row.className = 'lrow'; const box = document.createElement('button'); box.className = 'lcheck'; row.appendChild(box);
  patchRowSelection(row, { selecting: true, selected: true });
  assert.ok(row.classList.contains('is-selecting') && row.classList.contains('is-selected')); assert.equal(box.getAttribute('aria-checked'), 'true'); assert.equal(box.getAttribute('tabindex'), '0');
  const same = row.querySelector('.lcheck'); patchRowSelection(row, { selecting: false, selected: false }); assert.equal(row.querySelector('.lcheck'), same, 'the same element stays'); assert.ok(!row.classList.contains('is-selected'));
  const pk = document.createElement('span'); pk.className = 'pk'; const b = document.createElement('button'); b.className = 'pk-box'; pk.appendChild(b);
  syncPick(pk, { on: true, selecting: true }); assert.ok(pk.classList.contains('is-on') && pk.classList.contains('is-selecting')); assert.ok(b.querySelector('svg')); assert.equal(b.getAttribute('aria-pressed'), 'true');
  syncPick(pk, { on: false, selecting: true }); assert.equal(b.childNodes.length, 0);
  for (const f of ['js/features/history/history-page.js', 'js/features/library/recycle-bin-page.js', 'js/features/library/folder-page.js']) assert.doesNotMatch(read(f).split('function paintBar')[0].match(/const toggle = [^\n]*/)?.[0] || '', /refresh\(\)|paint\(\)/, f);
});

test('B: folder page: refresh outside the menu on wide screens, Select multiple inside, end of list, hover slide, no tags, locked folders usable', () => {
  const fp = read('js/features/library/folder-page.js');
  assert.match(fp, /refreshBtn, viewBtn, moreBtn/); assert.match(fp, /label: st\.selecting \? 'Done selecting' : 'Select multiple'/); assert.match(fp, /endText: 'End of list'/);
  assert.match(read('js/ui/paged.js'), /endText/); assert.match(read('css/components/kit.css'), /\.pg\.is-end/);
  const css = read('css/pages/library.css'); assert.match(css, /\.lopen \{ display: inline-grid; position: absolute;/); assert.match(css, /\.lrow:not\(\.is-card\):hover \.lflags, [^{]*\{ transform: translateX\(-36px\)/);
  const emptyActions = fp.slice(fp.indexOf("actions: isFav ? []")); assert.ok(emptyActions.indexOf("label: 'Import links', primary: true") < emptyActions.indexOf("label: 'Add link'"), 'Import is the primary button, Add link secondary');
  const qa = read('js/features/library/quick-add.js'); assert.doesNotMatch(qa, /noLocked: true/); assert.match(qa, /Add multiple links at once/); assert.match(qa, /chip: true/);
  assert.doesNotMatch(read('js/features/import/import-form.js'), /noLocked: true/); assert.match(read('js/features/import/import-job.js'), /volatile: !!\(engine\.getFolder\(fid\)/);
  assert.match(read('js/features/import/clipboard-suggest.js'), /findByUrl/);
});

test('B: a job for a locked folder is memory only (volatile), other jobs are saved', async () => {
  const { createJobQueue } = await imp('js/engine/job-queue.js'); const puts = [];
  const db = { put: async (s, j) => { puts.push(j.id); }, all: async () => [], del: async () => {}, get: async () => null };
  const q = createJobQueue({ db, now: () => 1, sleep: async () => {} }); q.register?.('noop', async () => {});
  const a = await q.enqueue({ type: 'noop', params: { secret: 'x' }, volatile: true }), b = await q.enqueue({ type: 'noop', params: {} });
  await tick(30);
  assert.ok(!puts.includes(a.id), 'a volatile job is never written to the device database'); assert.ok(puts.includes(b.id), 'a normal job is');
  assert.equal(q.list().find((j) => j.id === a.id).volatile, true);
});

test('D: fullscreen: none in the installed phone app, real fullscreen in a phone browser, always on a computer', async () => {
  const { fullscreenPlan } = await imp('js/features/preview/preview-fullscreen.js');
  assert.deepEqual(fullscreenPlan({ touch: true, standalone: true, supported: true }), { show: false, real: true }, 'installed phone app: no button');
  assert.deepEqual(fullscreenPlan({ touch: true, standalone: false, supported: true }), { show: true, real: true }, 'phone browser: real fullscreen');
  assert.equal(fullscreenPlan({ touch: true, standalone: false, supported: false }).show, false, 'iPhone Safari: no button');
  assert.equal(fullscreenPlan({ touch: false, standalone: true, supported: true }).show, true, 'computer app keeps it'); assert.equal(fullscreenPlan({ touch: false, standalone: false, supported: true }).show, true);
  assert.match(read('js/features/preview/preview-page.js'), /fsBtn\.hidden = !fsPlan\.show/);
});

test('D: random: no open-in-new-tab in the floating group; the bottom strip is built once and only its text changes', () => {
  const r = read('js/features/random/random-page.js'); assert.doesNotMatch(r, /rnd-fab-open/); assert.match(r, /const autoUi = \(\(\) =>/); assert.match(r, /for \(const box of \[hubCard, recent\]\)/);
  assert.match(r, /strip\.firstChild !== seenWrap/); assert.doesNotMatch(r.slice(r.indexOf('function paintAuto')), /el\.replaceChildren/);
  assert.match(read('css/pages/random.css'), /\.rnd-s-auto\[data-state='off'\] \.rnd-s-time/);
});

test('D: the progress chip: hide icon, phase label, "finishing" at 100% while running; hidden on the Preview page', async () => {
  const { chipLabel } = await imp('js/ui/task-chip.js');
  assert.equal(chipLabel({ title: 'Importing', status: 'running', done: 10, total: 100 }), 'Importing 10%');
  assert.equal(chipLabel({ title: 'Fetching titles', status: 'running', done: 100, total: 100 }), 'Fetching titles: finishing', 'never sits on 100%');
  assert.equal(chipLabel({ title: 'Fetching titles', status: 'running', done: 0, total: 0, phase: 'Trying 12 again' }), 'Fetching titles: Trying 12 again');
  assert.equal(chipLabel({ title: 'Fetching titles', status: 'running', done: 5, total: 10, phase: 'Second try' }), 'Fetching titles: Second try 50%');
  assert.equal(chipLabel({ title: 'Import', status: 'paused', done: 1, total: 2 }), 'Import (paused)');
  const t = read('js/ui/task-chip.js'); assert.match(t, /chip-x/); assert.match(t, /hiddenFor/);
  assert.match(read('css/components/feedback.css'), /html\[data-pv\] \.task-chip \{ display: none; \}/);
  assert.match(read('js/engine/job-queue.js'), /'phase' in p/); assert.match(read('js/features/import/import-job.js'), /phase: 'Second try'/);
});

test('D/F: Background jobs: live in place, Clear all; Check links counts Done (5) to 1', async () => {
  const j = read('js/features/jobs/jobs-panel.js'); assert.match(j, /function live\(\)/); assert.match(j, /queue\.subscribe\(live\)/); assert.match(j, /btn\('Clear all', clearAll\)/); assert.match(j, /FINAL\.has\(j\.status\)/);
  const { doneLabel, AUTO_CLOSE_S } = await imp('js/features/check/check-sheet.js');
  assert.equal(AUTO_CLOSE_S, 5); assert.equal(doneLabel(5), 'Done (5)'); assert.equal(doneLabel(1), 'Done (1)'); assert.equal(doneLabel(0), 'Done');
});

test('E: lock reasons, phone keypad, symbol keys, lock screen waits for the app, vault closed on the server too', async () => {
  const { lockReasonText } = await imp('js/features/lock/lock-controller.js');
  assert.match(lockReasonText('away', 300), /5 minutes/); assert.match(lockReasonText('away', 60), /1 minute\./); assert.match(lockReasonText('away', 45), /45 seconds/);
  assert.match(lockReasonText('session'), /another device/); assert.match(lockReasonText('left'), /left the app/); assert.equal(lockReasonText('nonsense'), '');
  const css = read('css/pages/lock.css'); assert.match(css, /\.lock \.pin-grid \{ width: 100%; grid-template-columns: repeat\(3, 1fr\)/); assert.match(css, /\.lock \.pin-key \{ width: 100%; height: clamp\(60px, 10\.5vh, 86px\)/);
  const vf = read('js/features/vault/vault-flows.js'); assert.match(vf, /ArrowLeft/); assert.match(vf, /e\.key === 'Enter'/); assert.match(vf, /removeEventListener\('keydown', onKey\)/);
  const ls = read('js/features/lock/lock-screen.js'); assert.match(ls, /await appReady\(\)/); assert.match(ls, /is-opening/);
  const lc = read('js/features/lock/lock-controller.js'); assert.match(lc, /closeVault\(\{ remote: true \}\)/); assert.match(lc, /closeStaleVaultSession\(\); await reinit\(\)/);
});

test('E: the "Include locked folders" permission popup: every setup, no way to dismiss, shown again once after a reload, never a third time', async () => {
  const { pendingAction, offerShareVault, resumeShareVaultPrompt } = await imp('js/features/vault/share-notice.js');
  assert.equal(pendingAction(1), 'show'); assert.equal(pendingAction(2), 'drop'); assert.equal(pendingAction(0), 'drop'); assert.equal(pendingAction(5), 'drop');
  const { prefs } = await imp('js/core/local-prefs.js');
  // sharing is off for locked folders: the permission popup shows, and it can not be dismissed
  prefs.set('meta.share', true); prefs.set('meta.shareVault', false); prefs.set('meta.shareVaultPending', 0);
  const shown = offerShareVault(); await tick(30);
  const sheet = document.querySelector('.sheet'); assert.ok(sheet, 'the popup is open'); assert.match(sheet.textContent, /Share locked links too/);
  assert.equal(prefs.get('meta.shareVaultPending', 0), 1, 'counted as started');
  assert.ok(!sheet.querySelector('[aria-label="Close"]') || sheet.querySelector('[aria-label="Close"]').hidden, 'no close icon');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await tick(20); assert.ok(document.querySelector('.sheet'), 'Escape does not close it');
  const allow = [...document.querySelectorAll('.sheet button')].find((b) => b.textContent === 'Allow'); allow.click(); await shown;
  assert.equal(prefs.get('meta.shareVault', false), true, 'Allow turns it on'); assert.equal(prefs.get('meta.shareVaultPending', 9), 0);
  await tick(400);
  // reload while it shows: pending 1 -> shown once more; pending 2 -> dropped, the setting stays off
  prefs.set('meta.shareVault', false); prefs.set('meta.shareVaultPending', 2); assert.equal(await resumeShareVaultPrompt(), false); assert.equal(prefs.get('meta.shareVaultPending', 9), 0); assert.equal(prefs.get('meta.shareVault', true), false);
  // main switch off: nothing to ask
  prefs.set('meta.share', false); assert.equal(await offerShareVault(), false); prefs.set('meta.share', true);
  const vf = read('js/features/vault/vault-flows.js'); assert.match(vf, /offerShareVault\(\)/); assert.match(vf, /offerShareVault\(\{ noticeWhenOn: false \}\)/);
});

test('G: turning "Share page details anonymously" off asks once more, recommending to keep it on, with Learn more to Privacy', async () => {
  const c = read('js/features/settings/catalog.js'); assert.match(c, /id: 'shareMeta'[^\n]*onOff: 'share'/);
  assert.match(read('js/features/settings/controls.js'), /entry\.onOff === 'share'/);
  const { askKeepSharing } = await imp('js/features/vault/share-notice.js'); const { prefs } = await imp('js/core/local-prefs.js');
  prefs.set('meta.share', false); const p = askKeepSharing(); await tick(30);
  const sheet = document.querySelector('.sheet'); assert.match(sheet.textContent, /strongly recommend/); assert.equal(sheet.querySelector('a[href="/privacy"]').textContent, 'Learn more');
  [...sheet.querySelectorAll('button')].find((b) => b.textContent === 'Keep it on').click(); assert.equal(await p, true); assert.equal(prefs.get('meta.share', false), true);
  await tick(400);
});

test('G: Profile: two more Explore cards, long titles on one line, copy gives a tick; docs list has one marker', () => {
  const pp = read('js/features/shell/pages/profile-page.js'); assert.match(pp, /tile\('library', 'Library'/); assert.match(pp, /tile\('book', 'Documentation'/); assert.match(pp, /'is-one'/); assert.match(pp, /flashIcon\(shareCard/); assert.doesNotMatch(pp, /toast\('Link copied\.'\)/);
  assert.match(read('css/pages/profile.css'), /\.pf2-card-t\.is-one \{ display: block; white-space: nowrap; text-overflow: ellipsis/);
  assert.doesNotMatch(read('css/pages/public.css'), /^@media \(min-width: 560px\) \{ \.pub-path-ic \{ display: block; \} \}/m);
});

test('G: the Privacy, Terms and Documentation text follows the release: date from the build, REVIEWED_FOR, shared details, reports, blur choice', async () => {
  const L = await imp('js/features/public/legal-content.js'); const app = JSON.parse(read('app.json'));
  assert.equal(L.REVIEWED_FOR, app.version); assert.equal(L.fmtDate('2026-11-29'), '29 November 2026'); assert.equal(L.fmtDate('x'), ''); assert.equal(L.LEGAL_UPDATED, L.fmtDate(app.buildDate));
  const ids = L.PRIVACY.sections.map((s) => s.id); assert.ok(ids.includes('shared-details'), 'the anonymous sharing section (Learn more points here)');
  const flat = JSON.stringify(L.PRIVACY); for (const w of ['Reports about a link', 'Your blur choice for a link', 'Include locked folders', 'Undo report', 'one server session']) assert.ok(flat.includes(w), w);
  const D = await imp('js/features/docs/docs-content.js'); assert.equal(D.REVIEWED_FOR, app.version);
  const docs = JSON.stringify(D.TOPICS); for (const w of ['Add multiple links at once', 'Show in its folder', 'Clear all', 'Cards per row on small screens', 'Select multiple', 'Sensitive content', 'End of list']) assert.ok(docs.includes(w), w);
  assert.ok(read('docs.html').includes(L.LEGAL_UPDATED) || read('privacy.html').includes(L.LEGAL_UPDATED), 'the static page shows the new date');
  const chk = read('@ Creator/tools/check.mjs'); assert.match(chk, /REVIEWED_FOR/); assert.match(chk, /DATE mismatch/);
});

test('B: quick add always starts the details fetch (even with the Import option off), can target a locked folder, remembers only ordinary folders', async () => {
  const { openQuickAdd } = await imp('js/features/library/quick-add.js'); const { prefs } = await imp('js/core/local-prefs.js');
  const jobs = [], added = [];
  const folders = [{ id: 'f1', name: 'Normal' }, { id: 'v1', name: 'Locked', lk: 1 }];
  const engine = { listFolders: () => folders, getFolder: (id) => folders.find((f) => f.id === id), findByUrl: () => null, now: () => 1, getLink: () => null,
    addLinks: async (rows, o) => { added.push({ rows, fid: o.fid }); return { added: rows.map((r, i) => ({ id: `l${added.length}${i}`, ...r })), duplicates: [] }; } };
  const queue = { enqueue: async (j) => { jobs.push(j); return j; } };
  prefs.set('import.enrich', false); prefs.remove('lib.lastFolder');
  const done = openQuickAdd({ engine, queue, fid: 'v1' }); await tick(30);   // opened from inside a LOCKED folder: it is the target
  assert.match(document.querySelector('.sheet').textContent, /Locked/, 'the locked folder is preselected');
  const input = document.querySelector('.sheet input[aria-label="Link"]'); input.value = 'https://example.com/a'; input.dispatchEvent(new Event('input', { bubbles: true }));
  [...document.querySelectorAll('.sheet button')].find((b) => b.textContent === 'Save link').click(); await tick(60);
  assert.equal(added.length, 1); assert.equal(added[0].fid, 'v1', 'saved into the locked folder');
  assert.equal(jobs.length, 1, 'the details fetch is queued although the Import option is off'); assert.equal(jobs[0].type, 'enrich'); assert.equal(jobs[0].chip, true);
  assert.notEqual(prefs.get('lib.lastFolder', ''), 'v1', 'a locked folder is never remembered on the device');
  document.querySelectorAll('.sheet, .overlay').forEach((n) => n.remove()); await Promise.race([done, tick(50)]);
});
