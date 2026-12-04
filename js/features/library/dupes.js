/**
 * Linkivo — js/features/library/dupes.js  (v2.6.6, owner item 13)
 * Purpose: finding duplicate links. Two links are duplicates when their addresses are the same after the usual clean-up (dedupeKey: case, www, tracking parameters, trailing slash...).
 *          The scan looks only at the links of the folders the person picked. Pure functions, no DOM, no engine: the page passes plain arrays.
 * API: findDuplicateGroups(links, { fids? }) -> [{ key, links: [link, ...] }]   (groups of 2 or more, the biggest first)
 *      scoreLink(link) -> number      bestOf(group) -> link      autoSelect(groups) -> Set<id>  (every link that is NOT the best of its group = the ones to remove)
 */
import { dedupeKey } from '../../core/url-tools.js';

/** Higher = more worth keeping. Pinned and favourite links first, then ones the person has worked on (title, tags, note), then read-later. */
export function scoreLink(l) {
  return (l.pn ? 8 : 0) + (l.fv ? 4 : 0) + (l.rl ? 1 : 0) + (l.title ? 1 : 0) + (l.tags ? 1 : 0) + (l.desc ? 1 : 0) + (l.pt != null ? 0.5 : 0);
}

/** The link to keep: the best score; on a tie the OLDEST one (it was saved first). */
export function bestOf(group) {
  const list = Array.isArray(group) ? group : group.links;
  return [...list].sort((a, b) => scoreLink(b) - scoreLink(a) || (a.ts || 0) - (b.ts || 0) || String(a.id).localeCompare(String(b.id)))[0];
}

export function findDuplicateGroups(links, { fids = null } = {}) {
  const only = fids ? new Set(fids) : null, by = new Map();
  for (const l of links || []) {
    if (!l || l.del || (only && !only.has(l.fid))) continue;
    const key = dedupeKey(l.url); if (!key) continue;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(l);
  }
  return [...by].filter(([, v]) => v.length > 1).map(([key, v]) => ({ key, links: v })).sort((a, b) => b.links.length - a.links.length || a.key.localeCompare(b.key));
}

export function autoSelect(groups) {
  const out = new Set();
  for (const g of groups) { const keep = bestOf(g); for (const l of g.links) if (l.id !== keep.id) out.add(l.id); }
  return out;
}
