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
