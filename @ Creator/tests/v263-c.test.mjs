// v2.6.3 slice C: sensitive reports and personal choices (module, rules), copy tick, Show in folder, link menu order and icons.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRulesEngine } from './helpers/rules-eval.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const mem = () => { const m = new Map(); return { get: (k, d) => (m.has(k) ? m.get(k) : d), set: (k, v) => m.set(k, v), remove: (k) => m.delete(k), watch: () => () => {} }; };

// a tiny fake database adapter: get/update on slash paths
const fakeDb = (init = {}) => {
  const data = structuredClone(init);
  const getAt = (p) => p.split('/').reduce((n, k) => (n == null ? n : n[k]), data);
  const setAt = (p, v) => { const parts = p.split('/'); let n = data; for (const k of parts.slice(0, -1)) n = n[k] = n[k] || {}; if (v === null) delete n[parts.at(-1)]; else n[parts.at(-1)] = v; };
  return { data, get: async (p) => { const v = getAt(p); return v === undefined ? null : v; }, update: async (m) => { for (const [p, v] of Object.entries(m)) setAt(p, v); } };
};

test('cleanReportInput: a reason of this kind is required, "other" needs its text, lengths are trimmed', async () => {
  const { cleanReportInput, reasonLabel, REASONS } = await load('js/core/sensitive-reports.js');
  assert.equal(cleanReportInput({ c: 'adult' }, 's').ok, true);
  assert.equal(cleanReportInput({ c: 'adult' }, 'n').ok, false, 'adult is not a reason for a not-sensitive report');
  assert.equal(cleanReportInput({ c: 'other', o: '   ' }, 's').ok, false);
  const r = cleanReportInput({ c: 'other', o: 'x'.repeat(80), m: 'm'.repeat(500) }, 'n'); assert.equal(r.ok, true); assert.equal(r.o.length, 40); assert.equal(r.m.length, 300);
  assert.equal(reasonLabel('s', 'violence'), 'Violence or gore'); assert.equal(reasonLabel('n', 'other', 'my words'), 'my words');
  assert.ok(REASONS.s.length === 4 && REASONS.n.length === 4);
});

test('personal choice: Blur / Do not blur beat every list, Automatic gives the decision back, the account keeps it', async () => {
  globalThis.localStorage = globalThis.localStorage || undefined;
  const { setOverride, getOverride, loadOverrides } = await load('js/core/sensitive-reports.js');
  const { flagsOf, sensKey } = await load('js/core/sensitive-lists.js');
  const link = { url: 'https://example-adult-site.com/page', title: 'adult porn xxx', host: 'example-adult-site.com' };
  const db = fakeDb();
  assert.ok(flagsOf(link) !== '', 'the words flag it by default');
  await setOverride({ link, value: 's', adapter: db, uid: 'u1' });
  assert.equal(getOverride(link), 's'); assert.equal(flagsOf(link), '', 'Do not blur wins');
  assert.equal(db.data.users.u1.sens[sensKey(link.url)], 's', 'saved in the account');
  await setOverride({ link, value: 'b', adapter: db, uid: 'u1' }); assert.equal(flagsOf(link), 'a'); assert.equal(flagsOf({ url: 'https://calm.example/x', title: 'tea' }), '');
  await setOverride({ link: { url: 'https://calm.example/x', title: 'tea' }, value: 'b', adapter: db, uid: 'u1' }); assert.equal(flagsOf({ url: 'https://calm.example/x', title: 'tea' }), 'a', 'Blur works for a link no list flags');
  await setOverride({ link, value: '', adapter: db, uid: 'u1' }); assert.equal(getOverride(link), ''); assert.equal(db.data.users.u1.sens[sensKey(link.url)], undefined, 'Automatic removes it');
  // the account is the source of truth after login
  const other = fakeDb({ users: { u9: { sens: { abc12345: 'b', 'BAD KEY': 'b', zzz99999: 'x' } } } });
  assert.equal(await loadOverrides({ adapter: other, uid: 'u9' }), 1, 'only valid entries');
});

