// v2.6.1 Worker: the shared master list (metaMaster), the Apps Script engine, host learning, content flags, admin test options, /meta/contribute.
// Everything runs against the in-memory fake of Firebase + the web (helpers/fake-firebase.mjs). Real Cloudflare, Firebase and Apps Script behavior = owner tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWorker } from './helpers/load-worker.mjs';
import { createFakeFirebase } from './helpers/fake-firebase.mjs';

const { T } = await loadWorker();
const setup = () => { T.resetCaches(); T.resetSa(); return createFakeFirebase(); };
const page = (t, extra = '') => `<html><head><title>${t}</title><meta property="og:image" content="https://img.test/${encodeURIComponent(t)}.jpg"><meta name="description" content="A long enough description of ${t}.">${extra}</head><body></body></html>`;
async function meta(fb, body, { uid = 'u1', noAuth = false, env = fb.env, path = '/meta' } = {}) {
  const r = await T.route(new Request('https://worker.test' + path, { method: 'POST', headers: { origin: 'https://linkivo.web.app', 'content-type': 'application/json', ...(noAuth ? {} : { authorization: 'Bearer ' + fb.token({ uid }) }), 'cf-connecting-ip': '9.9.9.9' }, body: JSON.stringify(body) }), env, { fetch: fb.fetch });
  return { status: r.status, body: await r.json() };
}
const gasHead = (title) => new Response(JSON.stringify({ ok: true, results: [{ ok: true, status: 200, head: `<html><head><title>${title}</title><meta property="og:image" content="https://cdn.test/g.jpg"></head>` }] }));

test('one page written many ways gives one key; different pages give different keys; the key is 22 characters of base64url', async () => {
  const n = T.normalizeKeyUrl, k = T.metaKey;
  const same = ['http://Example.com/a/b/', 'https://example.com/a/b', 'https://example.com/a/b#section', 'https://example.com/a/b?utm_source=x&fbclid=1', 'https://EXAMPLE.com:443/a/b/'];
  const keys = await Promise.all(same.map(k)); assert.equal(new Set(keys).size, 1, keys.join(' '));
  assert.match(keys[0], /^[A-Za-z0-9_-]{22}$/);
  assert.equal(await k('https://x.test/?b=2&a=1'), await k('https://x.test/?a=1&b=2'), 'query order does not matter');
  assert.notEqual(await k('https://x.test/a'), await k('https://x.test/b'));
  assert.notEqual(await k('https://x.test/?id=1'), await k('https://x.test/?id=2'), 'a real parameter stays part of the key');
  assert.equal(n('ftp://x.test/'), null); assert.equal(n('not a url'), null);
  assert.ok(n('https://x.test/#!/app').endsWith('#!/app'), 'a hash-bang route is part of the page');
});

test('sharable: no credentials, no secret-looking parameters, no private document hosts', () => {
  const s = (u) => T.sharable(new URL(u));
  assert.equal(s('https://news.test/story?id=5'), true);
  assert.equal(s('https://user:pw@x.test/'), false);
  for (const q of ['token=1', 'access_token=a', 'key=abc', 'sig=1', 'password=1', 'session=1', 'X-Amz-Signature=1', 'invite=1', 'email=a@b.c', 'pwd=1']) assert.equal(s('https://x.test/p?' + q), false, q);
  for (const h of ['https://docs.google.com/document/d/1/edit', 'https://drive.google.com/file/d/1', 'https://www.notion.so/x', 'https://acme.zoom.us/j/1', 'https://sub.sharepoint.com/x']) assert.equal(s(h), false, h);
  assert.equal(s('https://x.test/' + 'a'.repeat(1100)), false, 'very long addresses are not shared');
});

test('content flags: a label is proof, site name and words are the fallback; nothing is blocked, only marked', () => {
  const f = (r, h, fl) => T.sensitiveFlags(r, new URL(h), fl);
  assert.equal(f({ title: 'Cooking pasta', adult: true }, 'https://blog.test/'), 'a', 'rating label');
  assert.equal(f({ title: 'x' }, 'https://www.xvideos.com/video1'), 'a', 'adult site name');
  assert.equal(f({ title: 'NSFW compilation' }, 'https://forum.test/'), 'a');
  assert.equal(f({ title: 'Cooking pasta', desc: 'an Essex recipe' }, 'https://blog.test/'), '', 'no false alarm on Essex / sexual health words');
  assert.equal(f({ title: 'Graphic gore footage' }, 'https://x.test/'), 'v');
  assert.equal(f({ title: 'NSFW gore' }, 'https://x.test/'), 'av');
  assert.equal(f({ title: 'blocked page' }, 'https://x.test/', 'a'), 'a', 'a flag learned for the site is inherited by pages that could not be read');
});

