/**
 * Linkivo — js/features/shell/duplicates-card.js  (v2.6.9)
 * Purpose: the "Find duplicates" card on the mobile Menu page (directly under History). It opens the whole-library Duplicate scan (js/features/duplicates/duplicates-page.js).
 * API: duplicatesCard() -> Element
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';

export function duplicatesCard() {
  return h('a', { class: 'binrow', href: '/duplicates' }, h('span', { class: 'binrow-ic is-accent' }, icon('copy', { size: 20 })),
    h('span', { class: 'row-main' }, h('span', { class: 'row-label', text: 'Find duplicates' }), h('span', { class: 'row-desc', text: 'The same link saved twice: keep the best copy, remove the rest.' })), h('span', { class: 'row-end' }, icon('chevron-right')));
}
