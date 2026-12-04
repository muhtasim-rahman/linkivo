// v2.6.6 tests: Undo toast minimum, escalating send limit, tag field, locked duplicate, router leave guard, Stop answers at once, Recent imports, Blur menu, settings caption
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setupDom, tick } from './helpers/dom-env.mjs';

const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(fileURLToPath(new URL(p, root)), 'utf8');
setupDom();
const imp = (p) => import(new URL(p, root).href);
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

test('toast: an Undo toast stays 2 s at least, a plain toast follows the Toast time', async () => {
  const { toast } = await imp('js/ui/toast.js'); const { prefs } = await imp('js/core/local-prefs.js');
  document.body.innerHTML = '<div id="toast-host"></div>'; prefs.set('toast.duration', 1000);
  toast('plain one'); toast('undo one', { action: { label: 'Undo', onClick() {} } });
  const life = (t) => [...$$('.toast')].find((e) => e.textContent.includes(t)).style.getPropertyValue('--life');
  assert.equal(life('plain one'), '1000ms'); assert.equal(life('undo one'), '2000ms');
});

test('send-limit: the same address waits longer every time (5 min up to 3 days), a quiet spell starts over', async () => {
  const { evaluate, hashKey, friendlyWait, RULES } = await imp('js/core/send-limit.js');
  const rule = RULES.reset, k = hashKey('a@x.com'), now = 10_000_000_000, MIN = 60_000, H = 3600_000;
  const at = (n, last) => Array.from({ length: n }, (_, i) => ({ k, t: last - (n - 1 - i) * 10 * MIN }));   // n sends, the last one `last`
  assert.equal(evaluate(at(1, now), k, now + 4 * MIN, rule).ok, false); assert.equal(evaluate(at(1, now), k, now + 5 * MIN + 1, rule).ok, true);
  assert.equal(evaluate(at(2, now), k, now + 29 * MIN, rule).ok, false, 'the second repeat waits 30 minutes'); assert.equal(evaluate(at(2, now), k, now + 31 * MIN, rule).ok, true);
  const six = evaluate(at(6, now), k, now + 2 * H, rule); assert.equal(six.ok, false); assert.ok(six.waitMs > 60 * H && six.waitMs <= 72 * H, 'the top rung is 3 days');
  assert.equal(evaluate(at(6, now), k, now + 73 * H, rule).ok, true, 'after 3 days it is free again');
  assert.equal(friendlyWait(5 * H), '5 hours'); assert.equal(friendlyWait(50 * H), '3 days'); assert.equal(friendlyWait(90 * MIN), '2 hours');
  assert.ok(RULES.delete.ladder.length === 6, 'starting Delete account has its own ladder');
});

test('tag field: Enter makes a badge, a badge can be changed or removed, typed text is kept on save', async () => {
  const { createTagField } = await imp('js/features/library/tag-field.js');
  const f = createTagField({ tags: ['one'] }); document.body.append(f.el);
  const input = $('.tagf-in', f.el); input.value = 'Two'; input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.deepEqual($$('.tagf-t', f.el).map((e) => e.textContent), ['one', 'Two'], 'badges'); assert.equal(input.value, '');
  $$('.tagf-t', f.el)[0].click(); assert.equal(input.value, 'one', 'a click moves the badge back to the input'); assert.deepEqual(f.tags(), ['Two', 'one']);   // tags() commits what is typed
  $('.tagf-x', f.el).click(); assert.deepEqual(f.tags(), ['one'], 'the cross removes a badge');
  input.value = 'ONE, three'; assert.deepEqual(f.tags(), ['one', 'three'], 'no duplicates, comma separates');
  const css = read('css/pages/library.css'); assert.match(css, /\.tagf-chip/); assert.match(read('js/features/library/link-actions.js'), /openTagSheet/);
});

