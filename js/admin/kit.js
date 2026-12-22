/**
 * Linkivo — js/admin/kit.js  (v2.7.2)
 * Purpose: the few building blocks every admin section uses, so the panel looks and behaves the same everywhere.
 * API: pageHead(eyebrow, title, lede)   btn(label, { kind, onClick })   field(label, input, hint)   tag(text, kind)   emptyNote(text)   when(iso)   fmt(n)
 *      say-status: flash(text, bad)   run(button, fn)   pinInput()   askConfirm({ title, text, word, pin, action, danger }) -> Promise<{ pin } | null>
 */
import { h } from '../core/dom.js';
import { say } from './api.js';

export const fmt = (n) => Number(n || 0).toLocaleString('en');
export const when = (iso) => { if (!iso) return ''; const t = typeof iso === 'number' ? iso : new Date(iso).getTime(), d = (Date.now() - t) / 86400000; return d < 0.04 ? 'just now' : d < 1 ? `${Math.max(1, Math.round(d * 24))} h ago` : d < 2 ? 'yesterday' : `${Math.floor(d)} d ago`; };
export const pageHead = (eyebrow, title, lede) => h('header', { class: 'adm-head' }, h('p', { class: 'adm-eyebrow', text: eyebrow }), h('h1', { class: 'adm-title', text: title }), lede ? h('p', { class: 'adm-lede', text: lede }) : null);
export const btn = (label, { kind = '', onClick, type = 'button' } = {}) => h('button', { type, class: ['adm-btn', kind && `is-${kind}`], on: onClick ? { click: onClick } : {} }, label);
export const field = (label, input, hint) => h('label', { class: 'adm-field' }, h('span', { class: 'adm-flabel', text: label }), input, hint ? h('span', { class: 'adm-hint', text: hint }) : null);
export const tag = (text, kind = '') => h('span', { class: ['adm-tag', kind && `is-${kind}`], text });
export const emptyNote = (text) => h('p', { class: 'adm-empty', text });

let flashTimer = 0;
/** One line at the bottom of the screen (screen readers hear it). */
export function flash(text, bad = false) {
  let el = document.getElementById('adm-flash');
  if (!el) { el = h('div', { id: 'adm-flash', class: 'adm-flash', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(el); }
  el.textContent = text; el.classList.toggle('is-bad', bad); el.classList.add('is-on');
  clearTimeout(flashTimer); flashTimer = setTimeout(() => el.classList.remove('is-on'), bad ? 6000 : 3200);
}
/** Runs a task with its button switched off; a failure is said in words, never swallowed. */
export async function run(button, fn, okText) {
  if (button) button.disabled = true;
  try { const r = await fn(); if (okText) flash(okText); return r; }
  catch (e) { flash(say(e && e.code), true); return undefined; }
  finally { if (button) button.disabled = false; }
}

/** A number or PIN box that password managers leave alone: plain text shown as dots, random name, every manager's opt-out. */
export function pinInput(label = 'Admin PIN') {
  const dots = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('-webkit-text-security', 'disc');
  return h('input', { class: 'adm-in adm-pin', type: dots ? 'text' : 'password', inputmode: 'numeric', maxlength: '8', 'aria-label': label,
    name: `k${Math.random().toString(36).slice(2, 9)}`, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-bwignore': 'true', 'data-form-type': 'other' });
}

/** A native <dialog>: focus stays inside, Esc closes. `word` = the person must type it; `pin` = the admin PIN is asked again (work that destroys or hands out power). */
export function askConfirm({ title, text, word = '', pin = false, action = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'adm-dlg', 'aria-label': title });
    const typed = word ? h('input', { class: 'adm-in', type: 'text', autocomplete: 'off', 'aria-label': `Type ${word}`, placeholder: `Type ${word}` }) : null, code = pin ? pinInput() : null;
    const go = btn(action, { kind: danger ? 'danger' : 'main' }), no = btn('Cancel', { kind: 'quiet' });
    const ready = () => { go.disabled = !!((typed && typed.value.trim().toLowerCase() !== word.toLowerCase()) || (code && !/^\d{4,8}$/.test(code.value))); };
    ready(); for (const i of [typed, code]) if (i) i.addEventListener('input', ready);
    let out = null;
    go.addEventListener('click', () => { out = { pin: code ? code.value : '' }; dlg.close(); }); no.addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
    dlg.append(h('h2', { class: 'adm-dlg-t', text: title }), text ? h('p', { class: 'adm-dlg-p', text }) : null, typed, code && field('Admin PIN, to be sure it is you', code), h('div', { class: 'adm-dlg-row' }, no, go));
    document.body.appendChild(dlg); dlg.showModal(); (typed || code || go).focus();
  });
}

/** A dialog with one big text box (JSON to edit). Resolves with the text, or null when cancelled. */
export function askText({ title, text, value = '', action = 'Save' }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'adm-dlg', style: 'width:min(640px,calc(100vw - 32px))', 'aria-label': title }), ta = h('textarea', { class: 'adm-ta', spellcheck: 'false', 'aria-label': title }); ta.value = value;
    let out = null; const go = btn(action, { kind: 'main', onClick: () => { out = ta.value; dlg.close(); } }), no = btn('Cancel', { kind: 'quiet', onClick: () => dlg.close() });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
    dlg.append(h('h2', { class: 'adm-dlg-t', text: title }), text ? h('p', { class: 'adm-dlg-p', text }) : null, ta, h('div', { class: 'adm-dlg-row' }, no, go));
    document.body.appendChild(dlg); dlg.showModal(); ta.focus();
  });
}

