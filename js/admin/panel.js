/**
 * Linkivo — js/admin/panel.js  (v2.7.4)
 * Purpose: the details column that sits NEXT TO the table (it is part of the page, the table shrinks). One layout for every kind of record: a header with previous / next / close, an optional media
 *          stage (picture, screenshot, video, sound), the title block, chips, a small number strip, titled sections of facts and a fixed action bar.
 *          A record marked adult or violent is COVERED: no picture, video or screenshot is even requested, the title and description are not written into the page, and the column says why it
 *          was marked, so it can be judged without looking.
 * API: panel(spec, nav) -> Element
 *      spec: { kicker, title, sub, badge (Node), stage: { tabs: [{ id, label, make() }], href } | { covered: [reasons] }, text, chips: [[text, kind]], stats: [[label, value]],
 *              sections: [{ title, rows: [[label, value, { copy, link }]], tags: [], quote, code, note }], actions: [{ label, icon, kind, run(button) }] }
 *      nav: { pos, total, prev(), next(), close() }
 */
import { h } from '../core/dom.js';
import { iconBtn, flash } from './kit.js';
import { ic } from './icons.js';

let lastTab = '';
const webOnly = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');

function copyBtn(text) {
  return iconBtn('copy', 'Copy', async () => { try { await navigator.clipboard.writeText(text); flash('Copied'); } catch { flash('Could not copy.', true); } }, { kind: 'small' });
}

function stage(s) {
  if (s.covered) return h('div', { class: 'adm-stage-m is-covered' }, ic('eyeoff', 28), h('p', { text: 'Covered' }), h('ul', null, ...s.covered.map((r) => h('li', { text: r }))));
  if (!s.tabs || !s.tabs.length) return null;
  const box = h('div', { class: 'adm-stage-m' }), made = new Map();
  const bar = h('div', { class: 'adm-stage-t', role: 'tablist', 'aria-label': 'Preview' });
  const show = (id) => {
    const t = s.tabs.find((x) => x.id === id) || s.tabs[0];
    if (!made.has(t.id)) made.set(t.id, t.make());
    for (const m of box.querySelectorAll('video, audio')) m.pause();   // a hidden tab must not keep playing
    box.replaceChildren(made.get(t.id));
    for (const b of bar.children) b.setAttribute('aria-selected', String(b.dataset.id === t.id));
  };
  bar.append(...s.tabs.map((t) => h('button', { type: 'button', role: 'tab', class: 'adm-stage-b', 'data-id': t.id, text: t.label, on: { click: () => { lastTab = t.id; show(t.id); } } })));
  show(s.tabs.some((t) => t.id === lastTab) ? lastTab : s.tabs[0].id);
  return h('div', null, box, h('div', { class: 'adm-stage-row' }, s.tabs.length > 1 ? bar : h('span'), webOnly(s.href) ? h('a', { class: 'adm-stage-open', href: webOnly(s.href), target: '_blank', rel: 'noopener noreferrer nofollow', text: 'Open page' }) : null));
}

/** A picture that says so when it cannot load. */
export function picture(url, alt) {
  const img = h('img', { class: 'adm-pic', alt, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(h('p', { class: 'adm-stage-none', text: 'This picture could not be loaded.' })), { once: true });
  img.addEventListener('load', () => img.classList.add('is-on'), { once: true });
  img.src = url; return img;
}

function row([label, value, opt = {}]) {
  if (value === undefined || value === null || value === '') return null;
  const link = opt.link && webOnly(value);
  return h('div', { class: ['adm-fact', opt.wide && 'is-wide'] }, h('dt', { text: label }), h('dd', null, link ? h('a', { href: link, target: '_blank', rel: 'noopener noreferrer nofollow', text: String(value) }) : value instanceof Node ? value : String(value), opt.copy ? copyBtn(String(value)) : null));
}

function section(s) {
  const rows = (s.rows || []).map(row).filter(Boolean);
  if (!rows.length && !(s.tags && s.tags.length) && !s.quote && !s.code && !s.note) return null;
  return h('section', { class: 'adm-ps' }, s.title ? h('h3', { text: s.title }) : null,
    rows.length ? h('dl', { class: 'adm-facts' }, ...rows) : null,
    s.tags && s.tags.length ? h('div', { class: 'adm-tagrow' }, ...s.tags.map((t) => h('span', { class: 'adm-tag', text: t }))) : null,
    s.quote ? h('blockquote', { class: 'adm-quote', text: s.quote }) : null,
    s.code ? h('pre', { class: 'adm-code', text: s.code }) : null,
    s.note ? h('p', { class: 'adm-fine', text: s.note }) : null);
}

export function panel(spec, nav) {
  const head = h('div', { class: 'adm-ph' }, iconBtn('chev', 'Previous record', nav.prev, { kind: 'flip' }), iconBtn('chev', 'Next record', nav.next),
    h('span', { class: 'adm-ph-n', text: nav.total ? `${nav.pos} of ${nav.total}` : '' }), h('span', { class: 'adm-sp' }), iconBtn('x', 'Close details (Esc)', nav.close));
  const body = h('div', { class: 'adm-pb' },
    spec.stage ? stage(spec.stage) : null,
    h('div', { class: 'adm-pt' }, spec.badge || null, h('div', null, spec.kicker ? h('p', { class: 'adm-pt-k', text: spec.kicker }) : null, h('h2', { text: spec.title }), spec.sub ? h('p', { class: 'adm-pt-s', text: spec.sub }) : null)),
    spec.text ? h('p', { class: 'adm-pt-d', text: spec.text }) : null,
    spec.chips && spec.chips.length ? h('div', { class: 'adm-tagrow' }, ...spec.chips.filter(Boolean).map(([t, k]) => h('span', { class: ['adm-tag', k && `is-${k}`], text: t }))) : null,
    spec.stats && spec.stats.length ? h('div', { class: 'adm-strip' }, ...spec.stats.map(([l, v]) => h('div', null, h('b', { text: String(v) }), h('span', { text: l })))) : null,
    ...(spec.sections || []).map(section));
  const acts = (spec.actions || []).filter(Boolean);
  const foot = acts.length ? h('div', { class: 'adm-pf' }, ...acts.map((a) => { const b = h('button', { type: 'button', class: ['adm-act', a.kind && `is-${a.kind}`] }, a.icon ? ic(a.icon, 16) : null, h('span', { text: a.label })); b.addEventListener('click', () => a.run(b)); return b; })) : null;
  return h('div', { class: 'adm-dt' }, head, body, foot);
}
