/**
 * Linkivo — js/features/settings/worker-status.js  (v2.6.1)
 * Purpose: the detail list under Settings > Metadata service > Check. The Worker's setup check (GET /health?check=1, admins only) answers with plain words:
 *          one line per part (Service account, Database, Master list, PIN protection, Apps Script, Photo upload) and a list of what is wrong. This file only draws them.
 * v2.7.3 (owner): the whole Settings > Testing section moved into the admin panel. renderWorkerCheck() is the old "Metadata service" row (Check button, version, the setup check) without the Settings row around it;
 *          the panel gives worker-client.js its token (setTokenProvider), so the same functions work there.
 * API: statusNodes(check) -> Element[]     tone(state) -> 'ok' | 'bad' | 'warn' | 'off'     renderWorkerCheck({ auto }) -> Element
 * No secret value ever reaches this file: the Worker sends states and sentences only.
 */
import { h } from '../../core/dom.js';
import { health, healthCheck, EXPECTED_WORKER, isWorkerOutdated } from '../../core/worker-client.js';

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

/** The Worker check: online or not, its version against the one this app expects, and (for admins) the setup check line by line. `auto` runs it once when it is drawn. Moved here from custom-rows.js. */
export function renderWorkerCheck({ auto = false } = {}) {
  const out = h('span', { class: 'help', text: 'Not checked' });
  const more = h('div', { class: 'wk-more' });
  const btn = h('button', { type: 'button', class: 'btn btn-sm', text: 'Check' });
  const run = async () => {
    btn.classList.add('is-loading'); more.replaceChildren();
    const r = await health();
    const old = r.ok && isWorkerOutdated(r.version);
    const stamp = r.ok && r.data && r.data.updated ? `, updated ${r.data.updated}` : '';
    out.textContent = r.ok ? `Online, version ${r.version}${stamp}, ${r.ms} ms${old ? `. Outdated: this app expects ${EXPECTED_WORKER}. Paste the newest worker.js into Cloudflare and press Deploy.` : ''}` : `Not reachable (${r.error || 'error'})`;
    out.className = r.ok && !old ? 'mt-ok' : 'mt-bad';
    if (r.ok) {
      const c = await healthCheck();
      if (c.ok) more.replaceChildren(...statusNodes(c.check));
      else more.replaceChildren(h('p', { class: 'help', text: c.error === 'rate_limited' ? 'The setup check was run too often. Try again in a minute.' : 'The setup check is not available on this Worker version or for this account.' }));
    }
    btn.classList.remove('is-loading');
  };
  btn.addEventListener('click', run);
  if (auto) run();
  return h('div', { class: 'wk-check' }, h('div', { class: 'mt-line' }, out, btn), more);
}
