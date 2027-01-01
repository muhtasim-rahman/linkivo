/**
 * Linkivo — js/admin/kit.js  (v2.7.2, v2.7.4: tables moved to table.js, the details column to panel.js)
 * Purpose: the few building blocks every admin section uses, so the panel looks and behaves the same everywhere.
 * API: pageHead(eyebrow, title, lede)   btn(label, { kind, onClick })   field(label, input, hint)   tag(text, kind)   emptyNote(text)   when(iso)   fmt(n)
 *      say-status: flash(text, bad)   run(button, fn)   pinInput()   askConfirm({ title, text, word, pin, action, danger }) -> Promise<{ pin } | null>
 *      working(button, fn) (v2.7.7: spinner while it runs)   askPreview({ title, rows, more, image, action, blur, seconds, save }) -> Promise<boolean>
 *      choice(options, value, label) -> { el, value }   v2.7.6: the panel's own pick-one control (never the browser's <select>); questions open beside their button (overlay.js).
 */
import { h } from '../core/dom.js';
import { say } from './api.js';
import { openDialog } from './overlay.js';
import { isMediaShown } from './media-timer.js';
import { createSelect } from '../ui/select.js';
import { ic } from './icons.js';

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
  catch (e) { if (!e || !e.code) console.warn('[admin]', e); flash(say(e && e.code), true); return undefined; }   // v2.7.7: a fault in the page itself is written down, not lost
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
    const about = !text ? null : typeof text === 'string' ? h('p', { class: 'adm-dlg-p', text }) : h('div', { class: 'adm-dlg-p' }, text);
    dlg.append(...[h('h2', { class: 'adm-dlg-t', text: title }), about, typed, code && field('Admin PIN, to be sure it is you', code), h('div', { class: 'adm-dlg-row' }, no, go)].filter(Boolean));
    openDialog(dlg, { beside: !pin && !word }); (typed || code || go).focus({ preventScroll: true });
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
    openDialog(dlg); ta.focus(); ta.setSelectionRange(0, 0); ta.scrollTop = 0;   // a large editor, not a question
  });
}

/** v2.7.7: a spinner on the button while `fn` runs (the label keeps its place, so nothing jumps). */
export async function working(button, fn) {
  button?.classList.add('is-working'); button?.setAttribute('aria-busy', 'true');
  try { return await fn(); } finally { button?.classList.remove('is-working'); button?.removeAttribute('aria-busy'); }
}

const NO_PICTURE = 'The picture did not load yet. A screenshot service can take a moment.';
/** v2.7.5: "this is what was found": a few facts and a picture before anything is saved. v2.7.6.1: `blur` keeps a sensitive picture blurred until "Show".
 *  v2.7.7 (owner): `more` = further facts behind "See more" (the window keeps its height and scrolls); `seconds` = the save button counts down and saves by itself unless cancelled
 *  (opening "See more" stops the count, so nothing is saved while it is being read; it also waits while the tab is hidden); `save` runs while the window stays open with a spinner, and a
 *  press beside the window does nothing. Resolves true after a save, false when cancelled. */
export function askPreview({ title, rows = [], more = [], image = '', action = 'Save', blur = false, seconds = 0, save = null }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'adm-dlg is-editor is-preview', 'aria-label': title }); let done = false, saving = false, timer = 0, left = seconds * 1000;
    const veiled = blur && !isMediaShown();
    const img = image ? h('img', { class: ['adm-dlg-img', veiled && 'is-veiled'], src: image, alt: 'Picture found', referrerpolicy: 'no-referrer' }) : null;
    let media = img;
    if (img && veiled) {
      const open = h('button', { type: 'button', class: 'adm-veil-b', on: { click: () => { img.classList.remove('is-veiled'); open.remove(); } } }, ic('eye', 16), h('span', { text: 'Show' }));
      media = h('div', { class: 'adm-veil' }, img, open);
      img.addEventListener('error', () => { open.remove(); img.replaceWith(h('p', { class: 'adm-fine', text: NO_PICTURE })); }, { once: true });
    } else img?.addEventListener('error', () => img.replaceWith(h('p', { class: 'adm-fine', text: NO_PICTURE })), { once: true });

    const pairs = (list) => list.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: String(v) })]);
    const facts = h('dl', { class: 'adm-dlg-facts' }, ...pairs(rows));
    const moreBtn = more.length ? h('button', { type: 'button', class: 'adm-link adm-more', text: `See more (${more.length})`, 'aria-expanded': 'false' }) : null;
    const body = h('div', { class: 'adm-dlg-body' }, ...[media, facts, moreBtn].filter(Boolean));

    const label = h('span', { text: action }), go = btn('', { kind: 'main' }), no = btn('Cancel', { kind: 'quiet' });
    go.classList.add('adm-count'); go.append(label);
    const stop = () => { clearInterval(timer); timer = 0; left = 0; go.classList.remove('is-counting'); label.textContent = action; };
    const submit = async () => {
      if (saving) return; stop();
      if (!save) { done = true; dlg.close(); return; }
      saving = true; go.disabled = no.disabled = true;
      try { await working(go, save); done = true; dlg.close(); }
      catch (e) { flash(say(e && e.code), true); go.disabled = no.disabled = false; }
      finally { saving = false; }
    };
    go.addEventListener('click', submit); no.addEventListener('click', () => dlg.close());
    moreBtn?.addEventListener('click', () => {
      body.style.height = `${body.offsetHeight}px`;   // the window must not grow: the new facts are reached by scrolling
      facts.append(...pairs(more)); moreBtn.remove(); if (timer) stop(); body.tabIndex = -1; body.focus({ preventScroll: true });
    });
    dlg.addEventListener('cancel', (e) => { if (saving) e.preventDefault(); });
    dlg.addEventListener('close', () => { clearInterval(timer); dlg.remove(); resolve(done); });
    dlg.append(h('h2', { class: 'adm-dlg-t', text: title }), body, h('div', { class: 'adm-dlg-row' }, no, go));
    openDialog(dlg, { outside: false }); go.focus({ preventScroll: true });
    if (seconds > 0) {
      const tick = () => { label.textContent = `${action} · ${Math.ceil(left / 1000)}s`; };
      go.classList.add('is-counting'); go.style.setProperty('--count', `${seconds}s`); tick();
      let at = Date.now();
      timer = setInterval(() => {
        const now = Date.now(), gone = now - at; at = now;
        const hidden = document.hidden; go.classList.toggle('is-paused', hidden); if (hidden) return;
        left -= gone; if (left <= 0) submit(); else tick();
      }, 100);
    }
  });
}

