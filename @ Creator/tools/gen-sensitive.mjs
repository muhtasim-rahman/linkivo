// Linkivo — import file for the Realtime Database node `sensitiveLists` (v2.6.2).
//   node "@ Creator/tools/gen-sensitive.mjs"   writes "@ Creator/data/sensitive-lists.json" from js/core/sensitive-seed.js (the one source of the built-in lists).
// Firebase console > Realtime Database > Data > the three-dot menu of the ROOT > Import JSON... would REPLACE the whole database: do NOT do that.
// Instead create the node `sensitiveLists` and use the three-dot menu OF THAT NODE > Import JSON, choose this file. Then add more entries any time: a new child under domains or words,
// key = the next number, value = the text. A leading "v:" marks violence (no prefix = adult). The app refreshes the lists at most every 12 hours.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { SEED_DOMAINS, SEED_WORDS } = await import(pathToFileURL(path.join(root, 'js/core/sensitive-seed.js')).href);
const out = { domains: SEED_DOMAINS, words: SEED_WORDS };
const target = path.join(root, '@ Creator/data/sensitive-lists.json');
const text = JSON.stringify(out, null, 2) + '\n';
if (process.argv.includes('--check')) {
  const same = fs.existsSync(target) && fs.readFileSync(target, 'utf8') === text;
  console.log(same ? 'sensitive-lists.json matches the seed' : 'ERROR sensitive-lists.json differs from the seed: run gen-sensitive.mjs');
  process.exit(same ? 0 : 1);
}
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, text);
console.log(`wrote ${path.relative(root, target)}: ${SEED_DOMAINS.length} domains, ${SEED_WORDS.length} words`);
