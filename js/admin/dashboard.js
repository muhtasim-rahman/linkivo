/**
 * Linkivo — js/admin/dashboard.js  (v2.7.4; replaces the overview of views.js; v2.7.5: a range per card, a busy state, column layout)
 * Purpose: the overview. Counts, what needs the admin, growth per day, devices / countries / imports / database size, the health of the Worker and its schedule, and four outside sources
 *          (Cloudflare Worker, Cloudflare Web Analytics, Google Analytics, Search Console). Only TOTALS are shown, never an account's links. A refresh patches the card that changed.
 * API: overview(ctx) -> Promise<{ el, refresh() }>
 */
import { h } from '../core/dom.js';
import { fadeSwap } from '../ui/live.js';
import { call, say } from './api.js';
import { fmt, when, bones, emptyState, run } from './kit.js';
import { areaChart, rankList, fillDays, hideTip } from './charts.js';
import { prefs } from '../core/local-prefs.js';
import { ic } from './icons.js';

const SERIES = [['links', 'Links saved'], ['accounts', 'New accounts'], ['active', 'Active accounts']];
const SOURCES = [['worker', 'cloud', 'Worker traffic', 'Cloudflare'], ['visitors', 'users', 'Visitors', 'Cloudflare Web Analytics'], ['ga', 'pulse', 'Audience', 'Google Analytics'], ['gsc', 'search', 'Google Search', 'Search Console']];
/* v2.7.5 (owner: the one shared 7d / 30d / 90d filter showed wrong numbers and reloaded everything): every card that depends on time has its OWN range.
 * Each load carries a number; an answer that arrives after a newer request is dropped, so an old range can never be drawn under a new one. */
const RANGES = [7, 30, 90];
const rangeOf = (id) => { const v = Number(prefs.get(`admin.range.${id}`, 30)); return RANGES.includes(v) ? v : 30; };
const mb = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const pairs = (o) => Object.entries(o || {});
const region = typeof Intl !== 'undefined' && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const country = (cc) => { try { return (cc && cc.length === 2 && region && region.of(cc.toUpperCase())) || cc || 'Unknown'; } catch { return cc; } };

/** A card whose body is replaced (with a short fade) only when its data changed. `load(range, force)` gives the data; `draw(data, range)` the nodes. */
function card(icon, title, { sub = '', ranged = false, head = null, load = null, draw = null, id = title } = {}) {
  const body = h('div', { class: 'adm-card-b' }, bones(60, 100, 80)); let sig = null, seq = 0, range = rangeOf(id);
  const seg = ranged ? h('div', { class: 'adm-seg is-mini', role: 'radiogroup', 'aria-label': `${title}: range` }, ...RANGES.map((n) => h('button', { type: 'button', role: 'radio', class: 'adm-seg-b', 'aria-checked': String(n === range), 'data-n': String(n), text: `${n}d`,
    on: { click: () => { if (n === range) return; range = n; prefs.set(`admin.range.${id}`, n); for (const x of seg.children) x.setAttribute('aria-checked', String(Number(x.dataset.n) === n)); api.load(); } } }))) : null;
  const el = h('section', { class: 'adm-card', 'data-card': id }, h('h3', { class: 'adm-h' }, ic(icon, 16), h('span', { text: title }), sub ? h('small', { text: sub }) : null, h('span', { class: 'adm-sp' }), head, seg), body);
  const busy = (on) => { el.classList.toggle('is-busy', on); el.setAttribute('aria-busy', String(on)); };
  const api = {
    el, range: () => range,
    set: (data, paint) => { const next = JSON.stringify(data); if (next === sig) return; const first = sig === null; sig = next; hideTip(); const nodes = [paint()].flat().filter(Boolean); if (first) body.replaceChildren(...nodes); else fadeSwap(body, nodes); },
    fail: (text) => { sig = null; body.replaceChildren(h('p', { class: 'adm-fine', text })); },
    async load(force = false, quiet = false) {
      if (!load) return;
      const mine = ++seq, asked = range;
      if (!quiet) busy(true);
      try { const data = await load(asked, force); if (mine !== seq) return; api.set([asked, data], () => draw(data, asked)); }
      catch (e) { if (mine !== seq) return; if (e.code === 'locked') throw e; api.fail(say(e.code)); }
      finally { if (mine === seq) busy(false); }
    }
  };
  return api;
}
const meter = (label, text, pct) => h('div', { class: 'adm-meter' }, h('div', { class: 'adm-meter-top' }, h('span', { text: label }), h('b', { text })), h('div', { class: ['adm-meter-bar', pct > 80 && 'is-hot'], role: 'img', 'aria-label': `${label}: ${Math.round(pct)} percent of the free limit` }, h('i', { style: `width:${Math.min(100, pct)}%` })));
const stat = (label, value) => h('div', null, h('b', { text: value }), h('span', { text: label }));

