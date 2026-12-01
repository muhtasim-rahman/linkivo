/**
 * Linkivo — js/features/library/fetch-missing.js  (v2.6.0)
 * Purpose: folder menu "Fetch missing details". "Check links" only asks whether a page is alive; this is the action that reads titles,
 *          descriptions, keywords and pictures (the same 'enrich' job an import starts), but only for links that never had their page data saved.
 *          Why it is separate from Check links: a dead-link check must stay fast and must not change names the user may like.
 * API: runFetchMissing({ engine, queue, ids, title }) -> Promise<void>      runRefreshDetails({ engine, queue, ids, title }) -> Promise<void>   (v2.6.1)
 */
import { toast } from '../../ui/toast.js';
import { plural } from '../../core/format.js';
import { startCheck } from '../check/check-job.js';

export async function runFetchMissing({ engine, queue, ids, title = 'Fetching missing details' }) {
  if (!queue) { toast('Fetching details is not ready yet. Try again in a moment.', { type: 'error' }); return; }
  const live = ids.filter((id) => { const l = engine.getLink(id); return l && !l.del && l.url; });
  if (!live.length) { toast('There are no links to read.'); return; }
  try {
    // onlyMissing: the job itself skips links whose page data is already saved, so pressing this twice never repeats work
    await queue.enqueue({ type: 'enrich', title, params: { ids: live, onlyMissing: true }, chip: true });
    /* v2.6.1: the task chip shows the work, no toast */
  } catch { toast('Could not start. Try again.', { type: 'error' }); }
}

/**
 * v2.6.1 (owner): folder menu "Refresh details". Reads the pages of these links AGAIN (not only the ones with nothing saved), skips the shared master list, and the newest
 * details are written to BOTH places: this account's links and the master list. Titles the person edited by hand are kept (metaPatch respects `tEdit`).
 */
export async function runRefreshDetails({ engine, queue, ids, title = 'Refreshing details' }) {
  if (!queue) { toast('Refreshing is not ready yet. Try again in a moment.', { type: 'error' }); return; }
  const live = ids.filter((id) => { const l = engine.getLink(id); return l && !l.del && l.url; });
  if (!live.length) { toast('There are no links to refresh.'); return; }
  try { await queue.enqueue({ type: 'enrich', title, params: { ids: live, refresh: true }, chip: true }); }
  catch { toast('Could not start. Try again.', { type: 'error' }); }
}

/**
 * v2.6.4 (owner): ONE action "Fetch details" instead of Check links, Fetch missing details and Refresh details. It reads the pages again (titles, descriptions, pictures: what was
 * missing is filled, what changed is updated, hand-edited titles are kept) and then checks which of the links are dead, as one piece of work. The two jobs run one after the other
 * in the queue; the task chip shows them. The older runFetchMissing, runRefreshDetails and runCheck stay in the code (the Details tab and tests use them).
 */
export async function runFetchDetails({ engine, queue, ids, title = 'Fetching details' }) {
  if (!queue) { toast('Fetching details is not ready yet. Try again in a moment.', { type: 'error' }); return; }
  const live = ids.filter((id) => { const l = engine.getLink(id); return l && !l.del && l.url; });
  if (!live.length) { toast('There are no links to read.'); return; }
  try {
    await queue.enqueue({ type: 'enrich', title, params: { ids: live, refresh: true }, chip: true });
    await startCheck({ queue, engine, ids: live, title: 'Checking links' });
  } catch { toast('Could not start. Try again.', { type: 'error' }); }
}
