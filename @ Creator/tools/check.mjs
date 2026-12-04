#!/usr/bin/env node
// Linkivo — quality gate (no dependencies). Run from the project root:  node "@ Creator/tools/check.mjs"
// Exit code 1 = at least one ERROR. Every version must finish with ZERO errors (see "@ Creator/docs/TESTING.md").
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findUnwrapped } from './hover-wrap.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const errors = [], warns = [];
const err = (m) => errors.push(m);
const warn = (m) => warns.push(m);
const rel = (f) => path.relative(root, f).split(path.sep).join('/');

// ---- walk the project. "@ Creator" IS checked and shipped; the owner's private folders are skipped. ---
const SKIP_DIRS = new Set(['.git', 'node_modules', '.firebase', '.wrangler', 'reference']);
const PRIVATE_DIRS = new Set(['@ Extra files', '@ Versions', '@ GitLogs', '@ Test']);   // v2.6.6: "@ Test" is the owner's local scratch folder (copies of old versions): never scanned, never shipped
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name) || PRIVATE_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    e.isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}
const files = walk(root);
const ext = (f) => path.extname(f).toLowerCase();
const read = (f) => fs.readFileSync(f, 'utf8');

// ---- 1. JavaScript syntax (ES modules; checked via a temporary .mjs copy) -----------------------------
// ---- 0b. v2.4.2: :hover only where a real pointer can hover (phones keep the hover state of the last tap otherwise) ---
for (const f of files.filter((x) => ext(x) === '.css')) { const u = findUnwrapped(read(f)); if (u.length) err(`HOVER ${rel(f)}: ${u.length} :hover rule(s) outside @media (hover: hover), run node "@ Creator/tools/hover-wrap.mjs" (first: ${u[0]})`); }

