/**
 * Linkivo — js/features/vault/unlock-card.js  (v2.5.3)
 * Purpose: the "Locked folders" card (mobile Menu under the profile, wide Settings under the install card, and Profile). v2.7.7 (owner): always there once folder lock is set up:
 *          "Unlock" opens the code popup, "Lock now" closes the folders again.
 * API: unlockCard() -> Element (redraws itself on lock and vault changes)
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { toast } from '../../ui/toast.js';
import { subscribeLock } from '../../core/lock.js';
import { vaultOn, getVault, subscribeVault, closeVault } from '../../core/vault.js';
import { remainingText, unlockFlow } from './vault-unlock.js';

export function unlockCard() {
  const box = h('div', { class: 'vault-card-box' });
  let tick = 0;
  /* v2.7.7 (owner): with folder lock set up this card is the way in (the search box no longer unlocks). A plain row like its neighbours: Unlock while locked, Lock now while open. */
  function draw() {
    clearInterval(tick);
    const v = getVault(), open = !!v.open && !v.quiet;
    if (!vaultOn()) { box.replaceChildren(); box.hidden = true; return; }
    box.hidden = false;
    const desc = h('span', { class: 'row-desc', text: open ? remainingText() : 'Hidden until you enter your code.' });
    box.replaceChildren(h('div', { class: ['binrow', 'vault-card', open && 'is-open'] },
      h('span', { class: ['binrow-ic', open ? 'is-accent' : 'is-plain'] }, icon(open ? 'unlock' : 'lock', { size: 20 })),
      h('span', { class: 'row-main' }, h('span', { class: 'row-label', text: open ? 'Locked folders are unlocked' : 'Locked folders' }), desc),
      h('button', { type: 'button', class: 'btn btn-sm', 'aria-haspopup': open ? null : 'dialog', on: { click: async () => { if (open) await closeVault(); else await unlockFlow(); } } }, open ? 'Lock now' : 'Unlock')));
    if (open) tick = setInterval(() => { if (!box.isConnected) clearInterval(tick); else desc.textContent = remainingText(); }, 15000);
  }
  draw();
  let seen = false;
  const redraw = (off) => () => { if (box.isConnected) { seen = true; draw(); } else if (seen) { off(); clearInterval(tick); } else draw(); };
  const a = subscribeLock(redraw(() => a())), b = subscribeVault(redraw(() => b()));
  return box;
}
