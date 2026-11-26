/**
 * Linkivo — js/features/settings/worker-status.js  (v2.6.1)
 * Purpose: the detail list under Settings > Metadata service > Check. The Worker's setup check (GET /health?check=1, admins only) answers with plain words:
 *          one line per part (Service account, Database, Master list, PIN protection, Apps Script, Photo upload) and a list of what is wrong. This file only draws them.
 * API: statusNodes(check) -> Element[]     tone(state) -> 'ok' | 'bad' | 'warn' | 'off'
 * No secret value ever reaches this file: the Worker sends states and sentences only.
 */
import { h } from '../../core/dom.js';

const CLASS = { ok: 'mt-ok', bad: 'mt-bad', warn: 'mt-warn' };
export const tone = (state) => (state === 'ok' || state === 'bad' || state === 'warn' ? state : 'off');

/** One definition list of the checked parts, then the problems in words (when there are any). */
export function statusNodes(check) {
  if (!check || !Array.isArray(check.lines)) return [];
  const rows = [];
  for (const l of check.lines) rows.push(h('dt', { text: String(l.name || '') }), h('dd', { class: CLASS[tone(l.state)] || '', text: String(l.text || '') }));
  const out = [h('dl', { class: 'kv wk-status' }, ...rows)];
  if (check.level === 'basic') out.push(h('p', { class: 'help', text: 'Basic check only: sign in as an administrator on a Worker with a working service account for the live tests.' }));
  if (check.problems && check.problems.length) out.push(h('ul', { class: 'wk-problems' }, ...check.problems.map((p) => h('li', { class: 'help', text: String(p) }))));
  else if (check.ok) out.push(h('p', { class: 'help', text: 'Everything that can be checked from here works.' }));
  return out;
}
