/**
 * Linkivo — js/ui/empty-state.js  (v2.1.2)
 * Purpose: designed empty and error states (every list has one: RULES section 5). The small ring drawings are SVG files
 *          under assets/art, each arranged differently so empty pages do not look copy-pasted.
 * API: emptyState({ art, title, text, actions:[{label, href, onClick, primary}] }) -> Element
 *      renderLoadError(container, retry, error)      isStaleFileError(error)      ART_VARIANTS
 */
import { h } from '../core/dom.js';

// Artwork lives as SVG files in assets/art (RULES section 9) and is painted with the brand gradient through a CSS mask.
export const ART_VARIANTS = ['library', 'import', 'random', 'search', 'menu', 'profile', 'settings', 'lost', 'error'];

function art(variant) {
  const v = ART_VARIANTS.includes(variant) ? variant : 'library';
  return h('span', { class: 'empty-art', 'aria-hidden': 'true', style: { '--art': `url(/assets/art/${v}.svg)` } });
}

export function emptyState({ art: variant = 'library', title, text = '', actions = [] }) {
  return h('section', { class: 'empty' },
    art(variant),
    h('h2', { class: 'empty-title', text: title }),
    text && h('p', { class: 'empty-text', text }),
    actions.length > 0 && h('div', { class: 'empty-actions' }, actions.map((a) => a.href
      ? h('a', { class: ['btn', a.primary && 'btn-primary'], href: a.href, text: a.label })
      : h('button', { type: 'button', class: ['btn', a.primary && 'btn-primary'], text: a.label, on: { click: a.onClick } }))));
}

/** v2.7.2: true for "the app's own files do not fit together" (a half-updated cache): only fresh files can fix that, so the router reloads them once by itself. */
export const isStaleFileError = (e) => !!e && (e.name === 'SyntaxError' || /dynamically imported module|importing a module script failed|does not provide an export|error loading dynamically/i.test(String(e.message || '')));

/** v2.7.2 (owner: the message gave no clue): it now shows what failed (selectable, so it can be sent) and can reload the app's files. */
export function renderLoadError(container, retry, error) {
  const box = emptyState({
    art: 'error', title: 'This page did not load',
    text: 'Try again. If it keeps happening, reload the app files: your saved links stay.',
    actions: [{ label: 'Try again', primary: true, onClick: retry }, { label: 'Reload app files', onClick: () => { import('../core/update.js').then((m) => m.clearCachesAndReload()).catch(() => location.reload()); } }]
  });
  if (error) box.appendChild(h('details', { class: 'empty-why' }, h('summary', { text: 'What went wrong' }), h('code', { text: `${error.name || 'Error'}: ${String(error.message || error).slice(0, 300)}` })));
  container.replaceChildren(h('div', { class: 'page' }, box));
}
