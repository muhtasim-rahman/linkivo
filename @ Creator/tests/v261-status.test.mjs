// v2.6.1 app half of the Worker setup check: healthCheck() asks /health?check=1 (words and states only), statusNodes() draws the lines and the problems,
// and the Settings row shows the version stamp and, for an admin view only, the details.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDom, waitFor } from './helpers/dom-env.mjs';

setupDom('http://localhost/settings');
const WC = await import('../../js/core/worker-client.js');
const { statusNodes, tone } = await import('../../js/features/settings/worker-status.js');
const CHECK = { level: 'full', ok: false, lines: [{ name: 'Service account', state: 'ok', text: 'Accepted by Google' }, { name: 'Apps Script', state: 'bad', text: 'The key is not accepted' }, { name: 'Photo upload', state: 'off', text: 'IMGBB_KEY not set' }], problems: ['Apps Script: The key is not accepted.'] };
const withFetch = async (fn, body) => { const old = globalThis.fetch; globalThis.fetch = fn; try { return await body(); } finally { globalThis.fetch = old; } };
const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

test('healthCheck returns the check for an admin and a short code for everyone else', async () => {
  const seen = [];
  await withFetch(async (url, init) => { seen.push(String(url)); return reply({ ok: true, check: CHECK }); }, async () => { const r = await WC.healthCheck(); assert.equal(r.ok, true); assert.equal(r.check.lines.length, 3); });
  assert.ok(seen[0].endsWith('/health?check=1'));
  await withFetch(async () => reply({ ok: false, error: 'admin_only' }, 403), async () => { const r = await WC.healthCheck(); assert.equal(r.ok, false); assert.equal(r.error, 'admin_only'); });
  await withFetch(async () => reply({ ok: true, version: '2.6.1' }), async () => assert.equal((await WC.healthCheck()).ok, false, 'an older Worker has no check'));
});

test('statusNodes: one line per part with its tone, then the problems in words', () => {
  const nodes = statusNodes(CHECK); const text = nodes.map((n) => n.textContent).join('|');
  assert.match(text, /Service account.*Accepted by Google/); assert.match(text, /Apps Script.*The key is not accepted/);
  const dd = [...nodes[0].querySelectorAll('dd')]; assert.deepEqual(dd.map((d) => d.className), ['mt-ok', 'mt-bad', '']);
  assert.equal(nodes[1].querySelectorAll('li').length, 1);
  assert.deepEqual([tone('ok'), tone('warn'), tone('bad'), tone('off'), tone('x')], ['ok', 'warn', 'bad', 'off', 'off']);
  assert.deepEqual(statusNodes(null), []); assert.deepEqual(statusNodes({}), []);
  const good = statusNodes({ level: 'full', ok: true, lines: [], problems: [] }); assert.match(good.map((n) => n.textContent).join(''), /Everything that can be checked/);
  const basic = statusNodes({ level: 'basic', ok: false, lines: [], problems: [] }); assert.match(basic.map((n) => n.textContent).join(''), /Basic check only/);
  const evil = statusNodes({ lines: [{ name: '<img src=x onerror=alert(1)>', state: 'ok', text: '<b>x</b>' }], problems: [] })[0]; assert.equal(evil.querySelectorAll('img, b').length, 0, 'text only, never markup');
});

test('Settings > Metadata service > Check: shows version and updated date; the setup check only in an admin view', async () => {
  const { renderCustom } = await import('../../js/features/settings/custom-rows.js');
  const admin = await import('../../js/core/admin.js');
  const calls = [];
  const fetchFn = async (url) => { calls.push(String(url)); return String(url).includes('check=1') ? reply({ ok: true, check: CHECK }) : reply({ ok: true, version: '2.6.1', updated: '2026-11-26' }); };
  await withFetch(fetchFn, async () => {
    const node = renderCustom('worker', { router: { navigate() {} } }); const el = Array.isArray(node) ? node[0] : node; document.body.append(el);
    el.querySelector('button').click();
    assert.ok(await waitFor(() => /Online, version 2\.6\.1, updated 2026-11-26/.test(el.textContent)), el.textContent);
    assert.ok(!calls.some((c) => c.includes('check=1')), 'a normal view never asks for the setup check'); assert.ok(!/Apps Script/.test(el.textContent));
    calls.length = 0; await admin.loadAdmin({ get: async () => true }, 'boss');   // the account is listed as an admin
    el.querySelector('button').click();
    assert.ok(await waitFor(() => /Apps Script/.test(el.textContent) && /The key is not accepted/.test(el.textContent)), el.textContent);
    assert.ok(calls.some((c) => c.includes('check=1')), 'an admin view asks for the setup check'); assert.ok(el.querySelectorAll('.wk-more li').length === 1, 'the problem is listed');
    admin.clearAdmin(); el.remove();
  });
});