test('records: weak results keep no page text, placeholders and signed picture links are never kept', () => {
  const u = new URL('https://www.site.test/p'), now = 1000;
  const good = T.toRecord({ title: 'Real title', desc: 'd', kw: 'a,b', image: 'https://img.test/a.jpg', site: 'Site', favicon: 'https://www.google.com/s2/favicons?domain=site.test', frameable: false, engine: 'direct' }, u, '', now);
  assert.equal(good.t, 'Real title'); assert.equal(good.i, 'https://img.test/a.jpg'); assert.equal(good.fr, 0); assert.equal(good.f, undefined, 'the default favicon address is not stored'); assert.equal(good.h, 'site.test'); assert.equal(good.w, undefined);
  assert.equal(good.q, 40 + 25 + 15 + 10 + 5);
  assert.ok(!JSON.stringify(good).includes('site.test/p'), 'the page address is not stored');
  const weak = T.toRecord({ title: 'site.test p', partial: true, image: 'https://x/y.jpg', desc: 'invented' }, u, 'a', now, { n: 2 });
  assert.equal(weak.w, 1); assert.equal(weak.n, 3); assert.equal(weak.t, undefined); assert.equal(weak.i, undefined); assert.equal(weak.fl, 'a');
  const wa = T.toRecord({ title: 'WhatsApp Group Invite', image: 'https://static.whatsapp.net/rsrc.php/v3/x.png' }, new URL('https://chat.whatsapp.com/ABC'), '', now);
  assert.equal(wa.w, 1); assert.equal(wa.t, undefined); assert.equal(wa.i, undefined);
  const signed = T.toRecord({ title: 'Group', image: 'https://pps.whatsapp.net/v/t1/a.jpg?stp=x&oe=69999999&oh=abc' }, u, '', now);
  assert.equal(signed.i, undefined, 'a link that expires is not kept'); assert.equal(signed.t, 'Group');
  assert.equal(T.toRecord({ title: 'T', image: 'http://insecure.test/a.jpg' }, u, '', now).i, undefined, 'only https pictures');
});

test('freshness: a good record serves for 30 days, a weak one is tried again after 3 days (14 after 6 tries)', () => {
  const D = 86400000, now = 100 * D, a = T.masterAction;
  assert.equal(a(null, now), 'live'); assert.equal(a({ t: 'x', ts: now - 29 * D }, now), 'hit'); assert.equal(a({ t: 'x', ts: now - 31 * D }, now), 'live');
  assert.equal(a({ w: 1, n: 1, ts: now - 1 * D }, now), 'weakhit'); assert.equal(a({ w: 1, n: 1, ts: now - 4 * D }, now), 'live');
  assert.equal(a({ w: 1, n: 6, ts: now - 4 * D }, now), 'weakhit'); assert.equal(a({ w: 1, n: 6, ts: now - 15 * D }, now), 'live');
});

test('merge: the newest non-empty fields win, fields the new fetch did not find stay, good data clears the weak mark', () => {
  const m = T.mergeRecord({ t: 'Old', i: 'https://old/i.jpg', sh: 'https://image.thum.io/a', w: 1, n: 3, ts: 1 }, { t: 'New', d: 'desc', ts: 5 });
  assert.equal(m.t, 'New'); assert.equal(m.i, 'https://old/i.jpg'); assert.equal(m.sh, 'https://image.thum.io/a'); assert.equal(m.d, 'desc'); assert.equal(m.w, undefined); assert.equal(m.n, undefined); assert.equal(m.ts, 5);
  const kept = T.mergeRecord({ t: 'Good', ts: 1 }, { t: '', ts: 9 }); assert.equal(kept.t, 'Good', 'an empty new value never erases');
});