export async function overview(ctx) {
  const level = ctx.me.level, full = level !== 'moderator';
  const kpiEls = [['users', 'Accounts', 'users', 'accounts'], ['pulse', 'Active, 7 days', 'active7d', 'active'], ['list', 'Links', 'links', 'links'], ['db', 'Folders', 'folders'], ['file', 'Shared pages', 'metaMaster']].map(([icon, label, key, series]) => {
    const value = h('b', { text: '·' }), delta = h('small');
    return { key, series, value, delta, el: h('div', { class: 'adm-kpi' }, h('span', { class: 'adm-kpi-l' }, ic(icon, 15), label), value, delta) };
  });
  const needs = card('alert', 'Needs you'), plan = card('db', 'Free plan');
  /* One answer of /admin/insights per range is shared by the cards that ask for the same range, and thrown away on every refresh. */
  const asked = new Map();
  const insightsFor = (days) => { if (!asked.has(days)) { const p = call('/admin/insights', { days }); asked.set(days, p); p.catch(() => asked.delete(days)); } return asked.get(days); };
  let series = 'links', growthData = null;
  const pick = h('div', { class: 'adm-seg', role: 'radiogroup', 'aria-label': 'What to chart' }, ...SERIES.map(([sid, text]) => h('button', { type: 'button', role: 'radio', class: 'adm-seg-b', 'aria-checked': String(sid === series), text, on: { click: (e) => { series = sid; for (const b of pick.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); if (growthData) paintGrowth(); } } })));
  const chartHost = h('div');
  const drawSeries = () => areaChart(fillDays(growthData.days, series, growthData.n), SERIES.find((x) => x[0] === series)[1].toLowerCase());
  const paintGrowth = () => { hideTip(); fadeSwap(chartHost, [drawSeries()]); };
  const growth = card('list', 'Growth', { id: 'growth', ranged: true, load: async (days) => { const r = await insightsFor(days); return { days: r.days, n: days }; }, draw: (d) => { growthData = d; chartHost.replaceChildren(drawSeries()); return [pick, chartHost]; } });
  const fromInsights = (icon, title, id, slice, draw, ranged = true) => card(icon, title, { id, ranged, load: async (days) => slice(await insightsFor(days)), draw });
  const devices = fromInsights('users', 'Devices', 'devices', (r) => r.devices || {}, (d) => [h('h4', { text: 'System' }), rankList(pairs(d.os), { limit: 4 }), h('h4', { text: 'Browser' }), rankList(pairs(d.br), { limit: 4 }), h('h4', { text: 'Opened as' }), rankList(pairs(d.via).map(([k, n]) => [k === 'pwa' ? 'Installed app' : 'Browser tab', n]))]);
  const places = fromInsights('flag', 'Countries', 'countries', (r) => (r.devices || {}).cc || {}, (cc) => rankList(pairs(cc).map(([c, n]) => [country(c), n]), { limit: 8 }));
  const imports = fromInsights('download', 'Imports and tasks', 'imports', (r) => r.imports || {}, (i) => (i.runs ? [h('div', { class: 'adm-strip' }, stat('Runs', fmt(i.runs)), stat('Items done', fmt(i.done)), stat('Failed', fmt(i.failed)), stat('Skipped', fmt(i.skipped))), meter('Failed share', `${((i.failed / Math.max(1, i.done + i.failed)) * 100).toFixed(1)}%`, (i.failed / Math.max(1, i.done + i.failed)) * 100)] : h('p', { class: 'adm-fine', text: 'Nothing ran in this range.' })));
  const tables = fromInsights('db', 'Database size', 'tables', (r) => r.tables || [], (t) => rankList(t.map((x) => [x.name, x.bytes, mb(x.bytes)]), { limit: 7 }), false);
  const health = fromInsights('pulse', 'Health', 'health', (r) => ({ x: r.health || {}, v: ctx.worker.version }), ({ x }) => h('dl', { class: 'adm-facts' }, ...[['Worker', ctx.worker.old ? `${ctx.worker.version || 'unknown'} (update it)` : ctx.worker.version], ['Schedule last ran', x.cronAt ? when(x.cronAt) : 'Not seen yet'], ['Old accounts cleared', x.purgeAt ? when(x.purgeAt) : 'Not seen yet'], ['Account list synced', x.syncAt ? when(x.syncAt) : 'Not seen yet'], ['Pages without a title', fmt(x.weakTitles)], ['Title jobs waiting', fmt(x.jobs)]].map(([k, v]) => h('div', { class: 'adm-fact' }, h('dt', { text: k }), h('dd', { text: String(v) })))), false);
  const sources = SOURCES.map(([id, icon, title, sub]) => {
    const src = { id };
    Object.assign(src, card(icon, title, { id: `src-${id}`, sub, ranged: true, load: (days, force) => call('/admin/external', { source: id, days, force }), draw: (r, days) => drawSource(src, r, days) }));
    return src;
  });
  const byInsights = [growth, devices, places, imports, tables, health];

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
    const week = await insightsFor(30);
    for (const k of kpiEls) if (k.series) { const n = fillDays(week.days, k.series, 7).reduce((a, p) => a + p[1], 0), text = k.series === 'active' || !n ? '' : `+${fmt(n)} this week`; if (k.delta.textContent !== text) k.delta.textContent = text; }
    await Promise.all(byInsights.map((c) => c.load(false, true)));
  }

  /* ---- outside sources: cached by the Worker for 30 minutes; "Check again" asks afresh */
  const again = (source) => { const b = h('button', { type: 'button', class: 'adm-btn', text: 'Check again' }); b.addEventListener('click', () => run(b, () => source.load(true))); return b; };
  function drawSource(src, r, days) {
    if (!r.configured) return [h('p', { class: 'adm-fine', text: `Setup needed: ${(r.missing || []).join(', ')}. See docs/ANALYTICS-SETUP.md.` }), h('div', { class: 'adm-row' }, again(src), h('button', { type: 'button', class: 'adm-btn', text: 'Add the IDs', on: { click: () => ctx.go('control', 'analytics') } }))];
    if (r.error) return [h('p', { class: 'adm-fine', text: `The service answered with an error: ${r.error}` }), again(src)];
    const d = r.data || {}, strip = (...a) => h('div', { class: 'adm-strip' }, ...a.map(([l, v]) => stat(l, v)));
    const chart = (key, unit) => areaChart(fillDays(d.series, key, src.id === 'worker' ? Math.min(days, 30) : days), unit);
    const list = (title, rows) => [h('h4', { text: title }), rankList(rows)];
    const foot = h('p', { class: 'adm-fine', text: `Read ${when(r.at) || 'just now'}` });
    if (src.id === 'worker') return [strip(['Requests', fmt(d.requests)], ['Errors', fmt(d.errors)], ['CPU typical', `${d.cpu50 ?? '-'} ms`], ['CPU slowest', `${d.cpu99 ?? '-'} ms`]), meter('Today, of 100,000 free', fmt(d.today), (d.today / 100000) * 100), chart('requests', 'requests'), foot];
    if (src.id === 'visitors') return [strip(['Page views', fmt(d.views)], ['Visits', fmt(d.visits)]), chart('views', 'page views'), ...list('Countries', (d.countries || []).map(([c, n]) => [country(c), n])), ...list('Pages', d.pages), ...list('Came from', d.referrers), foot];
    if (src.id === 'ga') return [strip(['Users', fmt(d.users)], ['Page views', fmt(d.views)]), chart('views', 'page views'), ...list('Countries', d.countries), ...list('Pages', d.pages), foot];
    return [strip(['Clicks', fmt(d.clicks)], ['Impressions', fmt(d.impressions)], ['Click rate', `${d.ctr ?? 0}%`], ['Position', d.position ?? '-']), chart('clicks', 'clicks'), ...list('Searches', d.queries), ...list('Pages', d.pages), h('p', { class: 'adm-fine', text: 'Search Console data is two or three days behind.' }), foot];
  }
  async function refresh(all = false) {
    await readBase();
    if (!full) return;
    asked.clear();
    await readInsights();
    await Promise.all(sources.map((x) => x.load(false, !all)));
  }

  /* v2.7.5 (owner: cards of different height left big holes): the cards sit in independent columns, so a tall card never pushes its neighbour's next card down. */
  const col = (...cards) => h('div', { class: 'adm-col' }, ...cards.map((c) => c.el));
  const el = h('div', { class: 'adm-ov' },
    full ? h('div', { class: 'adm-kpis' }, ...kpiEls.map((k) => k.el)) : null,
    full ? h('div', { class: 'adm-ov-top' }, col(growth), col(needs, plan)) : h('div', { class: 'adm-ov-top' }, col(needs)),
    full ? h('div', { class: 'adm-ov-cols' }, col(devices, sources[0], sources[3]), col(health, places, sources[1]), col(tables, imports, sources[2])) : null);
  const first = (async () => { try { await refresh(true); } catch (e) { ctx.fail(e); needs.fail(say(e.code)); } })();
  return { el, refresh: () => refresh(false), ready: first };
}
