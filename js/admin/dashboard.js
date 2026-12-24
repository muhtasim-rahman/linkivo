/**
 * Linkivo — js/admin/dashboard.js  (v2.7.4; replaces the overview of views.js)
 * Purpose: the overview. Counts, what needs the admin, growth per day, devices / countries / imports / database size, the health of the Worker and its schedule, and four outside sources
 *          (Cloudflare Worker, Cloudflare Web Analytics, Google Analytics, Search Console). Only TOTALS are shown, never an account's links. A refresh patches the card that changed.
 * API: overview(ctx) -> Promise<{ el, refresh() }>
 */
import { h } from '../core/dom.js';
import { fadeSwap } from '../ui/live.js';
import { call, say } from './api.js';
import { fmt, when, bones, emptyState, run } from './kit.js';
import { areaChart, rankList, fillDays } from './charts.js';
import { ic } from './icons.js';

const SERIES = [['links', 'Links saved'], ['accounts', 'New accounts'], ['active', 'Active accounts']];
const SOURCES = [['worker', 'cloud', 'Worker traffic', 'Cloudflare'], ['visitors', 'users', 'Visitors', 'Cloudflare Web Analytics'], ['ga', 'pulse', 'Audience', 'Google Analytics'], ['gsc', 'search', 'Google Search', 'Search Console']];
let range = 30;
const mb = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const pairs = (o) => Object.entries(o || {});
const region = typeof Intl !== 'undefined' && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const country = (cc) => { try { return (cc && cc.length === 2 && region && region.of(cc.toUpperCase())) || cc || 'Unknown'; } catch { return cc; } };

/** A card whose body is replaced (with a short fade) only when its data changed. */
function card(icon, title, { wide = false, head = null, sub = '' } = {}) {
  const body = h('div', { class: 'adm-card-b' }, bones(60, 100, 80)); let sig = null;
  const el = h('section', { class: ['adm-card', wide && 'is-wide'] }, h('h3', { class: 'adm-h' }, ic(icon, 16), h('span', { text: title }), sub ? h('small', { text: sub }) : null, h('span', { class: 'adm-sp' }), head), body);
  return { el, set: (data, draw) => { const next = JSON.stringify(data); if (next === sig) return; const first = sig === null; sig = next; const nodes = [draw()].flat().filter(Boolean); if (first) body.replaceChildren(...nodes); else fadeSwap(body, nodes); }, fail: (text) => { sig = null; body.replaceChildren(h('p', { class: 'adm-fine', text })); } };
}
const meter = (label, text, pct) => h('div', { class: 'adm-meter' }, h('div', { class: 'adm-meter-top' }, h('span', { text: label }), h('b', { text })), h('div', { class: ['adm-meter-bar', pct > 80 && 'is-hot'], role: 'img', 'aria-label': `${label}: ${Math.round(pct)} percent of the free limit` }, h('i', { style: `width:${Math.min(100, pct)}%` })));
const stat = (label, value) => h('div', null, h('b', { text: value }), h('span', { text: label }));

