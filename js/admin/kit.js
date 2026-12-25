/**
 * Linkivo — js/admin/kit.js  (v2.7.2, v2.7.4: tables moved to table.js, the details column to panel.js)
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

/** v2.7.5 (owner: "after the PIN, Enter does nothing"): Enter in any one-line box of a dialog presses its main button (never in a big text box or a list). */
export function submitOnEnter(dlg, go) {
  dlg.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement)) return; e.preventDefault(); if (!go.disabled) go.click(); });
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
    submitOnEnter(dlg, go);
    dlg.append(h('h2', { class: 'adm-dlg-t', text: title }), text ? h('p', { class: 'adm-dlg-p', text }) : null, typed, code && field('Admin PIN, to be sure it is you', code), h('div', { class: 'adm-dlg-row' }, no, go));
    document.body.appendChild(dlg); dlg.showModal(); (typed || code || go).focus();
  });
}

/** A dialog with one big text box (JSON to edit). Resolves with the text, or null when cancelled. */
export function askText({ title, text, value = '', action = 'Save', check = null }) {
  return new Promise((resolve) => {
    // v2.7.5 (owner: the box was too low to read a record): a large editor; `check` keeps the dialog open and says what is wrong
    const dlg = h('dialog', { class: 'adm-dlg is-editor', 'aria-label': title }), ta = h('textarea', { class: 'adm-ta is-code', spellcheck: 'false', 'aria-label': title }); ta.value = value;
    const bad = h('p', { class: 'adm-dlg-bad', role: 'alert' });
    let out = null; const go = btn(action, { kind: 'main', onClick: () => { const why = check ? check(ta.value) : ''; if (why) { bad.textContent = why; ta.focus(); return; } out = ta.value; dlg.close(); } }), no = btn('Cancel', { kind: 'quiet', onClick: () => dlg.close() });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
    dlg.append(h('h2', { class: 'adm-dlg-t', text: title }), text ? h('p', { class: 'adm-dlg-p', text }) : null, ta, bad, h('div', { class: 'adm-dlg-row' }, no, go));
    document.body.appendChild(dlg); dlg.showModal(); ta.focus(); ta.setSelectionRange(0, 0); ta.scrollTop = 0;
  });
}

/** v2.7.5: "this is what was found": a few facts and a picture before anything is saved. */
export function askPreview({ title, rows = [], image = '', action = 'Save' }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'adm-dlg is-editor', 'aria-label': title }); let out = false;
    const img = image ? h('img', { class: 'adm-dlg-img', src: image, alt: 'Picture found', referrerpolicy: 'no-referrer' }) : null;
    img?.addEventListener('error', () => img.replaceWith(h('p', { class: 'adm-fine', text: 'The picture did not load yet. A screenshot service can take a moment.' })), { once: true });
    const go = btn(action, { kind: 'main', onClick: () => { out = true; dlg.close(); } }), no = btn('Cancel', { kind: 'quiet', onClick: () => dlg.close() });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
    dlg.append(h('h2', { class: 'adm-dlg-t', text: title }), ...[img, h('dl', { class: 'adm-dlg-facts' }, ...rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: String(v) })]))].filter(Boolean), h('div', { class: 'adm-dlg-row' }, no, go));
    document.body.appendChild(dlg); dlg.showModal(); go.focus();
  });
}

import { ic } from './icons.js';

/** A square icon button. The visible name is a tooltip and the accessible name; 44 px target on touch screens (css). */
export const iconBtn = (name, label, onClick, { kind = '', on = false } = {}) => h('button', { type: 'button', class: ['adm-ib', kind && `is-${kind}`, on && 'is-on'], title: label, 'aria-label': label, on: onClick ? { click: onClick } : {} }, ic(name, 18));

/** Segmented tabs: icon + a short word. The active one is marked with aria-selected. */
export function tabs(items, current, onPick, label = 'Views') {
  return h('div', { class: 'adm-tabs', role: 'tablist', 'aria-label': label }, ...items.map(([id, icon, text]) => h('button', { type: 'button', role: 'tab', class: 'adm-tab', 'aria-selected': String(id === current), 'data-id': id, title: text, on: { click: () => onPick(id) } }, ic(icon, 16), h('span', { text }))));
}

export const switchEl = (checked, label, { lock = false } = {}) => { const i = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label }); i.checked = !!checked; return { input: i, el: h('label', { class: ['adm-sw', lock && 'is-lock'], title: label }, i, h('span', { class: 'adm-sw-t' })) }; };
export const statusLine = (kind, text) => h('span', { class: `adm-st is-${kind}` }, h('i', { class: 'adm-dot' }), text);
export const emptyState = (icon, text, action) => h('div', { class: 'adm-es' }, ic(icon, 30), h('p', { text }), action || null);
/** Grey shimmering lines while the first answer is on its way. `widths` in percent. */
export const bones = (...widths) => h('div', { class: 'adm-bones', role: 'status', 'aria-label': 'Loading' }, ...widths.map((w) => h('i', { style: `width:${w}%` })));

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
    submitOnEnter(dlg, go);
    dlg.append(h('h2', { class: 'adm-dlg-t', text: title }), text ? h('p', { class: 'adm-dlg-p', text }) : null, ...nodes, code && field('Admin PIN, to be sure it is you', code), h('div', { class: 'adm-dlg-row' }, no, go));
    document.body.appendChild(dlg); dlg.showModal(); (Object.values(inputs)[0] || go).focus();
  });
}
