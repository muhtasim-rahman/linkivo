// v2.6.0: metadata pipeline (failed fetch is never "looked up", second patient pass, Fetch missing details, login-wall titles), Preview previous/next queue,
// first bar button and floating icon, Random back to the folder, Settings status row wrap.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { metaExtras, metaPatch, registerImportJobs } from '../../js/features/import/import-job.js';
import { isWeak, titleOk, rescueMeta, resetFallbackState } from '../../js/core/meta-fallback.js';
import { META_BATCH, EXPECTED_WORKER } from '../../js/core/worker-client.js';
import { neighbours, setPreviewQueue, clearPreviewQueue } from '../../js/features/preview/preview-queue.js';
import { createJobQueue } from '../../js/engine/job-queue.js';
import { Engine } from '../../js/engine/engine.js';
import { createMemoryDb } from '../../js/engine/idb.js';

const noSleep = () => Promise.resolve();
async function local() { const e = new Engine({ kind: 'guest', db: createMemoryDb(), sleep: noSleep }); await e.init(); return e; }
const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('metaExtras (v2.6.0 bug fix): a result built only from the URL saves NOTHING, so the link is not marked as looked up', () => {
  const floor = { url: 'https://n.test/a', ok: true, partial: true, title: 'A - N', site: 'N', favicon: 'https://www.google.com/s2/favicons?domain=n.test&sz=64', engine: 'basic' };
  assert.equal(metaExtras(floor), null);
  assert.deepEqual(Object.keys(metaExtras({ ...floor, partial: true, image: 'https://n.test/i.png' })).sort(), ['icon', 'image', 'site']);   // a partial answer that did read real page data is kept
  assert.ok(metaExtras({ ...floor, partial: false, title: 'Real title' }), 'a real answer still saves its site and icon');
});

test('login-wall titles are weak in the app too', () => {
  for (const t of ['Login • Instagram', 'Sign in - Google Accounts', 'Log in', 'Sign up | Medium']) assert.equal(titleOk(t, 'https://x.test/a'), false, t);
  assert.equal(titleOk('Login form patterns for forms', 'https://x.test/a'), true);
  assert.equal(isWeak({ ok: true, partial: false, title: 'Login • Instagram', url: 'https://www.instagram.com/x/' }), true);
});

test('worker client: 3 URLs per call and the Worker version this app expects', () => {
  assert.equal(META_BATCH, 3); assert.equal(EXPECTED_WORKER, '2.6.1');
});

test('rescue (v2.6.0): a skipped service is logged; the patient pass waits for the minute window instead of skipping', async () => {
  resetFallbackState();
  const weak = () => ({ url: 'https://slow.test/a', ok: false, error: 'HTTP 403', log: [] });
  let calls = 0;
  const providers = [{ id: 'one', perMin: 1, run: async () => { calls++; return { title: 'Found title', desc: 'd' }; } }];
  const opt = { enabled: () => true, providers, fetchImpl: async () => { throw new Error('unused'); } };
  const first = await rescueMeta(weak(), opt);                                  // takes the only token
  assert.equal(first.partial, false); assert.equal(calls, 1);
  const second = await rescueMeta(weak(), opt);                                  // fast pass: window closed -> skipped and logged
  assert.ok(second.log.some((l) => l.engine === 'browser:one' && /per-minute limit/.test(l.error)), JSON.stringify(second.log)); assert.equal(calls, 1);
  const waits = [];
  const third = await rescueMeta(weak(), { ...opt, patientMs: 70000, deadlineMs: 200000, sleep: async (ms) => { waits.push(ms); } });   // patient pass: waits for the window (a fake sleep), then reads
  assert.equal(waits.length, 1); assert.ok(waits[0] > 1500 && waits[0] <= 70000, `waited ${waits[0]} ms`);
  assert.equal(calls, 2, 'the patient pass asked the service'); assert.equal(third.partial, false);
});

