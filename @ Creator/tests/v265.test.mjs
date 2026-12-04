// v2.6.5 tests: soft back layers, selection guard, link clipboard, domain filter, toast time, smooth details, folder menu order, blur/report rules, context layout
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setupDom, tick } from './helpers/dom-env.mjs';

const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(fileURLToPath(new URL(p, root)), 'utf8');
setupDom();
const imp = (p) => import(new URL(p, root).href);

test('nav-stack: a soft layer owns Back but does not switch shortcuts off', async () => {
  const { pushLayer, layerCount, hardLayerCount, resetLayers } = await imp('js/core/nav-stack.js');
  resetLayers();
  const soft = pushLayer(() => {}, { soft: true });
  assert.equal(layerCount(), 1); assert.equal(hardLayerCount(), 0, 'select mode must not block Esc / Ctrl+A');
  const hard = pushLayer(() => {});
  assert.equal(hardLayerCount(), 1); hard.remove(); soft.remove(); resetLayers();
  assert.match(read('js/core/shortcuts.js'), /hardLayerCount\(\) > 0/); assert.match(read('js/ui/pull-refresh.js'), /hardLayerCount\(\) > 0/);
});

test('shortcuts: an entry with when() steps aside (Ctrl+C with text selected stays the browser copy)', () => {
  assert.match(read('js/core/shortcuts.js'), /s\.when && !s\.when\(e\)\) continue/);
  const fp = read('js/features/library/folder-page.js');
  assert.match(fp, /keys: 'mod\+c'[^\n]*when: canClip/); assert.match(fp, /keys: 'mod\+x'[^\n]*when: canClip/); assert.match(fp, /keys: 'mod\+v'[^\n]*when: \(\) => !isFav && !!liveClip\(engine\)/);
  assert.match(fp, /const textSelected = /);
});

test('sel-guard: nothing picked closes at once, the guard starts and stops cleanly', async () => {
  const { createSelGuard } = await imp('js/ui/sel-guard.js');
  const { resetLayers, layerCount } = await imp('js/core/nav-stack.js'); resetLayers();
  let n = 0, dropped = 0;
  const g = createSelGuard({ count: () => n, drop: () => { dropped++; }, noun: 'link' });
  g.start(); g.start(); assert.equal(layerCount(), 1, 'start is idempotent: one back layer');
  assert.equal(await g.ask(), true); assert.equal(dropped, 1, 'with nothing picked there is nothing to ask');
  g.stop(); g.stop(); assert.equal(layerCount(), 0); resetLayers();
});

test('link clipboard: copy / cut remember ids, deleted links are dropped, an empty clip is gone', async () => {
  const c = await imp('js/features/library/link-clip.js');
  c.clearClip(); assert.equal(c.getClip(), null); assert.equal(c.setClip([], 'copy'), null);
  c.setClip(['a', 'b', 'c'], 'cut', 'f1'); assert.equal(c.getClip().mode, 'cut');
  const engine = { getLink: (id) => (id === 'a' ? { id } : id === 'b' ? { id, del: 1 } : null) };
  assert.deepEqual(c.liveClip(engine).ids, ['a'], 'a deleted or missing link is skipped');
  c.setClip(['x'], 'copy'); assert.equal(c.liveClip(engine), null); assert.equal(c.getClip(), null);
});

test('folder domain filter: every site can be reached (chips + All sites popup), search is pure', async () => {
  const { filterDomains } = await imp('js/features/library/domain-picker.js');
  const counts = [['youtube.com', 5], ['github.com', 3], ['example.org', 1]];
  assert.deepEqual(filterDomains(counts, 'git'), [['github.com', 3]]); assert.equal(filterDomains(counts, '').length, 3); assert.equal(filterDomains(counts, 'zzz').length, 0);
  const fp = read('js/features/library/folder-page.js');
  assert.match(fp, /CHIP_MAX = 24/); assert.match(fp, /openDomainPicker/); assert.doesNotMatch(fp, /\.slice\(0, 24\)\.map/);
});

