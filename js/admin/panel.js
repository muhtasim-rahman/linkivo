/**
 * Linkivo — js/admin/panel.js  (v2.7.4)
 * Purpose: the details column that sits NEXT TO the table (it is part of the page, the table shrinks). One layout for every kind of record: a header with previous / next / close, an optional media
 *          stage (picture, screenshot, video, sound), the title block, chips, a small number strip, titled sections of facts and a fixed action bar.
 *          A record marked adult or violent is COVERED: no picture, video or screenshot is even requested, the title and description are not written into the page, and the column says why it
 *          was marked, so it can be judged without looking.
 * API: panel(spec, nav) -> Element       clearShown()       isShown(key) -> boolean       onShownChange(fn) -> off       syncPanelVeil(container)
 *      spec: { kicker, title, sub, badge (Node), shownBadge (fn -> Node), stage: { tabs: [{ id, label, make() }], href, key, veil: { key } } | { covered: [reasons], note }, text, chips: [[text, kind]], stats: [[label, value]],
 *              sections: [{ title, rows: [[label, value, { copy, link }]], tags: [], quote, code, note }], actions: [{ label, icon, kind, run(button) }] }
 *      nav: { pos, total, prev(), next(), close() }
 *      v2.7.6: a fact's value may be a Node; actions sit in one or two rows.
 *      v2.7.7: an action may carry `menu: [{ label, hint, icon, run(mainButton) }]`: it becomes a split button (the main press is the default, the arrow opens the other choices above it).
 *      v2.7.6.1: a record re-blurs when closed or when switching to another record; while shown (or while the Show sensitive media timer is on), `shownBadge` replaces the hidden icon badge with the favicon.
 */
import { h } from '../core/dom.js';
import { iconBtn, flash } from './kit.js';
import { isMediaShown } from './media-timer.js';
import { ic } from './icons.js';

let lastTab = '';
const webOnly = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');

/** v2.7.5 (owner): the copy button itself turns into a green tick for a moment (no message at the bottom of the screen). */
export function copyBtn(text, label = 'Copy') {
  let timer = 0;
  const b = iconBtn('copy', label, async () => {
    try { await navigator.clipboard.writeText(text); } catch { flash('Could not copy.', true); return; }
    clearTimeout(timer); b.replaceChildren(ic('check', 16)); b.classList.add('is-copied'); b.setAttribute('aria-label', 'Copied');
    timer = setTimeout(() => { b.replaceChildren(ic('copy', 16)); b.classList.remove('is-copied'); b.setAttribute('aria-label', label); }, 1800);
  }, { kind: 'small' });
  return b;
}

let openShownKey = '';   // v2.7.6.1: only the currently open record stays shown; closing or switching clears it so the next open is blurred again
const shownListeners = new Set();
const notifyShown = () => { for (const fn of [...shownListeners]) { try { fn(openShownKey); } catch { /* ignore */ } } };
export function clearShown() { if (!openShownKey) return; openShownKey = ''; notifyShown(); }
export const isShown = (key) => isMediaShown() || (!!key && openShownKey === key);
export function onShownChange(fn) { shownListeners.add(fn); return () => shownListeners.delete(fn); }

const veilControllers = new WeakMap();
/** Applies the current Show sensitive media timer state live to whichever details panel is open. */
export function syncPanelVeil(container) {
  const dt = container && container.querySelector('.adm-dt');
  const ctrl = dt && veilControllers.get(dt);
  if (ctrl) ctrl.sync();
}

