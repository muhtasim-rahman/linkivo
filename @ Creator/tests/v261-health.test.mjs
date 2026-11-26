// v2.6.1 Worker: /health (public: version, updated, yes/no) and /health?check=1 (admin setup check: service account, database, Apps Script ping), GAS secret cleaning.
// Real Cloudflare, Google and Apps Script behavior = owner tests (Settings > Metadata service > Check).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadWorker } from './helpers/load-worker.mjs';
import { createFakeFirebase } from './helpers/fake-firebase.mjs';

const { T } = await loadWorker();
const ORIGIN = 'https://linkivo.web.app';
const setup = () => { T.resetCaches(); T.resetSa(); const fb = createFakeFirebase(); fb.set('admins/boss', true); return fb; };
async function health(fb, { query = '', uid = null, env = fb.env, ip = '8.8.8.8' } = {}) {
  const r = await T.route(new Request('https://worker.test/health' + query, { headers: { origin: ORIGIN, 'cf-connecting-ip': ip, ...(uid ? { authorization: 'Bearer ' + fb.token({ uid }) } : {}) } }), env, { fetch: fb.fetch });
  return { status: r.status, body: await r.json() };
}
const pong = (version = '2.6.1') => () => new Response(JSON.stringify({ ok: true, pong: true, version }));
const line = (b, name) => b.check.lines.find((l) => l.name === name);