/* ======================================================================================================================================================================
 * v2.7.3: the panel's few generic pieces. Every group is built from these, so a new Supabase table never needs a new page: it needs one `browser()` and one `detailNode()` spec.
 *   ic (icons.js)   iconBtn(name, label, onClick, { kind })   tabs(items, current, onPick)   kv(rows)   browser({ columns, load, detail, ... })   detailNode({ title, sub, facts, note, actions })
 *   switchEl(checked, label)   statusLine(kind, text)   emptyState(icon, text, action)
 * ==================================================================================================================================================================== */
import { ic } from './icons.js';

/** A square icon button. The visible name is a tooltip and the accessible name; 44 px target on touch screens (css). */
export const iconBtn = (name, label, onClick, { kind = '', on = false } = {}) => h('button', { type: 'button', class: ['adm-ib', kind && `is-${kind}`, on && 'is-on'], title: label, 'aria-label': label, on: onClick ? { click: onClick } : {} }, ic(name, 18));

/** Segmented tabs: icon + a short word. The active one is marked with aria-selected. */
export function tabs(items, current, onPick, label = 'Views') {
  return h('div', { class: 'adm-tabs', role: 'tablist', 'aria-label': label }, ...items.map(([id, icon, text]) => h('button', { type: 'button', role: 'tab', class: 'adm-tab', 'aria-selected': String(id === current), title: text, on: { click: () => onPick(id) } }, ic(icon, 16), h('span', { text }))));
}

/** A definition list: label left, value right (the detail panel facts). */
export const kv = (rows) => h('dl', { class: 'adm-kv' }, ...rows.filter((r) => r && r[1] !== undefined && r[1] !== null && r[1] !== '').flatMap(([k, v]) => [h('dt', { text: k }), h('dd', null, v instanceof Node ? v : String(v))]));

export const switchEl = (checked, label) => { const i = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label }); i.checked = !!checked; return { input: i, el: h('label', { class: 'adm-sw', title: label }, i, h('span', { class: 'adm-sw-t' })) }; };
export const statusLine = (kind, text) => h('span', { class: `adm-st is-${kind}` }, h('i', { class: 'adm-dot' }), text);
export const emptyState = (icon, text, action) => h('div', { class: 'adm-es' }, ic(icon, 30), h('p', { text }), action || null);

