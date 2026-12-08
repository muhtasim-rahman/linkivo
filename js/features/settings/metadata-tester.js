/**
 * Linkivo — js/features/settings/metadata-tester.js  (v2.1.2; rebuilt in v2.6.1)
 * Purpose: Settings > Testing > Metadata tester. ADMIN ONLY (the whole Testing section is). Paste any number of addresses (no limit), load the 50-link variety list, the WhatsApp extras or a
 *          text file, choose which engines run (Full chain, Cloudflare only, Apps Script only, Hybrid), skip all caches so a run really reads the pages (the device, the Worker's memory
 *          and the shared master list), optionally write the result to the master list, watch the results come in, and download the report (JSON or text, laid out like the MetaPulse
 *          v1.4 report so runs can be compared). The Worker refuses these options for anyone who is not an admin.
 * API: renderTester() -> Element       SAMPLE_URLS (the old first 25, kept)       card(result) is internal
 */
import { h } from '../../core/dom.js';
import { toast } from '../../ui/toast.js';
import { fetchMeta, health } from '../../core/worker-client.js';
import { plural } from '../../core/format.js';
import appInfo from '../../core/app-info.js';
import { prefs } from '../../core/local-prefs.js';
import { parseUrlList, classify, summarize, buildReport, reportText } from './tester-core.js';
import { resizableBox } from '../../ui/resize-box.js';   // v2.6.9 (owner item 42): the results sit in a box the person can resize
import { VARIETY_50, WHATSAPP_EXTRA, SAMPLE_URLS } from './tester-samples.js';
import { copyToClipboard } from '../export/copy-clipboard.js';

export { SAMPLE_URLS };
const GROUP = 30, SHOW_FIRST = 150;   // addresses per Worker round (stop is checked between rounds), rows drawn before "Show more"
const MODES = [['full', 'Full chain'], ['cf', 'Cloudflare only'], ['gas', 'Apps Script only'], ['hybrid', 'Hybrid']];

function card(r) {
  const ok = r.ok && (r.title || r.image);
  const partial = ok && r.partial === true; // alive, but no engine could read the page: name built from the URL
  const frame = r.frameable === true ? 'Can be embedded' : r.frameable === false ? 'Blocks embedding' : 'Embedding unknown';
  return h('article', { class: 'mt-card' },
    h('div', { class: 'mt-head' },
      r.favicon && /^https:/.test(r.favicon) ? h('img', { class: 'mt-fav', src: r.favicon, alt: '', width: 28, height: 28, referrerpolicy: 'no-referrer', loading: 'lazy' }) : h('span', { class: 'mt-fav' }),
      h('div', { class: 'row-main' },
        h('div', { class: partial ? 'mt-warn' : ok ? 'mt-ok' : 'mt-bad', text: ok ? (r.title || '(no title, image only)') + (partial ? '  (partial: built from the URL)' : '') : `${r.error || 'Nothing found'}${r.title ? ': saved as "' + r.title + '"' : ''}` }),
        h('div', { class: 'mt-url', text: r.url }))),
    ok && r.desc && h('p', { class: 'help', text: r.desc.slice(0, 220) }),
    ok && r.image && /^https:/.test(r.image) && h('img', { class: 'mt-img', src: r.image, alt: '', referrerpolicy: 'no-referrer', loading: 'lazy' }),
    h('dl', { class: 'kv' },
      h('dt', { text: 'Answered by' }), h('dd', { text: r.engine || 'none' }),
      h('dt', { text: 'Time' }), h('dd', { text: r.ms != null ? `${r.ms} ms` : 'n/a' }),
      h('dt', { text: 'Embedding' }), h('dd', { text: frame }),
      r.type && [h('dt', { text: 'Type' }), h('dd', { text: r.type })],
      r.site && [h('dt', { text: 'Site' }), h('dd', { text: r.site })],
      r.author && [h('dt', { text: 'Author' }), h('dd', { text: r.author })],
      r.published && [h('dt', { text: 'Published' }), h('dd', { text: r.published })],
      r.kw && [h('dt', { text: 'Keywords' }), h('dd', { text: r.kw })],
      r.lang && [h('dt', { text: 'Language' }), h('dd', { text: r.lang })],
      r.canonical && [h('dt', { text: 'Canonical' }), h('dd', { class: 'mono', text: r.canonical })],
      r.archived && [h('dt', { text: 'Source' }), h('dd', { text: 'Archived copy (Wayback Machine)' })],
      r.video && [h('dt', { text: 'Video' }), h('dd', { class: 'mono', text: r.video })]),
    r.log && r.log.length > 0 && h('div', { class: 'mt-log', 'aria-label': 'Engine log' }, r.log.map((l) => h('div', { class: l.ok ? 'mt-ok' : 'mt-bad', text: `${l.ok ? 'ok  ' : 'fail'} ${l.engine} ${l.ms != null ? l.ms + ' ms' : ''}${l.error ? ' - ' + l.error : ''}` }))));
}

