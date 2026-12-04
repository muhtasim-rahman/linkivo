/**
 * Linkivo — js/features/library/tag-field.js  (v2.6.6, owner request)
 * Purpose: ONE tag editor for every place that adds or changes tags (Add tags, Edit tags, the Edit link sheet). Tags are badges inside one box:
 *          type a tag and press Enter (or a comma) and it becomes a badge with a close icon on its right; press the badge to change it (it moves back into the
 *          input), press the close icon to remove it. Text still in the input when the box loses focus or is saved also becomes a badge, so nothing typed is lost.
 *          The rules (30 characters, no duplicates, 200 characters in all) are the same as everywhere else (normalizeTags).
 * API: createTagField({ tags?: string[], placeholder? }) -> { el, tags() -> string[], focus() }     openTagSheet({ title, tags?, confirmLabel? }) -> Promise<string[] | null>
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { openSheet } from '../../ui/sheet.js';
import { normalizeTags } from './link-actions.js';

export const splitTags = (text) => normalizeTags(text).split(',').filter(Boolean);

export function createTagField({ tags = [], placeholder = 'Type a tag, press Enter' } = {}) {
  let list = splitTags((tags || []).join(','));
  const input = h('input', { class: 'tagf-in', type: 'text', maxlength: '30', 'aria-label': 'New tag', placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done' });
  const box = h('div', { class: 'tagf', role: 'group', 'aria-label': 'Tags' });
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  // the typed text becomes badge(s); a tag that is already there is not added twice (the whole list keeps the 200 character cap of normalizeTags)
  const commit = () => {
    const add = splitTags(input.value); input.value = '';
    if (!add.length) return false;
    list = splitTags([...list, ...add.filter((t) => !list.some((x) => same(x, t)))].join(','));
    paint(); return true;
  };
  const chip = (t, i) => h('span', { class: 'tagf-chip' },
    h('button', { type: 'button', class: 'tagf-t', 'aria-label': `Change tag ${t}`, text: t, on: { click: () => { commit(); const at = list.findIndex((x) => same(x, t)); if (at < 0) return; const [cur] = list.splice(at, 1); paint(); input.value = cur; input.focus(); input.select(); } } }),
    h('button', { type: 'button', class: 'tagf-x', 'aria-label': `Remove tag ${t}`, on: { click: () => { list.splice(i, 1); paint(); input.focus(); } } }, icon('close', { size: 12 })));
  function paint() { box.replaceChildren(...list.map(chip), input); }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); if (e.key === 'Enter' && !input.value.trim()) { input.dispatchEvent(new CustomEvent('tagf:done', { bubbles: true })); return; } commit(); }
    else if (e.key === 'Backspace' && !input.value && list.length) { const last = list.pop(); paint(); input.value = last; input.focus(); }   // Backspace on an empty box takes the last badge back for editing
  });
  input.addEventListener('blur', () => { commit(); });
  box.addEventListener('click', (e) => { if (e.target === box) input.focus(); });
  paint();
  return { el: box, tags: () => { commit(); return [...list]; }, focus: () => input.focus() };
}

/** The one tag popup. Resolves with the tag list (possibly empty) when saved, or null when cancelled. */
export function openTagSheet({ title = 'Tags', tags = [], confirmLabel = 'Save', hint = 'Type a tag and press Enter. Press a tag to change it.' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const field = createTagField({ tags });
    const sheet = openSheet({
      title, body: h('div', { class: 'form' }, field.el, h('p', { class: 'help', text: hint })),
      actions: [{ label: 'Cancel', variant: 'quiet' }, { label: confirmLabel, variant: 'primary', onClick: () => { result = field.tags(); return true; } }],
      onClose: () => resolve(result)
    });
    // Enter on an EMPTY input means "I am done": it saves
    field.el.addEventListener('tagf:done', () => { result = field.tags(); sheet.close(); });
    setTimeout(() => field.focus(), 60);
  });
}