test('reports: a sensitive report writes one record; a not-sensitive report also counts one vote; undo takes both back; guests send nothing', async () => {
  const { submitReport, undoReport, getMyReport, FEEDBACK_NODE } = await load('js/core/sensitive-reports.js');
  const { sensKey } = await load('js/core/sensitive-lists.js');
  const link = { url: 'https://news.example/story?utm_source=x', title: 'Story' }, key = sensKey(link.url), db = fakeDb();
  const g = await submitReport({ link, t: 's', c: 'violence', m: 'graphic', adapter: null, uid: '' });
  assert.deepEqual(g, { local: true, sent: false }); assert.equal(getMyReport(link).c, 'violence', 'a guest keeps it on the device');
  assert.equal((await submitReport({ link, t: 's', c: 'bogus', adapter: db, uid: 'u1' })).local, false, 'an unknown reason is refused');
  const r1 = await submitReport({ link, t: 's', c: 'adult', o: '', m: 'hello', adapter: db, uid: 'u1' });
  assert.equal(r1.sent, true); const rec = db.data[FEEDBACK_NODE][key].u1;
  assert.equal(rec.t, 's'); assert.equal(rec.c, 'adult'); assert.equal(rec.m, 'hello'); assert.ok(rec.u.startsWith('http') || rec.u.includes('news.example')); assert.equal(typeof rec.ts, 'number');
  assert.equal(db.data.sensitiveReports, undefined, 'a sensitive report is not a whitelist vote');
  await submitReport({ link, t: 'n', c: 'mistake', adapter: db, uid: 'u1' });
  assert.equal(db.data.sensitiveReports[key].n, 1); assert.equal(db.data.sensitiveReports[key].by.u1, true); assert.equal(db.data[FEEDBACK_NODE][key].u1.t, 'n', 'one record per person: the newer report replaces it');
  await submitReport({ link, t: 'n', c: 'safe', adapter: db, uid: 'u1' }); assert.equal(db.data.sensitiveReports[key].n, 1, 'the same person never counts twice');
  const u = await undoReport({ link, adapter: db, uid: 'u1' });
  assert.equal(u.undone, true); assert.equal(db.data[FEEDBACK_NODE][key].u1, undefined); assert.equal(db.data.sensitiveReports[key].n, 0); assert.equal(db.data.sensitiveReports[key].by.u1, undefined); assert.equal(getMyReport(link), null);
});

