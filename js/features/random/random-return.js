/**
 * Linkivo — js/features/random/random-return.js  (v2.6.6, owner)
 * Purpose: "Show in its folder" from the preview INSIDE Random leaves the Random page. When the person comes back with the Back button, Random reopens the SAME preview instead of its start card.
 *          The note is kept in memory only, lasts 30 minutes, is used once, and only a Back / Forward navigation (ctx.pop) takes it; any other way into Random forgets it.
 * API: rememberReturn(lid)   takeReturn(isBack) -> lid | null
 */
const TTL = 30 * 60 * 1000;
let note = null;
export function rememberReturn(lid, now = Date.now()) { note = lid ? { lid, at: now } : null; }
export function takeReturn(isBack, now = Date.now()) {
  const n = note; note = null;   // used once, whatever happens
  return isBack && n && now - n.at < TTL ? n.lid : null;
}