const jsFiles = files.filter((f) => ['.js', '.mjs'].includes(ext(f)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-check-'));
for (const f of jsFiles) {
  const t = path.join(tmp, rel(f).replace(/[\\/]/g, '__') + '.mjs');
  fs.copyFileSync(f, t);
  const r = spawnSync(process.execPath, ['--check', t], { encoding: 'utf8' });
  if (r.status !== 0) err(`SYNTAX ${rel(f)}\n${(r.stderr || '').split('\n').slice(0, 4).join('\n')}`);
}

// ---- 2. JSON validity ---------------------------------------------------------------------------------
for (const f of files.filter((f) => ['.json', '.webmanifest'].includes(ext(f)))) {
  try { JSON.parse(read(f)); } catch (e) { err(`JSON ${rel(f)}: ${e.message}`); }
}

// ---- 3. Forbidden patterns in shipped code (js / css / html outside .creator) -------------------------
const shipped = files.filter((f) => ['.js', '.mjs', '.css', '.html'].includes(ext(f)) && !rel(f).startsWith('@ Creator/'));
const EMOJI = /\p{Extended_Pictographic}/u;
for (const f of shipped) {
  const r = rel(f);
  const lines = read(f).split('\n');
  if (lines.length > 800) err(`SIZE ${r} has ${lines.length} lines (hard cap 800, soft cap 500): split by function`);
  else if (lines.length > 500) warn(`SIZE ${r} has ${lines.length} lines (soft cap 500)`);
  lines.forEach((line, i) => {
    const at = `${r}:${i + 1}`;
    if (EMOJI.test(line)) err(`EMOJI ${at}: emojis are not allowed in the product (use icons)`);
    if (/\beval\s*\(|new Function\s*\(|document\.write\s*\(/.test(line)) err(`UNSAFE ${at}: eval/new Function/document.write`);
    if (/\.innerHTML\s*[+]?=|insertAdjacentHTML\s*\(/.test(line) && !/\/\/\s*safe:/.test(line))
      err(`INNERHTML ${at}: use textContent / the dom helper, or add a trailing "// safe: <reason>" comment`);
    if (/\b(localStorage|sessionStorage)\b/.test(line) && r !== 'js/core/local-prefs.js' && !/\/\/\s*prefs-ok/.test(line))
      err(`STORAGE ${at}: access localStorage/sessionStorage only through js/core/local-prefs.js`);
    if (/console\.(log|debug)\s*\(/.test(line) && r !== 'js/core/logger.js') warn(`LOG ${at}: use js/core/logger.js instead of console.log`);
    if (/\bonclick\s*=|\bonerror\s*=|\bonload\s*=/.test(line) && ext(f) !== '.css') warn(`INLINE-HANDLER ${at}: use addEventListener`);
  });
}

// ---- 4. Secret scan (whole repo text files) -----------------------------------------------------------
const SECRET = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key block'],
  [/"private_key"\s*:/, 'service-account private_key'],
  [/"client_secret"\s*:/, 'client_secret'],
  [/\bPIN_PEPPER\s*[:=]\s*['"][^'"]{8,}/, 'PIN pepper value'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'Google API key (allowed only in js/core/config.js)']
];
for (const f of files.filter((f) => ['.js', '.mjs', '.json', '.md', '.txt', '.html', '.css', '.toml'].includes(ext(f)))) {
  const r = rel(f);
  const text = read(f);
  for (const [re, label] of SECRET) {
    if (re.test(text) && !(label.startsWith('Google API key') && r === 'js/core/config.js')) err(`SECRET ${r}: ${label}`);
  }
}

// ---- 5. Version consistency ---------------------------------------------------------------------------
let app = {};
try { app = JSON.parse(read(path.join(root, 'app.json'))); } catch { err('app.json missing or invalid'); }
const swPath = path.join(root, 'sw.js');
if (fs.existsSync(swPath)) {
  const m = read(swPath).match(/const\s+VERSION\s*=\s*['"]([^'"]+)['"]/);
  if (!m) err('sw.js must declare: const VERSION = \'x.y.z\'');
  else if (m[1] !== app.version) err(`VERSION mismatch: sw.js=${m[1]} app.json=${app.version}`);
} else err('sw.js missing');
if (app.version) {
  // v2.6.4: commit messages live in commits/v2.<minor>/, entries in Contexts/CONTEXT-v2.<minor>.md (the common file is Contexts/CONTEXT-v2.md; moved there in v2.6.5)
  const [maj, min] = app.version.split('.');
  const commitRel = `@ Creator/commits/v${maj}.${min}/v${app.version}-commit.txt`;
  if (!fs.existsSync(path.join(root, commitRel))) err(`Missing ${commitRel}`);
  const ctxRel = `@ Creator/Contexts/CONTEXT-v${maj}.${min}.md`;   // v2.6.5: all context files live in @ Creator/Contexts/
  const ctx = path.join(root, ctxRel);
  if (!fs.existsSync(ctx) || !read(ctx).includes(`v${app.version}`)) err(`${ctxRel} has no entry for v${app.version}`);
}

// ---- 5b. Generated files must be current (v2.1.0): sw.js precache list, database rules, app-info version --------------
for (const tool of ['gen-precache.mjs', 'gen-rules.mjs', 'gen-seo.mjs', 'gen-csp.mjs']) {   // v2.5.3: gen-seo = static SEO of the public pages
  const f = path.join(root, '@ Creator/tools', tool);
  if (!fs.existsSync(f)) continue;
  const r = spawnSync(process.execPath, [f, '--check'], { encoding: 'utf8' });
  if (r.status !== 0) err(`GENERATED ${tool} --check failed: ${(r.stdout + r.stderr).trim().split('\n')[0]}`);
}
const infoFile = path.join(root, 'js/core/app-info.js');
if (fs.existsSync(infoFile)) {
  const m = read(infoFile).match(/version:\s*'([^']+)'/);
  if (!m || m[1] !== app.version) err(`VERSION mismatch: js/core/app-info.js=${m ? m[1] : '?'} app.json=${app.version}`);
  const d = read(infoFile).match(/buildDate:\s*'([^']+)'/);   // v2.6.3: the Privacy and Terms date comes from here
  if (!d || d[1] !== app.buildDate) err(`DATE mismatch: js/core/app-info.js buildDate=${d ? d[1] : '?'} app.json=${app.buildDate}`);
}
// ---- 5b2. v2.6.3 (owner: Documentation, Privacy and Terms must follow the website): each release must re-read them -------------------
// legal-content.js and docs-content.js carry REVIEWED_FOR = the release whose changes were checked against the text. A release that did not touch them cannot be delivered by accident.
for (const f of ['js/features/public/legal-content.js', 'js/features/docs/docs-content.js']) {
  const fp = path.join(root, f);
  if (!fs.existsSync(fp)) continue;
  const m = read(fp).match(/REVIEWED_FOR\s*=\s*'([^']+)'/);
  if (!m) err(`DOCS ${f} has no REVIEWED_FOR = 'x.y.z' line (add it: the release whose changes were checked against this text)`);
  else if (m[1] !== app.version) err(`DOCS ${f} REVIEWED_FOR=${m[1]} but app.json is ${app.version}: re-read it against this release's changes (new, changed and removed features), update the text, then set REVIEWED_FOR`);
}
// ---- 5c. Worker and Apps Script: one version stamp, one saved copy per version (v2.6.1, owner rule) ------------------------------
// The newest code is ALWAYS also saved as worker/history/worker-vX.Y.Z.js and apps-script/history/Code-vX.Y.Z.gs (same text as the main file), so every release can be restored.
{
  const wf = path.join(root, '@ Creator/worker/worker.js'), cf = path.join(root, '@ Creator/apps-script/Code.gs');
  const same = (a, b) => fs.existsSync(a) && fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));
  if (fs.existsSync(wf)) {
    const t = read(wf), v = (t.match(/^const VERSION = '([^']+)'/m) || [])[1], u = (t.match(/^const UPDATED = '([^']+)'/m) || [])[1], head = (t.match(/^\/\*\*\n \* Linkivo Worker  -  v(\S+)  \(updated (\S+)\)/) || []);
    if (!v || !u) err('worker.js must declare: const VERSION = \'x.y.z\' and const UPDATED = \'yyyy-mm-dd\'');
    else {
      if (head[1] !== v || head[2] !== u) err(`WORKER header says v${head[1]} (${head[2]}) but VERSION=${v} UPDATED=${u}`);
      const cl = path.join(root, 'js/core/worker-client.js'); const em = fs.existsSync(cl) ? read(cl).match(/EXPECTED_WORKER\s*=\s*'([^']+)'/) : null;
      if (em && em[1] !== v) err(`WORKER VERSION ${v} differs from EXPECTED_WORKER ${em[1]} in js/core/worker-client.js`);
      if (!same(wf, path.join(root, `@ Creator/worker/history/worker-v${v}.js`))) err(`WORKER history: @ Creator/worker/history/worker-v${v}.js is missing or differs from worker.js (copy it after every change)`);
    }
  }
  if (fs.existsSync(cf)) {
    const t = read(cf), v = (t.match(/^var VERSION = '([^']+)'/m) || [])[1], head = (t.match(/Apps Script web app "page reader"  \(v(\S+?),/) || [])[1];
    if (!v) err('Code.gs must declare: var VERSION = \'x.y.z\'');
    else {
      if (head !== v) err(`APPS SCRIPT header says v${head} but VERSION=${v}`);
      if (!same(cf, path.join(root, `@ Creator/apps-script/history/Code-v${v}.gs`))) err(`APPS SCRIPT history: @ Creator/apps-script/history/Code-v${v}.gs is missing or differs from Code.gs (copy it after every change)`);
    }
  }
}
// every import("...") / import ... from "./x.js" inside js/ must point at a file that exists (a typo would only show up at runtime)
for (const f of files.filter((f) => rel(f).startsWith('js/') && ext(f) === '.js')) {
  const text = read(f);
  for (const m of text.matchAll(/(?:from\s+|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const target = path.resolve(path.dirname(f), m[1]);
    if (!fs.existsSync(target)) err(`IMPORT ${rel(f)}: "${m[1]}" does not exist`);
  }
  for (const m of text.matchAll(/(?:loadCss|href:|src:)\s*\(?\s*['"](\/(?:css|js|assets)\/[^'"?#]+)['"]/g)) {
    if (!fs.existsSync(path.join(root, m[1]))) err(`ASSET ${rel(f)}: "${m[1]}" does not exist`);
  }
}

// ---- 6. Deploy safety ---------------------------------------------------------------------------------
try {
  const fb = JSON.parse(read(path.join(root, 'firebase.json')));
  const ig = fb.hosting?.ignore || [];
  for (const need of ['@ Creator/**', '@ Versions/**', '@ Extra files/**']) if (!ig.includes(need)) err(`firebase.json hosting.ignore must contain "${need}"`);
  if (fb.database?.rules !== '@ Creator/rules/database.rules.json') err('firebase.json database.rules must point to "@ Creator/rules/database.rules.json"');
  if (/immutable/.test(JSON.stringify(fb))) err('firebase.json must never use "immutable" cache headers');
} catch { err('firebase.json missing or invalid'); }
const gi = fs.existsSync(path.join(root, '.gitignore')) ? read(path.join(root, '.gitignore')) : '';
for (const need of ['@ Extra files', 'serviceAccount*.json', '.dev.vars']) if (!gi.includes(need)) err(`.gitignore must contain "${need}"`);
// v2.4.2: "@ Versions" is no longer pushed (owner decision); only "@ Creator" must stay tracked.
if (gi.split('\n').some((l) => l.trim().replace(/\/$/, '') === '@ Creator')) err('.gitignore must NOT ignore "@ Creator" (it is pushed to GitHub)');
for (const need of ['@ Versions', '@ Extra files']) if (!gi.split('\n').some((l) => l.trim().replace(/\/$/, '') === need)) err(`.gitignore must ignore "${need}" (private, never pushed)`);
if (fs.existsSync(path.join(root, '.creator'))) err('Old folder ".creator" still exists: the folder is now named "@ Creator"');
for (const need of ['PLAN-v2.md', 'MASTER-PROMPT-v2.md', 'RULES.md', 'Contexts/CONTEXT-v2.md'])   // v2.6.5: names without a version range, contexts in Contexts/
  if (!fs.existsSync(path.join(root, '@ Creator', need))) err(`Missing @ Creator/${need}`);

// ---- report -------------------------------------------------------------------------------------------
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`Checked ${files.length} files (${jsFiles.length} JS).`);
warns.forEach((w) => console.log('WARN  ' + w));
// ---- 12. v2.6.6: privacy scan (see "@ Creator/docs/PRIVACY-RULES.md"). Generic patterns only, no personal value is written here. Binary files are skipped. -----------------------------
//   A. a Bangladeshi mobile number (only the placeholder 01000000000 / 8801000000000 is allowed)   B. a WhatsApp short or chat link of a person (wa.link, wa.me, api.whatsapp.com/send)
//   C. a Gmail address that is not on the allowed list (project mailbox, developer address, the test fixtures)
{
  const TEXT = new Set(['.js', '.mjs', '.md', '.html', '.json', '.css', '.txt', '.sh', '.webmanifest', '.xml', '.gs']);   // not .svg: path data is full of long numbers
  const SELF = new Set(['@ Creator/tools/check.mjs']);   // the tool itself holds the patterns (the privacy guide is scanned like any other file)
  // a number needs its country or trunk prefix (+880, 880 or 0) so ordinary long numbers (hash seeds, timestamps) are not flagged
  const PHONE = /(?<![\w/.:-])(?:\+?880|0)[ -]?1[3-9](?:[ -]?\d){8}(?!\d)/g, WA = /\bwa\.link\/[a-z0-9]|\bwa\.me\/\+?\d|api\.whatsapp\.com\/send\?phone=/gi, GMAIL = /[A-Za-z0-9._%+*-]+@gmail\.com/gi;
  const OK_MAIL = new Set(['linkivo.web', 'mdturzo.dev', 'sampleuser9', 'demo.user99', 'g', 'b', 'other.person']);
  for (const f of files.filter((x) => TEXT.has(ext(x)) && !SELF.has(rel(x)))) {
    const t = read(f);
    for (const m of t.matchAll(PHONE)) { const d = m[0].replace(/\D/g, ''); if (/^(?:880)?0?1000000000$/.test(d)) continue; err(`PRIVACY ${rel(f)}: a phone number (${m[0].slice(0, 4)}...). Use the placeholder +8801000000000.`); break; }
    if (WA.test(t)) err(`PRIVACY ${rel(f)}: a personal WhatsApp link. Remove it.`); WA.lastIndex = 0;
    for (const m of t.matchAll(GMAIL)) { const name = m[0].slice(0, -'@gmail.com'.length); if (name.includes('*') || OK_MAIL.has(name.toLowerCase())) continue; err(`PRIVACY ${rel(f)}: a Gmail address that is not on the allowed list. Use sampleuser9@gmail.com or demo.user99@gmail.com for fixtures.`); break; }
  }
}
errors.forEach((e) => console.log('ERROR ' + e));
console.log(errors.length ? `\nFAILED: ${errors.length} error(s), ${warns.length} warning(s).` : `\nPASSED: 0 errors, ${warns.length} warning(s).`);
process.exit(errors.length ? 1 : 0);
