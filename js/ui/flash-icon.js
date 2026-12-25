/**
 * Linkivo — js/ui/flash-icon.js  (v2.7.5)
 * Purpose: one "it was copied" answer for every icon button (owner): the icon turns into a green tick for a moment, on the button that was pressed.
 *          Moved here from features/library/link-actions.js so any page can use it.
 * API: flashIcon(el, ms?)   the first icon inside `el` becomes a tick for `ms`, then the old icon is put back (a second press restarts the time)
 *      copyTick(el, text) -> Promise<boolean>   writes the clipboard and flashes `el`; false = the browser refused
 */
import { icon } from './icons.js';

export function flashIcon(el, ms = 1800) {
  if (!el || el.nodeType !== 1) return;
  const svg = el.querySelector(':scope > svg') || el.querySelector('svg'); if (!svg) return;
  if (el.__flash) clearTimeout(el.__flash.t); else { el.__flash = { old: svg, t: 0 }; svg.replaceWith(icon('check', { size: Number(svg.getAttribute('width')) || 20 })); }
  el.classList.add('is-copied');
  el.__flash.t = setTimeout(() => { const f = el.__flash; el.__flash = null; el.classList.remove('is-copied'); const cur = el.querySelector(':scope > svg') || el.querySelector('svg'); if (cur && f) cur.replaceWith(f.old); }, ms);
}

export async function copyTick(el, text) {
  try { await navigator.clipboard.writeText(String(text)); flashIcon(el); return true; } catch { return false; }
}
