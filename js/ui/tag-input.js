/**
 * Linkivo — js/ui/tag-input.js  (v2.6.7)
 * Purpose: ONE tag editor for every place that edits tags (Add tags, Edit tags, Edit link). Owner: "all tag fields in one popup style; after a tag + Enter it becomes a
 *          badge with a close icon on its right; a tap on the badge edits it; everything inside one area".
 * Behaviour: Enter, comma or semicolon turns the typed text into a badge (a pasted list is split). Backspace on an empty field removes the last badge. A tap on a badge's text edits it
 *            in place (Enter or leaving the field saves; an empty text removes it; Esc cancels). Same tag twice (any case) is ignored. A tag is at most 30 characters and all tags together at
 *            most 200 (the same limits as normalizeTags in library/link-actions.js).
 * API: splitTags(text) -> string[]   (pure)      createTagInput({ value, placeholder, label, onChange }) -> { el, tags(), getValue(), commit(), focus(), setTags(list) }
 */
import { h } from '../core/dom.js';
import { icon } from './icons.js';

export const TAG_MAX_LEN = 30, TAG_TOTAL = 200;
const clean = (t) => String(t || '').trim().replace(/\s+/g, ' ').slice(0, TAG_MAX_LEN);

/** "a, b;c\nd" -> ['a','b','c','d'] (trimmed, cut to 30 characters, no empty parts, no repeats ignoring case). Pure. */
export function splitTags(text) {
  const seen = new Set(), out = [];
  for (const raw of String(text || '').split(/[,\n;]/)) { const v = clean(raw); if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); } }
  return out;
}

export function createTagInput({ value = '', placeholder = 'Type a tag and press Enter', label = 'Tags', onChange = null } = {}) {
  let list = splitTags(value);
  const input = h('input', { class: 'tagin-in', type: 'text', placeholder, 'aria-label': `${label}: add a tag`, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', maxlength: String(TAG_MAX_LEN * 4) });
  const note = h('span', { class: 'tagin-note', role: 'status', 'aria-live': 'polite' });
  const el = h('div', { class: 'tagin', role: 'group', 'aria-label': label }, input);
  const changed = () => { if (onChange) onChange(list.slice()); };
  const room = (extra) => [...list, extra].join(',').length <= TAG_TOTAL;
  const say = (m) => { note.textContent = m; };

  /** Adds the tags found in `text`; returns how many were added. */
  function add(text) {
    let n = 0;
    for (const t of splitTags(text)) {
      if (list.some((x) => x.toLowerCase() === t.toLowerCase())) continue;
      if (!room(t)) { say('No more room for tags.'); break; }
      list.push(t); n++;
    }
    if (n) { say(''); paint(); changed(); }
    return n;
  }
  function remove(i) { const [gone] = list.splice(i, 1); say(''); paint(); changed(); input.focus({ preventScroll: true }); return gone; }
  function edit(i, chip) {
    const old = list[i]; if (old == null) return;
    const ed = h('input', { class: 'tagin-edit', type: 'text', value: old, maxlength: String(TAG_MAX_LEN), placeholder: 'Tag', 'aria-label': `Edit tag ${old}`, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done' });
    ed.style.width = `${Math.max(4, old.length + 1)}ch`;
    let closed = false;
    const finish = (save) => {
      if (closed) return; closed = true;
      const v = clean(ed.value);
      if (save) {
        if (!v) list.splice(i, 1);
        else if (v.toLowerCase() !== old.toLowerCase() && list.some((x, k) => k !== i && x.toLowerCase() === v.toLowerCase())) list.splice(i, 1);   // it became a repeat: keep one
        else if (room(v) || v.length <= old.length) list[i] = v;
        else say('No more room for tags.');
      }
      paint(); if (save) changed(); input.focus({ preventScroll: true });
    };
    ed.addEventListener('input', () => { ed.style.width = `${Math.max(4, ed.value.length + 1)}ch`; });
    ed.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
    ed.addEventListener('blur', () => finish(true));
    chip.replaceChildren(ed); chip.classList.add('is-editing'); ed.focus(); ed.select();
  }
  function paint() {
    for (const c of [...el.querySelectorAll('.tagin-chip')]) c.remove();
    list.forEach((t, i) => {
      const chip = h('span', { class: 'tagin-chip' },
        h('button', { type: 'button', class: 'tagin-t', 'aria-label': `Edit tag ${t}`, on: { click: () => edit(i, chip) } }, t),
        h('button', { type: 'button', class: 'tagin-x', 'aria-label': `Remove tag ${t}`, on: { click: () => remove(i) } }, icon('close', { size: 14 })));
      el.insertBefore(chip, input);
    });
  }
  const commit = () => { const t = input.value; input.value = ''; return t.trim() ? add(t) : 0; };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
      if (!input.value.trim()) { if (e.key !== 'Enter') e.preventDefault(); return; }   // an empty Enter goes on to the sheet (Save)
      e.preventDefault(); e.stopPropagation(); commit();
    } else if (e.key === 'Backspace' && !input.value && list.length) { e.preventDefault(); remove(list.length - 1); }
  });
  input.addEventListener('input', () => { if (/[,;\n]/.test(input.value)) commit(); });   // a pasted list becomes badges at once
  input.addEventListener('blur', () => { if (input.value.trim()) commit(); });
  el.addEventListener('click', (e) => { if (e.target === el) input.focus(); });   // a tap on the empty area focuses the field
  paint();
  const wrap = h('div', { class: 'tagin-wrap' }, el, note);
  return { el: wrap, field: el, tags: () => list.slice(), getValue: () => { commit(); return list.join(','); }, commit, focus: () => input.focus(), setTags: (l) => { list = splitTags((l || []).join(',')); paint(); changed(); } };
}
