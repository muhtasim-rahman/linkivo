/**
 * Linkivo — js/features/import/import-page.js  (v2.2.1, v2.2.2)
 * Purpose: /import — the Import page. v2.2.0 opened a popup from here; since v2.2.1 the whole import form (import-form.js) IS the page: paste or add files,
 *          see the links that were found, switch domains on and off, pick the folder and import. The action bar stays fixed at the bottom
 *          (above the keyboard while typing). Below the form: recent imports and background tasks with their details. Files dropped anywhere on the
 *          page are added to the form. /import?fid=<folder> preselects a folder (phones are sent here by "Import links here").
 * Page module: mount(container, ctx) -> unmount
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { emptyState } from '../../ui/empty-state.js';
import { mountDock } from '../../ui/dock.js';
import { loadCss } from '../../core/css-loader.js';
import { getEngine, getQueue, getImportLog } from '../../core/app-data.js';
import { confirmDialog } from '../../ui/confirm.js';
import { plural, relativeTime } from '../../core/format.js';
import { settingsShortcut } from '../../ui/settings-shortcut.js';
import { createImportForm, takeFiles, takeText } from './import-form.js';
import { openJobDetails } from './import-progress.js';

const STATUS = { queued: 'Waiting', running: 'Working', paused: 'Paused', stopped: 'Stopped', failed: 'Failed', done: 'Finished' };

export async function mount(container, ctx) {
  if (!getEngine()) { container.appendChild(h('div', { class: 'page' }, emptyState({ art: 'lost', title: 'Your data is not ready', text: 'Wait a moment and try again, or reload the app.', actions: [{ label: 'Open library', href: '/library', primary: true }] }))); return () => {}; }
  await loadCss('/css/pages/data.css');
  const engine = getEngine(), queue = getQueue(), router = ctx.router;
  const page = h('div', { class: 'page imp-page page-enter has-dock' }); container.appendChild(page);
  const form = createImportForm({ engine, router, fid: ctx.query.fid || null, files: takeFiles(), text: takeText() });
  const list = h('div', { class: 'imp-jobs', role: 'list' });
  const clearBtn = h('button', { type: 'button', class: 'btn btn-sm', hidden: true, on: { click: clearAll } }, 'Clear all');   // v2.2.2
  // v2.4.3 (owner): the header carries the settings icon every other page has
  page.append(
    h('header', { class: 'page-head is-stack' }, h('div', { class: 'imp-headrow' }, h('h1', { class: 'page-title', text: 'Import links' }), settingsShortcut('data', 'Import settings')), h('p', { class: 'page-sub', text: 'Paste text or add files. Linkivo finds every link, skips duplicates and saves them. Keep Linkivo open while it works; an unfinished import carries on the next time you open the app.' })),
    form.el,
    h('section', { 'aria-labelledby': 'imp-recent' }, h('div', { class: 'imp-h2-row' }, h('h2', { class: 'imp-h2 is-inline', id: 'imp-recent', text: 'Recent imports' }), clearBtn), list));
  const removeDock = mountDock(form.dockEl);
  form.onStarted((job) => { form.reset(); openJobDetails({ queue, engine, router, jobId: job.id, autoClose: true }); });

  // v2.2.2: the list comes from the import log: local jobs plus the records other devices saved to the account (guests: local jobs only).
  const ilog = getImportLog();
  const FINAL = ['done', 'stopped', 'failed'];
  async function clearAll() {
    if (!(await confirmDialog({ title: 'Clear recent imports?', message: 'The list is emptied on this account. Imported links stay in your library.', confirmLabel: 'Clear all', danger: true }))) return;
    await ilog?.clearAll();
  }
  // v2.6.6 (owner): Recent imports lists only entries that have details (a job of this device, or a record with counts), 10 at first and "Show more" adds 15 each time.
  //   Entries older than 3 days are removed by themselves (Settings > Data > Auto delete recent imports, now on by default).
  let shown = 10; const moreBtn = h('button', { type: 'button', class: 'btn btn-sm imp-more', on: { click: () => { shown += 15; renderJobs(); } } }, 'Show more');
  const hasDetails = (j) => !!j.local || Number(j.total) > 0;
  function renderJobs() {
    const all = (ilog ? ilog.list() : []).filter(hasDetails), rows = all.slice(0, shown);
    clearBtn.hidden = !all.some((r) => FINAL.includes(r.status));
    if (!rows.length) { list.replaceChildren(h('p', { class: 'help imp-none', text: 'Nothing imported yet. Your imports and title fetches will be listed here.' })); return; }
    moreBtn.hidden = all.length <= shown; moreBtn.textContent = `Show more (${Math.min(15, all.length - shown)} more)`;
    list.replaceChildren(...rows.map((j) => h('div', { class: 'imp-job', role: 'listitem' }, icon(j.type === 'enrich' ? 'refresh' : 'import', { size: 20 }),
      h('span', { class: 'ltext' }, h('span', { class: 'ltitle', text: j.title || 'Task' }), h('span', { class: 'lsub', text: `${STATUS[j.status] || j.status}${j.total ? `  \u00b7  ${plural(j.done, 'item')} of ${j.total}` : ''}  \u00b7  ${relativeTime(j.createdAt)}` })),
      j.local && h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => openJobDetails({ queue, engine, router, jobId: j.id }) } }, 'Details'),
      FINAL.includes(j.status) && h('button', { type: 'button', class: 'btn-icon is-sm', 'aria-label': 'Remove from the list', on: { click: () => ilog.remove(j.id) } }, icon('close', { size: 16 })))), moreBtn);
  }
  const offJob = queue.subscribe(() => renderJobs()), offRem = queue.onRemoved(() => renderJobs()), offLog = ilog?.subscribe(() => renderJobs());
  renderJobs();
  ilog?.purgeOld?.().catch(() => {});   // v2.2.3: "Auto delete recent imports" (setting, off by default)

  const over = (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); page.classList.add('is-over'); } };
  const leave = () => page.classList.remove('is-over');
  const drop = (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); leave(); form.addFiles(e.dataTransfer.files); } };
  page.addEventListener('dragover', over); page.addEventListener('dragleave', leave); page.addEventListener('drop', drop);
  // v2.2.3 (owner): the form's own drop zone stops the event, so the page never saw the drop and kept its highlight (accent tint on the input card)
  // for good. A capture listener sees every drop first, and a drag that ends elsewhere clears it too.
  page.addEventListener('drop', leave, true); window.addEventListener('dragend', leave); window.addEventListener('drop', leave);
  setTimeout(() => form.focus(), 80);
  return () => { offJob(); offRem?.(); offLog?.(); removeDock(); form.destroy(); window.removeEventListener('dragend', leave); window.removeEventListener('drop', leave); };
}