test('enrich job (v2.6.0): the weak ones get a second, patient pass; a failed link is not marked as looked up', async () => {
  const e = await local();
  const f = await e.createFolder({ name: 'F' });
  const saved = await e.addLinks(Array.from({ length: 4 }, (_, i) => ({ url: `https://site${i}.test/page/${i}`, title: '' })), { fid: f.id });
  const ids = saved.added.map((l) => l.id);
  assert.equal(ids.length, 4, 'the links were saved (this test must never skip silently)');
  const q = createJobQueue({ db: e.db, now: () => e.now() });
  const seen = [];
  registerImportJobs({ queue: q, engine: e, fetchMeta: async (urls, o = {}) => {
    seen.push({ n: urls.length, patient: !!o.patient });
    return new Map(urls.map((u) => {
      if (u.includes('site3')) return [u, { url: u, ok: true, partial: true, title: 'Page 3 - Site3', site: 'Site3', favicon: 'https://www.google.com/s2/favicons?domain=site3.test' }];   // never readable
      if (u.includes('site2') && !o.patient) return [u, { url: u, ok: true, partial: true, title: 'Page 2 - Site2', site: 'Site2' }];                                       // readable on the patient pass
      return [u, { url: u, ok: true, partial: false, title: `Real ${u.slice(-1)}`, desc: 'd', image: `${u}.png`, site: 'S' }];
    }));
  } });
  await q.start(); await q.enqueue({ type: 'enrich', params: { ids } }); await q.whenIdle();
  const job = q.list().find((j) => j.type === 'enrich');
  assert.equal(job.status, 'done'); assert.equal(job.pass2Done, true);
  assert.deepEqual(seen.map((s) => s.patient), [false, true]);
  assert.equal(seen[1].n, 2, 'the second pass got only the two weak links');
  assert.equal(e.getLink(ids[2]).title, 'Real 2', 'readable on the second pass');
  assert.equal(job.result.unread, 1); assert.equal(job.result.read, 3);
  assert.equal(await e.getLinkMeta(ids[3]), null, 'the failed link has no linkMeta, so it has no checkedAt and Preview may try again');
  assert.ok((await e.getLinkMeta(ids[0])).checkedAt, 'a real answer is marked as looked up');
});

test('enrich job (v2.6.0): onlyMissing skips links whose page data is already saved', async () => {
  const e = await local();
  const f = await e.createFolder({ name: 'F' });
  const saved = await e.addLinks([{ url: 'https://a.test/1', title: '' }, { url: 'https://b.test/2', title: '' }], { fid: f.id });
  const ids = saved.added.map((l) => l.id);
  assert.equal(ids.length, 2);
  await e.saveLinkMeta([[ids[0], { image: 'https://a.test/i.png', site: 'A' }]]);
  const q = createJobQueue({ db: e.db, now: () => e.now() }); const asked = [];
  registerImportJobs({ queue: q, engine: e, fetchMeta: async (urls) => { asked.push(...urls); return new Map(urls.map((u) => [u, { url: u, ok: true, partial: false, title: 'T ' + u, image: u + '.png' }])); } });
  await q.start(); await q.enqueue({ type: 'enrich', params: { ids, onlyMissing: true } }); await q.whenIdle();
  assert.deepEqual(asked, ['https://b.test/2']);
});

test('preview queue: neighbours follow the folder order, only for the page that set them, and skip deleted links', () => {
  setPreviewQueue({ ids: ['a', 'b', 'c', 'd'], from: '/folder/f1' });
  assert.deepEqual(neighbours('b', '/folder/f1'), { prev: 'a', next: 'c', index: 2, total: 4 });
  assert.deepEqual(neighbours('a', '/folder/f1'), { prev: null, next: 'b', index: 1, total: 4 });
  assert.equal(neighbours('b', '/history'), null, 'a preview opened from another page shows no arrows');
  assert.equal(neighbours('zzz', '/folder/f1'), null);
  assert.deepEqual(neighbours('b', '/folder/f1', (id) => id !== 'c'), { prev: 'a', next: 'd', index: 2, total: 3 });
  clearPreviewQueue(); assert.equal(neighbours('b', '/folder/f1'), null);
  setPreviewQueue({ ids: ['only'], from: '/folder/f1' }); assert.equal(neighbours('only', '/folder/f1'), null, 'one link: nothing to step to');
});

test('wiring: folder stores its order, Preview shows Previous/Next, Open in new tab is the first bar button and a floating icon exists, Random returns to its folder', () => {
  const folder = read('js/features/library/folder-page.js'), pv = read('js/features/preview/preview-page.js'), rnd = read('js/features/random/random-page.js');
  assert.match(folder, /setPreviewQueue\(\{ ids: st\.rows\.map/); assert.match(folder, /Fetch missing details/g);
  assert.match(pv, /neighbours\(lid, ctx\.from/); assert.match(pv, /bar\.replaceChildren\(open, b\('heart'/); assert.match(pv, /class: 'pv-fab'/); assert.match(pv, /replace: true, from: ctx\.from/);
  assert.match(rnd, /cameFrom/); assert.match(rnd, /onClose: cameFrom \? leaveToFolder : showHub/);
});

test('settings (owner screenshot): the Metadata service row wraps its status text instead of squeezing the label', () => {
  assert.match(read('js/features/settings/custom-rows.js'), /ctl-end is-wrap' \}, out, btn\), \{ stack: true \}/);
  assert.match(read('css/pages/settings.css'), /\.ctl-end\.is-wrap \{ flex-wrap: wrap;/);
});