test('/meta: the first ask reads the page and fills the master list; the second ask (any device, any account) is answered from the list without touching the page', async () => {
  const fb = setup(); const url = 'https://news.test/story?utm_source=feed'; fb.state.pages.set(url, page('Story one'));
  const a = await meta(fb, { urls: [url] }); assert.equal(a.status, 200); assert.equal(a.body.results[0].title, 'Story one'); assert.equal(a.body.results[0].engine, 'direct');
  const key = await T.metaKey(url); const rec = fb.get(`metaMaster/${key}`);
  assert.ok(rec && rec.t === 'Story one' && rec.i, 'record written'); assert.equal(rec.h, 'news.test');
  assert.ok(!JSON.stringify(fb.tree.metaMaster).includes('news.test/story'), 'the address is not in the stored data');
  assert.equal(JSON.stringify(rec).includes('u1'), false, 'no account in the record');
  T.resetCaches(); fb.state.pageCalls.length = 0;
  const b = await meta(fb, { urls: ['http://NEWS.test/story/'] }, { uid: 'someone-else' });   // same page written differently, another account
  assert.equal(b.body.results[0].cached, 'master'); assert.equal(b.body.results[0].title, 'Story one'); assert.equal(fb.state.pageCalls.length, 0, 'the page was not fetched');
  assert.equal(b.body.master.hits, 1);
});

test('/meta: guests are served from the master list too; share:false reads but never writes; refresh reads the page again and overwrites', async () => {
  const fb = setup(); const url = 'https://blog.test/p1'; fb.state.pages.set(url, page('First title'));
  await meta(fb, { urls: [url] }); const key = await T.metaKey(url);
  T.resetCaches(); fb.state.pageCalls.length = 0;
  const g = await meta(fb, { urls: [url] }, { noAuth: true }); assert.equal(g.body.results[0].cached, 'master'); assert.equal(fb.state.pageCalls.length, 0);
  const url2 = 'https://blog.test/p2'; fb.state.pages.set(url2, page('Second'));
  const off = await meta(fb, { urls: [url2], share: false }); assert.equal(off.body.results[0].title, 'Second');
  assert.equal(fb.get(`metaMaster/${await T.metaKey(url2)}`), null, 'share:false: nothing written');
  fb.state.pages.set(url, page('Changed title')); T.resetCaches(); fb.state.pageCalls.length = 0;
  const rf = await meta(fb, { urls: [url], refresh: true }); assert.equal(rf.body.results[0].title, 'Changed title'); assert.ok(fb.state.pageCalls.length >= 1, 'refresh read the page');
  assert.equal(fb.get(`metaMaster/${key}`).t, 'Changed title', 'the master list holds the newest');
});

test('/meta: addresses with secrets or on private hosts are answered but never shared', async () => {
  const fb = setup(); const u1 = 'https://x.test/a?token=abc', u2 = 'https://docs.google.com/document/d/1/edit';
  fb.state.pages.set(u1, page('Secret page')); fb.state.pages.set(u2, page('Private doc'));
  const r = await meta(fb, { urls: [u1, u2] }); assert.ok(r.body.results.every((x) => x.ok));
  assert.equal(fb.tree.metaMaster, undefined, 'nothing was written');
});

test('Apps Script: after the browser try and two crawler tries fail with 503, the Google address reads the page; the site is remembered and the next page of it goes there first', async () => {
  const fb = setup(); const a = 'https://hard.test/video/1', b = 'https://hard.test/video/2';
  fb.state.status.set('https://hard.test/*', 503); fb.state.gas = () => gasHead('Video from Google address');
  const r = await meta(fb, { urls: [a] }); const x = r.body.results[0];
  assert.equal(x.ok, true); assert.equal(x.partial, false); assert.equal(x.title, 'Video from Google address'); assert.equal(x.engine, 'gas');
  assert.deepEqual(x.log.map((l) => l.engine), ['direct', 'direct:facebook', 'gas'], 'order: browser try, one crawler, Apps Script; the rest of the crawlers are skipped after two 503');
  assert.deepEqual(fb.get('metaHost/hard,test').w, 'gas', 'learned: this site is read by the Google address');
  T.resetCaches(); fb.state.pageCalls.length = 0; fb.state.gasCalls.length = 0;
  const r2 = await meta(fb, { urls: [b] }); assert.equal(r2.body.results[0].engine, 'gas'); assert.equal(r2.body.results[0].log[0].engine, 'gas', 'Apps Script first for a learned site');
  assert.equal(fb.state.pageCalls.length, 0, 'no wasted tries on a site that refuses Cloudflare');
});