test('folder three-dot menu: the owner order, wide screens keep the rest outside, Select links is gone from the Library menu', () => {
  const fp = read('js/features/library/folder-page.js');
  const order = ["label: 'Refresh'", "label: 'Random preview'", "label: 'Select multiple'", "fetchAll, phone", "label: 'Add links here'", "label: 'Export this folder'", "label: 'Delete'", "label: 'Folder settings'"];
  let at = fp.indexOf("const groups = isFav ? ["); assert.ok(at > 0); const from = fp.indexOf("] : [", at);
  for (const o of order) { const i = fp.indexOf(o, from); assert.ok(i > at, o); assert.ok(i >= at); at = i; }
  assert.match(fp, /phone && \{ label: 'Add links here'/, 'Add links is in the menu on phones only'); assert.match(fp, /const fetchAll = \{ label: 'Fetch details'/);
  assert.doesNotMatch(read('js/features/library/folder-actions.js'), /Select links/); assert.doesNotMatch(read('js/features/library/library-page.js'), /onSelectMode/);
  assert.match(read('css/pages/library.css'), /\.fp-add, \.fp-rand \{ display: none; \}/);
  assert.match(fp, /fp-closesel/); assert.match(fp, /closeSelBtn\.hidden = !st\.selecting/);
  assert.doesNotMatch(fp, /label: 'Rename folder', icon: 'edit', onSelect/, 'v2.6.6: Rename folder left the menu (a pencil in the title does it)'); assert.match(fp, /class: 'fp-edit'/); assert.match(fp, /Export \(not for locked folders\)/);
});

test('bulk bar: labels follow the state; Move and Copy open the target folder', () => {
  const fp = read('js/features/library/folder-page.js');
  for (const x of ["allFv ? 'Unfavourite' : 'Favourite'", "allPn ? 'Unpin' : 'Pin'", "allRl ? 'Remove from read later' : 'Read later'", "allBl ? 'Unblock from Random' : 'Block from Random'"]) assert.ok(fp.includes(x), x);
  assert.match(fp, /router\.navigate\(`\/folder\/\$\{encodeURIComponent\(target\)\}`\)/);
  const la = read('js/features/library/link-actions.js'); assert.match(la, /export async function moveLinksTo/); assert.match(la, /export async function copyLinksTo/); assert.match(la, /onTarget/);
});

test('toast: the Toast time is the ceiling; only an Undo about SEVERAL things stays 5 s', async () => {
  const { toast } = await imp('js/ui/toast.js'); const { prefs } = await imp('js/core/local-prefs.js');
  document.body.insertAdjacentHTML('beforeend', '<div id="toast-host"></div>'); const host = document.getElementById('toast-host');
  prefs.set('toast.duration', 1000);
  const life = (msg, o) => { host.replaceChildren(); const d = toast(msg, o); const el = host.firstElementChild; const v = el.style.getPropertyValue('--life'); d(); return v; };
  assert.equal(life('plain', {}), '1000ms'); assert.equal(life('own long duration', { duration: 6000 }), '1000ms', 'a caller can only ask for LESS');
  assert.equal(life('undo one', { action: { label: 'Undo', onClick() {} }, duration: 6000 }), '2000ms', 'v2.6.6: an Undo toast stays 2 s at least, even when the Toast time is shorter');
  prefs.set('toast.duration', 3000); assert.equal(life('undo one 3s', { action: { label: 'Undo', onClick() {} } }), '3000ms', 'a single Undo follows the person\'s Toast time when it is longer than 2 s'); prefs.set('toast.duration', 1000);
  assert.equal(life('undo many', { action: { label: 'Undo', onClick() {} }, many: true }), '5000ms');
  prefs.set('toast.duration', 10000); assert.equal(life('undo many long', { action: { label: 'Undo', onClick() {} }, many: true }), '10000ms');
  prefs.remove('toast.duration'); host.replaceChildren();
});

test('smooth details: motion rules and the fallback', async () => {
  const { motionAllowed } = await imp('js/ui/smooth-details.js');
  const doc = (d) => ({ documentElement: { dataset: d } }); const mm = (reduce) => () => ({ matches: reduce });
  assert.equal(motionAllowed(doc({}), mm(false)), true); assert.equal(motionAllowed(doc({ transitions: 'off' }), mm(false)), false); assert.equal(motionAllowed(doc({ motion: 'reduce' }), mm(false)), false);
  assert.equal(motionAllowed(doc({ motion: 'system' }), mm(true)), false); assert.equal(motionAllowed(doc({ motion: 'full' }), mm(true)), true);
  // v2.6.6: Advanced options is a CSS grid-row disclosure now (the same transition both ways); smoothDetails is kept but unused
  const imp6 = read('js/features/import/import-form.js'); assert.doesNotMatch(imp6.replace(/\/\/.*$/gm, ''), /smoothDetails\(/); assert.match(imp6, /class: 'imp-collapse'/); assert.match(read('css/pages/data.css'), /grid-template-rows: 0fr/);
});

test('blur and reports: re-check event, one report button, Cancel report, hidden when the switch is off, See anyway is one visit', () => {
  const sl = read('js/core/sensitive-lists.js'); assert.match(sl, /export function listFlagsOf/); assert.match(sl, /export const announceSensChange/); assert.match(sl, /return listFlagsOf\(link\)/);
  assert.match(read('js/ui/thumb.js'), /addEventListener\('lk:sens'/); assert.match(read('js/ui/thumb.js'), /el\.__sens = /);
  const pp = read('js/features/preview/preview-page.js'); assert.match(pp, /addEventListener\('lk:sens', paintVeil\)/); assert.match(pp, /revealedUrls\.clear\(\)/);
  const t = read('js/features/preview/preview-tabs.js'); assert.doesNotMatch(t, /dataset\.blur === 'on' \? \[sensitiveSection/, 'v2.6.6: the Sensitive block is always shown'); assert.match(t, /sensitiveSection\(\{ link/);
  const s = read('js/features/preview/sens-section.js'); assert.match(s, /listed \? 'Report not sensitive' : 'Report as sensitive'/); assert.match(s, /'Cancel report'/); assert.match(s, /announceSensChange\(\)/);
  assert.doesNotMatch(s, /'Undo report'/);
  const cat = read('js/features/settings/catalog.js'); assert.match(cat, /label: 'Blur sensitive content \(Beta\)', info: /);
});

test('accent-based theme: default OFF everywhere, synced with the Accent color choice', () => {
  for (const f of ['index.html', 'login.html', 'docs.html', 'privacy.html', 'terms.html']) assert.match(read(f), /v\['ui\.accentTheme'\] !== true\) d\.dataset\.neutral/, f);
  for (const f of ['js/core/appearance.js', 'js/public.js', 'js/notfound.js', 'js/features/settings/controls.js']) assert.match(read(f), /ui\.accentTheme'?, false|accentTheme, false/, f);
  assert.match(read('js/core/app-data.js'), /tintKeys/);
});

test('URL cards keep the browser tooltip (HTML title), the app tooltip skips them', () => {
  for (const f of ['js/features/library/link-row.js', 'js/features/history/history-page.js', 'js/features/library/recycle-bin-page.js']) assert.match(read(f), /data-native-title/, f);
  assert.match(read('js/ui/tooltip.js'), /data-native-title/);
});

test('selection guard is on History and the Recycle Bin; long press selects there too; folder cards do not light up', () => {
  for (const f of ['js/features/history/history-page.js', 'js/features/library/recycle-bin-page.js']) { const s = read(f); assert.match(s, /createSelGuard/); assert.match(s, /attachLongPress/); assert.match(s, /guard\.stop\(\)/); }
  assert.match(read('js/ui/long-press.js'), /addEventListener\('dragstart'/);
  assert.doesNotMatch(read('css/pages/library.css').replace(/\/\*[\s\S]*?\*\//g, ''), /\.fcard:active \.fd-front/);
});

test('Suggested links can come from All folders (default) or This folder', () => {
  const r = read('js/features/preview/preview-related.js'); assert.match(r, /let relScope = 'all'/); assert.match(r, /'This folder'/); assert.match(r, /x\.fid === link\.fid/);
});

test('profile edit: no sticky Save / Cancel bar over the typing field; PIN keys are smaller on phones', () => {
  assert.doesNotMatch(read('css/pages/profile.css').replace(/\/\*[\s\S]*?\*\//g, ''), /\.pe-actions \{[^}]*position: sticky/);
  assert.match(read('css/pages/lock.css'), /height: clamp\(52px, 8\.5vh, 58px\)/);
});

test('hover tick box for mouse screens, the last untick ends the selection', () => {
  assert.match(read('css/pages/library.css'), /\.lrow:not\(\.is-selecting\):not\(\.is-selected\):has\(\.thb:hover\) \.lcheck/);
  assert.match(read('js/features/library/folder-page.js'), /st\.byBox && !st\.selected\.size/);
});

test('context layout (v2.6.5): all context files in @ Creator/Contexts, no version range in planning file names', async () => {
  assert.ok(fs.existsSync(fileURLToPath(new URL('@ Creator/Contexts/CONTEXT-v2.6.md', root))));
  assert.ok(fs.existsSync(fileURLToPath(new URL('@ Creator/MASTER-PROMPT-v2.md', root)))); assert.ok(fs.existsSync(fileURLToPath(new URL('@ Creator/PLAN-v2.md', root))));
  assert.match(read('@ Creator/tools/check.mjs'), /@ Creator\/Contexts\/CONTEXT-v/);
  await tick(0);
});
