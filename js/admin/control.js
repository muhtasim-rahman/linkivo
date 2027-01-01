/**
 * Linkivo — js/admin/control.js  (v2.7.4)
 * Purpose: the setting forms (defaults and limits, notices, analytics). Choices and switches save themselves the moment they change; a typed number or text shows a small Save button beside it
 *          and counts as "unsaved" until it is pressed (the shell asks before leaving the page or the tab).
 *          v2.7.6 (owner): the saved tick sits to the LEFT of the controls (on a phone beside the title); every dropdown is the app's own (ui/select.js), never the browser's.
 * API: defaults() notices() analytics() -> Promise<{ el, refresh(), dirty() }>      typedField(input, save, { grow }) -> { el, save, tick, dirty(), set(v) }      stepper(input, label) -> Element
 */
import { h } from '../core/dom.js';
import { call } from './api.js';
import { switchEl, flash, askConfirm, run, dropdown } from './kit.js';
import { ic } from './icons.js';
import { CATALOG } from '../features/settings/catalog.js';
import { eligibleEntries } from '../core/app-defaults.js';
import { encodeKey } from '../core/settings-sync.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const getCfg = async (key) => (await call('/admin/config', { key })).value;
const setCfg = async (key, value) => (await call('/admin/config', { op: 'set', key, value })).value;
let chain = Promise.resolve();   // saves go one after the other, so an older answer never overwrites a newer choice
const queued = (fn) => { const next = chain.then(fn, fn); chain = next.catch(() => {}); return next; };

/** A tick that shows for a moment beside the control that was saved. */
const tick = () => { const el = h('span', { class: 'adm-tick', role: 'status', 'aria-label': '' }, ic('check', 14)); return { el, show: () => { el.setAttribute('aria-label', 'Saved'); el.classList.remove('is-on'); void el.offsetWidth; el.classList.add('is-on'); } }; };

/** A typed value: the Save button appears only while it differs from what is stored. */
export function typedField(input, save, { grow = false } = {}) {
  let was = input.value;
  const ok = tick(), b = h('button', { type: 'button', class: 'adm-ib adm-save', title: 'Save', 'aria-label': `Save ${input.getAttribute('aria-label') || ''}`.trim() }, ic('check', 18));
  const dirty = () => input.value !== was;
  let box = null;
  /* v2.7.7 (owner): `grow` = no space is kept for the button; the box narrows and the button arrives only when something changed. */
  const mark = () => { const d = dirty(); if (!grow) { b.hidden = !d; return; } box?.classList.toggle('is-dirty', d); b.tabIndex = d ? 0 : -1; b.setAttribute('aria-hidden', String(!d)); };
  const go = () => run(b, () => queued(async () => { const sent = input.value, stored = await save(sent); was = stored === undefined ? sent : String(stored); if (input.value === sent) input.value = was; mark(); ok.show(); }));
  input.addEventListener('input', mark); b.addEventListener('click', go);
  if (input.tagName !== 'TEXTAREA') input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (dirty()) go(); } });
  box = h('span', { class: ['adm-typed', grow && 'is-grow'] }, input, b); mark();
  return { el: box, save: b, tick: ok.el, dirty, set: (v) => { if (!dirty()) { input.value = String(v); was = input.value; } } };
}

/** v2.7.7 (owner: the browser's little arrows looked poor): a number box with its own up / down buttons, apart from the digits. Hold to repeat; the keyboard arrows work as before. */
export function stepper(input, label) {
  let wait = 0, every = 0;
  const bump = (dir) => { if (dir > 0) input.stepUp(); else input.stepDown(); input.dispatchEvent(new Event('input', { bubbles: true })); };
  const stop = () => { clearTimeout(wait); clearInterval(every); };
  const arrow = (dir, word) => {
    const el = h('button', { type: 'button', class: ['adm-step-b', dir > 0 && 'is-up'], tabindex: '-1', 'aria-label': `${word} ${label}` }, ic('chev', 12));
    el.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); stop(); bump(dir); wait = setTimeout(() => { every = setInterval(() => bump(dir), 70); }, 380); });
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(t, stop);
    el.addEventListener('click', (e) => { if (!e.detail) bump(dir); });   // pressed with the keyboard or a screen reader
    return el;
  };
  return h('span', { class: 'adm-step' }, input, h('span', { class: 'adm-step-bs' }, arrow(1, 'Raise'), arrow(-1, 'Lower')));
}

