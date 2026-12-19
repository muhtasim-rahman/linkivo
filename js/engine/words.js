/**
 * Linkivo — js/engine/words.js  (v2.7.2)
 * Purpose: the words of a link's title and description, and the "generated tags" built from them (Random filters, owner v2.7.2): a word counts as a tag only when
 *          at least MIN_LINKS links use it, at most MAX_TAGS are offered, and words that are already real tags are left out. Pure, no DOM.
 * API: STOP   wordsOf(link) -> string[]   generatedTags(links, { exclude: Set, min, max }) -> [[word, linkCount]]   MIN_LINKS  MAX_TAGS
 */
export const MIN_LINKS = 4, MAX_TAGS = 50;
export const STOP = new Set(('the and for with from that this you your are was were has have not but all can will how what why who when about into out one two new more most best top free get got its our their they them his her she him ' +
  'than then also just only over under after before between very much many some any other such each both here there where which while would could should may might been being does did doing done too off its via per use used using video videos watch online full movie movies www com net org http https html php page home site').split(' '));
/** Lower-case words of 3 or more letters or digits (any script), without the stop words, each once. */
export function wordsOf(link) {
  const text = `${link && link.title ? link.title : ''} ${link && link.desc ? link.desc : ''}`.toLowerCase();
  const out = new Set();
  for (const w of text.split(/[^\p{L}\p{N}]+/u)) if (w.length >= 3 && w.length <= 24 && !STOP.has(w) && !/^\d+$/.test(w)) out.add(w);
  return [...out];
}
export function generatedTags(links, { exclude = new Set(), min = MIN_LINKS, max = MAX_TAGS } = {}) {
  const m = new Map();
  for (const l of links) { if (!l || l.del) continue; for (const w of wordsOf(l)) if (!exclude.has(w)) m.set(w, (m.get(w) || 0) + 1); }
  return [...m.entries()].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max);
}
