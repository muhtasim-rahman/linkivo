// v2.6.3 slice A: floating scrollbar geometry, auto motion helpers, neutral tone tokens, scroll-to-top limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const load = (p) => import(pathToFileURL(path.join(root, p)).href);

test('thumbGeometry: size follows the visible share, offset follows the scroll position, null when nothing scrolls', async () => {
  const { thumbGeometry } = await load('js/ui/float-scroll.js');
  assert.equal(thumbGeometry({ scrollTop: 0, scrollHeight: 500, clientHeight: 500, trackHeight: 400 }), null);
  const top = thumbGeometry({ scrollTop: 0, scrollHeight: 2000, clientHeight: 500, trackHeight: 400 });
  assert.equal(top.offset, 0); assert.equal(Math.round(top.size), 100);
  const end = thumbGeometry({ scrollTop: 1500, scrollHeight: 2000, clientHeight: 500, trackHeight: 400 });
  assert.equal(Math.round(end.offset + end.size), 400);   // the thumb ends exactly at the end of the track
  const huge = thumbGeometry({ scrollTop: 10, scrollHeight: 100000, clientHeight: 500, trackHeight: 400 });
  assert.equal(huge.size, 36);   // never smaller than the minimum, so it stays grabbable
  const over = thumbGeometry({ scrollTop: 99999, scrollHeight: 2000, clientHeight: 500, trackHeight: 400 });
  assert.ok(over.offset <= 400 - over.size + 0.001);   // an over-scroll never pushes the thumb out of the track
});

test('startFloatScroll and startAutoMotion do nothing on a touch device or without the needed APIs', async () => {
  const { startFloatScroll } = await load('js/ui/float-scroll.js');
  const { startAutoMotion, detailsTimes } = await load('js/ui/auto-motion.js');
  assert.equal(typeof startFloatScroll(), 'function');   // no document here: a harmless stop function
  assert.equal(typeof startAutoMotion(), 'function');
  assert.ok(detailsTimes({ from: 40, to: 60 }).duration >= 160); assert.ok(detailsTimes({ from: 0, to: 5000 }).duration <= 300);
});

test('floating scrollbar: native bar hidden only while the script runs, touch keeps its own, wired in the app and the public pages', () => {
  const css = read('css/core/base.css'); assert.match(css, /html\.fscroll, html\.fscroll \* \{ scrollbar-width: none; \}/); assert.match(css, /\.fsb-layer \{ position: fixed/);
  assert.match(read('js/ui/float-scroll.js'), /\(hover: hover\) and \(pointer: fine\)/);
  assert.match(read('js/main.js'), /startFloatScroll\(\);/); assert.match(read('js/public.js'), /startFloatScroll\(\);/);
  assert.match(read('js/main.js'), /startAutoMotion\(\);/); assert.match(read('js/public.js'), /startAutoMotion\(\);/);
});

test('neutral tone: every accent except blue gets neutral surfaces, blue keeps the blue ones, the bar color follows', () => {
  const t = read('css/core/tokens.css');
  assert.match(t, /:root\[data-neutral\]\[data-accent\] \{/); assert.match(t, /:root\[data-theme='dark'\]\[data-neutral\]\[data-accent\] \{/);   // v2.6.4: data-neutral selects them
  assert.match(t, /--bg: #09090b; --surface: #111114/);
  assert.match(t, /:root\[data-theme='dark'\] \{\s*color-scheme: dark;\s*--bg: #060d1a/);   // the primary (blue) dark surfaces are unchanged
  const a = read('js/core/appearance.js'); assert.match(a, /PRIMARY_ACCENT = 'blue'/); assert.match(a, /barFor\('dark'\)/);
});

test('scroll-to-top: one 700px limit (v2.6.5, was 320), no hysteresis, the button lives in <body>', () => {
  const fp = read('js/features/library/folder-page.js');
  assert.match(fp, /export const TOP_AT = 700;/); assert.match(fp, /document\.body\.appendChild\(topBtn\)/); assert.match(fp, /scroller\.scrollTop > TOP_AT/);
  assert.doesNotMatch(fp, /TOP_SHOW|TOP_HIDE/);
});

test('install card has no glow shadow', () => {
  const k = read('css/components/kit.css'); const rule = k.slice(k.indexOf('.icard { position: relative;'), k.indexOf('.icard > .icard-logo'));
  assert.doesNotMatch(rule, /box-shadow/);
});