test('the version stamp: VERSION and UPDATED are in the file, /health shows both, no value of any secret', async () => {
  const fb = setup(); const { status, body } = await health(fb);
  assert.equal(status, 200); assert.equal(body.version, '2.6.1'); assert.match(body.updated, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(body.engines.appsScript, true); assert.equal(body.engines.masterList, true); assert.equal(body.check, undefined, 'no setup check without ?check=1');
  const text = JSON.stringify(body); assert.ok(!text.includes('script.google.com') && !text.includes('test-key') && !text.includes('BEGIN'));
  const src = fs.readFileSync(new URL('../worker/worker.js', import.meta.url), 'utf8');
  assert.ok(src.includes(`const VERSION = '${body.version}'`) && src.includes(`const UPDATED = '${body.updated}'`)); assert.ok(src.startsWith(`/**\n * Linkivo Worker  -  v${body.version}  (updated ${body.updated})`), 'the file header says the same');
});

test('setup check: only an administrator gets it; a visitor and a signed-in non-admin are refused', async () => {
  const fb = setup();
  assert.equal((await health(fb, { query: '?check=1' })).status, 403);
  assert.equal((await health(fb, { query: '?check=1', uid: 'someone' })).status, 403);
  const ok = await health(fb, { query: '?check=1', uid: 'boss' }); assert.equal(ok.status, 200); assert.equal(ok.body.check.level, 'full');
});

test('setup check: Apps Script ping answers valid and shows the script version', async () => {
  const fb = setup(); fb.state.gas = pong();
  const b = (await health(fb, { query: '?check=1', uid: 'boss' })).body;
  assert.equal(line(b, 'Service account').state, 'ok'); assert.equal(line(b, 'Database').state, 'ok'); assert.equal(line(b, 'Master list').state, 'ok');
  assert.equal(line(b, 'PIN protection').state, 'ok'); assert.equal(line(b, 'Apps Script').state, 'ok'); assert.match(line(b, 'Apps Script').text, /script version 2\.6\.1/);
  assert.equal(b.check.ok, true); assert.deepEqual(b.check.problems, []);
  assert.deepEqual(JSON.parse(fb.state.gasCalls[0]), { key: 'test-key', ping: true }, 'the ping carries the key and fetches nothing');
  assert.ok(!JSON.stringify(b).includes('test-key'), 'the key is never shown');
});

test('setup check: every Apps Script failure is named in plain words', async () => {
  const cases = [
    ['wrong key', () => new Response(JSON.stringify({ ok: false, error: 'unauthorized' })), /key is not accepted/],
    ['old script', () => new Response(JSON.stringify({ ok: false, error: 'no_urls' })), /deployed script is old/],
    ['login page', () => new Response('<html>Sign in</html>'), /not data/],
    ['not found', () => new Response('<html>nope</html>', { status: 404 }), /does not exist/],
    ['an older version', pong('2.5.9'), /version 2\.5\.9/],
  ];
  for (const [name, gas, re] of cases) {
    const fb = setup(); fb.state.gas = gas; const b = (await health(fb, { query: '?check=1', uid: 'boss' })).body;
    assert.match(line(b, 'Apps Script').text, re, name); assert.ok(b.check.problems.some((p) => re.test(p)), name + ': listed in problems');
  }
  const fb = setup(); fb.state.gas = () => { throw new Error('timeout'); };
  assert.match(line((await health(fb, { query: '?check=1', uid: 'boss' })).body, 'Apps Script').text, /No answer/);
});

test('setup check: wrong GAS_URL (the /dev address, a foreign host, only one secret) is found without calling anything', async () => {
  for (const [url, key, re] of [['https://script.google.com/macros/s/ABC/dev', 'k'.repeat(32), /\/dev/], ['https://evil.example/exec', 'k'.repeat(32), /not a Google Apps Script/], ['https://script.google.com/macros/s/ABC/exec', undefined, /Only one of/]]) {
    const fb = setup(); const env = { ...fb.env, GAS_URL: url, GAS_KEY: key };
    const b = (await health(fb, { query: '?check=1', uid: 'boss', env })).body;
    assert.match(line(b, 'Apps Script').text, re); assert.equal(fb.state.gasCalls.length, 0, 'the key is not sent to a wrong address'); assert.equal((await health(fb, { env })).body.engines.appsScript, false);
  }
});

test('GAS_URL and GAS_KEY are cleaned: a space or a new line from pasting no longer breaks the engine', async () => {
  const c = T.gasConf({ GAS_URL: '  https://script.google.com/macros/s/ABC/exec\n', GAS_KEY: ' abc \n' });
  assert.equal(c.url, 'https://script.google.com/macros/s/ABC/exec'); assert.equal(c.key, 'abc'); assert.equal(c.ready, true);
  assert.equal(T.gasUrlState('https://script.google.com/a/macros/example.com/s/ABC/exec'), 'ok');
  assert.equal(T.gasUrlState('http://script.google.com/macros/s/ABC/exec'), 'bad'); assert.equal(T.gasUrlState('https://user:pw@script.google.com/macros/s/A/exec'), 'bad'); assert.equal(T.gasUrlState('https://script.google.com.evil.test/macros/s/A/exec'), 'bad');
});

test('setup check without a working service account: only the offline part, no outside call, nobody needs to be an administrator', async () => {
  const fb = setup(); fb.state.gas = pong();
  for (const [sa, word] of [[undefined, 'Missing'], ['{not json', 'Not valid JSON']]) {
    const env = { ...fb.env, FIREBASE_SERVICE_ACCOUNT: sa }; const r = await health(fb, { query: '?check=1', env, ip: '7.7.' + (sa ? 1 : 2) + '.1' });
    assert.equal(r.status, 200); assert.equal(r.body.check.level, 'basic'); assert.equal(line(r.body, 'Service account').text, word); assert.equal(line(r.body, 'Master list').state, 'off');
    assert.ok(r.body.check.problems.some((p) => /FIREBASE_SERVICE_ACCOUNT/.test(p)));
  }
  assert.equal(fb.state.gasCalls.length, 0, 'no Apps Script call without an administrator');
});

test('setup check: a short or missing PIN secret is reported; the check is rate limited per address', async () => {
  const fb = setup(); fb.state.gas = pong();
  const shortEnv = { ...fb.env, ['PIN_' + 'PEPPER']: 'short' }; assert.equal(line((await health(fb, { query: '?check=1', uid: 'boss', env: shortEnv })).body, 'PIN protection').state, 'warn');
  const noneEnv = { ...fb.env, ['PIN_' + 'PEPPER']: undefined }; assert.equal(line((await health(fb, { query: '?check=1', uid: 'boss', env: noneEnv })).body, 'PIN protection').state, 'bad');
  let last; for (let i = 0; i < 12; i++) last = await health(fb, { query: '?check=1', uid: 'boss', ip: '6.6.6.6' });
  assert.equal(last.status, 429);
});
