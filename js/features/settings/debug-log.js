/**
 * Linkivo — js/features/settings/debug-log.js  (v2.7.3)
 * Purpose: the Debug log as a view drawn in place (it used to open as a sheet from Settings > Testing > Debug log; the Testing section now lives in the admin panel). Same entries
 *          (core/logger.js getEntries), same Clear and Copy actions, newest first. Errors and warnings are coloured by .debug-log in css/admin/testing.css.
 * API: renderDebugLog() -> Element
 */
import { h } from '../../core/dom.js';
import { toast } from '../../ui/toast.js';
import { getEntries, clear } from '../../core/logger.js';

const lines = () => getEntries().slice().reverse().map((e) => h('div', { class: `l-${e.level}` }, `${new Date(e.t).toLocaleTimeString()} ${e.level.toUpperCase()} [${e.scope}] ${e.message}${e.data ? ' ' + JSON.stringify(e.data) : ''}`));

export function renderDebugLog() {
  const empty = () => h('div', { class: 'help', text: 'No entries yet.' });
  const list = h('div', { class: 'debug-log', role: 'log', 'aria-label': 'Debug log' }, ...lines());
  if (!list.childNodes.length) list.append(empty());
  const refresh = () => { const l = lines(); list.replaceChildren(...(l.length ? l : [empty()])); };
  const btn = (text, fn) => h('button', { type: 'button', class: 'btn btn-sm', text, on: { click: fn } });
  return h('div', { class: 'dbg' },
    h('div', { class: 'mt-line' }, btn('Refresh', refresh), btn('Clear', () => { clear(); refresh(); }),
      btn('Copy', async () => { try { await navigator.clipboard.writeText(list.innerText); toast('Log copied.'); } catch { toast('Could not copy.', { type: 'error' }); } })),
    list);
}