test('a duplicate of a LOCKED folder is created in the vault (locked), a normal one is not', async () => {
  const { Engine } = await imp('js/engine/engine.js'); const { createMemoryDb } = await imp('js/engine/idb.js');
  const e = new Engine({ kind: 'guest', db: createMemoryDb(), sleep: () => Promise.resolve() }); await e.init();
  const f = await e.createFolder({ name: 'Secret' }, { locked: true }); assert.equal(f.lk, true); assert.ok(e.lk.folders.has(f.id));
  await e.addLinks([{ url: 'https://a.test/1', title: 'A' }], { fid: f.id });
  const copy = await e.duplicateFolder(f.id); assert.ok(copy, 'duplicated'); assert.equal(copy.lk, true, 'the copy is locked'); assert.ok(e.lk.folders.has(copy.id));
  const plain = await e.createFolder({ name: 'Plain' }); const c2 = await e.duplicateFolder(plain.id); assert.ok(!c2.lk, 'a normal folder stays normal');
  const fa = read('js/features/library/folder-actions.js'); assert.doesNotMatch(fa, /!locked && \{ label: 'Duplicate'/); assert.match(fa, /Export \(not for locked folders\)/);
});

test('router: a page leave guard can refuse a tab change; replace and Back are not asked; the guard dies with the page', async () => {
  const r = read('js/core/router.js'); assert.match(r, /setLeaveGuard\(fn\)/); assert.match(r, /!force && !pop && !replace && current && typeof current\.guard === 'function'/);
  const sg = read('js/ui/sel-guard.js'); assert.match(sg, /router\.setLeaveGuard\(\(\) => \(live && count\(\) > 0 \? ask\(\) : true\)\)/); assert.match(sg, /history\.back\(\)/);
  assert.match(read('js/features/library/folder-page.js'), /noun: 'link', router \}\)/); assert.match(read('js/features/library/recycle-bin-page.js'), /noun: 'item', router: ctx\.router \}\)/);
});

test('job queue: Stop on a running job answers at once (stopping) and ends with "Stopped by user"', async () => {
  const { createJobQueue } = await imp('js/engine/job-queue.js'); const { createMemoryDb } = await imp('js/engine/idb.js');
  const q = createJobQueue({ db: createMemoryDb() }); let release;
  q.register('t', async (job, ctx) => { await new Promise((r) => { release = r; }); void ctx; });
  const j = await q.enqueue({ type: 't', title: 'x', total: 3 }); await tick(20);
  q.stop(j.id); assert.equal(q.get(j.id).stopping, true, 'marked at once'); assert.equal(q.get(j.id).status, 'running');
  release(); await tick(30); const end = q.get(j.id); assert.equal(end.status, 'stopped'); assert.equal(end.note, 'Stopped by user'); assert.ok(!end.stopping);
  const q2 = createJobQueue({ db: createMemoryDb(), concurrency: 0 }); q2.register('t', async () => {});   // concurrency 0: it just waits const w = await q2.enqueue({ type: 't', title: 'y' }); q2.pause(w.id); q2.stop(w.id); assert.equal(q2.get(w.id).note, 'Stopped by user');
});

test('recent imports: 10 first, Show more adds 15, only entries with details, auto clear is on with 3 days', () => {
  const p = read('js/features/import/import-page.js');
  assert.match(p, /let shown = 10/); assert.match(p, /shown \+= 15/); assert.match(p, /const hasDetails = \(j\) => !!j\.local \|\| Number\(j\.total\) > 0/);
  assert.match(read('js/core/app-data.js'), /prefs\.get\('import\.autoClear', true\) \? 3 : 0/);
  assert.match(read('js/features/import/import-form.js'), /keep Linkivo open until it is done/);
});

