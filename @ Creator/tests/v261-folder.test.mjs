// v2.6.1: folder page selection. (1) "Export selection" from the three-dot menu opens the export popup for exactly the selected links.
//         (2) Changing the domain filter, the Show filter, the search or the sort does NOT uncheck links that are already selected.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom, tick, waitFor } from './helpers/dom-env.mjs';

const { w } = setupDom('http://localhost/library');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));

const { Engine } = await import('../../js/engine/engine.js');
const { createMemoryDb } = await import('../../js/engine/idb.js');
const { createJobQueue } = await import('../../js/engine/job-queue.js');
const { registerImportJobs } = await import('../../js/features/import/import-job.js');
const { installDataForTests } = await import('../../js/core/app-data.js');
const { createRouter } = await import('../../js/core/router.js');
const { setSession, getSession } = await import('../../js/core/session.js');
const { ROUTES } = await import('../../js/features/shell/routes.js');

const engine = new Engine({ kind: 'guest', db: createMemoryDb(), sleep: () => Promise.resolve() }); await engine.init();
const queue = createJobQueue({ db: engine.db, now: () => engine.now() });
registerImportJobs({ queue, engine, fetchMeta: async () => new Map() });
await queue.start(); installDataForTests(engine, queue);
setSession({ mode: 'guest', user: null, status: 'active' });
const router = createRouter({ routes: ROUTES, container: $('#page-root'), getSession }); await router.start();

const A = await engine.createFolder({ name: 'Mixed' });
await engine.addLinks([
  { url: 'https://alpha.test/1', title: 'Alpha one' }, { url: 'https://alpha.test/2', title: 'Alpha two' },
  { url: 'https://beta.test/1', title: 'Beta one' }, { url: 'https://beta.test/2', title: 'Beta two' }, { url: 'https://gamma.test/1', title: 'Gamma one' }], { fid: A.id });

// v2.6.7: with links picked, opening another page asks "Leave and unselect?"; these tests answer Leave so they can move on
const leaveTo = async (path) => { const p = router.navigate(path); await tick(30); const ok = $('.sheet-foot .btn-primary'); if (ok) click(ok); await p; await tick(60); };
const bar = (label) => $$('.selbtn').find((b) => b.getAttribute('aria-label') === label);
const rowFor = (t) => $$('.lrow').find((r) => r.textContent.includes(t));

test('Export selection opens the export popup for the selected links only', async () => {
  let blob = null; globalThis.URL.createObjectURL = (b) => { blob = b; return 'blob:x'; }; globalThis.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {};
  await router.navigate(`/folder/${A.id}?select=1`); await waitFor(() => $$('.lrow').length === 5);
  click(rowFor('Alpha one').querySelector('.lcheck, input[type=checkbox], [data-act=select]') || rowFor('Alpha one'));
  await tick(30);
  assert.ok($('.selcount').textContent.startsWith('1 selected') || /selected/.test($('.selcount').textContent), 'a link is selected: ' + $('.selcount').textContent);
  click(bar('More actions')); await waitFor(() => $('.pop-item'));
  const item = $$('.pop-item').find((b) => /Export selection/.test(b.textContent)); assert.ok(item, 'the menu has Export selection');
  click(item); await waitFor(() => $('.ex-grid .ex-fmt'));
  assert.match($('.sheet').textContent, /Export 1 link/);
  if ($('.sheet')) click($('.sheet-head button')); await tick(250);
});

test('a domain filter change keeps the selected links (also the hidden ones)', async () => {
  await leaveTo('/library');   // a fresh page: the first test left Alpha one selected (v2.6.7: leaving asks first)
  await router.navigate(`/folder/${A.id}?select=1`); await waitFor(() => $$('.lrow').length === 5);
  click(rowFor('Alpha one')); await tick(40); click(rowFor('Beta one')); await tick(40);
  assert.match($('.selcount').textContent, /2 selected/);
  const chip = $$('.chip').find((c) => /alpha\.test/.test(c.textContent)); assert.ok(chip, 'domain chips exist');
  click(chip); await tick(60);
  assert.match($('.selcount').textContent, /2 selected/, 'still 2 selected after filtering to one domain: ' + $('.selcount').textContent);
  assert.match($('.selcount').textContent, /1 hidden/, 'the bar says how many selected links the filter hides');
});

test('select all adds the visible links, selecting none clears everything, a deleted link leaves the selection', async () => {
  const chip = $$('.chip').find((c) => /alpha\.test/.test(c.textContent)); assert.ok(chip);
  click(bar('Select all')); await tick(40);
  assert.match($('.selcount').textContent, /3 selected/, 'Alpha one + Beta one (kept) + Alpha two (added): ' + $('.selcount').textContent);
  click(bar('Select none')); await tick(40);
  assert.equal($('.selcount').textContent, 'Select links');
  click(bar('Select all')); await tick(40);
  const gone = engine.listLinks().find((l) => l.title === 'Alpha two'); await engine.deleteLinks([gone.id]); await tick(120);
  assert.doesNotMatch($('.selcount').textContent, /3 selected/, 'a deleted link left the selection: ' + $('.selcount').textContent);
});

// ---- Export popup: the Copy card ----
test('Copy card: links only, one per line, to the clipboard, no download', async () => {
  await leaveTo('/library');
  const { openExport } = await import('../../js/features/export/export-sheet.js');
  let downloaded = 0, written = null;
  globalThis.URL.createObjectURL = () => { downloaded++; return 'blob:x'; }; globalThis.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () { downloaded++; };
  const clip = { write: async ([item]) => { written = await (await item.getType('text/plain')).text(); } };
  Object.defineProperty(globalThis.navigator, 'clipboard', { value: clip, configurable: true });
  globalThis.ClipboardItem = class { constructor(o) { this.o = o; } async getType(t) { return this.o[t]; } };
  openExport({ engine, scope: { type: 'folders', fids: [A.id] }, title: 'Export' }); await waitFor(() => $('.ex-grid .ex-fmt'));
  click($$('.ex-fmt').find((b) => b.textContent === 'Copy')); await waitFor(() => /Copy \d+ links?/.test($('.sheet').textContent));
  assert.equal($('.ex-file'), null, 'no file name for the Copy card');
  const btn = $$('.sheet button').find((b) => /^Copy \d+ link/.test(b.textContent)); click(btn);
  await waitFor(() => written !== null);
  const lines = written.trim().split('\n'); assert.ok(lines.length >= 3 && lines.every((l) => /^https:\/\//.test(l)), 'one URL per line: ' + JSON.stringify(lines.slice(0, 2)));
  assert.equal(downloaded, 0, 'nothing is downloaded'); await tick(250);
});

test('copyToClipboard falls back to writeText, then to manual', async () => {
  const { copyToClipboard } = await import('../../js/features/export/copy-clipboard.js');
  const nav = globalThis.navigator;
  Object.defineProperty(nav, 'clipboard', { value: { writeText: async () => {} }, configurable: true }); delete globalThis.ClipboardItem;
  assert.equal(await copyToClipboard(Promise.resolve('a')), 'text');
  Object.defineProperty(nav, 'clipboard', { value: { writeText: async () => { throw new Error('no'); } }, configurable: true });
  assert.equal(await copyToClipboard('a'), 'manual');
  Object.defineProperty(nav, 'clipboard', { value: undefined, configurable: true });
  assert.equal(await copyToClipboard('a'), 'manual');
});