/** What a row shows in the right-hand panel: a title, a quiet line, facts, an optional note and a column of actions. `actions`: [{ label, icon, kind, run(button) }]. */
export function detailNode({ title, sub, facts = [], note = '', quote = '', actions = [] }) {
  return h('div', { class: 'adm-dt' },
    h('h2', { class: 'adm-dt-t', text: title }), sub ? h('p', { class: 'adm-dt-s', text: sub }) : null,
    facts.length ? kv(facts) : null, quote ? h('blockquote', { class: 'adm-dt-q', text: quote }) : null, note ? h('p', { class: 'adm-dt-n', text: note }) : null,
    actions.length ? h('div', { class: 'adm-dt-a' }, ...actions.map((a) => { const b = h('button', { type: 'button', class: ['adm-act', a.kind && `is-${a.kind}`], title: a.label, 'aria-label': a.label }, a.icon ? ic(a.icon, 16) : null, h('span', { text: a.label })); b.addEventListener('click', () => a.run(b)); return b; })) : null);
}

/**
 * One list for everything: a compact table (cards on a phone) with search, optional filter chips, load more and a selected row that opens `detail(row, api)` in the right panel (a bottom sheet on a phone).
 * columns: [{ key, label, render(row) -> Node|string, mono, num, phone: 'title' | 'sub' | 'end' | undefined (hidden on a phone) }]
 * load({ page, q, filter }) -> Promise<{ rows, more, total? }>      detail(row, api) -> Node      api = { reload(), close(), select(i) }
 * ctx = { openDetail(node, { title }), closeDetail() } comes from the shell.
 * Returns { el, reload(), rows() }.
 */
export function browser({ columns, load, detail, ctx, search = 'Search', filters = null, tools = [], empty = ['list', 'Nothing here'], rowKey = (r) => r.key || r.id || r.uid, onRows = null }) {
  const st = { rows: [], page: 0, more: false, q: '', filter: filters ? filters[0][0] : '', sel: -1, busy: 0 };
  const tbody = h('tbody'), count = h('span', { class: 'adm-count' }), moreBtn = h('button', { type: 'button', class: 'adm-more', text: 'More', hidden: true });
  const q = search ? h('input', { class: 'adm-search', type: 'search', placeholder: search, 'aria-label': search, autocomplete: 'off', spellcheck: 'false' }) : null;
  const note = h('div', { class: 'adm-note-bar', role: 'status', hidden: true });
  const api = { reload: () => fetchPage(true), close: () => { ctx.closeDetail(); mark(-1); }, select: (i) => select(i) };
  const mark = (i) => { st.sel = i; [...tbody.rows].forEach((tr, n) => tr.classList.toggle('is-sel', n === i)); };
  function select(i) {
    if (i < 0 || i >= st.rows.length) return; mark(i);
    const row = st.rows[i], node = detail(row, api);
    const pager = h('div', { class: 'adm-pager' }, iconBtn('chev', 'Previous', () => select(i - 1), { kind: 'flip' }), h('span', { text: `${i + 1} / ${st.rows.length}` }), iconBtn('chev', 'Next', () => select(i + 1)));
    ctx.openDetail(h('div', { class: 'adm-dwrap' }, node, st.rows.length > 1 ? pager : null), { title: '' });
    tbody.rows[i] && tbody.rows[i].scrollIntoView({ block: 'nearest' });
  }
  const cell = (c, r) => { const v = c.render ? c.render(r) : r[c.key]; return h('td', { class: [c.mono && 'is-mono', c.num && 'is-num', c.phone && `ph-${c.phone}`], 'data-l': c.label || '' }, v instanceof Node ? v : (v === undefined || v === null ? '' : String(v))); };
  const draw = (fresh) => {
    if (fresh) tbody.replaceChildren();
    const from = fresh ? 0 : tbody.rows.length;
    st.rows.slice(from).forEach((r, k) => { const i = from + k, tr = h('tr', { tabindex: '0', 'aria-selected': 'false' }, ...columns.map((c) => cell(c, r))); tr.addEventListener('click', () => select(i)); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(i); } else if (e.key === 'ArrowDown') { e.preventDefault(); tbody.rows[i + 1] && tbody.rows[i + 1].focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); tbody.rows[i - 1] && tbody.rows[i - 1].focus(); } }); tbody.append(tr); });
    wrap.classList.toggle('is-empty', !st.rows.length); count.textContent = st.rows.length ? `${st.rows.length}${st.more ? '+' : ''}` : '';
    moreBtn.hidden = !st.more;
  };
  async function fetchPage(fresh) {
    const mine = ++st.busy; if (fresh) { st.page = 0; wrap.classList.add('is-loading'); }
    try {
      const r = await load({ page: st.page, q: st.q, filter: st.filter });
      if (mine !== st.busy) return; if (fresh) st.rows = []; st.rows.push(...r.rows); st.more = !!r.more; st.page += 1; note.hidden = true; draw(fresh);
      if (fresh && st.sel >= 0) { st.sel = -1; ctx.closeDetail(); }
      if (onRows) onRows(st.rows);
    } catch (e) { if (mine !== st.busy) return; note.hidden = false; note.replaceChildren(ic('alert', 16), h('span', { text: say(e && e.code) })); if (ctx.fail) ctx.fail(e); }   // the shell turns `locked` into the PIN screen and `worker_old` into the Update-the-Worker screen
    finally { if (mine === st.busy) wrap.classList.remove('is-loading'); }
  }
  moreBtn.addEventListener('click', () => { moreBtn.disabled = true; fetchPage(false).finally(() => { moreBtn.disabled = false; }); });
  let t = 0; if (q) q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = q.value.trim(); fetchPage(true); }, 280); });
  const chips = filters ? h('div', { class: 'adm-chips', role: 'radiogroup', 'aria-label': 'Filter' }, ...filters.map(([id, text]) => h('button', { type: 'button', role: 'radio', class: 'adm-chip', 'aria-checked': String(id === st.filter), text, on: { click: (e) => { st.filter = id; for (const b of chips.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); fetchPage(true); } } }))) : null;
  const wrap = h('div', { class: 'adm-br' },
    h('div', { class: 'adm-tools' }, q ? h('label', { class: 'adm-searchbox' }, ic('search', 16), q) : null, chips, h('span', { class: 'adm-sp' }), ...tools, iconBtn('refresh', 'Refresh: read the latest from the database', () => fetchPage(true))),
    note,
    h('div', { class: 'adm-tablewrap' }, h('table', { class: 'adm-table' }, h('thead', null, h('tr', null, ...columns.map((c) => h('th', { class: [c.num && 'is-num', c.phone && `ph-${c.phone}`], scope: 'col', text: c.label || '' })))), tbody), emptyState(empty[0], empty[1])),
    h('div', { class: 'adm-tfoot' }, count, moreBtn));
  fetchPage(true);
  return { el: wrap, reload: () => fetchPage(true), rows: () => st.rows, select };
}

