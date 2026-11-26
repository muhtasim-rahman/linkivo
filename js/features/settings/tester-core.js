/**
 * Linkivo — js/features/settings/tester-core.js  (v2.6.1)
 * Purpose: the PURE half of the Metadata tester (tested without a screen): reading an address list, sorting results into ok / partial / failed, the summary numbers and the two report
 *          formats (JSON for tools, text for people). The numbers are laid out like the MetaPulse v1.4 report so a run can be compared with the earlier 100-link tests.
 * API: parseUrlList(text) -> { urls, dropped }      classify(r) -> 'ok'|'partial'|'failed'      summarize(results, wallMs) -> summary
 *      buildReport({ results, mode, options, appVersion, workerVersion, startedAt, wallMs }) -> object      reportText(report) -> string      slim(r) -> compact result
 */
export const classify = (r) => (!r || !r.ok || !(r.title || r.image) ? 'failed' : r.partial === true ? 'partial' : 'ok');

/** Lines, spaces and commas separate addresses. A token without a scheme but with a dot gets https://. Duplicates are removed, nothing else is limited (the tester is admin only). */
export function parseUrlList(text) {
  const seen = new Set(), urls = []; let dropped = 0;
  for (const raw of String(text || '').split(/[\s,]+/)) {
    const t = raw.trim(); if (!t) continue;
    const u = /^https?:\/\//i.test(t) ? t : /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t) ? 'https://' + t : '';
    if (!u) { dropped++; continue; }
    if (!seen.has(u)) { seen.add(u); urls.push(u); }
  }
  return { urls, dropped };
}

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const quant = (arr, q) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };

export function summarize(results, wallMs = 0) {
  const total = results.length, by = { ok: 0, partial: 0, failed: 0 }, byEngine = {}, errors = {}, flagged = { a: 0, v: 0 }, ms = [];
  let withImage = 0, withDesc = 0, withTags = 0, master = 0;
  for (const r of results) {
    const c = classify(r); by[c]++;
    bump(byEngine, (r && r.engine) || (c === 'failed' ? 'none' : 'unknown'));
    if (c === 'failed') bump(errors, String((r && (r.error || 'nothing found')) || 'no result').slice(0, 60));
    if (r && r.image) withImage++; if (r && r.desc) withDesc++; if (r && r.kw) withTags++;
    if (r && r.cached === 'master') master++;
    if (r && typeof r.fl === 'string') { if (r.fl.includes('a')) flagged.a++; if (r.fl.includes('v')) flagged.v++; }
    if (r && r.ms != null && r.cached !== 'master' && r.cached !== true) ms.push(Number(r.ms) || 0);
  }
  return { total, ok: by.ok, partial: by.partial, failed: by.failed, okRate: pct(by.ok, total), usableRate: pct(by.ok + by.partial, total), byEngine, errors, withImage, withDesc, withTags, flagged, masterHits: master,
    avgMs: ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : 0, p50Ms: quant(ms, 0.5), p95Ms: quant(ms, 0.95), wallMs: Math.round(wallMs) };
}

/** A result without the bulky parts (long log text stays, long descriptions are cut) so a 1000-link report stays small. */
export const slim = (r) => ({
  inputUrl: r.url, class: classify(r), ok: !!r.ok, partial: r.partial === true, engine: r.engine || '', ms: r.ms ?? null, cached: r.cached || '', error: r.error || '', title: r.title || '', desc: String(r.desc || '').slice(0, 160),
  image: r.image || '', video: r.video || '', kw: r.kw || '', site: r.site || '', lang: r.lang || '', flags: r.fl || '', frameable: r.frameable ?? null, finalUrl: r.finalUrl || '', log: Array.isArray(r.log) ? r.log.map((l) => ({ engine: l.engine, ok: !!l.ok, ms: l.ms, error: l.error || '' })) : []
});

export function buildReport({ results, mode = 'full', options = {}, appVersion = '', workerVersion = '', startedAt = Date.now(), wallMs = 0 }) {
  return { tool: 'Linkivo Metadata tester', appVersion, workerVersion, mode, options, startedAt: new Date(startedAt).toISOString(), summary: summarize(results, wallMs), results: results.map(slim) };
}

export function reportText(rep) {
  const s = rep.summary, L = [];
  L.push(`${rep.tool}  |  app ${rep.appVersion}  |  Worker ${rep.workerVersion || 'unknown'}  |  mode ${rep.mode}  |  ${rep.startedAt}`);
  L.push(`Options: ${Object.entries(rep.options || {}).map(([k, v]) => `${k}=${v}`).join(', ') || 'none'}`);
  L.push('');
  L.push(`Total ${s.total}   Complete ${s.ok} (${s.okRate}%)   Partial ${s.partial}   Failed ${s.failed}   Usable ${s.usableRate}%`);
  L.push(`With image ${s.withImage}   With description ${s.withDesc}   With tags ${s.withTags}   Flagged adult ${s.flagged.a}   Flagged violence ${s.flagged.v}   Master list hits ${s.masterHits}`);
  L.push(`Time: average ${s.avgMs} ms, median ${s.p50Ms} ms, slowest 5% over ${s.p95Ms} ms, whole run ${s.wallMs} ms`);
  L.push(`Answered by: ${Object.entries(s.byEngine).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  if (Object.keys(s.errors).length) L.push(`Failures: ${Object.entries(s.errors).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} x${v}`).join(', ')}`);
  L.push('', '--- Not complete ---');
  for (const r of rep.results) if (r.class !== 'ok') L.push(`${r.class.toUpperCase().padEnd(7)} ${r.engine || '-'}  ${r.error || ''}  ${r.inputUrl}  | ${r.log.map((l) => `${l.engine}${l.ok ? '+' : '-'}`).join(' ')}`);
  return L.join('\n');
}