/* v2.7.8 (owner): work that must not be cut off by leaving. The browser asks before a reload or a closed tab, the panel before a page switch. */
const holds = new Set();
const warnUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
/** Marks work in progress. -> release(). `why` is shown when somebody wants to leave. */
export function hold(why) {
  const h0 = { why }; holds.add(h0); window.addEventListener('beforeunload', warnUnload);
  return () => { holds.delete(h0); if (!holds.size) window.removeEventListener('beforeunload', warnUnload); };
}
export async function guarded(why, fn) { const release = hold(why); try { return await fn(); } finally { release(); } }
/** True when nothing is running, or the person says to leave anyway (the browser's own question). */
export const mayLeave = () => !holds.size || window.confirm(`${[...holds][0].why}\n\nLeave this page anyway?`);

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

/** One choice out of a few, as rows that can all be seen (a dropdown list cannot open above a dialog, and two or three rows need none). */
export function choice(options, value = options[0][0], label = 'Choose') {
  let cur = value;
  const el = h('div', { class: 'adm-choice', role: 'radiogroup', 'aria-label': label }, ...options.map(([v, l]) => h('button', { type: 'button', role: 'radio', class: 'adm-choice-b', 'aria-checked': String(v === cur), on: { click: (e) => { cur = v; for (const b of el.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); } } }, h('i', { 'aria-hidden': 'true' }), h('span', { text: l }))));
  return { el, get value() { return cur; } };
}
/** The app's dropdown (ui/select.js) for pages. */
export const dropdown = (options, value, onChange, label) => createSelect({ options: options.map(([v, l]) => ({ value: String(v), label: String(l) })), value: String(value), onChange, label, align: 'end' });

/** A small dialog with a few fields (text / email / choice). Resolves { name: value } or null. `pin` also asks the admin PIN again and adds it as `pin`. */
export function askFields({ title, text = '', fields, action = 'Save', pin = false, danger = false, check = null }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'adm-dlg', 'aria-label': title }), inputs = {};
    const nodes = fields.map((f) => {
      if (f.options) { const c = choice(f.options, f.value !== undefined ? f.value : f.options[0][0], f.label); inputs[f.name] = c; return h('div', { class: 'adm-field' }, h('span', { class: 'adm-flabel', text: f.label }), c.el); }
      const el = f.pin ? pinInput(f.label) : h('input', { class: 'adm-in', type: f.type || 'text', placeholder: f.placeholder || '', autocomplete: 'off', 'aria-label': f.label });
      if (f.value !== undefined) el.value = f.value; inputs[f.name] = el; return field(f.label, el, f.hint);
    });
    const code = pin ? pinInput() : null, go = btn(action, { kind: danger ? 'danger' : 'main' }), no = btn('Cancel', { kind: 'quiet' });
    let out = null;
    const wrong = h('p', { class: 'adm-dlg-err', role: 'alert', hidden: true });
    go.addEventListener('click', () => {
      const v = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, String(el.value).trim()]));
      const why = check ? check(v) : '';   // v2.7.9: refuse here, before anything is sent
      if (why) { wrong.textContent = why; wrong.hidden = false; return; }
      out = v; if (code) out.pin = code.value; dlg.close();
    });
    no.addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
    submitOnEnter(dlg, go);
    dlg.append(h('h2', { class: 'adm-dlg-t', text: title }), text ? h('p', { class: 'adm-dlg-p', text }) : null, ...nodes, code && field('Admin PIN, to be sure it is you', code), wrong, h('div', { class: 'adm-dlg-row' }, no, go));
    openDialog(dlg); const first = Object.values(inputs)[0]; (first && first.focus ? first : go).focus({ preventScroll: true });
  });
}