export function renderTester() {
  const area = h('textarea', { class: 'input mono', rows: 6, placeholder: 'One address per line. No limit.', spellcheck: 'false', autocapitalize: 'off', 'aria-label': 'Addresses to test' });
  const count = h('span', { class: 'help' });
  const upd = () => { const { urls, dropped } = parseUrlList(area.value); count.textContent = `${plural(urls.length, 'address', 'addresses')}${dropped ? `, ${dropped} ignored` : ''}`; };
  area.addEventListener('input', upd);
  const put = (list, add = false) => { area.value = (add && area.value.trim() ? area.value.trim() + '\n' : '') + list.join('\n'); upd(); };
  const file = h('input', { type: 'file', accept: '.txt,.csv,.list,text/plain', hidden: true });
  file.addEventListener('change', async () => { const f = file.files && file.files[0]; if (f) { put([await f.text()]); } file.value = ''; });
  const btn = (text, onClick, cls = 'btn btn-sm') => h('button', { type: 'button', class: cls, text, on: { click: onClick } });

  let mode = prefs.get('tester.mode', 'full'); if (!MODES.some(([k]) => k === mode)) mode = 'full';
  const modeSeg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Engines' }, MODES.map(([k, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === mode), text: label, on: { click: (e) => { mode = k; prefs.set('tester.mode', k); for (const b of modeSeg.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); } } })));
  const check = (id, label, def, help) => { const i = h('input', { type: 'checkbox', id, checked: def }); return { i, el: h('label', { class: 'mt-opt', for: id }, i, h('span', {}, h('strong', { text: label }), h('small', { class: 'help', text: help }))) }; };
  const skip = check('mt-skip', 'Skip every cache', true, 'Device memory, the Worker\'s memory and the shared master list are not used, so each address is really read.');
  const store = check('mt-store', 'Write results to the master list', false, 'Off by default: a test should not fill the shared list.');

  const run = h('button', { type: 'button', class: 'btn btn-primary', text: 'Run test' });
  const stop = h('button', { type: 'button', class: 'btn', text: 'Stop', hidden: true });
  const bar = h('progress', { class: 'mt-bar', max: '100', value: '0', hidden: true, 'aria-label': 'Progress' });
  const summary = h('p', { class: 'help', 'aria-live': 'polite' });
  const results = h('div', { class: 'mt-results' });
  const resultsBox = resizableBox(results, { key: 'tester.boxH', min: 200, def: 700, label: 'Resize the results box' });   // v2.6.9: 200 px up to as tall as you like, 700 px at first
  const more = h('button', { type: 'button', class: 'btn btn-sm', hidden: true });
  const tools = h('div', { class: 'mt-tools', hidden: true });
  let all = [], filter = 'all', stopped = false, report = null, workerVersion = '', moreRows = 0;
  more.addEventListener('click', () => draw(moreRows));   // draws every row of the current filter

  const draw = (limit = SHOW_FIRST) => {
    const rows = all.filter((r) => r && (filter === 'all' || classify(r) === filter));
    results.replaceChildren(...rows.slice(0, limit).map(card));
    more.hidden = rows.length <= limit; more.textContent = `Show ${rows.length - limit} more`; moreRows = rows.length;
  };
  const chips = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Show' }, [['all', 'All'], ['ok', 'Complete'], ['partial', 'Partial'], ['failed', 'Failed']].map(([k, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === filter), text: label, on: { click: (e) => { filter = k; for (const b of chips.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); draw(); } } })));
  const say = (done, total, t0) => { const s = summarize(all.filter(Boolean), performance.now() - t0); summary.textContent = `${s.ok} of ${total} returned data${s.partial ? `, ${s.partial} partial (name built from the address)` : ''}${s.failed ? `, ${s.failed} failed` : ''}. ${done}/${total} done, ${Math.round(s.wallMs)} ms.`; bar.value = total ? Math.round((done / total) * 100) : 0; };

  run.addEventListener('click', async () => {
    const { urls } = parseUrlList(area.value);
    if (!urls.length) { toast('Add at least one address.', { type: 'error' }); return; }
    run.disabled = true; stop.hidden = false; bar.hidden = false; tools.hidden = true; stopped = false; all = []; results.replaceChildren(); report = null;
    const t0 = performance.now(), startedAt = Date.now(), options = { skipCaches: skip.i.checked, writeMaster: store.i.checked };
    try { const hh = await health(); workerVersion = hh && hh.version || ''; } catch { workerVersion = ''; }
    summary.textContent = `Testing ${plural(urls.length, 'address', 'addresses')}...`;
    let done = 0;
    for (let i = 0; i < urls.length && !stopped; i += GROUP) {
      const group = urls.slice(i, i + GROUP);
      const map = await fetchMeta(group, { test: { engine: mode, noCache: options.skipCaches, store: options.writeMaster } });
      for (const u of group) all.push(map.get(u) || { url: u, ok: false, error: 'no result', log: [] });
      done += group.length; say(done, urls.length, t0); draw();
    }
    const wall = performance.now() - t0;
    if (all.length && all.every((r) => r && r.error === 'admin_only')) summary.textContent = 'Only admins can run tests. Sign in with an admin account.';
    else { report = buildReport({ results: all.filter(Boolean), mode, options, appVersion: appInfo.version, workerVersion, startedAt, wallMs: wall }); say(done, urls.length, t0); summary.textContent += stopped ? ' Stopped.' : ''; }
    run.disabled = false; stop.hidden = true; bar.hidden = true; tools.hidden = !report;
  });
  stop.addEventListener('click', () => { stopped = true; stop.disabled = true; setTimeout(() => { stop.disabled = false; }, 1500); });

  const save = (name, text, type) => { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  tools.append(chips,
    btn('Download JSON', () => report && save(`linkivo-meta-${mode}-${stamp()}.json`, JSON.stringify(report.results, null, 2), 'application/json')),
    btn('Download report', () => report && save(`linkivo-meta-${mode}-${stamp()}.txt`, reportText(report), 'text/plain')),
    btn('Copy report', async () => { if (!report) return; toast((await copyToClipboard(reportText(report))) === 'manual' ? 'Could not copy.' : 'Report copied.'); }));

  upd();
  return h('div', { class: 'mt-tester' },
    h('div', { class: 'row-main' }, h('div', { class: 'row-label', text: 'Metadata tester' }), h('div', { class: 'row-desc', text: 'Sends addresses to the Worker and shows what it found, which engine answered, which failed and how long it took. Admin only, no address limit.' })),
    area, h('div', { class: 'mt-line' }, count),
    h('div', { class: 'mt-line' }, btn('Variety 50', () => put(VARIETY_50)), btn('Add WhatsApp extras', () => put(WHATSAPP_EXTRA, true)), btn('From file', () => file.click()), btn('Clear', () => put([])), file),
    h('div', { class: 'mt-opts' }, h('div', { class: 'row-label', text: 'Engines' }), modeSeg, skip.el, store.el),
    h('div', { class: 'page-actions' }, run, stop), bar, summary, tools, resultsBox.el, more);
}
