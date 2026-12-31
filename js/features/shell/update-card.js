/**
 * Linkivo — js/features/shell/update-card.js  (v2.7.8, owner)
 * Purpose: a newer Linkivo is deployed while an older copy is open. One card stays at the bottom until "Update now" is pressed (it has no close button);
 *          the page behind it works as usual, and running jobs go on. Used by the app and the admin panel. Style: css/components/update-card.css (added on first use).
 * API: showUpdateCard(version) -> void
 */
import { h } from '../../core/dom.js';
import { applyUpdate } from '../../core/update.js';
import app from '../../core/app-info.js';

let card = null;
export function showUpdateCard(version) {
  if (card && card.isConnected) { card.querySelector('b').textContent = `Linkivo ${version} is ready`; return; }
  if (!document.querySelector('link[data-upd]')) document.head.append(h('link', { rel: 'stylesheet', href: '/css/components/update-card.css', 'data-upd': '' }));   // loaded only when needed: the first paint stays light
  const note = h('span', { text: `This is ${app.version}. You can keep working until you update.` });
  const go = h('button', { type: 'button', class: 'upd-go', text: 'Update now' });
  go.addEventListener('click', async () => {
    go.disabled = true; go.textContent = 'Updating…';
    if (await applyUpdate()) return;
    go.disabled = false; go.textContent = 'Update now'; note.textContent = 'You are offline. Connect, then press Update again.';
  });
  card = h('aside', { class: 'upd-card', role: 'status', 'aria-label': 'Update available' },
    h('span', { class: 'upd-mark', 'aria-hidden': 'true' }), h('div', { class: 'upd-text' }, h('b', { text: `Linkivo ${version} is ready` }), note), go);
  document.body.append(card);
}
