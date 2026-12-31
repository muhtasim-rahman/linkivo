/**
 * Linkivo — js/features/shell/hold-menu.js  (v2.7.8, owner)
 * Purpose: phones only: holding the Menu button of the bottom bar runs a chosen action (Settings > Behavior > "Hold the Menu button").
 *          A pill shaped ring, the shape of the active tab marker, fills while the finger stays; when it closes, the action runs.
 *          A quick tap opens Menu as before; letting go while the ring is filling cancels.
 * API: attachHoldMenu(item, { router }) -> detach()      HOLD_ACTIONS [{ value, label, admin? }]
 */
import { h } from '../../core/dom.js';
import { prefs } from '../../core/local-prefs.js';
import { isAdminAccount } from '../../core/admin.js';
import { vaultOn, getVault, closeVault } from '../../core/vault.js';
import { openAdminPanel } from '../../ui/admin-entry.js';
import { toast } from '../../ui/toast.js';

export const HOLD_KEY = 'ui.holdMenu';
export const HOLD_ACTIONS = [
  { value: 'none', label: 'Nothing' }, { value: 'profile', label: 'Open Profile' }, { value: 'settings', label: 'Open Settings' },
  { value: 'vault', label: 'Lock or unlock folders' }, { value: 'docs', label: 'Open the help pages' }, { value: 'admin', label: 'Open admin panel', admin: true }
];
const WAIT_MS = 300, FILL_MS = 1700, MOVE_PX = 12, NS = 'http://www.w3.org/2000/svg';

function runAction(action, router) {
  if (action === 'profile') router.navigate('/profile');
  else if (action === 'settings') router.navigate('/settings');
  else if (action === 'docs') location.assign('/docs');
  else if (action === 'admin') { if (isAdminAccount()) openAdminPanel(); }
  else if (action === 'vault') {
    if (!vaultOn()) toast('Locked folders are not set up yet');
    else if (getVault().open && !getVault().quiet) closeVault();
    else import('../vault/vault-unlock.js').then((m) => m.unlockFlow());
  }
}
function ringFor(item, text) {
  const w = Math.max(48, item.clientWidth - 12), H = 42;
  const svg = document.createElementNS(NS, 'svg'), rect = document.createElementNS(NS, 'rect');
  for (const [k, v] of Object.entries({ width: w, height: H, viewBox: `0 0 ${w} ${H}` })) svg.setAttribute(k, v);
  for (const [k, v] of Object.entries({ x: 1.5, y: 1.5, width: w - 3, height: H - 3, rx: (H - 3) / 2, pathLength: 100 })) rect.setAttribute(k, v);
  svg.append(rect);
  return h('span', { class: 'hold-ring', 'aria-hidden': 'true', style: { '--fill': `${FILL_MS}ms` } }, svg, h('span', { class: 'hold-tip', text }));
}

export function attachHoldMenu(item, { router }) {
  let start = null, ring = null, waitT = 0, doneT = 0, eat = false;
  const chosen = () => { const v = prefs.get(HOLD_KEY, 'none'); return HOLD_ACTIONS.find((a) => a.value === v && a.value !== 'none' && (!a.admin || isAdminAccount())) || null; };
  const stop = () => {
    clearTimeout(waitT); clearTimeout(doneT);
    if (ring) { const r = ring; ring = null; eat = true; r.classList.add('is-off'); setTimeout(() => r.remove(), 180); }
    start = null;
  };
  const down = (e) => {
    eat = false;
    const action = chosen();
    item.toggleAttribute('data-hold', !!action && e.pointerType !== 'mouse');
    if (!action || e.pointerType === 'mouse') return;
    start = { x: e.clientX, y: e.clientY };
    waitT = setTimeout(() => {
      ring = ringFor(item, action.label); item.append(ring);
      doneT = setTimeout(() => {
        const r = ring; ring = null; start = null; eat = true;
        r.classList.add('is-done'); setTimeout(() => r.remove(), 320);
        navigator.vibrate?.(18);
        runAction(action.value, router);
      }, FILL_MS);
    }, WAIT_MS);
  };
  const move = (e) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_PX) stop(); };
  const click = (e) => { if (eat) { eat = false; e.preventDefault(); e.stopPropagation(); } };   // the release after a hold is not a tap
  const block = (e) => { if (chosen()) e.preventDefault(); };                                    // no link preview or drag of the phone itself
  item.addEventListener('pointerdown', down); item.addEventListener('pointermove', move);
  item.addEventListener('pointerup', stop); item.addEventListener('pointercancel', stop);
  item.addEventListener('click', click, true); item.addEventListener('contextmenu', block); item.addEventListener('dragstart', block);
  return () => { stop(); item.removeEventListener('pointerdown', down); item.removeEventListener('pointermove', move); item.removeEventListener('pointerup', stop); item.removeEventListener('pointercancel', stop); item.removeEventListener('click', click, true); item.removeEventListener('contextmenu', block); item.removeEventListener('dragstart', block); };
}