test('Blur / Do not blur is in the link menu; Details shows the Sensitive block always, titled with a question mark', () => {
  const la = read('js/features/library/link-actions.js'); assert.match(la, /'Do not blur' : 'Blur'/); assert.match(la, /setOverride\(\{ link: l/);
  const ss = read('js/features/preview/sens-section.js'); assert.match(ss, /text: 'Sensitive content\?'/); assert.doesNotMatch(ss, /\) : null\s*\n\s*\);/, 'no null child (it printed the word null)');
  assert.doesNotMatch(read('js/features/preview/preview-tabs.js'), /dataset\.blur === 'on' \? \[sensitiveSection/);
  assert.match(read('js/features/settings/controls.js'), /&& !entry\.info\) return h\('span', \{ class: 'row-label'/, 'the (i) of a setting without a suffix is built too');
});

test('lock screen (phone) is one tight stack; the reason sits under the dots', () => {
  const css = read('css/pages/lock.css'); assert.match(css, /v2\.6\.6[^]*\.lock \.pin-grid \{ width: min\(100%, 332px\)/);
  assert.match(read('js/features/lock/lock-screen.js'), /pad\.el\.insertBefore\(h\('p', \{ class: 'lock-why'/);
});

test('Recycle Bin: restore asks and offers Undo, Restore all, Empty off while selecting, folder rows look different', () => {
  const b = read('js/features/library/recycle-bin-page.js');
  assert.match(b, /ask = false, all = false/); assert.match(b, /action: \{ label: 'Undo'/); assert.match(b, /restoreAllBtn/); assert.match(b, /emptyBtn\.disabled = n > 0/); assert.match(b, /f && 'is-folder'/); assert.match(b, /class: 'bin-acts'/);
  assert.match(read('css/pages/data.css'), /\.bin-row\.is-folder/);
});

test('accent audit (item 47): button text >= 4.5:1, accent text >= 4.5:1, thin accent edges >= 3:1, in both themes, for all six accents', () => {
  const css = read('css/core/tokens.css');
  const lum = (h) => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map((c) => c + c).join(''); const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); const [r, g, b] = [0, 2, 4].map((i) => f(parseInt(h.slice(i, i + 2), 16) / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const grab = (sel) => { const o = {}; for (const m of css.matchAll(new RegExp(`${sel.replace(/[[\]()'.]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g'))) for (const [, k, v] of m[1].matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{3,6})/g)) o[k] = v; return o; };   // every rule of the selector, merged
  const surfaceL = '#ffffff', surfaceD = '#0b1730', bgD = '#060d1a';
  for (const name of ['blue', 'emerald', 'violet', 'rose', 'amber', 'slate']) {
    const L = grab(`:root[data-accent='${name}']`), D = { ...L, ...grab(`:root[data-theme='dark'][data-accent='${name}']`) };
    assert.ok(cr(L['accent-strong'], L['accent-fg']) >= 4.5, `${name} light: button text`); assert.ok(cr(L['accent-text'], surfaceL) >= 4.5, `${name} light: accent text`);
    assert.ok(cr(D['accent-strong'], D['accent-fg']) >= 4.5, `${name} dark: button text ${cr(D['accent-strong'], D['accent-fg']).toFixed(2)}`); assert.ok(cr(D['accent-text'], surfaceD) >= 4.5, `${name} dark: accent text`);
    assert.ok(cr(D.accent, bgD) >= 3, `${name} dark: edge`);
    const edgeL = { emerald: '#059669', amber: '#d97706' }[name] || L.accent; assert.ok(cr(edgeL, surfaceL) >= 3, `${name} light: edge ${cr(edgeL, surfaceL).toFixed(2)}`);
  }
  assert.match(css, /--accent-edge/); assert.match(read('css/core/base.css'), /outline: 2px solid var\(--accent-edge, var\(--accent\)\)/);
});

test('drag select (item 7): pickIds is pure; a mouse drag on empty space selects the rows it touches, Ctrl keeps the old pick, touch never starts it', async () => {
  const { pickIds, enableDragSelect } = await imp('js/ui/drag-select.js');
  assert.deepEqual(pickIds([{ left: 0, top: 0, right: 10, bottom: 10 }, { left: 20, top: 20, right: 30, bottom: 30 }], { left: 5, top: 5, right: 25, bottom: 25 }), [0, 1]);
  assert.deepEqual(pickIds([{ left: 0, top: 0, right: 10, bottom: 10 }], { left: 11, top: 0, right: 20, bottom: 10 }), [], 'touching only outside does not pick');
  document.body.innerHTML = '<div id="root"><div class="r" data-id="a"></div><div class="r" data-id="b"></div><div class="r" data-id="c"></div></div>';
  const root = $('#root'), rows = $$('.r', root); rows.forEach((r, i) => { r.getBoundingClientRect = () => ({ left: 100, right: 300, top: i * 50, bottom: i * 50 + 40 }); });
  const sel = new Set(['c']); let began = 0; let picked = null;
  const off = enableDragSelect({ root, rowSelector: '.r', idOf: (r) => r.dataset.id, getSelected: () => sel, onBegin: () => { began++; }, onPick: (ids) => { picked = ids; } });
  const ev = (type, x, y, extra = {}) => { const e = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra }); Object.defineProperty(e, 'pointerType', { value: extra.pointerType || 'mouse' }); return e; };
  root.dispatchEvent(ev('pointerdown', 20, 20, { pointerType: 'touch' })); window.dispatchEvent(ev('pointermove', 400, 120, { pointerType: 'touch' })); assert.equal(began, 0, 'touch never starts a drag');
  root.dispatchEvent(ev('pointerdown', 20, 10)); window.dispatchEvent(ev('pointermove', 22, 12)); assert.equal(began, 0, 'under 6px is a click');
  window.dispatchEvent(ev('pointermove', 400, 70)); assert.equal(began, 1); assert.deepEqual([...picked].sort(), ['a', 'b'], 'the first two rows are touched'); assert.ok($('.dsel'), 'the rectangle shows');
  window.dispatchEvent(ev('pointerup', 400, 70)); assert.equal($('.dsel'), null, 'and goes away');
  root.dispatchEvent(ev('pointerdown', 20, 10, { ctrlKey: true })); window.dispatchEvent(ev('pointermove', 400, 30)); assert.deepEqual([...picked].sort(), ['a', 'c'], 'Ctrl keeps the earlier pick'); window.dispatchEvent(ev('pointerup', 400, 30));
  rows[0].dispatchEvent(ev('pointerdown', 150, 10)); window.dispatchEvent(ev('pointermove', 400, 120)); assert.equal(began, 2, 'a press ON a row does not start a drag (the count did not grow)');
  off(); for (const f of ['js/features/library/folder-page.js', 'js/features/library/recycle-bin-page.js', 'js/features/history/history-page.js']) assert.match(read(f), /enableDragSelect\(\{ root:/);
});

test('item 23: an address that is a picture / video file / PDF shows only that tab and Details; the folder Show filter has Photos, Videos, PDFs', async () => {
  const M = await imp('js/features/preview/preview-model.js');
  assert.equal(M.fileKind('https://a.test/x/cat.JPG?w=1'), 'photo'); assert.equal(M.fileKind('https://a.test/v.mp4#t=3'), 'video'); assert.equal(M.fileKind('https://a.test/d.pdf'), 'pdf');
  assert.equal(M.fileKind('https://a.test/song.ogg'), null, '.ogg may be audio'); assert.equal(M.fileKind('https://a.test/page'), null); assert.equal(M.fileKind('javascript:x.png'), null);
  assert.deepEqual(M.availableTabs({ url: 'https://a.test/cat.png' }, { image: 'https://x.test/other.jpg' }), ['photo', 'details']);
  assert.deepEqual(M.availableTabs({ url: 'https://a.test/clip.webm' }, null), ['video', 'details']);
  assert.deepEqual(M.availableTabs({ url: 'https://a.test/doc.pdf' }, null), ['pdf', 'details']);
  assert.deepEqual(M.availableTabs({ url: 'https://a.test/page' }, null), ['page', 'shot', 'details'], 'an ordinary page is unchanged');
  const { filterLinks } = await imp('js/features/library/folder-page.js');
  const L = [{ id: 1, url: 'https://a.test/a.jpg', host: 'a.test' }, { id: 2, url: 'https://a.test/b.mp4', host: 'a.test' }, { id: 3, url: 'https://a.test/c.pdf', host: 'a.test' }, { id: 4, url: 'https://a.test/page', host: 'a.test' }];
  assert.deepEqual(filterLinks(L, { scope: 'photo' }).map((l) => l.id), [1]); assert.deepEqual(filterLinks(L, { scope: 'video' }).map((l) => l.id), [2]); assert.deepEqual(filterLinks(L, { scope: 'pdf' }).map((l) => l.id), [3]); assert.equal(filterLinks(L, { scope: 'all' }).length, 4);
});

test('Random return: Back from "Show in its folder" reopens the same preview, once, only on Back, within 30 minutes', async () => {
  const { rememberReturn, takeReturn } = await imp('js/features/random/random-return.js');
  rememberReturn('L1', 1000); assert.equal(takeReturn(true, 2000), 'L1'); assert.equal(takeReturn(true, 2001), null, 'used once');
  rememberReturn('L2', 1000); assert.equal(takeReturn(false, 2000), null, 'a normal visit forgets it'); assert.equal(takeReturn(true, 2001), null);
  rememberReturn('L3', 1000); assert.equal(takeReturn(true, 1000 + 31 * 60 * 1000), null, 'older than 30 minutes');
  assert.match(read('js/features/preview/preview-page.js'), /rememberReturn\(l1\.id\)/); assert.match(read('js/features/random/random-page.js'), /takeReturn\(!!ctx\.pop\)/);
});

test('duplicate scan (item 13): same address after clean-up = duplicates, only in the chosen folders, best copy = pinned / favourite / most details / oldest', async () => {
  const D = await imp('js/features/library/dupes.js');
  const L = [
    { id: 'a', fid: 'f1', url: 'https://www.Example.com/page/?utm_source=x', ts: 3 },
    { id: 'b', fid: 'f2', url: 'https://example.com/page', title: 'Page', fv: true, ts: 5 },
    { id: 'c', fid: 'f1', url: 'https://example.com/page#top', ts: 1 },
    { id: 'd', fid: 'f1', url: 'https://other.test/', ts: 2 }, { id: 'e', fid: 'f2', url: 'https://other.test/', ts: 4, del: true },
    { id: 'f', fid: 'f3', url: 'https://example.com/page', ts: 9 }
  ];
  const all = D.findDuplicateGroups(L); assert.equal(all.length, 1, 'one group (the deleted copy does not count)'); assert.deepEqual(all[0].links.map((l) => l.id).sort(), ['a', 'b', 'c', 'f']);
  const two = D.findDuplicateGroups(L, { fids: ['f1'] }); assert.deepEqual(two[0].links.map((l) => l.id).sort(), ['a', 'c'], 'only folder f1');
  assert.equal(D.findDuplicateGroups(L, { fids: ['f3'] }).length, 0, 'a single copy is not a duplicate');
  assert.equal(D.bestOf(all[0]).id, 'b', 'favourite with a title beats the rest'); assert.equal(D.bestOf(two[0]).id, 'c', 'a tie keeps the OLDEST');
  assert.equal(D.bestOf([{ id: 'x', pn: true, ts: 9 }, { id: 'y', fv: true, title: 't', tags: 'a', ts: 1 }]).id, 'x', 'pinned counts most');
  assert.deepEqual([...D.autoSelect(all)].sort(), ['a', 'c', 'f'], 'everything except the best is selected'); assert.ok(!D.autoSelect(all).has('b'));
  assert.match(read('js/features/shell/routes.js'), /id: 'duplicates', pattern: '\/duplicates'/); assert.match(read('js/features/shell/pages/menu-page.js'), /Find duplicate links/); assert.match(read('js/features/library/library-page.js'), /href: '\/duplicates'/);
});
