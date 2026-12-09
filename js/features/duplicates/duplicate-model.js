/**
 * Linkivo — js/features/duplicates/duplicate-model.js  (v2.6.9)
 * Purpose: the pure logic of the Duplicate scan (DOM-free, unit-tested). "Duplicate" = the same web page saved more than once: two addresses are the same when they normalise to the same
 *          string (http = https, no tracking words, no fragment, sorted query, no trailing slash; core/meta-key.js). Only links inside the folders that are being scanned count, so a copy
 *          in a folder you did not pick is not a duplicate of anything. The scan only ever sees what the engine holds: while the vault is locked, the locked folders are not in memory and
 *          so are NOT scanned; while it is open they are (owner rule). The best copy of each group is chosen automatically (copyScore); the person can pick another.
 * API: dupKey(url) -> string|null      copyScore(link) -> number      findGroups(links, { fids }) -> [{ key, host, links, keep, locked }]
 *      extrasOf(group, keepId) -> link[]      mergePatch(keeper, extras) -> patch ({} when nothing to carry over)      summarize(groups, keepOf) -> { groups, extra }
 *      keyToken(key) / hostToken(host) -> short one-way tokens (used for "Ignore"; see dup-ignore.js)
 *      v2.6.10: KEEP_RULES, SORTS, pickKeep(group, rule, { fid }) -> id (which copy stays: best / first saved / last saved / the one in a folder), sortGroups(groups, sort) -> groups
 */
import { normalizeKeyUrl } from '../../core/meta-key.js';

export const dupKey = (url) => normalizeKeyUrl(url);

/** How good a copy is to KEEP. A locked copy always wins (never leave only an unlocked copy of something the person locked); then favourites, pins, read-later, a real title, higher points. */
export function copyScore(l) {
  let s = 0;
  if (l.lk) s += 1000;
  if (l.fv) s += 40;
  if (l.pn) s += 30;
  if (l.rl) s += 10;
  const t = String(l.title || '').trim();
  if (t && t !== l.url && t !== l.host) s += 6;
  s += Math.min(20, Math.max(0, Number(l.pt ?? 100)) / 50);
  return s;
}
const rank = (a, b) => copyScore(b) - copyScore(a) || (a.ts || 0) - (b.ts || 0) || String(a.id).localeCompare(String(b.id));   // ties: the older one (the original) stays

export function findGroups(links, { fids = null } = {}) {
  const scope = fids ? new Set(fids) : null, by = new Map();
  for (const l of links) {
    if (!l || l.del) continue;
    if (scope && !scope.has(l.fid)) continue;
    const k = dupKey(l.url); if (!k) continue;
    const list = by.get(k); if (list) list.push(l); else by.set(k, [l]);
  }
  const out = [];
  for (const [key, list] of by) {
    if (list.length < 2) continue;
    const ordered = list.slice().sort(rank);
    out.push({ key, host: ordered[0].host || '', links: ordered, keep: ordered[0].id, locked: ordered.some((l) => l.lk) });
  }
  return out.sort((a, b) => b.links.length - a.links.length || String(a.links[0].title || a.key).localeCompare(String(b.links[0].title || b.key)));
}

/** v2.6.10 (owner): ways to choose the copy that stays, for ALL groups at once. `best` is the default (copyScore). A locked copy always stays whatever the rule says (same promise as copyScore). */
export const KEEP_RULES = [['best', 'Best copy'], ['first', 'First saved'], ['last', 'Last saved']];
export function pickKeep(group, rule = 'best', { fid = null } = {}) {
  const all = group.links, pool = group.locked ? all.filter((l) => l.lk) : all;   // `all` is ordered best first, so ties go to the better copy
  const pick = (better) => pool.reduce((a, b) => (better(b, a) ? b : a));
  if (rule === 'first') return pick((b, a) => (b.ts || 0) < (a.ts || 0)).id;
  if (rule === 'last') return pick((b, a) => (b.ts || 0) > (a.ts || 0)).id;
  if (rule === 'folder' && fid) { const here = pool.filter((l) => l.fid === fid); if (here.length) return here[0].id; }
  return group.keep;
}

/** v2.6.10 (owner): how the groups are ordered on the page. Stable; the default `copies` is the order findGroups already returns. */
export const SORTS = [['copies', 'Most copies'], ['new', 'Newest first'], ['old', 'Oldest first'], ['title', 'Title A to Z'], ['site', 'Site A to Z']];
export function sortGroups(groups, sort = 'copies') {
  const top = (g) => Math.max(...g.links.map((l) => l.ts || 0)), low = (g) => Math.min(...g.links.map((l) => l.ts || 0));
  const name = (g) => String(g.links[0].title || g.links[0].host || g.key);
  const by = { new: (a, b) => top(b) - top(a), old: (a, b) => low(a) - low(b), title: (a, b) => name(a).localeCompare(name(b)), site: (a, b) => String(a.host || '').localeCompare(String(b.host || '')) || name(a).localeCompare(name(b)) }[sort];
  return by ? groups.slice().sort(by) : groups.slice();
}

export const extrasOf = (group, keepId) => group.links.filter((l) => l.id !== keepId);

/** What the kept copy takes over from the removed ones, so nothing the person marked is lost: favourite, pin and read-later if any removed copy had them, the highest points. */
export function mergePatch(keeper, extras) {
  const p = {};
  if (!keeper.fv && extras.some((l) => l.fv)) p.fv = true;
  if (!keeper.pn && extras.some((l) => l.pn)) p.pn = true;
  if (!keeper.rl && extras.some((l) => l.rl)) p.rl = true;
  const top = Math.max(...extras.map((l) => Number(l.pt ?? 100)), Number(keeper.pt ?? 100));
  if (top > Number(keeper.pt ?? 100)) p.pt = top;
  return p;
}

export function summarize(groups, keepOf = (g) => g.keep) {
  let extra = 0; for (const g of groups) extra += extrasOf(g, keepOf(g)).length;
  return { groups: groups.length, extra };
}

/** A small non-cryptographic 53-bit hash (cyrb53): a token that can not be turned back into the address, and needs no async call. */
function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
export const keyToken = (key) => `u${cyrb53(String(key)).toString(36)}`;
export const hostToken = (host) => `h${cyrb53(String(host || '').toLowerCase().replace(/^www\./, ''), 7).toString(36)}`;
