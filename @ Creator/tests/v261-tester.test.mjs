// v2.6.1 Metadata tester: the pure core (list parsing, classes, summary, reports), the built-in lists (nothing adult in the repository) and the screen (engines, cache skip,
// no address limit, filters, report download).
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom, tick, waitFor } from './helpers/dom-env.mjs';

const { w } = setupDom('http://localhost/settings');
const C = await import('../../js/features/settings/tester-core.js');
const S = await import('../../js/features/settings/tester-samples.js');

test('the address list: any separator, scheme added, duplicates and junk dropped, no limit', () => {
  const { urls, dropped } = C.parseUrlList('https://a.test/1\nexample.org/x, https://a.test/1  http://b.test\nnot an address\n\n');
  assert.deepEqual(urls, ['https://a.test/1', 'https://example.org/x', 'http://b.test']); assert.equal(dropped, 3, '"not", "an", "address" are three tokens that are not addresses');
  const big = Array.from({ length: 5000 }, (_, i) => `https://s${i}.test/`).join('\n'); assert.equal(C.parseUrlList(big).urls.length, 5000, 'no limit of 25 any more');
});
test('classes and summary: complete, partial, failed; engines, errors, flags and times', () => {
  const R = [
    { url: 'a', ok: true, title: 'A', image: 'https://i/a.jpg', desc: 'd', kw: 'k', engine: 'direct', ms: 100, fl: '' },
    { url: 'b', ok: true, title: 'b.test', partial: true, engine: 'derived', ms: 900, fl: 'a' },
    { url: 'c', ok: false, error: 'HTTP 404', engine: '', ms: 50 },
    { url: 'd', ok: true, title: 'D', engine: 'master', cached: 'master', ms: 0, fl: 'av' },
    { url: 'e', ok: true, title: 'E', engine: 'gas', ms: 1500 }
  ];
  assert.deepEqual(R.map(C.classify), ['ok', 'partial', 'failed', 'ok', 'ok']);
  const s = C.summarize(R, 4321);
  assert.equal(s.total, 5); assert.equal(s.ok, 3); assert.equal(s.partial, 1); assert.equal(s.failed, 1); assert.equal(s.okRate, 60); assert.equal(s.usableRate, 80);
  assert.equal(s.masterHits, 1); assert.deepEqual(s.flagged, { a: 2, v: 1 }); assert.equal(s.byEngine.gas, 1); assert.equal(s.errors['HTTP 404'], 1); assert.equal(s.withImage, 1);
  assert.equal(s.avgMs, Math.round((100 + 900 + 50 + 1500) / 4), 'a master hit costs nothing and is not in the time figures'); assert.equal(s.wallMs, 4321);
  const rep = C.buildReport({ results: R, mode: 'hybrid', options: { skipCaches: true }, appVersion: '2.6.1', workerVersion: '2.6.1', startedAt: 0, wallMs: 10 });
  assert.equal(rep.results.length, 5); assert.equal(rep.results[0].inputUrl, 'a'); assert.equal(rep.results[1].class, 'partial'); assert.equal(rep.results[1].flags, 'a');
  const txt = C.reportText(rep); assert.match(txt, /mode hybrid/); assert.match(txt, /Total 5/); assert.match(txt, /FAILED .*HTTP 404.* c /); assert.ok(!/ A \|/.test(txt), 'complete results are not listed');
});
test('built-in lists: 50 varied addresses, nothing adult in the repository, WhatsApp extras are made-up codes', () => {
  assert.equal(S.VARIETY_50.length, 50); assert.equal(new Set(S.VARIETY_50).size, 50); assert.equal(S.SAMPLE_URLS.length, 25);
  assert.ok(S.VARIETY_50.some((u) => /localhost|169\.254/.test(u)), 'the two addresses the Worker must refuse');
  assert.ok(!S.VARIETY_50.concat(S.WHATSAPP_EXTRA).some((u) => /porn|xvideos|xnxx|xhamster|xxx|hentai|onlyfans|faphouse|txnhh/i.test(u)));
  assert.ok(S.WHATSAPP_EXTRA.every((u) => /LinkivoTest|LINKIVOTEST/.test(u)));
});

