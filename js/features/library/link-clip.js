/**
 * Linkivo — js/features/library/link-clip.js  (v2.6.5)
 * Purpose: owner item 5. Ctrl+C / Ctrl+X on selected links remember them here; Ctrl+V in another folder page pastes them (copy = new links, cut = move).
 *          The "clipboard" lives in memory only (never the system clipboard, so a URL you copied elsewhere is not touched) and ends with a page reload.
 *          A pasted CUT clears it (the links moved once); a pasted COPY stays so it can be pasted into several folders.
 * API: setClip(ids, mode, fromFid)  getClip() -> { ids, mode, from } | null  clearClip()  liveClip(engine) -> clip with only the links that still exist, or null
 */
let clip = null;
export const setClip = (ids, mode, from = null) => { clip = ids && ids.length ? { ids: [...ids], mode: mode === 'cut' ? 'cut' : 'copy', from } : null; return clip; };
export const getClip = () => clip;
export const clearClip = () => { clip = null; };
/** The clip without links that were deleted or purged in the meantime; an empty clip is dropped. */
export function liveClip(engine) {
  if (!clip) return null;
  const ids = clip.ids.filter((id) => { const l = engine.getLink(id); return l && !l.del; });
  if (!ids.length) { clip = null; return null; }
  clip = { ...clip, ids }; return clip;
}
