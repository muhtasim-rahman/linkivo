// v2.6.1 rules: metaMaster (the shared master list of page details) is readable one record at a time by a signed-in account, never listable, never writable from a client.
// metaHost (what the Worker learned about a site) has no rule: closed to every client. A link may carry the content flag `fl` (a, v). Not run against the live database:
// repeat the key cases in the Rules Playground (rules-matrix.md, section v2.6.1).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRulesEngine } from './helpers/rules-eval.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const R = createRulesEngine(JSON.parse(fs.readFileSync(path.join(dir, '../rules/database.rules.json'), 'utf8')));
const NOW = 1_800_000_000_000, u1 = { uid: 'u1' };
const as = (auth, data = {}) => ({ auth, now: NOW, data });
const rec = { t: 'Title', i: 'https://img.test/a.jpg', ts: NOW, h: 'x.test' };

test('metaMaster: one record can be read by any signed-in account; the node can not be listed; signed-out reads fail', () => {
  const data = { metaMaster: { abc: rec } };
  assert.equal(R.read('metaMaster/abc', as(u1, data)), true, 'signed in: one record');
  assert.equal(R.read('metaMaster/abc', as(null, data)), false, 'signed out');
  assert.equal(R.read('metaMaster', as(u1, data)), false, 'the whole node can not be listed');
  assert.equal(R.read('metaHost/x,test', as(u1, { metaHost: { 'x,test': { w: 'gas' } } })), false, 'metaHost is closed to clients');
});

test('metaMaster: no client can write, not even a signed-in account, and not the admin list either', () => {
  assert.equal(R.write('metaMaster/abc', rec, as(u1)), false);
  assert.equal(R.write('metaMaster/abc/t', 'x', as(u1)), false);
  assert.equal(R.write('metaMaster/abc', null, as(u1)), false, 'delete');
  assert.equal(R.write('metaMaster/abc', rec, as(null)), false);
  assert.equal(R.write('metaHost/x,test', { w: 'cf' }, as(u1)), false);
  assert.equal(R.write('metaMaster/abc', rec, as({ uid: 'boss' }, { admins: { boss: true } })), false, 'admins use the Worker too');
});

test('a link may carry the content flag fl (one or two letters), nothing longer', () => {
  const base = { url: 'https://a.test/', fid: 'f1', ts: NOW, up: NOW };
  assert.equal(R.write('links/u1/l1', { ...base, fl: 'a' }, as(u1)), true);
  assert.equal(R.write('links/u1/l1', { ...base, fl: 'av' }, as(u1)), true);
  assert.equal(R.write('links/u1/l1', { ...base, fl: 'avxyz' }, as(u1)), false, 'longer than 4 characters');
  assert.equal(R.write('links/u1/l1', { ...base, fl: 5 }, as(u1)), false, 'not text');
});