/** A small dialog with a few fields (text / email / select). Resolves { name: value } or null. `pin` also asks the admin PIN again and adds it as `pin`. */
export function askFields({ title, text = '', fields, action = 'Save', pin = false, danger = false }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'adm-dlg', 'aria-label': title }), inputs = {};
    const nodes = fields.map((f) => {
      const el = f.pin ? pinInput(f.label) : f.options ? h('select', { class: 'adm-sel', 'aria-label': f.label }, ...f.options.map(([v, l]) => h('option', { value: v, text: l }))) : h('input', { class: 'adm-in', type: f.type || 'text', placeholder: f.placeholder || '', autocomplete: 'off', 'aria-label': f.label });
      if (f.value !== undefined) el.value = f.value; inputs[f.name] = el; return field(f.label, el, f.hint);
    });
    const code = pin ? pinInput() : null, go = btn(action, { kind: danger ? 'danger' : 'main' }), no = btn('Cancel', { kind: 'quiet' });
    let out = null;
    go.addEventListener('click', () => { out = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value.trim()])); if (code) out.pin = code.value; dlg.close(); }); no.addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
    dlg.append(h('h2', { class: 'adm-dlg-t', text: title }), text ? h('p', { class: 'adm-dlg-p', text }) : null, ...nodes, code && field('Admin PIN, to be sure it is you', code), h('div', { class: 'adm-dlg-row' }, no, go));
    document.body.appendChild(dlg); dlg.showModal(); (Object.values(inputs)[0] || go).focus();
  });
}
