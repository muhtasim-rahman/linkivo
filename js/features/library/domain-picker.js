/**
 * Linkivo — js/features/library/domain-picker.js  (v2.6.5)
 * Purpose: owner item 4. The domain chips of a folder showed only the 24 biggest sites, so most domains could not be chosen. The chips keep the biggest ones
 *          and a last chip "All sites (N)" opens this popup: every domain of the folder with its link count, a search box, tap one to filter by it.
 * API: openDomainPicker({ counts: [[host, n], ...], current?: string|null }) -> Promise<string|null|undefined>   (string = picked, null = "All sites", undefined = closed)
 *      filterDomains(counts, query) -> counts   (pure, tested)
 */
import { h } from '../../core/dom.js';
import { openSheet } from '../../ui/sheet.js';

export const filterDomains = (counts, query) => { const q = String(query || '').trim().toLowerCase(); return q ? counts.filter(([d]) => d.toLowerCase().includes(q)) : counts; };

export function openDomainPicker({ counts, current = null }) {
  return new Promise((resolve) => {
    let answer; // undefined = closed without a choice
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Search sites', 'aria-label': 'Search sites', autocomplete: 'off' });
    const list = h('div', { class: 'dp-list', role: 'listbox', 'aria-label': 'Sites in this folder' });
    const pick = (v) => { answer = v; sheet.close(); };
    const paint = () => {
      const rows = filterDomains(counts, search.value);
      list.replaceChildren(...(rows.length ? rows.map(([d, n]) => h('button', { type: 'button', class: ['dp-row', d === current && 'is-on'], role: 'option', 'aria-selected': String(d === current), on: { click: () => pick(d) } }, h('span', { class: 'dp-d', text: d }), h('span', { class: 'dp-n', text: String(n) }))) : [h('p', { class: 'help', text: 'No site matches.' })]));
    };
    search.addEventListener('input', paint);
    const sheet = openSheet({ title: `All sites (${counts.length})`, body: h('div', { class: 'form dp' }, search, list),
      actions: [{ label: 'Cancel', variant: 'quiet' }, { label: 'Show all sites', variant: 'primary', onClick: () => { answer = null; } }], onClose: () => resolve(answer) });
    paint(); setTimeout(() => search.focus(), 60);
  });
}