export async function overview(ctx) {
  const level = ctx.me.level, full = level !== 'moderator';
  const kpiEls = [['users', 'Accounts', 'users', 'accounts'], ['pulse', 'Active, 7 days', 'active7d', 'active'], ['list', 'Links', 'links', 'links'], ['db', 'Folders', 'folders'], ['file', 'Shared pages', 'metaMaster']].map(([icon, label, key, series]) => {
    const value = h('b', { text: '·' }), delta = h('small');
    return { key, series, value, delta, el: h('div', { class: 'adm-kpi' }, h('span', { class: 'adm-kpi-l' }, ic(icon, 15), label), value, delta) };
  });
  const needs = card('alert', 'Needs you'), plan = card('db', 'Free plan'), health = card('pulse', 'Health');
  const seg = h('div', { class: 'adm-seg', role: 'radiogroup', 'aria-label': 'Range' }, ...[7, 30, 90].map((n) => h('button', { type: 'button', role: 'radio', class: 'adm-seg-b', 'aria-checked': String(n === range), text: `${n}d`, on: { click: (e) => { range = n; for (const b of seg.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); refresh(true); } } })));
  let series = 'links', insights = null;
  const growth = card('list', 'Growth', { wide: true });
  const pick = h('div', { class: 'adm-seg', role: 'radiogroup', 'aria-label': 'What to chart' }, ...SERIES.map(([id, text]) => h('button', { type: 'button', role: 'radio', class: 'adm-seg-b', 'aria-checked': String(id === series), text, on: { click: (e) => { series = id; for (const b of pick.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); drawGrowth(); } } })));
  const drawGrowth = () => { if (!insights) return; const points = fillDays(insights.days, series, range); growth.set([series, points], () => [pick, areaChart(points, SERIES.find((s) => s[0] === series)[1].toLowerCase())]); };
  const devices = card('users', 'Devices'), places = card('flag', 'Countries'), imports = card('download', 'Imports and tasks'), tables = card('db', 'Database size');
  const sources = SOURCES.map(([id, icon, title, sub]) => ({ id, ...card(icon, title, { sub }) }));

  const needRow = (icon, text, n, to, kind) => h('button', { type: 'button', class: ['adm-need', kind && `is-${kind}`], on: { click: () => to && ctx.go(...to) } }, ic(icon, 18), h('span', { text }), h('b', { text: String(n) }));
  async function readBase() {
    const o = await call('/admin/overview'), s = o.stats || {};
    ctx.setBadge('moderate', o.reports || 0);
    let maint = false; if (full) { try { const n = (await call('/admin/config', { key: 'notice' })).value || {}; maint = !!(n.maintenance && n.maintenance.on); } catch { /* not there: no row */ } }
    for (const k of kpiEls) { const t = s[k.key] === undefined ? '·' : fmt(s[k.key]); if (k.value.textContent !== t) k.value.textContent = t; }
    needs.set([o.reports, s.deleting, maint], () => { const rows = []; if (o.reports) rows.push(needRow('flag', 'Reports', o.reports, ['moderate', 'reports'], 'warn')); if (s.deleting) rows.push(needRow('trash', 'Accounts being deleted', s.deleting, ['people', 'accounts'])); if (maint) rows.push(needRow('mega', 'Maintenance is on', 'on', ['control', 'notices'], 'bad')); return rows.length ? h('div', { class: 'adm-needs' }, ...rows) : emptyState('check', 'All clear'); });
    if (full) plan.set([s.dbBytes, s.users, o.version], () => [meter('Database', `${mb(s.dbBytes || 0)} / ${mb(o.free.dbBytes)}`, ((s.dbBytes || 0) / o.free.dbBytes) * 100), meter('Accounts', `${fmt(s.users)} / ${fmt(o.free.users)}`, ((s.users || 0) / o.free.users) * 100), h('p', { class: 'adm-fine', text: `Worker ${o.version || ''}` })]);
  }
  async function readInsights() {
    const r = await call('/admin/insights', { days: range }); insights = r;
    for (const k of kpiEls) if (k.series) { const n = fillDays(r.days, k.series, 7).reduce((a, p) => a + p[1], 0), text = k.series === 'active' || !n ? '' : `+${fmt(n)} this week`; if (k.delta.textContent !== text) k.delta.textContent = text; }
    drawGrowth();
    const d = r.devices || {};
    devices.set(d, () => [h('h4', { text: 'System' }), rankList(pairs(d.os), { limit: 4 }), h('h4', { text: 'Browser' }), rankList(pairs(d.br), { limit: 4 }), h('h4', { text: 'Opened as' }), rankList(pairs(d.via).map(([k, n]) => [k === 'pwa' ? 'Installed app' : 'Browser tab', n]))]);
    places.set(d.cc, () => rankList(pairs(d.cc).map(([cc, n]) => [country(cc), n]), { limit: 8 }));
    const i = r.imports || {};
    const share = (i.failed / Math.max(1, i.done + i.failed)) * 100;
    imports.set(i, () => (i.runs ? [h('div', { class: 'adm-strip' }, stat('Runs', fmt(i.runs)), stat('Items done', fmt(i.done)), stat('Failed', fmt(i.failed)), stat('Skipped', fmt(i.skipped))), meter('Failed share', `${share.toFixed(1)}%`, share)] : h('p', { class: 'adm-fine', text: 'Nothing ran in this range.' })));
    tables.set(r.tables, () => rankList((r.tables || []).map((t) => [t.name, t.bytes, mb(t.bytes)]), { limit: 7 }));
    const x = r.health || {};
    health.set([x, ctx.worker.version], () => h('dl', { class: 'adm-facts' }, ...[['Worker', ctx.worker.old ? `${ctx.worker.version || 'unknown'} (update it)` : ctx.worker.version], ['Schedule last ran', x.cronAt ? when(x.cronAt) : 'Not seen yet'], ['Old accounts cleared', x.purgeAt ? when(x.purgeAt) : 'Not seen yet'], ['Account list synced', x.syncAt ? when(x.syncAt) : 'Not seen yet'], ['Pages without a title', fmt(x.weakTitles)], ['Title jobs waiting', fmt(x.jobs)]].map(([k, v]) => h('div', { class: 'adm-fact' }, h('dt', { text: k }), h('dd', { text: String(v) })))));
  }

  /* ---- outside sources: cached by the Worker for 30 minutes; "Check again" asks afresh */
  const again = (source, force) => { const b = h('button', { type: 'button', class: 'adm-btn', text: 'Check again' }); b.addEventListener('click', () => run(b, () => readSource(source, force))); return b; };
  function drawSource(src, r) {
    if (!r.configured) return [h('p', { class: 'adm-fine', text: `Setup needed: ${(r.missing || []).join(', ')}. See docs/ANALYTICS-SETUP.md.` }), h('div', { class: 'adm-row' }, again(src, true), h('button', { type: 'button', class: 'adm-btn', text: 'Add the IDs', on: { click: () => ctx.go('control', 'analytics') } }))];
    if (r.error) return [h('p', { class: 'adm-fine', text: `The service answered with an error: ${r.error}` }), again(src, true)];
    const d = r.data || {}, strip = (...a) => h('div', { class: 'adm-strip' }, ...a.map(([l, v]) => stat(l, v)));
    const chart = (key, unit) => areaChart(fillDays(d.series, key, Math.min(range, src.id === 'worker' ? 30 : range)), unit);
    const list = (title, rows) => [h('h4', { text: title }), rankList(rows)];
    const foot = h('p', { class: 'adm-fine', text: `Read ${when(r.at) || 'just now'}` });
    if (src.id === 'worker') return [strip(['Requests', fmt(d.requests)], ['Errors', fmt(d.errors)], ['CPU typical', `${d.cpu50 ?? '-'} ms`], ['CPU slowest', `${d.cpu99 ?? '-'} ms`]), meter('Today, of 100,000 free', fmt(d.today), (d.today / 100000) * 100), chart('requests', 'requests'), foot];
    if (src.id === 'visitors') return [strip(['Page views', fmt(d.views)], ['Visits', fmt(d.visits)]), chart('views', 'page views'), ...list('Countries', (d.countries || []).map(([c, n]) => [country(c), n])), ...list('Pages', d.pages), ...list('Came from', d.referrers), foot];
    if (src.id === 'ga') return [strip(['Users', fmt(d.users)], ['Page views', fmt(d.views)]), chart('views', 'page views'), ...list('Countries', d.countries), ...list('Pages', d.pages), foot];
    return [strip(['Clicks', fmt(d.clicks)], ['Impressions', fmt(d.impressions)], ['Click rate', `${d.ctr ?? 0}%`], ['Position', d.position ?? '-']), chart('clicks', 'clicks'), ...list('Searches', d.queries), ...list('Pages', d.pages), h('p', { class: 'adm-fine', text: 'Search Console data is two or three days behind.' }), foot];
  }
  async function readSource(src, force = false) {
    try { const r = await call('/admin/external', { source: src.id, days: range, force }); src.set([range, r], () => drawSource(src, r)); }
    catch (e) { src.fail(say(e.code)); }
  }
  async function refresh(all = false) {
    await readBase();
    if (!full) return;
    await readInsights();
    if (all) await Promise.all(sources.map((s) => readSource(s)));
  }

  const el = h('div', { class: 'adm-ov' },
    full ? h('div', { class: 'adm-kpis' }, ...kpiEls.map((k) => k.el)) : null,
    full ? h('div', { class: 'adm-ov-bar' }, h('h2', { text: 'Last' }), seg) : null,
    h('div', { class: 'adm-ov-grid' }, ...(full ? [growth.el, needs.el, plan.el, health.el, devices.el, places.el, imports.el, tables.el, ...sources.map((s) => s.el)] : [needs.el])));
  const first = (async () => { try { await refresh(true); } catch (e) { ctx.fail(e); needs.fail(say(e.code)); } })();
  return { el, refresh: () => refresh(false), ready: first };
}
