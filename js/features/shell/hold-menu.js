/**
 * Linkivo — js/features/shell/hold-menu.js  (v2.7.8, owner)
 * Purpose: phones only: holding the Menu button of the bottom bar runs a chosen action (Settings > Behavior > "Hold the Menu button").
 *          A ring fills while the finger stays; when it closes, the action runs. v2.7.9 (owner): the ring is the same 42px circle as the current-tab marker
 *          and sits behind the icon; on the current tab the marker fades away first. About one second in all. Default action: Open Profile.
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
const WAIT_MS = 220, FILL_MS = 800, MOVE_PX = 12, NS = 'http://www.w3.org/2000/svg';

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
  const svg = document.createElementNS(NS, 'svg'), circle = document.createElementNS(NS, 'circle');
  for (const [k, v] of Object.entries({ width: 42, height: 42, viewBox: '0 0 42 42' })) svg.setAttribute(k, v);
  for (const [k, v] of Object.entries({ cx: 21, cy: 21, r: 20, pathLength: 100 })) circle.setAttribute(k, v);
  svg.append(circle);
  return h('span', { class: 'hold-ring', 'aria-hidden': 'true', style: { '--fill': `${FILL_MS}ms` } }, svg, h('span', { class: 'hold-tip', text }));
}

export function attachHoldMenu(item, { router }) {
  const marker = (on) => item.closest('.bar')?.classList.toggle('is-held', on && item.getAttribute('aria-current') === 'page');
  let start = null, ring = null, waitT = 0, doneT = 0, eat = false;
  const chosen = () => { const v = prefs.get(HOLD_KEY, 'profile'); return HOLD_ACTIONS.find((a) => a.value === v && a.value !== 'none' && (!a.admin || isAdminAccount())) || null; };
  const stop = () => {
    clearTimeout(waitT); clearTimeout(doneT); marker(false);
    if (ring) { const r = ring; ring = null; eat = true; r.classList.add('is-off'); setTimeout(() => r.remove(), 180); }
    start = null;
  };
  const down = (e) => {
    eat = false;
    const action = chosen();
    item.toggleAttribute('data-hold', !!action && e.pointerType !== 'mouse');
    if (!action || e.pointerType === 'mouse') return;
    start = { x: e.clientX, y: e.clientY };
    marker(true);   // the current-tab circle leaves while we wait, then the progress ring takes its place
    waitT = setTimeout(() => {
      ring = ringFor(item, action.label); item.append(ring);
      doneT = setTimeout(() => {
        const r = ring; ring = null; start = null; eat = true;
        r.classList.add('is-done'); setTimeout(() => r.remove(), 320);
        marker(false);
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