test('rules v2.6.3: feedback is the person\'s own record, admins read all, choices are the person\'s own, a vote can be withdrawn once', () => {
  const R = createRulesEngine(JSON.parse(read('@ Creator/rules/database.rules.json'))); const NOW = 1_800_000_000_000, as = (auth, data) => ({ auth, now: NOW, data }), u1 = { uid: 'u1' }, u2 = { uid: 'u2' }, K = 'abc12345';
  const rec = { t: 's', c: 'adult', u: 'https://x.example/', ts: NOW };
  assert.equal(R.write(`sensitiveFeedback/${K}/u1`, rec, as(u1, {})), true, 'own record');
  assert.equal(R.write(`sensitiveFeedback/${K}/u1`, rec, as(u2, {})), false, 'never for someone else');
  assert.equal(R.write(`sensitiveFeedback/${K}/u1`, rec, as(null, {})), false, 'guests can not write');
  assert.equal(R.write(`sensitiveFeedback/${K}/u1`, { ...rec, t: 'x' }, as(u1, {})), false, 'bad kind'); assert.equal(R.write(`sensitiveFeedback/${K}/u1`, { ...rec, m: 'm'.repeat(301) }, as(u1, {})), false, 'message too long');
  assert.equal(R.write(`sensitiveFeedback/${K}/u1`, { ...rec, extra: 1 }, as(u1, {})), false, 'unknown field'); assert.equal(R.write(`sensitiveFeedback/${K}/u1`, { t: 's', c: 'adult' }, as(u1, {})), false, 'u and ts are required');
  assert.equal(R.write(`sensitiveFeedback/${K}/u1`, null, as(u1, { sensitiveFeedback: { [K]: { u1: rec } } })), true, 'Undo report removes it');
  assert.equal(R.read(`sensitiveFeedback/${K}/u1`, as(u1, { sensitiveFeedback: { [K]: { u1: rec } } })), true, 'own record readable'); assert.equal(R.read(`sensitiveFeedback/${K}/u1`, as(u2, { sensitiveFeedback: { [K]: { u1: rec } } })), false, 'not by others');
  assert.equal(R.read(`sensitiveFeedback/${K}/u1`, as(u2, { admins: { u2: true }, sensitiveFeedback: { [K]: { u1: rec } } })), true, 'admins read all'); assert.equal(R.read('sensitiveFeedback', as(u1, {})), false, 'the list is for admins');
  // personal choice
  assert.equal(R.write(`users/u1/sens/${K}`, 'b', as(u1, {})), true); assert.equal(R.write(`users/u1/sens/${K}`, 'x', as(u1, {})), false); assert.equal(R.write(`users/u1/sens/${K}`, 'b', as(u2, {})), false, 'not for someone else'); assert.equal(R.write('users/u1/sens/BAD KEY', 'b', as(u1, {})), false);
  assert.equal(R.read('users/u1/sens', as(u2, {})), false, 'private');
  // withdraw a vote: n - 1 together with removing the person's own vote; nobody else's vote
  const has = { sensitiveReports: { [K]: { n: 2, by: { u1: true, u2: true } } } };
  assert.equal(R.update({ [`sensitiveReports/${K}/by/u1`]: null, [`sensitiveReports/${K}/n`]: 1 }, as(u1, has)), true, 'withdraw own vote');
  assert.equal(R.update({ [`sensitiveReports/${K}/by/u2`]: null, [`sensitiveReports/${K}/n`]: 1 }, as(u1, has)), false, 'not someone else\'s vote');
  assert.equal(R.update({ [`sensitiveReports/${K}/n`]: 1 }, as(u1, has)), false, 'lowering n without removing the own vote is refused');
  assert.equal(R.update({ [`sensitiveReports/${K}/by/u1`]: null, [`sensitiveReports/${K}/n`]: 0 }, as(u1, has)), false, 'only by exactly 1');
  assert.equal(R.write(`sensitiveReports/${K}/by/u1`, true, as(u1, has)), false, 'an existing vote is never rewritten');
});

test('copy has no toast: the icon turns into a tick and goes back; menu items show a tick; unpin / read-later / unblock icons; points row first', () => {
  const la = read('js/features/library/link-actions.js');
  assert.doesNotMatch(la, /Link copied\./); assert.match(la, /export function flashIcon/); assert.match(la, /tick: 'Copied'/);
  const menu = la.slice(la.indexOf('export function linkMenuItems'));
  assert.ok(menu.indexOf("label: 'Points'") < menu.indexOf("label: 'Edit link'"), 'Points is the first row');
  assert.match(menu, /l\.pn \? 'pin-off' : 'pin'/); assert.match(menu, /l\.rl \? 'clock-off' : 'clock'/); assert.match(menu, /l\.bl \? 'unblock' : 'block'/);
  for (const n of ['pin-off', 'clock-off', 'unblock']) assert.match(read('js/ui/icons.js'), new RegExp(`'?${n}'?: `));
  assert.match(read('js/ui/popover.js'), /if \(it\.tick\)/); assert.match(read('js/features/preview/preview-page.js'), /copyText\(l\.url, e\.currentTarget\)/);
  assert.doesNotMatch(read('js/features/history/history-page.js'), /Link copied/);
});