/** A choice or switch: saved on change; if the save fails the control goes back. */
function instant(control, read, write, save) {
  let was = read(); const ok = tick();
  control.addEventListener('change', () => { const now = read(); queued(async () => { try { await save(now); was = now; ok.show(); } catch (e) { write(was); flash('That could not be saved.', true); } }); });
  return { el: ok.el, set: (v) => { write(v); was = v; } };
}

/** The same for a dropdown of ours. */
function instantChoice(options, value, label, save) {
  let was = value; const ok = tick();
  const el = dropdown(options, value, (now) => queued(async () => { try { await save(now); was = now; ok.show(); } catch { el.setValue(was); flash('That could not be saved.', true); } }), label);
  return { el, tick: ok.el, set: (v) => { el.setValue(v); was = v; } };
}

const LIMITS = [['maxUrlsGuest', 'Links per request, guests', 10], ['maxUrlsAccount', 'Links per request, accounts', 25], ['guestPerMinute', 'Guest requests a minute', 120], ['accountPerMinute', 'Account requests a minute', 400]];

export async function defaults() {
  const state = { cur: {}, locks: new Set(), lim: {} };
  const read = async () => { const [d, l, m] = await Promise.all([getCfg('appDefaults'), getCfg('appLocks'), getCfg('limits')]); state.cur = d || {}; state.locks = new Set(Array.isArray(l) ? l : []); state.lim = m || {}; };
  await read();
  const limits = LIMITS.map(([k, label, max]) => {
    const i = h('input', { class: 'adm-in adm-num', type: 'number', min: '1', max: String(max), inputmode: 'numeric', value: String(state.lim[k] ?? max), 'aria-label': `${label} (up to ${max})` });
    const f = typedField(i, async (v) => { const n = Number(v); if (!Number.isFinite(n) || n < 1) throw Object.assign(new Error('bad'), { code: 'bad_value' }); state.lim = await setCfg('limits', { ...state.lim, [k]: n }); return state.lim[k] ?? max; }, { grow: true });
    f.el.prepend(stepper(i, label));
    // v2.7.5 (owner: the boxes did not line up): every part has its own grid column, so the box keeps its place whether or not Save or the tick shows
    return { k, max, f, node: h('div', { class: 'adm-frow is-limit' }, h('span', { class: 'adm-frow-l', text: label }), h('span', { class: 'adm-slot' }, f.tick), f.el, h('span', { class: 'adm-fine', text: `up to ${max}` })) };
  });
  const rows = [], blocks = [], bySection = new Map(), groups = [];   // groups: what the settings search shows and hides (v2.7.9)
  for (const e of eligibleEntries(CATALOG)) { if (!bySection.has(e.section)) bySection.set(e.section, []); bySection.get(e.section).push(e); }
  for (const [section, entries] of bySection) {
    const body = [], found = [];
    for (const e of entries) {
      const opts = e.type === 'switch' ? [['true', 'On'], ['false', 'Off']] : (e.options || []).map((o) => [String(o.value), o.label]); if (!opts.length) continue;
      const k = encodeKey(e.key), value = () => (state.cur[k] === undefined ? '' : String(state.cur[k]));
      const lock = switchEl(state.locks.has(k), `Lock ${e.label} for everyone (the app then cannot change it)`, { lock: true });
      const a = instantChoice([['', 'App default'], ...opts], value(), `${e.label} default`, async (v) => { const next = { ...state.cur }; if (v === '') delete next[k]; else next[k] = e.type === 'switch' ? v === 'true' : v; state.cur = await setCfg('appDefaults', next); });
      const b = instant(lock.input, () => lock.input.checked, (v) => { lock.input.checked = v; }, async (v) => { const next = new Set(state.locks); if (v) next.add(k); else next.delete(k); state.locks = new Set(await setCfg('appLocks', [...next])); });
      rows.push({ sync: () => { a.set(value()); b.set(state.locks.has(k)); } });
      const row = h('div', { class: 'adm-frow is-setting', title: e.desc || '' }, h('span', { class: 'adm-frow-l' }, h('span', { text: e.label })), h('span', { class: 'adm-slot' }, a.tick, b.el), a.el, lock.el);
      found.push({ row, text: [section, e.label, e.desc, ...(e.keywords || []), ...opts.map((o) => o[1])].join(' ').toLowerCase() });
      body.push(row);
    }
    if (body.length) { const card = h('section', { class: 'adm-card' }, h('h3', { class: 'adm-h', text: cap(section) }), ...body); blocks.push(card); groups.push({ card, found }); }
  }
  /* v2.7.9 (owner): a search box for the settings only (the limits above are four rows and need none). Rows are hidden, never rebuilt. */
  const search = h('input', { class: 'adm-search', type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings', autocomplete: 'off', spellcheck: 'false' });
  const none = h('p', { class: 'adm-nomatch', role: 'status', hidden: true, text: 'No setting matches. Try another word.' });
  const filter = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean); let any = false;
    for (const g of groups) {
      let shown = 0;
      for (const f of g.found) { const hit = words.every((w) => f.text.includes(w)); f.row.hidden = !hit; if (hit) shown++; }
      g.card.hidden = !shown; any = any || shown > 0;
    }
    none.hidden = any;
  };
  search.addEventListener('input', filter);
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; filter(); } });
  const finder = h('label', { class: 'adm-searchbox is-big adm-setfind' }, ic('search', 16), search, h('kbd', { class: 'adm-kbd', 'aria-hidden': 'true', title: 'Press / to search', text: '/' }));
  return { el: h('div', { class: 'adm-forms' }, h('section', { class: 'adm-card' }, h('h3', { class: 'adm-h' }, ic('sliders', 16), 'Limits'), ...limits.map((l) => l.node)), finder, none, h('div', { class: 'adm-forms-g' }, ...blocks)),
    dirty: () => limits.filter((l) => l.f.dirty()).length,
    refresh: () => queued(async () => { await read(); rows.forEach((r) => r.sync()); limits.forEach((l) => l.f.set(state.lim[l.k] ?? l.max)); }) };
}

