/**
 * Linkivo — js/features/library/fetch-missing.js  (v2.6.0, v2.6.10)
 * Purpose: the ONE "Fetch details" action of the folder menu, the link menu and bulk bar. It reads the pages (titles, descriptions, keywords, pictures) through the multi-layer chain
 *          (shared master list, the Cloudflare Worker with its engines incl. Google Apps Script, then the device-side rescue) and then checks which of the links are dead.
 * v2.6.10 (owner): the OLD actions are deleted: runFetchMissing ("Fetch missing details", v2.6.0) and runRefreshDetails ("Refresh details", v2.6.1) were left in the code after v2.6.4 merged them into
 *          Fetch details, and nothing used them any more. The Details tab button of the Preview does not use this file at all: it calls preview-meta.js ensureMeta(force) which asks the same chain
 *          (worker-client.js fetchMeta) for that one link; a scan of the code found no other caller of the old functions.
 * API: runFetchDetails({ engine, queue, ids, title }) -> Promise<void>
 */
import { toast } from '../../ui/toast.js';
import { plural } from '../../core/format.js';
import { startCheck } from '../check/check-job.js';

/**
 * v2.6.4 (owner): ONE action "Fetch details" instead of Check links, Fetch missing details and Refresh details. It reads the pages again (titles, descriptions, pictures: what was
 * missing is filled, what changed is updated, hand-edited titles are kept) and then checks which of the links are dead, as one piece of work. The two jobs run one after the other
 * in the queue; the task chip shows them. (v2.6.10: the older runFetchMissing and runRefreshDetails are deleted; runCheck lives in check/check-sheet.js.)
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