function stage(s, onVisChange) {
  if (s.covered) return h('div', { class: 'adm-stage-m is-covered' }, ic('eyeoff', 28), h('p', { text: 'Covered' }), h('ul', null, ...s.covered.map((r) => h('li', { text: r }))), s.note ? h('small', { text: s.note }) : null);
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
  let media = box, hideBtn = null, ctrl = null;
  if (s.veil) {   // v2.7.6.1: blurred by default; Show/Hide toggles; resets on close/switch; timer keeps all shown
    const key = s.veil.key;
    const veilWrap = h('div', { class: 'adm-veil' }, box);
    const open = h('button', { type: 'button', class: 'adm-veil-b' }, ic('eye', 16), h('span', { text: 'Show' }));
    hideBtn = h('button', { type: 'button', class: 'adm-stage-open adm-veil-hide', text: 'Hide' });
    const apply = (visible) => {
      box.classList.toggle('is-veiled', !visible);
      if (visible) { open.remove(); hideBtn.hidden = isMediaShown(); }
      else { if (!open.parentNode) veilWrap.append(open); hideBtn.hidden = true; for (const m of box.querySelectorAll('video, audio')) m.pause(); }
      onVisChange?.(visible);
    };
    const isVisible = () => isMediaShown() || openShownKey === key;
    open.addEventListener('click', () => { openShownKey = key; apply(true); notifyShown(); });
    hideBtn.addEventListener('click', () => { if (openShownKey === key) { openShownKey = ''; apply(false); notifyShown(); } else apply(false); });
    ctrl = { sync: () => { const prev = openShownKey; if (!isMediaShown() && openShownKey === key) openShownKey = ''; apply(isVisible()); if (prev !== openShownKey) notifyShown(); } };
    apply(isVisible());
    media = veilWrap;
  }
  const links = webOnly(s.href) || hideBtn ? h('div', { class: 'adm-stage-links' }, hideBtn, webOnly(s.href) ? h('a', { class: 'adm-stage-open', href: webOnly(s.href), target: '_blank', rel: 'noopener noreferrer nofollow', text: 'Open page' }) : null) : null;
  return { el: h('div', null, media, h('div', { class: 'adm-stage-row' }, s.tabs.length > 1 ? bar : h('span'), links)), ctrl };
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
  if (s.fold) {   // v2.7.5: details that open on a click (the raw record, the text of a covered page)
    const inner = [(s.fold.rows || []).length ? h('dl', { class: 'adm-facts' }, ...s.fold.rows.map(row).filter(Boolean)) : null, s.fold.code ? h('pre', { class: 'adm-code', text: s.fold.code }) : null].filter(Boolean);
    return inner.length ? h('details', { class: 'adm-ps adm-fold' }, h('summary', null, ic('chev', 14), h('span', { text: s.fold.label })), ...inner) : null;
  }
  const rows = (s.rows || []).map(row).filter(Boolean), quotes = (s.quotes || []).filter(Boolean);
  if (!rows.length && !quotes.length && !(s.tags && s.tags.length) && !s.quote && !s.code && !s.note && !s.node) return null;
  return h('section', { class: 'adm-ps' }, s.title ? h('h3', { text: s.title }) : null, s.node || null,
    ...quotes.map((q) => h('blockquote', { class: 'adm-quote', text: q })),
    rows.length ? h('dl', { class: 'adm-facts' }, ...rows) : null,
    s.tags && s.tags.length ? h('div', { class: 'adm-tagrow' }, ...s.tags.map((t) => h('span', { class: 'adm-tag', text: t }))) : null,
    s.quote ? h('blockquote', { class: 'adm-quote', text: s.quote }) : null,
    s.code ? h('pre', { class: 'adm-code', text: s.code }) : null,
    s.note ? h('p', { class: 'adm-fine', text: s.note }) : null);
}

