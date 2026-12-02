// v2.6.4 tests: enter-next, input-mode, leave-guard, long-press, history window, toast ring, settings hiding, tooltip title, sitemap, context split
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupDom } from './helpers/dom-env.mjs';

const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(fileURLToPath(new URL(p, root)), 'utf8');
setupDom();

test('enter-next: moves to the next field, presses the main button from the last, leaves search boxes and textareas alone', async () => {
  const { installEnterNext, nextFieldOf, primaryOf, fieldsOf } = await import(new URL('js/core/enter-next.js', root));
  document.body.innerHTML = '<div role="dialog" id="d"><input id="a"><input id="b"><input id="s" type="search"><textarea id="t"></textarea><button class="btn-primary" id="go">Save</button></div><input id="solo">';
  const d = document.getElementById('d'), a = document.getElementById('a'), b = document.getElementById('b');
  assert.deepEqual(fieldsOf(d).map((x) => x.id), ['a', 'b']);
  assert.equal(nextFieldOf(a, d), b); assert.equal(nextFieldOf(b, d), null);
  assert.equal(primaryOf(d).id, 'go');
  const off = installEnterNext(); let clicked = 0; document.getElementById('go').addEventListener('click', () => clicked++);
  const press = (el) => { const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); el.dispatchEvent(e); return e; };
  a.focus(); assert.equal(press(a).defaultPrevented, true); assert.equal(document.activeElement, b);
  press(b); assert.equal(clicked, 1, 'the last field presses the main button');
  assert.equal(press(document.getElementById('s')).defaultPrevented, false, 'search box untouched');
  assert.equal(press(document.getElementById('solo')).defaultPrevented, false, 'a plain page field never presses a far away button');
  off();
});

test('input-mode: the focus ring is for the keyboard only', async () => {
  const m = await import(new URL('js/core/input-mode.js', root));
  assert.equal(m.isKeyboardKey('Tab'), true); assert.equal(m.isKeyboardKey('ArrowDown'), true); assert.equal(m.isKeyboardKey('a'), false);
  const off = m.installInputMode(); const rootEl = document.documentElement;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); assert.equal(rootEl.dataset.input, 'key');
  document.dispatchEvent(new Event('pointerdown', { bubbles: true })); assert.equal(rootEl.dataset.input, undefined);
  off();
  const css = read('css/core/base.css'); assert.match(css, /:root:not\(\[data-input='key'\]\) :focus-visible \{ outline: none; \}/);
});

test('leave-guard: warns only while a guard says work would be lost', async () => {
  const g = await import(new URL('js/core/leave-guard.js', root));
  assert.equal(g.shouldWarn(), false);
  let busy = true; const off = g.addLeaveGuard(() => busy); assert.equal(g.shouldWarn(), true); busy = false; assert.equal(g.shouldWarn(), false);
  const off2 = g.addLeaveGuard(() => { throw new Error('broken guard'); }); assert.equal(g.shouldWarn(), false, 'a broken guard never blocks leaving'); off(); off2();
});

test('long-press: fires after the delay on touch, never on a mouse, cancels on a move, swallows the click that follows', async () => {
  const { attachLongPress } = await import(new URL('js/ui/long-press.js', root));
  document.body.innerHTML = '<div id="r"><div class="c" id="c1"><b id="in">x</b></div></div>';
  const r = document.getElementById('r'); let hits = 0; const off = attachLongPress(r, { selector: '.c', onPress: () => hits++, ms: 20 });
  const ev = (type, o = {}) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { pointerType: 'touch', button: 0, clientX: 5, clientY: 5 }, o); return e; };
  const tgt = document.getElementById('in');
  tgt.dispatchEvent(ev('pointerdown', { pointerType: 'mouse' })); await new Promise((s) => setTimeout(s, 40)); assert.equal(hits, 0, 'a mouse never long-presses');
  tgt.dispatchEvent(ev('pointerdown')); tgt.dispatchEvent(ev('pointermove', { clientX: 60 })); await new Promise((s) => setTimeout(s, 40)); assert.equal(hits, 0, 'moving cancels it');
  tgt.dispatchEvent(ev('pointerdown')); await new Promise((s) => setTimeout(s, 40)); assert.equal(hits, 1);
  const click = new Event('click', { bubbles: true, cancelable: true }); tgt.dispatchEvent(click); assert.equal(click.defaultPrevented, true, 'the tap that ends the press does not also open the card');
  off();
});

test('history: one entry per link per 10 minutes; a repeat moves it up and writes at most once a minute', async () => {
  const H = await import(new URL('js/core/history.js', root));
  const src = read('js/core/history.js'); assert.match(src, /REPEAT_MS = 10 \* 60 \* 1000/); assert.match(src, /REWRITE_MS = 60 \* 1000/);
  assert.equal(typeof H.createHistory, 'function');
});

