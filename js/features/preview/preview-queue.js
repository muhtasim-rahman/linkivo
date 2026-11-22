/**
 * Linkivo — js/features/preview/preview-queue.js  (v2.6.0)
 * Purpose: a Preview opened from a folder can step to the previous and next link of that folder, in the order the folder showed them (its sort, filter and search).
 *          The folder page stores that order here when a row is clicked; the Preview uses it only when it was opened from that same page and the link is in the list,
 *          so a Preview opened from History, Search or a pasted address never shows the arrows.
 * API: setPreviewQueue({ ids, from })   neighbours(lid, from, isLive) -> { prev, next, index, total } | null   clearPreviewQueue()
 */
let queue = null;

/** `from` is the address of the page that holds the list (path and query), exactly as the router reports it. */
export function setPreviewQueue({ ids, from }) { queue = Array.isArray(ids) && ids.length > 1 && from ? { ids: [...ids], from: String(from) } : null; }
export function clearPreviewQueue() { queue = null; }

/** Previous and next link ids around `lid`. `isLive(id)` says whether a link still exists (deleted or moved ones are skipped). Null when there is nothing to step to. */
export function neighbours(lid, from, isLive = () => true) {
  if (!queue || queue.from !== String(from || '')) return null;
  const at = queue.ids.indexOf(lid);
  if (at < 0) return null;
  const live = queue.ids.map((id, i) => ({ id, i })).filter((x) => x.id === lid || isLive(x.id));
  const pos = live.findIndex((x) => x.id === lid);
  if (live.length < 2) return null;
  return { prev: pos > 0 ? live[pos - 1].id : null, next: pos < live.length - 1 ? live[pos + 1].id : null, index: pos + 1, total: live.length };
}
