/**
 * Linkivo — js/admin/charts.js  (v2.7.4; v2.7.5: a tooltip that follows the pointer)
 * Purpose: two small charts for the overview, drawn here (no library): a day-by-day area chart and a ranked bar list. Both show a tooltip beside the pointer
 *          (owner v2.7.5); the area chart also marks the day with a line and a dot, and the arrow keys walk the days.
 * API: areaChart(points [[day, value]], unit) -> Element      rankList([[name, value, shown?]], { empty, limit }) -> Element      total(points)
 *      fillDays(rows, key, days) (pure)      tipAt(x, y, nodes) / hideTip()      followTip(el, () => nodes)
 */
import { h } from '../core/dom.js';
import { fmt } from './kit.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
export const total = (points) => points.reduce((n, p) => n + (p[1] || 0), 0);
const short = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en', { month: 'short', day: 'numeric' });
const long = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' });

/* ---- one tooltip for the whole panel, placed beside the pointer and kept inside the window */
let tip = null;
export function tipAt(x, y, nodes) {
  if (!tip || !tip.isConnected) { tip = h('div', { class: 'adm-tip', role: 'tooltip' }); document.body.appendChild(tip); addEventListener('scroll', hideTip, { capture: true, passive: true }); }
  tip.replaceChildren(...nodes); tip.classList.add('is-on');
  const w = tip.offsetWidth, ht = tip.offsetHeight, left = x + 14 + w > innerWidth - 8 ? x - w - 14 : x + 14, top = y - ht - 12 < 8 ? y + 18 : y - ht - 12;
  tip.style.transform = `translate(${Math.max(8, Math.round(left))}px, ${Math.round(top)}px)`;
}
export function hideTip() { if (tip) tip.classList.remove('is-on'); }
export function followTip(el, nodes) {
  el.addEventListener('pointermove', (e) => tipAt(e.clientX, e.clientY, nodes()));
  el.addEventListener('pointerleave', hideTip); el.addEventListener('pointercancel', hideTip);
}
const tipBody = (head, value, note) => [h('span', { class: 'adm-tip-h', text: head }), h('b', { text: value }), note ? h('small', { text: note }) : null].filter(Boolean);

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
  const dot = h('i', { class: 'adm-chart-dot' });
  const box = h('div', { class: 'adm-chart-b', tabindex: '0', role: 'img', 'aria-label': `${unit}: ${fmt(total(points))} in ${points.length} days, highest ${fmt(max)} in a day. Arrow keys read each day.` }, pic, dot);
  let at = -1;
  const show = (i, x = null, y = null) => {
    at = i; const p = i < 0 ? null : points[i];
    rule.style.display = dot.style.display = p ? '' : 'none';
    if (!p) { hideTip(); return; }
    rule.setAttribute('x1', xy[i][0]); rule.setAttribute('x2', xy[i][0]);
    dot.style.left = `${(xy[i][0] / W) * 100}%`; dot.style.top = `${(xy[i][1] / H) * 100}%`;
    const r = box.getBoundingClientRect(), before = i ? points[i - 1][1] : null, d = before === null ? 0 : p[1] - before;
    tipAt(x ?? r.left + (xy[i][0] / W) * r.width, y ?? r.top + (xy[i][1] / H) * r.height, tipBody(long(p[0]), `${fmt(p[1])} ${unit}`, before === null ? '' : d === 0 ? 'Same as the day before' : `${d > 0 ? '+' : '-'}${fmt(Math.abs(d))} from the day before`));
  };
  box.addEventListener('pointermove', (e) => { const r = box.getBoundingClientRect(); show(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (points.length - 1)))), e.clientX, e.clientY); });
  box.addEventListener('pointerleave', () => show(-1));
  box.addEventListener('blur', () => show(-1));
  box.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); show(Math.max(0, Math.min(points.length - 1, (at < 0 ? points.length - 1 : at) + (e.key === 'ArrowLeft' ? -1 : 1)))); });
  rule.style.display = dot.style.display = 'none';
  const read = h('p', { class: 'adm-chart-v' }, h('b', { text: fmt(total(points)) }), h('span', { text: `${unit} in ${points.length} days` }));
  return h('div', { class: 'adm-chart' }, read, box, h('div', { class: 'adm-chart-x' }, h('span', { text: short(points[0][0]) }), h('span', { text: short(points[points.length - 1][0]) })));
}

export function rankList(rows, { empty = 'No data yet.', limit = 6 } = {}) {
  const all = (rows || []).filter((r) => r[1] > 0).sort((a, b) => b[1] - a[1]), list = all.slice(0, limit);
  if (!list.length) return h('p', { class: 'adm-fine', text: empty });
  const max = list[0][1], sum = all.reduce((n, r) => n + r[1], 0) || 1;
  return h('ul', { class: 'adm-rank' }, ...list.map(([name, n, shown]) => {
    const li = h('li', null, h('i', { style: `width:${Math.max(3, (n / max) * 100)}%` }), h('span', { text: name }), h('b', { text: shown || fmt(n) }));
    followTip(li, () => tipBody(name, shown || fmt(n), `${((n / sum) * 100).toFixed(1)}% of this list`));
    // v2.7.7 (owner): the row whose tooltip is up stays bright, the others step back
    const lift = (on) => { li.classList.toggle('is-hl', on); li.parentElement?.classList.toggle('has-hl', on); };
    li.addEventListener('pointerenter', () => lift(true));
    li.addEventListener('pointerleave', () => lift(false)); li.addEventListener('pointercancel', () => lift(false));
    return li;
  }));
}