function actButton(a) {
  const b = h('button', { type: 'button', class: ['adm-act', a.kind && `is-${a.kind}`] }, a.icon ? ic(a.icon, 16) : null, h('span', { text: a.label }));
  b.addEventListener('click', () => a.run(b));
  return b;
}
/** v2.7.7 (owner's reference: a "Choose files" button with an arrow): the main press does the usual thing, the arrow lists the other ways. */
function splitButton(a) {
  const main = actButton(a), label = `More choices for ${a.label}`;
  const arrow = h('button', { type: 'button', class: 'adm-act adm-split-t', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': label, title: label }, ic('chev', 16));
  const list = h('div', { class: 'adm-split-m', role: 'menu', 'aria-label': a.label, hidden: true }, ...a.menu.map((m) => {
    const item = h('button', { type: 'button', role: 'menuitem', class: 'adm-split-i' }, ic(m.icon, 18), h('span', null, h('b', { text: m.label }), m.hint ? h('small', { text: m.hint }) : null));
    item.addEventListener('click', () => { set(false); m.run(main); });
    return item;
  }));
  const outside = (e) => { if (!wrap.contains(e.target)) set(false); };
  const keys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); set(false); arrow.focus(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...list.children], i = items.indexOf(document.activeElement);
    e.preventDefault(); e.stopPropagation(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  };
  const set = (open) => {
    list.hidden = !open; arrow.setAttribute('aria-expanded', String(open));
    const on = open ? 'addEventListener' : 'removeEventListener';
    document[on]('pointerdown', outside, true); document[on]('keydown', keys, true);
    if (open) list.firstElementChild.focus({ preventScroll: true });
  };
  arrow.addEventListener('click', () => set(list.hidden));
  const wrap = h('div', { class: 'adm-split' }, main, arrow, list);
  return wrap;
}

export function panel(spec, nav) {
  const veilKey = spec.stage && spec.stage.veil ? spec.stage.veil.key : '';
  if (!veilKey || veilKey !== openShownKey) clearShown();   // switching to another record resets the previous one so it blurs again next time
  let activeBadge = spec.badge || null, shownNode = null;
  const swapBadge = (visible) => {
    if (!spec.shownBadge || !activeBadge) return;
    if (visible && !shownNode) shownNode = spec.shownBadge();
    const target = visible ? shownNode : spec.badge;
    if (target && target !== activeBadge && activeBadge.parentNode) { activeBadge.replaceWith(target); activeBadge = target; }
  };
  const closeNow = () => { clearShown(); nav.close?.(); };
  const head = h('div', { class: 'adm-ph' }, iconBtn('chev', 'Previous record', nav.prev, { kind: 'flip' }), iconBtn('chev', 'Next record', nav.next),
    h('span', { class: 'adm-ph-n', text: nav.total ? `${nav.pos} of ${nav.total}` : '' }), h('span', { class: 'adm-sp' }), iconBtn('x', 'Close details (Esc)', closeNow));
  const st = spec.stage ? stage(spec.stage, swapBadge) : null;
  if (spec.shownBadge && !(spec.stage && spec.stage.veil) && isMediaShown()) swapBadge(true);
  const body = h('div', { class: 'adm-pb' },
    st ? st.el : null,
    h('div', { class: ['adm-pt', spec.big && 'is-big'] }, activeBadge, h('div', null, spec.kicker ? h('p', { class: 'adm-pt-k', text: spec.kicker }) : null, h('h2', { text: spec.title }), spec.sub ? h('p', { class: 'adm-pt-s' }, spec.sub) : null)),
    spec.text ? h('p', { class: 'adm-pt-d', text: spec.text }) : null,
    spec.chips && spec.chips.length ? h('div', { class: 'adm-tagrow' }, ...spec.chips.filter(Boolean).map(([t, k]) => h('span', { class: ['adm-tag', k && `is-${k}`], text: t }))) : null,
    spec.stats && spec.stats.length ? h('div', { class: 'adm-strip' }, ...spec.stats.map(([l, v]) => h('div', null, h('b', { text: String(v) }), h('span', { text: l })))) : null,
    ...(spec.sections || []).map(section));
  const acts = (spec.actions || []).filter(Boolean);
  // v2.7.6 (owner): up to 3 actions in one row, up to 6 in two, more in three
  const cols = acts.length <= 3 ? acts.length : acts.length <= 8 ? Math.ceil(acts.length / 2) : Math.ceil(acts.length / 3);
  // v2.7.9 (owner): the two "mark" buttons fill the first row, the other one to three share the second (six columns: 3+3 over 6, 3+3 or 2+2+2)
  const lead = acts.filter((a) => a.lead), rest = acts.filter((a) => !a.lead), paired = lead.length === 2 && rest.length >= 1 && rest.length <= 3;
  const node = (a) => { const el = a.menu ? splitButton(a) : actButton(a); if (paired) el.style.setProperty('--span', String(a.lead ? 3 : 6 / rest.length)); return el; };
  const foot = acts.length ? h('div', { class: ['adm-pf', (paired || cols >= 3) && 'is-tight', paired && 'is-paired'], style: `--cols:${paired ? 6 : cols}` }, ...(paired ? [...lead, ...rest] : acts).map(node)) : null;
  // what is on screen, so a quiet refresh can leave an unchanged column alone (a playing video, a shown picture and an open fold survive)
  const sig = `${nav.pos}/${nav.total}|${JSON.stringify(spec, (k, v) => (typeof v === 'function' || (typeof Node === 'function' && v instanceof Node) ? undefined : v))}`;
  const el = h('div', { class: 'adm-dt', 'data-sig': sig }, head, body, foot);
  if (st && st.ctrl) veilControllers.set(el, st.ctrl);
  el._nav = nav;   // v2.7.7: a sideways swipe on the phone sheet moves to the next record (admin.js)
  return el;
}
