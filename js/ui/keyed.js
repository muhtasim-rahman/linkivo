/**
 * Linkivo — js/ui/keyed.js  (v2.6.9)
 * Purpose: owner: "after a pin or a favourite the whole list loads again". A plain (not windowed) list such as the Library's folder grid or a History day used to be thrown away and
 *          built again on every data change. `reconcileList` keeps every node whose item looks the same, rebuilds only the nodes whose signature changed, moves nodes that changed place
 *          and removes the ones that are gone. The node cache lives on the host element, so one call per change is all a page needs.
 * API: reconcileList(host, items, { key(item), sig(item), build(item) -> Element }) -> { built, kept, removed }
 *      resetKeyed(host)   forget the cache (call it after you replaced the host's children yourself)
 */
export function resetKeyed(host) { host.__keyed = null; }

export function reconcileList(host, items, { key, sig, build }) {
  const cache = host.__keyed || (host.__keyed = new Map());   // key -> { node, sig }
  const live = new Set(); let built = 0, kept = 0, ref = host.firstElementChild;
  for (const it of items) {
    const k = key(it), s = sig(it); live.add(k);
    let rec = cache.get(k);
    if (rec && (rec.sig !== s || rec.node.parentNode !== host)) {   // changed (or lost): the old node leaves, a new one is built
      if (ref === rec.node) ref = rec.node.nextElementSibling;
      rec.node.remove(); rec = null;
    }
    if (!rec) { rec = { node: build(it), sig: s }; cache.set(k, rec); built++; } else kept++;
    if (rec.node === ref) ref = ref.nextElementSibling; else host.insertBefore(rec.node, ref);   // already in the right place, or moved here
  }
  let removed = 0;
  for (const [k, rec] of cache) if (!live.has(k)) { if (ref === rec.node) ref = rec.node.nextElementSibling; rec.node.remove(); cache.delete(k); removed++; }
  return { built, kept, removed };
}