test('Show in folder: the folder scrolls to the link and marks it for 3 seconds (v2.6.5); the Preview menu has it', () => {
  const fp = read('js/features/library/folder-page.js'); assert.match(fp, /ctx\.query\.show/); assert.match(fp, /ms: 5000/);   /* v2.6.7 (owner): the mark stays 5 seconds */ assert.match(fp, /scrollToIndex\(idx\)/);
  assert.match(read('js/ui/virtual-list.js'), /scrollToIndex\(i\)/); assert.match(read('css/components/kit.css'), /animation: lk-flash var\(--flash-ms, 2600ms\)/); assert.match(read('css/components/kit.css'), /\.lrow\.is-flash::after \{/);   /* v2.6.7: a ring above the picture */
  const pv = read('js/features/preview/preview-page.js'); assert.equal((pv.match(/\?show=\$\{encodeURIComponent\(l1\.id\)\}/g) || []).length, 2, 'random and normal Preview');
});

test('tags are not shown in lists or grids, only in the Preview Details tab', () => {
  const lr = read('js/features/library/link-row.js'); assert.doesNotMatch(lr, /h\('span', \{ class: 'ltags'/); assert.doesNotMatch(lr, /card && tags/);
  assert.match(read('js/features/preview/preview-model.js'), /Tags/);
});

test('Details tab: Sensitive content block with the personal choice and both reports', () => {
  const t = read('js/features/preview/preview-tabs.js'); assert.match(t, /sensitiveSection\(/); assert.doesNotMatch(t, /Not a sensitive URL'\) : null/);
  const s = read('js/features/preview/sens-section.js'); for (const x of ['Report as sensitive', 'Report not sensitive', 'Cancel report', 'Automatic', 'Do not blur']) assert.ok(s.includes(x), x);   // v2.6.5: 'Undo report' became 'Cancel report', and only ONE report button shows
  const f = read('js/features/preview/report-flow.js'); for (const x of ['Continue', 'Submitted', 'Blur for me', 'Do not blur for me', 'Undo report']) assert.ok(f.includes(x), x);
});

// ---- the report popup, end to end in jsdom (guest path and account path) ----
import { setupDom, tick } from './helpers/dom-env.mjs';
test('report popup: confirm, reason and message, Submitted with Blur/Do not blur and Undo report; the same steps for both kinds', async () => {
  setupDom();
  const { openReportFlow } = await load('js/features/preview/report-flow.js'); const { getMyReport, getOverride } = await load('js/core/sensitive-reports.js');
  const click = (label) => { const b = [...document.querySelectorAll('.sheet button')].find((x) => x.textContent.trim() === label); assert.ok(b, `button "${label}"`); b.click(); };
  for (const t of ['s', 'n']) {
    const link = { id: 'l1', url: `https://report-${t}.example/page`, title: 'Page' }; let changed = 0;
    const done = openReportFlow({ link, t, engine: null, onChange: () => { changed++; } }); await tick(30);
    const sheet = () => document.querySelector('.sheet');
    assert.match(sheet().textContent, t === 's' ? /Report as sensitive/ : /Report not sensitive/); assert.match(sheet().textContent, /Nothing can be sent|nothing can be sent/, 'a guest is told nothing is sent');
    click('Continue'); await tick(10);
    const send = [...sheet().querySelectorAll('button')].find((b) => /Save choice|Send report/.test(b.textContent)); assert.ok(send.disabled, 'a reason is required');
    const reasons = sheet().querySelectorAll('.rp-reason'); assert.equal(reasons.length, 4);
    reasons[3].click(); await tick(5); const other = sheet().querySelector('input[aria-label="Other reason"]'); assert.ok(!other.hidden, '"Other" opens a text'); assert.ok(send.disabled, 'Other needs its words');
    other.value = 'my own words'; other.dispatchEvent(new Event('input', { bubbles: true })); await tick(5); assert.ok(!send.disabled);
    send.click(); await tick(60);
    assert.match(sheet().textContent, /Submitted/); assert.ok(changed >= 1); assert.equal(getMyReport(link).c, 'other'); assert.equal(getMyReport(link).t, t);
    assert.equal(getOverride(link), t === 's' ? 'b' : 's', 'applied for the person at once');
    click(t === 's' ? 'Do not blur for me' : 'Blur for me'); await tick(20); assert.equal(getOverride(link), t === 's' ? 's' : 'b', 'flipped in the Submitted step');
    click('Undo report'); await tick(40); assert.equal(getMyReport(link), null); assert.equal(getOverride(link), '', 'undo gives the decision back'); await Promise.race([done, tick(20)]);
    document.querySelectorAll('.sheet, .overlay').forEach((n) => n.remove()); await tick(300);
  }
});
