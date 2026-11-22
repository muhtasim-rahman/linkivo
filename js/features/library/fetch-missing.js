/**
 * Linkivo — js/features/library/fetch-missing.js  (v2.6.0)
 * Purpose: folder menu "Fetch missing details". "Check links" only asks whether a page is alive; this is the action that reads titles,
 *          descriptions, keywords and pictures (the same 'enrich' job an import starts), but only for links that never had their page data saved.
 *          Why it is separate from Check links: a dead-link check must stay fast and must not change names the user may like.
 * API: runFetchMissing({ engine, queue, ids, title }) -> Promise<void>
 */
import { toast } from '../../ui/toast.js';
import { plural } from '../../core/format.js';

export async function runFetchMissing({ engine, queue, ids, title = 'Fetching missing details' }) {
  if (!queue) { toast('Fetching details is not ready yet. Try again in a moment.', { type: 'error' }); return; }
  const live = ids.filter((id) => { const l = engine.getLink(id); return l && !l.del && l.url; });
  if (!live.length) { toast('There are no links to read.'); return; }
  try {
    // onlyMissing: the job itself skips links whose page data is already saved, so pressing this twice never repeats work
    await queue.enqueue({ type: 'enrich', title, params: { ids: live, onlyMissing: true }, chip: true });
    toast(`Reading ${plural(live.length, 'link')}. Links that already have their details are skipped.`);
  } catch { toast('Could not start. Try again.', { type: 'error' }); }
}