export async function notices() {
  let v = (await getCfg('notice')) || {};
  const stored = () => ({ announce: { on: false, text: '', tone: 'info', id: '', ...(v.announce || {}) }, maintenance: { on: false, text: '', ...(v.maintenance || {}) } });
  const put = async (change) => { const s = stored(); v = await setCfg('notice', { announce: { ...s.announce, ...(change.announce || {}) }, maintenance: { ...s.maintenance, ...(change.maintenance || {}) } }); };
  const aOn = switchEl(stored().announce.on, 'Show the announcement'), mOn = switchEl(stored().maintenance.on, 'Maintenance mode');
  const aText = h('textarea', { class: 'adm-ta', maxlength: '280', 'aria-label': 'Announcement text', placeholder: 'Announcement (up to 280 characters)' });
  const mText = h('textarea', { class: 'adm-ta', maxlength: '280', 'aria-label': 'Maintenance message', placeholder: 'What people should know, and when it should be over' });
  aText.value = stored().announce.text; mText.value = stored().maintenance.text;
  const tone = instantChoice([['info', 'Information'], ['warn', 'Warning']], stored().announce.tone, 'Style', (t) => put({ announce: { tone: t } }));
  const a = typedField(aText, async (text) => { await put({ announce: { text, id: String(Date.now()) } }); return v.announce.text; });
  const m = typedField(mText, async (text) => { await put({ maintenance: { text } }); return v.maintenance.text; });
  const aSw = instant(aOn.input, () => aOn.input.checked, (x) => { aOn.input.checked = x; }, (on) => put({ announce: { on } }));
  const mTick = tick();
  mOn.input.addEventListener('change', async () => {
    const on = mOn.input.checked;
    if (on && !(await askConfirm({ title: 'Turn maintenance on?', text: 'Everyone except admins sees the message and cannot use the app until you turn it off.', word: 'maintenance', action: 'Turn on', danger: true }))) { mOn.input.checked = false; return; }
    queued(async () => { try { await put({ maintenance: { on } }); mTick.show(); } catch { mOn.input.checked = !on; flash('That could not be saved.', true); } });
  });
  return { el: h('div', { class: 'adm-forms' },
    h('section', { class: 'adm-card' }, h('h3', { class: 'adm-h' }, ic('mega', 16), 'Announcement', h('span', { class: 'adm-sp' }), h('span', { class: 'adm-slot' }, a.tick, aSw.el, tone.tick), aOn.el), h('p', { class: 'adm-fine', text: 'A small bar people can dismiss.' }), a.el, h('div', { class: 'adm-typed' }, tone.el)),
    h('section', { class: 'adm-card is-danger' }, h('h3', { class: 'adm-h' }, ic('alert', 16), 'Maintenance', h('span', { class: 'adm-sp' }), h('span', { class: 'adm-slot' }, m.tick, mTick.el), mOn.el), h('p', { class: 'adm-fine', text: 'Stops the app for everyone except admins. It reaches open apps within seconds. Use only when you must.' }), m.el)),
    dirty: () => Number(a.dirty()) + Number(m.dirty()),
    refresh: () => queued(async () => { v = (await getCfg('notice')) || {}; const s = stored(); a.set(s.announce.text); m.set(s.maintenance.text); aSw.set(s.announce.on); tone.set(s.announce.tone); mOn.input.checked = s.maintenance.on; }) };
}

