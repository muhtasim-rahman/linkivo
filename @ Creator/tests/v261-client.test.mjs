// v2.6.1 client half of the master list: the app computes the SAME key as the Worker (so a record the Worker wrote is found), the same privacy filter, and the master
// lookup in fetchMeta serves known links without calling the Worker; refresh / test.noCache skip it; the sharing switches decide what the Worker may write.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWorker } from './helpers/load-worker.mjs';
import { setupDom } from './helpers/dom-env.mjs';

setupDom('http://localhost/library');
const { T } = await loadWorker();
const K = await import('../../js/core/meta-key.js');
const WC = await import('../../js/core/worker-client.js');
const { prefs } = await import('../../js/core/local-prefs.js');

const URLS = ['http://Example.com/a/b/', 'https://example.com/a/b?utm_source=x&fbclid=1#top', 'https://x.test/?b=2&a=1', 'https://x.test/?a=1&b=2', 'https://news.test/story?id=5', 'https://x.test/#!/app', 'https://EXAMPLE.com:443/', 'https://x.test/p/', 'https://x.test/ü?q=ä b'];
test('the app and the Worker compute the same normalized address and the same record key for every sample', async () => {
  for (const u of URLS) { assert.equal(K.normalizeKeyUrl(u), T.normalizeKeyUrl(u), u); assert.equal(await K.metaKey(u), await T.metaKey(u), u); }
  assert.equal(K.normalizeKeyUrl('ftp://x/'), null);
});
test('the app and the Worker agree on what may be shared', () => {
  for (const u of ['https://news.test/story?id=5', 'https://u:p@x.test/', 'https://x.test/?token=1', 'https://docs.google.com/d/1', 'https://x.test/?code=1', 'https://x.test/?page=2', 'https://acme.zoom.us/j/1', 'https://x.test/?X-Amz-Signature=a'])
    assert.equal(K.sharable(u), T.sharable(new URL(u)), u);
});
test('the app and the Worker agree on freshness, and a stored record becomes the usual result shape', () => {
  const D = 86400000, now = 200 * D;
  for (const r of [null, { t: 'x', ts: now - D }, { t: 'x', ts: now - 40 * D }, { w: 1, n: 1, ts: now - D }, { w: 1, n: 1, ts: now - 5 * D }, { w: 1, n: 7, ts: now - 5 * D }]) assert.equal(K.masterAction(r, now), T.masterAction(r, now), JSON.stringify(r));
  const x = K.recordToResult({ t: 'T', d: 'D', i: 'https://i/x.jpg', fl: 'a', fr: 0, sh: 'https://image.thum.io/a' }, 'https://www.site.test/p');
  assert.equal(x.ok, true); assert.equal(x.title, 'T'); assert.equal(x.image, 'https://i/x.jpg'); assert.equal(x.frameable, false); assert.equal(x.fl, 'a'); assert.equal(x.shot, 'https://image.thum.io/a'); assert.equal(x.cached, 'master'); assert.match(x.favicon, /site\.test/);
});

function fakeWorker() {
  const calls = []; const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => { const body = init.body ? JSON.parse(init.body) : null; calls.push({ url: String(url), body }); if (String(url).endsWith('/meta')) return new Response(JSON.stringify({ ok: true, results: body.urls.map((u) => ({ url: u, ok: true, title: 'Live ' + u, engine: 'direct', log: [] })) })); return new Response(JSON.stringify({ ok: true, stored: 1 })); };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
test('fetchMeta: a link found in the master list costs no Worker call; the rest is asked in groups; refresh and noCache skip the list', async () => {
  const w = fakeWorker(); WC.setTokenProvider(async () => 'tok');
  const known = 'https://known.test/page', fresh = 'https://fresh.test/page', reads = [];
  WC.setMasterReader(async (key) => { reads.push(key); return key === (await K.metaKey(known)) ? { t: 'From list', i: 'https://i/a.jpg', ts: Date.now() } : null; });
  const out = await WC.fetchMeta([known, fresh]);
  assert.equal(out.get(known).title, 'From list'); assert.equal(out.get(known).cached, 'master'); assert.equal(out.get(fresh).title, 'Live ' + fresh);
  const metaCalls = w.calls.filter((c) => c.url.endsWith('/meta')); assert.equal(metaCalls.length, 1); assert.deepEqual(metaCalls[0].body.urls, [fresh], 'only the unknown link went to the Worker');
  assert.equal(metaCalls[0].body.share, true);
  w.calls.length = 0;
  const rf = await WC.fetchMeta([known], { refresh: true }); assert.equal(rf.get(known).title, 'Live ' + known); assert.equal(w.calls.filter((c) => c.url.endsWith('/meta'))[0].body.refresh, true);
  w.calls.length = 0; await WC.fetchMeta([known], { test: { engine: 'cf', noCache: true } }); assert.deepEqual(w.calls.find((c) => c.url.endsWith('/meta')).body.test, { engine: 'cf', noCache: true });
  WC.setMasterReader(null); w.restore();
});
test('sharing switches: off = nothing is written; locked-folder links have their own switch; both default to ON', async () => {
  const w = fakeWorker(); WC.setTokenProvider(async () => 'tok'); WC.setMasterReader(null);
  assert.equal(WC.shareEnabled(), true); assert.equal(WC.shareEnabled({ vault: true }), true);
  prefs.set('meta.shareVault', false); assert.equal(WC.shareEnabled(), true); assert.equal(WC.shareEnabled({ vault: true }), false);
  await WC.fetchMeta(['https://a.test/1'], { vault: true }); assert.equal(w.calls.find((c) => c.url.endsWith('/meta')).body.share, false);
  w.calls.length = 0; await WC.fetchMeta(['https://a.test/2']); assert.equal(w.calls.find((c) => c.url.endsWith('/meta')).body.share, true, 'normal links still share');
  prefs.set('meta.shareVault', true); prefs.set('meta.share', false); assert.equal(WC.shareEnabled(), false); assert.equal(WC.shareEnabled({ vault: true }), false, 'the main switch wins');
  w.calls.length = 0; assert.equal(await WC.contributeMeta([{ url: 'https://a.test/3', image: 'https://i/x.jpg' }]), 0); assert.equal(w.calls.length, 0, 'switched off: nothing contributed');
  prefs.set('meta.share', true); w.calls.length = 0; assert.equal(await WC.contributeMeta([{ url: 'https://a.test/3', image: 'https://i/x.jpg' }, { url: 'https://a.test/4?token=1', image: 'https://i/y.jpg' }]), 1);
  assert.equal(w.calls[0].body.items.length, 1, 'a link with a secret in its address is not even sent');
  prefs.remove ? prefs.remove('meta.share') : prefs.set('meta.share', true); w.restore();
});