function fakeWorker(handler) { const calls = []; const real = globalThis.fetch; globalThis.fetch = async (url, init = {}) => { const body = init.body ? JSON.parse(init.body) : null; calls.push({ url: String(url), body }); return handler(String(url), body); }; return { calls, restore: () => { globalThis.fetch = real; } }; }
const WC = await import('../../js/core/worker-client.js'); WC.setTokenProvider(async () => 'tok'); WC.setMasterReader(null);
const { renderTester } = await import('../../js/features/settings/metadata-tester.js');
const live = (u, body) => ({ url: u, ok: true, title: 'T ' + u, engine: 'direct', ms: 12, log: [{ engine: 'direct', ok: true, ms: 12 }] });
const okWorker = (url, body) => (url.endsWith('/health') ? new Response('{"ok":true,"version":"2.6.1"}') : new Response(JSON.stringify({ ok: true, results: body.urls.map((u) => live(u, body)) })));

test('screen: 120 addresses run (no limit), engine and cache options reach the Worker, the filter and the report work', async () => {
  const f = fakeWorker(okWorker);
  const el = renderTester(); document.body.appendChild(el);
  const area = el.querySelector('textarea'); area.value = Array.from({ length: 120 }, (_, i) => `https://s${i}.test/`).join('\n'); area.dispatchEvent(new w.Event('input'));
  assert.match(el.querySelector('.mt-line .help').textContent, /120 addresses/);
  [...el.querySelectorAll('[role=radio]')].find((b) => b.textContent === 'Apps Script only').click();
  [...el.querySelectorAll('button')].find((b) => b.textContent === 'Run test').click();
  await waitFor(() => /120\/120 done/.test(el.querySelector('.help[aria-live]').textContent), 4000);
  const meta = f.calls.filter((c) => c.url.endsWith('/meta')); assert.ok(meta.length >= 40, 'groups of 3 per call: ' + meta.length);
  assert.ok(meta.every((c) => c.body.test && c.body.test.engine === 'gas' && c.body.test.noCache === true && c.body.test.store === false), 'engine, cache skip and no master write were sent');
  assert.equal(el.querySelectorAll('.mt-card').length, 120, 'all rows drawn (limit for "Show more" is 150)');
  [...el.querySelectorAll('[role=radio]')].find((b) => b.textContent === 'Failed').click(); assert.equal(el.querySelectorAll('.mt-card').length, 0);
  const saved = []; globalThis.URL.createObjectURL = (b) => { saved.push(b); return 'blob:t'; }; globalThis.URL.revokeObjectURL = () => {}; w.HTMLAnchorElement.prototype.click = function () {};
  [...el.querySelectorAll('button')].find((b) => b.textContent === 'Download JSON').click(); assert.equal(saved.length, 1);
  assert.equal(JSON.parse(await saved[0].text()).length, 120);
  [...el.querySelectorAll('button')].find((b) => b.textContent === 'Download report').click(); assert.match(await saved[1].text(), /Total 120/);
  el.remove(); f.restore();
});
test('screen: with "Skip every cache" off and the engine on Full the master list stays in use; a non-admin is told so', async () => {
  const f = fakeWorker((url, body) => (url.endsWith('/health') ? new Response('{"ok":true,"version":"2.6.1"}') : new Response(JSON.stringify({ ok: false, error: 'admin_only' }), { status: 403 })));
  const el = renderTester(); document.body.appendChild(el);
  el.querySelector('textarea').value = 'https://a.test/\nhttps://b.test/'; el.querySelector('textarea').dispatchEvent(new w.Event('input'));
  el.querySelector('#mt-skip').checked = false;
  [...el.querySelectorAll('button')].find((b) => b.textContent === 'Run test').click();
  await waitFor(() => /Only admins/.test(el.querySelector('.help[aria-live]').textContent), 3000);
  assert.equal(f.calls.find((c) => c.url.endsWith('/meta')).body.test.noCache, false);
  el.remove(); f.restore();
});
