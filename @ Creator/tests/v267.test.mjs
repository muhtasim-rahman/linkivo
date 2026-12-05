// v2.6.7 tests (grows while the version is built): null-safe DOM, page-leave guard, goTarget setting, disclosure, Details tab, PIN pad, flags tooltip, toast floor
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setupDom, tick } from './helpers/dom-env.mjs';

const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(fileURLToPath(new URL(p, root)), 'utf8');
setupDom();
const imp = (p) => import(new URL(p, root).href);

test('null-safe DOM: replaceChildren / append / prepend skip null, undefined and false (no stray "null" text)', async () => {
  await imp('js/core/dom.js');
  const el = document.createElement('div');
  el.replaceChildren(null, 'a', undefined, false, 'b'); assert.equal(el.textContent, 'ab');
  el.append(null, 'c'); el.prepend(undefined, 'z'); assert.equal(el.textContent, 'zabc');
  el.replaceChildren(); assert.equal(el.textContent, '');
});

test('page-leave guard: a guard can stop a page change, a broken guard never traps the person', async () => {
  const { addPageLeaveGuard, canLeavePage } = await imp('js/core/leave-guard.js');
  assert.equal(await canLeavePage('/x'), true);
  const off1 = addPageLeaveGuard(() => false); assert.equal(await canLeavePage('/x'), false); off1();
  const off2 = addPageLeaveGuard(async () => { throw new Error('boom'); }); assert.equal(await canLeavePage('/x'), true); off2();
  const off3 = addPageLeaveGuard((p) => p !== '/stay'); assert.equal(await canLeavePage('/stay'), false); assert.equal(await canLeavePage('/go'), true); off3();
  assert.match(read('js/core/router.js'), /canLeavePage\(path\)/);
});