/** IDs of the outside statistics services. None of them is a secret; the secret Cloudflare token lives only in the Worker. */
const IDS = [
  ['cfToken', 'Web Analytics site token', 'The "token" inside the snippet Cloudflare gives you (32 characters)'],
  ['cfSiteTag', 'Web Analytics site tag', 'From the dashboard address of that site (32 characters)'],
  ['gaId', 'Google Analytics measurement ID', 'Starts with G-'],
  ['gaProperty', 'Google Analytics property ID', 'Numbers only'],
  ['gscSite', 'Search Console property', 'For example https://linkivo.web.app/']
];
export async function analytics() {
  let v = (await getCfg('analytics')) || {};
  const fields = IDS.map(([k, label, hint]) => {
    const i = h('input', { class: 'adm-in', type: 'text', value: v[k] || '', 'aria-label': label, autocomplete: 'off', spellcheck: 'false' });
    const f = typedField(i, async (text) => { v = await setCfg('analytics', { ...v, [k]: text.trim() }); if (text.trim() && !v[k]) flash('That does not look like a valid value.', true); return v[k] || ''; });
    return { k, f, node: h('label', { class: 'adm-field' }, h('span', { class: 'adm-flabel is-row' }, h('span', { text: label }), f.tick), f.el, h('span', { class: 'adm-hint', text: hint })) };
  });
  return { el: h('div', { class: 'adm-forms' }, h('section', { class: 'adm-card' }, h('h3', { class: 'adm-h' }, ic('pulse', 16), 'Statistics services'), h('p', { class: 'adm-fine', text: 'Leave a box empty to switch that service off. Step by step help: docs/ANALYTICS-SETUP.md.' }), ...fields.map((x) => x.node))),
    dirty: () => fields.filter((x) => x.f.dirty()).length,
    refresh: () => queued(async () => { v = (await getCfg('analytics')) || {}; fields.forEach((x) => x.f.set(v[x.k] || '')); }) };
}
