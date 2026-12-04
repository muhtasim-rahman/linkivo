/**
 * Linkivo — js/features/import/import-progress.js  (v2.2.0, v2.2.2)
 * Purpose: the details sheet of a background job (import, restore, title fetch): progress bar, speed and time left, counters, the links being
 *          saved right now, Pause / Resume / Stop / Retry, Minimize (the task chip keeps showing it), and after an import: Undo and Open folder.
 *          The task chip calls openJobDetails() when tapped.
 * v2.2.2: when the popup is opened right after an import starts (autoClose: true) and the job finishes while it is open, a 10 second
 *          countdown sits inside the Close button as "Close (10)" and the popup closes by itself. A popup opened later from the list of recent imports never closes alone.
 * API: openJobDetails({ queue, engine, router?, jobId, autoClose? }) -> sheet api | null      etaText(done, total, startedAt, now) -> string      AUTO_CLOSE_S
 */
import { h } from '../../core/dom.js';
import { loadCss } from '../../core/css-loader.js';
import { openSheet } from '../../ui/sheet.js';
import { toast } from '../../ui/toast.js';
import { confirmDialog } from '../../ui/confirm.js';
import { plural } from '../../core/format.js';
import { undoImport } from './import-job.js';

// v2.6.1: this popup is opened from the task chip or a header icon on ANY page, so it must bring its own stylesheet (.jp-* rules live in data.css).
// Starting the load when the module is imported gives it a head start before the first tap; loadCss() loads each file once.
loadCss('/css/pages/data.css');

export function etaText(done, total, startedAt, now = Date.now()) {
  const s = Math.max(1, (now - startedAt) / 1000);
  if (!done || done >= total) return '';
  const rate = done / s, left = Math.ceil((total - done) / rate);
  return `${Math.round(rate)} links/s  \u00b7  about ${left < 60 ? left + ' s' : Math.ceil(left / 60) + ' min'} left`;
}
export const AUTO_CLOSE_S = 3;   // v2.6.2 (owner): the numbers in his message were lost ("stays ... seconds, before it was 9"): ASSUMED 3, the same as the Check links popup. v2.2.4 had 9. One constant, change it here.
const LABEL = { queued: 'Waiting to start', running: 'Working', paused: 'Paused', stopped: 'Stopped', failed: 'Stopped by an error', done: 'Finished' };

export function openJobDetails({ queue, engine, router = null, jobId, autoClose = false }) {
  const first = queue.get(jobId); if (!first) return null;
  const bar = h('div', { class: 'jp-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('i'));
  const state = h('p', { class: 'jp-state', 'aria-live': 'polite' }), eta = h('p', { class: 'help' }), stats = h('div', { class: 'jp-stats' }), live = h('ul', { class: 'jp-live', 'aria-label': 'Links being saved' }), err = h('p', { class: 'help is-error', role: 'alert' }), btns = h('div', { class: 'imp-foot' });
  const body = h('div', { class: 'form jp' }, state, bar, eta, stats, live, err, btns);

  // v2.2.2: countdown. It starts only when this popup SAW the job work and then finish (so a popup opened on an old finished job stays open).
  let sawWork = false, timer = 0, left = 0;
  const countdown = h('span', { class: 'jp-count', 'aria-live': 'off' });
  const stopCount = () => { clearInterval(timer); timer = 0; left = 0; countdown.textContent = ''; };
  const tick = () => { countdown.textContent = `(${left})`; };   // v2.2.3 (owner): the number lives INSIDE the Close button, no separate text
  function startCount() {
    if (!autoClose || timer) return;
    left = AUTO_CLOSE_S; tick();
    timer = setInterval(() => { left--; if (left <= 0) { stopCount(); sheet.close(); } else tick(); }, 1000);
  }

  function render(j) {
    if (j.status === 'running' || j.status === 'queued') sawWork = true;
    if (j.status === 'done' && sawWork) startCount(); else if (j.status !== 'done') stopCount();
    const pct = j.total ? Math.min(100, Math.round((j.done / j.total) * 100)) : j.status === 'done' ? 100 : 0;
    bar.firstChild.style.width = pct + '%'; bar.setAttribute('aria-valuenow', String(pct));
    state.textContent = j.stopping ? 'Stopping...' : `${LABEL[j.status] || j.status}${j.total ? `: ${j.done} of ${j.total} (${pct}%)` : ''}`;   // v2.6.6: Stop answers at once
    eta.textContent = j.status === 'running' && j.startedAt ? etaText(j.done, j.total, j.startedAt) : '';
    err.textContent = j.error || j.note || '';   // v2.6.6: "Stopped by user"
    const s = j.stats;
    stats.replaceChildren(...(s ? [['Saved', s.saved], ['Skipped duplicates', s.skipped], ['Invalid', s.invalid]] : [['Done', j.done], ['Failed', j.failed || 0]]).map(([l, n]) => h('div', { class: 'jp-stat' }, h('strong', { text: String(n) }), h('span', { text: l }))));
    live.replaceChildren(...(j.status === 'running' && j.live ? j.live.map((u) => h('li', { text: u })) : []));
    const b = (label, fn, cls = '') => h('button', { type: 'button', class: ['btn', cls], on: { click: fn } }, label);
    // v2.6.6 (owner): after the question the Stop button turns into a loading button (spinner, "Stopping...", disabled) until the job has really ended
    const stopBtn = (job) => { const sb = b(job.stopping ? 'Stopping...' : 'Stop', async () => { if (sb.disabled) return; if (await confirmDialog({ title: 'Stop this import?', message: 'Links already saved stay. You can undo them afterwards.', confirmLabel: 'Stop', danger: true })) { sb.disabled = true; sb.classList.add('is-loading'); sb.textContent = 'Stopping...'; queue.stop(job.id); } }); if (job.stopping) { sb.disabled = true; sb.classList.add('is-loading'); } return sb; };
    const items = [];
    if (j.status === 'running') items.push(b('Pause', () => queue.pause(j.id)), stopBtn(j), b('Minimize', () => sheet.close(), 'btn-primary'));
    else if (j.status === 'paused' || j.status === 'queued') items.push(b('Resume', () => queue.resume(j.id), 'btn-primary'), b('Stop', () => queue.stop(j.id)), b('Minimize', () => sheet.close()));
    else {
      if ((j.status === 'failed' || j.status === 'stopped') && j.type !== 'enrich') items.push(b('Retry', () => queue.retry(j.id), 'btn-primary'));
      if (j.type === 'import' && (j.status === 'done' || j.status === 'stopped' || j.status === 'failed') && j.params?.imp && engine.linksOfImport(j.params.imp).length) items.push(b('Undo import', async () => { const n = await undoImport(engine, j.params.imp); toast(`Moved ${plural(n, 'link')} to the Recycle Bin.`); sheet.close(); }));
      if (j.status === 'done' && j.params?.fid && router && engine.getFolder(j.params.fid)) items.push(b('Open folder', () => { sheet.close(); router.navigate(`/folder/${j.params.fid}`); }, 'btn-primary'));
      items.push(h('button', { type: 'button', class: 'btn jp-close', on: { click: () => sheet.close() } }, 'Close', countdown));   // v2.2.3: "Close (10)"
    }
    btns.replaceChildren(...items);
  }
  const off = queue.subscribe((j) => { if (j.id === jobId) render(j); });
  const sheet = openSheet({ title: first.title || 'Task', wide: false, body, actions: [], onClose: () => { off(); stopCount(); } });
  render(first);
  return sheet;
}