test('selection guard: leaving asks "Leave and unselect?", a YES drops the picks and goes on, Back goes back after YES', () => {
  const g = read('js/ui/sel-guard.js');
  assert.match(g, /Leave and unselect\?/); assert.match(g, /addPageLeaveGuard/); assert.match(g, /else if \(ok && back\) back\(\)/);
  assert.match(read('js/features/library/folder-page.js'), /guard\.ask\(\{ leaving: true \}\)\.then\(\(ok\) => \{ if \(ok\) router\.navigate\('\/library'\)/);
});

test('Move / Copy open the target folder unless the setting is off', async () => {
  const { prefs } = await imp('js/core/local-prefs.js'); const { setNavigator } = await imp('js/core/nav-bridge.js');
  const { willOpenTarget, openTarget } = await imp('js/features/library/link-actions.js'); const { LIB } = await imp('js/features/library/lib-prefs.js');
  const seen = []; setNavigator((p) => seen.push(p));
  assert.equal(LIB.goTarget, 'lib.goTarget'); prefs.remove?.(LIB.goTarget);
  assert.equal(willOpenTarget('f1'), true, 'default ON'); openTarget('f1'); assert.deepEqual(seen, ['/folder/f1']);
  prefs.set(LIB.goTarget, false); assert.equal(willOpenTarget('f1'), false); openTarget('f1'); assert.equal(seen.length, 1);
  prefs.set(LIB.goTarget, true);
  const cat = read('js/features/settings/catalog.js'); assert.match(cat, /id: 'goTarget'/); assert.match(cat, /Open the folder after Move or Copy/);
});

test('disclosure: one button toggles aria-expanded and the is-open class (CSS eases both ways)', async () => {
  const { disclosure } = await imp('js/ui/smooth-details.js');
  const body = document.createElement('p'); body.textContent = 'x';
  let last = null; const d = disclosure({ label: 'Advanced options', body, onToggle: (on) => { last = on; } });
  document.body.append(d); const btn = d.querySelector('.disc-btn'), wrap = d.querySelector('.disc-wrap');
  assert.equal(btn.getAttribute('aria-expanded'), 'false'); assert.equal(btn.getAttribute('aria-controls'), wrap.id);
  btn.click(); assert.equal(btn.getAttribute('aria-expanded'), 'true'); assert.ok(d.classList.contains('is-open')); assert.equal(last, true);
  btn.click(); assert.equal(btn.getAttribute('aria-expanded'), 'false'); assert.ok(!d.classList.contains('is-open'));
  const css = read('css/components/kit.css'); assert.match(css, /\.disc-wrap \{ display: grid; grid-template-rows: 0fr/); assert.match(css, /\.disc\.is-open \.disc-wrap \{ grid-template-rows: 1fr/);
  d.remove();
});

test('Details tab: Sensitive block always shown with a question heading and no stray null', () => {
  const s = read('js/features/preview/sens-section.js'); assert.match(s, /text: 'Sensitive content\?'/); assert.match(s, /is off in Settings, so nothing is blurred now/);
  assert.doesNotMatch(read('js/features/preview/preview-tabs.js'), /dataset\.blur === 'on' \? \[sensitiveSection/);
});

test('PIN screen: reason under the dots, imp folder tile not stretched, flag icons carry an empty title, Undo toast floor', async () => {
  assert.match(read('js/features/lock/lock-screen.js'), /pad\.el\.insertBefore\(h\('p', \{ class: 'lock-why'/);
  assert.match(read('css/pages/data.css'), /\.imp-folder \.imp-folder-name \{ flex: 1/); assert.match(read('css/pages/data.css'), /\.imp-folder \.ftile \{ flex: none; \}/);
  assert.equal((read('js/features/library/link-row.js').match(/class: 'lflag[^']*', title: ''/g) || []).length, 6);
  assert.match(read('js/ui/toast.js'), /const MIN_UNDO_MS = 2000/);
});

test('selection ring is an inset pseudo-element that copies the radius (no outline with a negative offset)', () => {
  const css = read('css/pages/library.css');
  assert.doesNotMatch(css, /outline: 2px solid var\(--accent\); outline-offset: -2px/);
  assert.match(css, /\.lrow\.is-selected \.thb::after \{[^}]*border-radius: inherit; box-shadow: inset 0 0 0 2px var\(--accent\)/);
  assert.match(css, /\.lrow\.is-cut \{ opacity: \.45/);
});

test('folder page: inline rename, the menu has no Rename folder, Delete / Move end the selection, others keep it, Ctrl+X / Ctrl+C end it and mute cut links', () => {
  const fp = read('js/features/library/folder-page.js');
  assert.match(fp, /renameFolderTo\(engine, f, v\)/); assert.match(fp, /class: 'btn-icon fp-edit'/); assert.doesNotMatch(fp, /label: 'Rename folder', icon: 'edit'/);
  assert.match(fp, /const done = \(promise\) => promise\.then\(\(c\) => \{ if \(c\) \{ paintBar\(\); patchSel\(\); \} \}\)/); assert.match(fp, /const gone = \(promise\)/);
  assert.match(fp, /gone\(bulk\.remove\(engine, ids\(\)\)\)/); assert.match(fp, /\{ move: true \}/);
  assert.match(fp, /st\.cut = mode === 'cut' \? new Set\(ids\) : new Set\(\)/); assert.match(fp, /setSelecting\(false\);   \/\/ v2\.6\.7 \(owner\): Ctrl\+X \/ Ctrl\+C end the selection/);
  assert.match(read('js/features/library/link-row.js'), /cut !== undefined/);
});

test('renameFolderTo: trims, refuses an empty, the same and a duplicate name', async () => {
  const { renameFolderTo } = await imp('js/features/library/folder-actions.js');
  const calls = []; const engine = { listFolders: () => [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }], updateFolder: async (id, p) => { calls.push([id, p]); } };
  assert.equal(await renameFolderTo(engine, { id: 'a', name: 'Alpha' }, '   '), false);
  assert.equal(await renameFolderTo(engine, { id: 'a', name: 'Alpha' }, 'Alpha'), false);
  assert.equal(await renameFolderTo(engine, { id: 'a', name: 'Alpha' }, ' beta '), false, 'duplicate (case-insensitive)');
  assert.equal(await renameFolderTo(engine, { id: 'a', name: 'Alpha' }, '  Gamma  '), true); assert.deepEqual(calls, [['a', { name: 'Gamma' }]]);
});

test('every icon name used in the code exists (an unknown name silently draws the "i" info icon)', () => {
  const src = read('js/ui/icons.js'); const names = new Set([...src.matchAll(/^\s*'?([a-z0-9-]+)'?\s*:\s*'/gm)].map((m) => m[1]));
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : []));
  const missing = [];
  for (const f of walk(fileURLToPath(new URL('js', root)))) {
    const t = fs.readFileSync(f, 'utf8');
    for (const m of t.matchAll(/\bicon\(\s*'([a-z0-9-]+)'/g)) if (!names.has(m[1])) missing.push(`${f.split('/js/')[1]}: ${m[1]}`);
    for (const m of t.matchAll(/\bicon:\s*'([a-z0-9-]+)'/g)) if (!names.has(m[1])) missing.push(`${f.split('/js/')[1]}: ${m[1]}`);
  }
  assert.deepEqual(missing, []);
});

test('tag editor: Enter makes a badge, repeats are ignored, a tap edits, Backspace removes the last, close removes one, limits hold', async () => {
  const { createTagInput, splitTags } = await imp('js/ui/tag-input.js');
  assert.deepEqual(splitTags('a, B;b\n c ,, '), ['a', 'B', 'c']); assert.equal(splitTags('x'.repeat(50))[0].length, 30);
  const seen = []; const t = createTagInput({ value: 'work, idea', onChange: (l) => seen.push(l.join('|')) }); document.body.append(t.el);
  const input = t.el.querySelector('.tagin-in'); const key = (el, k) => el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  assert.equal(t.el.querySelectorAll('.tagin-chip').length, 2);
  input.value = 'read'; key(input, 'Enter'); assert.deepEqual(t.tags(), ['work', 'idea', 'read']); assert.equal(input.value, '');
  input.value = 'WORK'; key(input, 'Enter'); assert.equal(t.tags().length, 3, 'a repeat in another case is ignored');
  input.value = 'a,b'; input.dispatchEvent(new window.Event('input', { bubbles: true })); assert.deepEqual(t.tags().slice(3), ['a', 'b'], 'a typed or pasted comma list becomes badges');
  t.el.querySelectorAll('.tagin-x')[0].click(); assert.equal(t.tags()[0], 'idea');
  key(input, 'Backspace'); assert.deepEqual(t.tags(), ['idea', 'read', 'a']);
  t.el.querySelectorAll('.tagin-t')[0].click(); const ed = t.el.querySelector('.tagin-edit'); assert.ok(ed); ed.value = 'plan'; key(ed, 'Enter'); assert.equal(t.tags()[0], 'plan');
  t.el.querySelectorAll('.tagin-t')[1].click(); const ed2 = t.el.querySelector('.tagin-edit'); ed2.value = ''; key(ed2, 'Enter'); assert.deepEqual(t.tags(), ['plan', 'a'], 'an empty text removes the badge');
  input.value = 'last'; assert.equal(t.getValue(), 'plan,a,last', 'getValue commits the text still in the field');
  const big = createTagInput({ value: Array.from({ length: 12 }, (_, i) => `tag-number-${i}-xx`).join(',') }); document.body.append(big.el);
  const bi = big.el.querySelector('.tagin-in'); const before = big.tags().length; bi.value = 'one-more-tag-text'; key(bi, 'Enter'); assert.ok(big.tags().join(',').length <= 200); assert.ok(big.tags().length <= before + 1);
  const fp = read('js/features/library/link-actions.js'); assert.match(fp, /openTagsSheet\(/); assert.match(fp, /createTagInput\(\{ value: l\.tags/);
});

test('Recycle Bin: Empty disabled while selecting, Restore asks, side-by-side icons, Undo, folder row look', () => {
  const b = read('js/features/library/recycle-bin-page.js');
  assert.match(b, /emptyBtn\.disabled = n > 0/); assert.match(b, /restoreIds\(folderIds, linkIds, \{ ask: true \}\)/); assert.match(b, /class: 'bin-acts'/); assert.match(b, /bin-res/); assert.match(b, /f && 'is-folder'/); assert.match(b, /label: 'Undo'/);
  assert.match(read('css/pages/library.css'), /\.bin-row\.is-folder \{/);
});

test('password-type fields that are not the account password carry a hidden username and ignore hints', async () => {
  const { secretUser, markSecret, secretGroup } = await imp('js/ui/secret-field.js');
  const u = secretUser(); assert.equal(u.getAttribute('autocomplete'), 'username'); assert.equal(u.getAttribute('aria-hidden'), 'true'); assert.equal(u.tabIndex, -1);
  const i = document.createElement('input'); i.type = 'password'; markSecret(i, { kind: 'new' }); assert.equal(i.getAttribute('autocomplete'), 'new-password'); assert.equal(i.getAttribute('data-lpignore'), 'true');
  markSecret(i); assert.equal(i.getAttribute('autocomplete'), 'off'); assert.equal(secretGroup(i).firstChild.className, 'secret-user');
  for (const f of ['js/features/export/export-sheet.js', 'js/features/import/backup-open.js', 'js/features/settings/delete-account.js']) assert.match(read(f), /secretUser\(\)/, f);
});

test('pull to refresh: a normal refresh needs a longer pull, the reload extra stays 70px', async () => {
  const m = await imp('js/ui/pull-refresh.js'); assert.equal(m.THRESHOLD, 180); assert.equal(m.FULL - m.THRESHOLD, 70); assert.ok(m.MAX > m.FULL);
});

test('Random resume, Show in folder mark, Library toggle, image menu opt-in, paged dots, Blur info, locked menu', async () => {
  assert.match(read('js/features/random/random-page.js'), /takeResume\(\)/); assert.match(read('js/features/preview/preview-page.js'), /emb\.beforeFolder\(\)/);
  assert.doesNotMatch(read('js/features/library/library-page.js'), /_m\?\.isOpen\(\)\) return/);
  const { isMenuImage } = await imp('js/ui/image-menu.js'); const a = document.createElement('img'), b = document.createElement('img'); b.className = 'pv-img'; assert.equal(isMenuImage(a), false); assert.equal(isMenuImage(b), true);
  assert.match(read('js/ui/paged.js'), /LOAD_MS/); assert.match(read('js/features/settings/controls.js'), /&& !entry\.info\) return h\('span', \{ class: 'row-label' \}/);
  const fa = read('js/features/library/folder-actions.js'); assert.match(fa, /\{ label: 'Import links here'/); assert.match(fa, /\{ label: 'Export this folder'/); assert.match(fa, /!locked && \{ label: 'Duplicate'/);
});
