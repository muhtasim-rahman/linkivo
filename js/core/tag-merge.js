/**
 * Linkivo — js/core/tag-merge.js  (v2.7.2)
 * Purpose: page keywords (the `kw` a metadata fetch finds) become the link's own, editable tags (owner v2.7.2: "the original tags should be in the Tags field, filled when the data is fetched").
 * API: splitTags(text) -> string[]   mergeTags(existing, more, { max = 200 }) -> string   (de-duplicated ignoring case, each tag at most 40 characters, the whole text at most `max`)
 *      tagsForEdit(link) -> string   the tags an edit popup starts with: the link's own tags, else the keywords its page declared (older links fetched before v2.7.2)
 */
export const splitTags = (text) => String(Array.isArray(text) ? text.join(',') : text || '').split(',').map((t) => t.trim().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean);
export function mergeTags(existing, more, { max = 200 } = {}) {
  const seen = new Set(), out = []; let len = 0;
  for (const t of [...splitTags(existing), ...splitTags(more)]) {
    const k = t.toLowerCase(); if (seen.has(k)) continue;
    const add = (out.length ? 2 : 0) + t.length; if (len + add > max) continue;
    seen.add(k); out.push(t); len += add;
  }
  return out.join(', ');
}
export const tagsForEdit = (l) => (l && l.tags ? String(l.tags) : l && l.kw ? mergeTags('', l.kw) : '');