test('Apps Script: never for the Meta sites, never after a real 404, not asked when it is not configured', async () => {
  const fb = setup();
  fb.state.status.set('https://www.instagram.com/*', 503); fb.state.gas = () => gasHead('should not be used');
  const ig = await meta(fb, { urls: ['https://www.instagram.com/p/abc/'] }); assert.equal(fb.state.gasCalls.length, 0, 'Instagram: Google address is rate limited there'); assert.ok(!ig.body.results[0].log.some((l) => l.engine === 'gas'));
  fb.state.status.set('https://gone.test/*', 503); fb.state.gas = () => new Response(JSON.stringify({ ok: true, results: [{ ok: false, status: 404 }] }));
  const gone = await meta(fb, { urls: ['https://gone.test/x'] }); assert.equal(gone.body.results[0].ok, false); assert.equal(gone.body.results[0].error, 'page not found');
  const none = await meta(fb, { urls: ['https://hard2.test/x'] }, { env: { ...fb.env, GAS_URL: undefined, GAS_KEY: undefined } });
  fb.state.status.set('https://hard2.test/*', 503); assert.ok(none.body.results[0].ok, 'still a usable partial answer without Apps Script');
});

test('Apps Script: a wrong key or a broken answer is a soft failure, the chain simply goes on', async () => {
  const fb = setup(); fb.state.status.set('https://blk.test/*', 403);
  fb.state.gas = () => new Response('<html>Sign in</html>');
  const r = await meta(fb, { urls: ['https://blk.test/a'] }); const x = r.body.results[0];
  assert.equal(x.ok, true); assert.equal(x.partial, true); assert.ok(x.log.some((l) => l.engine === 'gas' && l.ok === false));
});

test('flags travel with the answer and are learned for the site; the page is not blocked', async () => {
  const fb = setup(); const url = 'https://tube.test/v/1'; fb.state.pages.set(url, page('Some clip', '<meta name="rating" content="RTA-5042-1996-1400-1577-RTA">'));
  const r = await meta(fb, { urls: [url] }); assert.equal(r.body.results[0].ok, true); assert.equal(r.body.results[0].fl, 'a');
  assert.equal(fb.get(`metaMaster/${await T.metaKey(url)}`).fl, 'a'); assert.match(fb.get('metaHost/tube,test').fl, /a/);
  const blocked = 'https://tube.test/v/2'; fb.state.status.set('https://tube.test/v/2', 503);
  const r2 = await meta(fb, { urls: [blocked] }); assert.equal(r2.body.results[0].fl, 'a', 'a page that could not be read inherits the flag of its site');
});

test('WhatsApp invites: the placeholder is a partial answer, kept without text or picture', async () => {
  const fb = setup(); const url = 'https://chat.whatsapp.com/ABCDEF123'; fb.state.pages.set(url, page('WhatsApp Group Invite', '<meta property="og:image" content="https://static.whatsapp.net/rsrc.php/v3/x.png">'));
  const r = await meta(fb, { urls: [url] }); const rec = fb.get(`metaMaster/${await T.metaKey(url)}`);
  assert.ok(rec.w === 1 && !rec.t && !rec.i, JSON.stringify(rec));
});

test('weak record: tried again only after 3 days; a good live answer replaces it', async () => {
  const fb = setup(); const url = 'https://flaky.test/p'; fb.state.status.set('https://flaky.test/*', 500);
  await meta(fb, { urls: [url] }); const key = await T.metaKey(url); const w = fb.get(`metaMaster/${key}`); assert.equal(w.w, 1);
  T.resetCaches(); fb.state.pageCalls.length = 0; const again = await meta(fb, { urls: [url] }); assert.equal(fb.state.pageCalls.length, 0, 'tried a moment ago: no new attempt'); assert.equal(again.body.results[0].partial, true);
  fb.set(`metaMaster/${key}/ts`, Date.now() - 4 * 86400000); fb.state.status.clear(); fb.state.pages.set(url, page('Now it works')); T.resetCaches();
  const ok = await meta(fb, { urls: [url] }); assert.equal(ok.body.results[0].title, 'Now it works'); const g = fb.get(`metaMaster/${key}`); assert.equal(g.t, 'Now it works'); assert.equal(g.w, undefined);
});