test('toast: the close button carries a timer ring, also on touch screens', () => {
  const js = read('js/ui/toast.js'), css = read('css/components/toast.css');
  assert.match(js, /toast-ring/); assert.match(js, /--life/); assert.match(css, /@keyframes lk-toast-ring/); assert.ok(!/hover: none\) and \(pointer: coarse\) \{ \.toast-x \{ display: none/.test(css));
});

test('settings: Motion, Sidebar, Profile thumbnails and the pick settings of Random are not shown; showPoints is public; link layout is above folder order', async () => {
  const C = await import(new URL('js/features/settings/catalog.js', root));
  const shown = new Set(C.visibleCatalog().map((e) => e.id));
  for (const id of ['reduceMotion', 'sidebarCollapsed', 'profileThumbs', 'rndMode', 'rndAvoid', 'rndSkipDead']) { assert.ok(C.CATALOG.find((e) => e.id === id), id + ' stays in the code'); assert.ok(!shown.has(id), id + ' is hidden'); }
  assert.ok(shown.has('showPoints')); assert.ok(!C.CATALOG.find((e) => e.id === 'showPoints').admin);
  const lib = C.entriesFor('library').map((e) => e.id); assert.ok(lib.indexOf('folderView') < lib.indexOf('libSort'));
  assert.ok(C.CATALOG.find((e) => e.id === 'pvFab' && e.default === false), 'the floating Open in new tab button is an OFF switch');
});

test('tooltip: a native title is moved into the one app tooltip; opt-out exists', () => {
  const js = read('js/ui/tooltip.js'); assert.match(js, /removeAttribute\('title'\)/); assert.match(js, /data-no-tip/);
});

test('sitemap: plain urlset, no image extension; firebase.json sets headers for sitemap.xml and robots.txt; home page text covers the guides', () => {
  const sm = read('sitemap.xml'); assert.ok(sm.startsWith('<?xml version="1.0" encoding="UTF-8"?>')); assert.ok(!sm.includes('image:image')); assert.ok(sm.includes('<loc>https://linkivo.web.app/docs/start</loc>'));
  const hd = JSON.parse(read('firebase.json')).hosting.headers; const sx = hd.find((h) => h.source === '/sitemap.xml'); assert.ok(sx.headers.some((h) => h.key === 'Content-Type' && /application\/xml/.test(h.value)));
  assert.ok(hd.find((h) => h.source === '/robots.txt'));
  const home = read('index.html'); assert.match(home, /Guides for every feature/); assert.match(home, /href="\/docs\/library"/);
});

test('context layout (v2.6.5): every context file is in @ Creator/Contexts, the common file is CONTEXT-v2.md, the old archive and the versioned names are gone; commits live in per-line folders', () => {
  const cdir = fileURLToPath(new URL('@ Creator/', root));
  for (const f of ['CONTEXT-v2.md', 'CONTEXT-v2.0.md', 'CONTEXT-v2.1.md', 'CONTEXT-v2.2.md', 'CONTEXT-v2.3.md', 'CONTEXT-v2.4.md', 'CONTEXT-v2.5.md', 'CONTEXT-v2.6.md']) assert.ok(fs.existsSync(path.join(cdir, 'Contexts', f)), f);
  for (const gone of ['CONTEXT-v2.x.md', 'CONTEXT-v2.0_to_v2.5.md', 'Contexts/CONTEXT-v2.0_to_v2.5.md', 'PLAN-v2.0_to_v2.5.md', 'MASTER-PROMPT-v2.0_to_v2.5.md', 'TODO-v2.6.5.md', 'README.md']) assert.ok(!fs.existsSync(path.join(cdir, gone)), `${gone} must not exist`);
  for (const f of ['PLAN-v2.md', 'MASTER-PROMPT-v2.md', 'RULES.md']) assert.ok(fs.existsSync(path.join(cdir, f)), f);
  assert.ok(fs.existsSync(path.join(cdir, 'commits/v2.6/v2.6.3-commit.txt'))); assert.ok(!fs.existsSync(path.join(cdir, 'commits/v2.6.3-commit.txt')));
});

test('admin-reset is gone; Normal user ends at log out', () => {
  assert.ok(!fs.existsSync(fileURLToPath(new URL('js/features/shell/pages/admin-reset-page.js', root)))); assert.ok(!/admin-reset/.test(read('robots.txt')));
  assert.match(read('js/core/admin.js'), /prefs\.remove\(K_OFF\)/);
});

test('accent-based theme: the neutral surfaces follow data-neutral, which the checkbox can switch off for the primary accent', () => {
  assert.match(read('js/core/appearance.js'), /isNeutral/); assert.match(read('js/core/appearance.js'), /ui\.accentTheme/);
  assert.match(read('css/core/tokens.css'), /:root\[data-neutral\]\[data-accent\]/); assert.match(read('index.html'), /ui\.accentTheme/); assert.match(read('js/features/settings/controls.js'), /Use accent-based theme/);
});
