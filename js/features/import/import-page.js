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
import { registerDropTarget } from '../../ui/global-drop.js';   // v2.6.9

const STATUS = { queued: 'Waiting', running: 'Working', paused: 'Paused', stopped: 'Stopped', failed: 'Failed', done: 'Finished' };

let activeRefresh = null;   // v2.6.12: the open page's own in-place refresh (pull-to-refresh); the form (typed links, chosen files) is never touched
/** Pull-to-refresh on Import: only the recent imports and tasks are read again; the form keeps everything the user typed. */
export async function refresh() { if (activeRefresh) await activeRefresh(); return true; }

export async function mount(container, ctx) {
  if (!getEngine()) { container.appendChild(h('div', { class: 'page' }, emptyState({ art: 'lost', title: 'Your data is not ready', text: 'Wait a moment and try again, or reload the app.', actions: [{ label: 'Open library', href: '/library', primary: true }] }))); return () => {}; }
  await loadCss('/css/pages/data.css');
  const engine = getEngine(), queue = getQueue(), router = ctx.router;
  const page = h('div', { class: 'page imp-page page-enter has-dock' }); container.appendChild(page);
  const form = createImportForm({ engine, router, fid: ctx.query.fid || null, files: takeFiles(), text: takeText() });
  const list = h('div', { class: 'imp-jobs', role: 'list' });
  const clearBtn = h('button', { type: 'button', class: 'btn btn-sm', hidden: true, on: { click: clearAll } }, 'Clear all');   // v2.2.2
  // v2.6.8 (owner): 10 imports show first, \"Show 15 more\" adds more; only imports that have details are listed (title fetches live in Background jobs)
  let shown = 10;
  const moreBtn = h('button', { type: 'button', class: 'btn btn-sm imp-more', hidden: true, on: { click: () => { shown += 15; renderJobs(); } } });
  // v2.4.3 (owner): the header carries the settings icon every other page has
  page.append(
    h('header', { class: 'page-head is-stack' }, h('div', { class: 'imp-headrow' }, h('h1', { class: 'page-title', text: 'Import links' }), settingsShortcut('data', 'Import settings')), h('p', { class: 'page-sub', text: 'Paste text or add files. Linkivo finds every link, skips duplicates and saves them in the background.' })),
    form.el,
    h('section', { 'aria-labelledby': 'imp-recent' }, h('div', { class: 'imp-h2-row' }, h('h2', { class: 'imp-h2 is-inline', id: 'imp-recent', text: 'Recent imports' }), clearBtn), list, moreBtn));
  const removeDock = mountDock(form.dockEl);
  form.onStarted((job) => { form.reset(); openJobDetails({ queue, engine, router, jobId: job.id, autoClose: true }); });

  // v2.2.2: the list comes from the import log: local jobs plus the records other devices saved to the account (guests: local jobs only).
  const ilog = getImportLog();
  const FINAL = ['done', 'stopped', 'failed'];
  async function clearAll() {
    if (!(await confirmDialog({ title: 'Clear recent imports?', message: 'The list is emptied on this account. Imported links stay in your library.', confirmLabel: 'Clear all', danger: true }))) return;
    await ilog?.clearAll();
  }
  function renderJobs() {
    const all = (ilog ? ilog.list() : []).filter((r) => r.type !== 'enrich' && (r.local || r.total));
    const rows = all.slice(0, shown);
    moreBtn.hidden = all.length <= shown; moreBtn.textContent = `Show ${Math.min(15, all.length - shown)} more`;
    clearBtn.hidden = !all.some((r) => FINAL.includes(r.status));
    if (!rows.length) { list.replaceChildren(h('p', { class: 'help imp-none', text: 'Nothing imported yet. Your imports and title fetches will be listed here.' })); return; }
    list.replaceChildren(...rows.map((j) => h('div', { class: 'imp-job', role: 'listitem' }, icon(j.type === 'enrich' ? 'refresh' : 'import', { size: 20 }),
      h('span', { class: 'ltext' }, h('span', { class: 'ltitle', text: j.title || 'Task' }), h('span', { class: 'lsub', text: `${STATUS[j.status] || j.status}${j.total ? `  \u00b7  ${plural(j.done, 'item')} of ${j.total}` : ''}  \u00b7  ${relativeTime(j.createdAt)}` })),
      j.local && h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => openJobDetails({ queue, engine, router, jobId: j.id }) } }, 'Details'),
      FINAL.includes(j.status) && h('button', { type: 'button', class: 'btn-icon is-sm', 'aria-label': 'Remove from the list', on: { click: () => ilog.remove(j.id) } }, icon('close', { size: 16 })))));
  }
  const offJob = queue.subscribe(() => renderJobs()), offRem = queue.onRemoved(() => renderJobs()), offLog = ilog?.subscribe(() => renderJobs());
  renderJobs(); activeRefresh = async () => { renderJobs(); };
  ilog?.purgeOld?.().catch(() => {});   // v2.2.3: "Auto delete recent imports" (setting, off by default)

  // ! Removed in v2.6.9 (owner: two drop fields, a custom highlight): the page-level dragover / drop handlers and the 'is-over' tint. ONE drop for the whole app now (ui/global-drop.js): a full-page
  //   overlay on every page. On this page it hands the files straight to the form (the Files tab opens by itself); the drop box here is only clicked to choose files.
  const offDrop = registerDropTarget((files) => form.addFiles(files));
  setTimeout(() => form.focus(), 80);
  return () => { activeRefresh = null; offJob(); offRem?.(); offLog?.(); offDrop(); removeDock(); form.destroy(); };
}