test('admin test options: refused for everyone else, engines can be limited, no cache and no master write unless asked', async () => {
  const fb = setup(); const url = 'https://adm.test/p'; fb.state.pages.set(url, page('Admin page'));
  assert.equal((await meta(fb, { urls: [url], test: { engine: 'cf' } })).status, 403, 'a normal account is refused');
  assert.equal((await meta(fb, { urls: [url], test: { engine: 'cf' } }, { noAuth: true })).status, 403, 'a guest is refused');
  fb.set('admins/boss', true);
  const cf = await meta(fb, { urls: [url], test: { engine: 'cf', noCache: true } }, { uid: 'boss' }); assert.equal(cf.status, 200); assert.equal(cf.body.results[0].engine, 'direct'); assert.equal(fb.tree.metaMaster, undefined, 'a test does not write unless store:true');
  fb.state.status.set('https://adm2.test/*', 503); fb.state.gas = () => gasHead('Only Google'); T.resetCaches();
  const cfOnly = await meta(fb, { urls: ['https://adm2.test/x'], test: { engine: 'cf' } }, { uid: 'boss' }); assert.equal(fb.state.gasCalls.length, 0, 'cf only: Apps Script not used'); assert.equal(cfOnly.body.results[0].partial, true);
  const gas = await meta(fb, { urls: ['https://adm2.test/x'], test: { engine: 'gas' } }, { uid: 'boss' }); assert.equal(gas.body.results[0].engine, 'gas'); assert.deepEqual(gas.body.results[0].log.map((l) => l.engine), ['gas'], 'gas only');
  const st = await meta(fb, { urls: [url], test: { engine: 'full', noCache: true, store: true } }, { uid: 'boss' }); assert.ok(fb.get(`metaMaster/${await T.metaKey(url)}`), 'store:true writes');
  T.resetCaches(); fb.state.pageCalls.length = 0;
  const nc = await meta(fb, { urls: [url], test: { noCache: true } }, { uid: 'boss' }); assert.ok(fb.state.pageCalls.length >= 1, 'noCache: the master list was not used');
});

test('/meta/contribute: accounts only, picture and screenshot addresses only, never replaces a filled field, never accepts flags', async () => {
  const fb = setup(); const url = 'https://c.test/p'; const key = await T.metaKey(url);
  assert.equal((await meta(fb, { items: [{ url }] }, { noAuth: true, path: '/meta/contribute' })).status, 401);
  const r = await meta(fb, { items: [{ url, image: 'https://cdn.test/a.jpg', video: 'http://insecure/v.mp4', shot: 'https://evil.test/s.png', title: 'From Microlink', fl: 'a' }] }, { path: '/meta/contribute' });
  assert.equal(r.status, 200); assert.equal(r.body.stored, 1);
  const rec = fb.get(`metaMaster/${key}`); assert.equal(rec.i, 'https://cdn.test/a.jpg'); assert.equal(rec.v, undefined); assert.equal(rec.sh, undefined, 'only thum.io and mShots addresses'); assert.equal(rec.fl, undefined, 'flags are server-made');
  const r2 = await meta(fb, { items: [{ url, image: 'https://cdn.test/other.jpg', shot: 'https://image.thum.io/get/width/1200/https://c.test/p' }] }, { path: '/meta/contribute' });
  const rec2 = fb.get(`metaMaster/${key}`); assert.equal(rec2.i, 'https://cdn.test/a.jpg', 'a filled field is not replaced'); assert.match(rec2.sh, /^https:\/\/image\.thum\.io\//);
  await meta(fb, { items: [{ url, image: 'https://cdn.test/new.jpg' }], refresh: true }, { path: '/meta/contribute' }); assert.equal(fb.get(`metaMaster/${key}`).i, 'https://cdn.test/new.jpg', 'refresh replaces pictures');
  const bad = await meta(fb, { items: [{ url: 'https://x.test/a?token=1', image: 'https://cdn.test/a.jpg' }, { url: 'https://y.test/a', image: 'https://cdn.test/a.jpg?oe=123' }] }, { path: '/meta/contribute' }); assert.equal(bad.body.stored, 0);
  assert.equal((await meta(fb, { items: Array.from({ length: 11 }, () => ({ url })) }, { path: '/meta/contribute' })).status, 400, 'at most 10');
});

test('health says which engines are configured, never the values', async () => {
  const fb = setup();
  const r = await T.route(new Request('https://worker.test/health', { headers: { origin: 'https://linkivo.web.app' } }), fb.env, { fetch: fb.fetch }); const b = await r.json();
  assert.equal(b.engines.appsScript, true); assert.equal(b.engines.masterList, true); assert.ok(!JSON.stringify(b).includes('script.google.com') && !JSON.stringify(b).includes('test-key'));
});
