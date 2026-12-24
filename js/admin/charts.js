/**
 * Linkivo — js/admin/charts.js  (v2.7.4)
 * Purpose: two small charts for the overview, drawn here (no library): a day-by-day area chart that reads out the day under the pointer (or the arrow keys), and a ranked bar list.
 * API: areaChart(points [[day, value]], unit) -> Element      rankList([[name, value]], { empty }) -> Element      total(points)      fillDays(rows, key, days) (pure)
 */
import { h } from '../core/dom.js';
import { fmt } from './kit.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
export const total = (points) => points.reduce((n, p) => n + (p[1] || 0), 0);
const short = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en', { month: 'short', day: 'numeric' });

/** Every day of the range, zero where the data has none. `rows`: [{ d: 'yyyy-mm-dd', [key]: n }] */
export function fillDays(rows, key, days, now = new Date()) {
  const by = new Map((rows || []).map((r) => [String(r.d).slice(0, 10), Number(r[key]) || 0]));
  return Array.from({ length: days }, (_, i) => { const d = new Date(now.getTime() - (days - 1 - i) * 86400000), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return [k, by.get(k) || 0]; });
}

export function areaChart(points, unit) {
  if (!points.length) return h('p', { class: 'adm-fine', text: 'No data yet.' });
  const W = 600, H = 140, max = Math.max(1, ...points.map((p) => p[1])), step = points.length > 1 ? W / (points.length - 1) : W;
  const xy = points.map((p, i) => [i * step, H - 4 - (p[1] / max) * (H - 14)]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const pic = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'adm-chart-s', 'aria-hidden': 'true' });
  const rule = svg('line', { y1: '0', y2: String(H), class: 'adm-chart-rule', 'vector-effect': 'non-scaling-stroke' });
  pic.append(svg('path', { d: `${line} L${W} ${H} L0 ${H} Z`, class: 'adm-chart-a' }), svg('path', { d: line, class: 'adm-chart-l', 'vector-effect': 'non-scaling-stroke' }), rule);
  const read = h('p', { class: 'adm-chart-v', 'aria-live': 'off' });
  let at = -1;
  const show = (i) => { at = i; const p = i < 0 ? null : points[i]; rule.style.display = p ? '' : 'none'; if (p) { rule.setAttribute('x1', xy[i][0]); rule.setAttribute('x2', xy[i][0]); } read.replaceChildren(h('b', { text: fmt(p ? p[1] : total(points)) }), h('span', { text: p ? `${unit} on ${short(p[0])}` : `${unit} in ${points.length} days` })); };
  const box = h('div', { class: 'adm-chart-b', tabindex: '0', role: 'img', 'aria-label': `${unit}: ${fmt(total(points))} in ${points.length} days, highest ${fmt(max)} in a day. Arrow keys read each day.` }, pic);
  box.addEventListener('pointermove', (e) => { const r = box.getBoundingClientRect(); show(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (points.length - 1))))); });
  box.addEventListener('pointerleave', () => show(-1));
  box.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); show(Math.max(0, Math.min(points.length - 1, (at < 0 ? points.length - 1 : at) + (e.key === 'ArrowLeft' ? -1 : 1)))); });
  show(-1);
  return h('div', { class: 'adm-chart' }, read, box, h('div', { class: 'adm-chart-x' }, h('span', { text: short(points[0][0]) }), h('span', { text: short(points[points.length - 1][0]) })));
}

export function rankList(rows, { empty = 'No data yet.', limit = 6 } = {}) {
  const list = (rows || []).filter((r) => r[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, limit);
  if (!list.length) return h('p', { class: 'adm-fine', text: empty });
  const max = list[0][1];
  return h('ul', { class: 'adm-rank' }, ...list.map(([name, n, shown]) => h('li', null, h('i', { style: `width:${Math.max(3, (n / max) * 100)}%` }), h('span', { text: name }), h('b', { text: shown || fmt(n) }))));
}
