/**
 * Linkivo — js/ui/keyed.js  (v2.6.9, v2.6.10)
 * Purpose: owner: "after a pin or a favourite the whole list loads again". A plain (not windowed) list such as the Library's folder grid or a History day used to be thrown away and
 *          built again on every data change. `reconcileList` keeps every node whose item looks the same, rebuilds only the nodes whose signature changed, moves nodes that changed place
 *          and removes the ones that are gone. The node cache lives on the host element, so one call per change is all a page needs.
 * v2.6.10 (owner: results must not just pop): two optional hooks. `leave(nodes)` receives ALL nodes that went away in this call (the page animates them and removes them itself, see
 *          ui/motion.js fadeRemove); a node that is still leaving is skipped when the next call orders the list, so a second change during the animation does not make the others jump.
 *          `enter(node)` runs for every node that was built in this call (the page fades it in).
 * v2.6.12 (owner: "update only the info that changed"): optional `patch(node, item) -> true`. When the signature of a node changed and `patch` returns true, the node STAYS (its pictures, scroll and focus are
 *          untouched) and the page has already updated the changed pieces in place (ui/live.js fadeText and friends). Any other result rebuilds the node as before.
 * API: reconcileList(host, items, { key(item), sig(item), build(item) -> Element, patch?(node, item) -> boolean, enter?(node), leave?(nodes) }) -> { built, kept, patched, removed }
 *      resetKeyed(host)   forget the cache (call it after you replaced the host's children yourself)
 */
export function resetKeyed(host) { host.__keyed = null; }

export function reconcileList(host, items, { key, sig, build, patch = null, enter = null, leave = null }) {
  const cache = host.__keyed || (host.__keyed = new Map());   // key -> { node, sig }
  const live = new Set(), fresh = []; let built = 0, kept = 0, patched = 0, ref = host.firstElementChild;
  const skip = () => { while (ref && ref.__leaving) ref = ref.nextElementSibling; };   // a node that is fading out keeps its place until it is removed
  for (const it of items) {
    const k = key(it), s = sig(it); live.add(k);
    let rec = cache.get(k);
    skip();
    // v2.6.12: changed but the page can update it in place: the node stays where it is, only its sig is renewed
    if (rec && patch && rec.sig !== s && rec.node.parentNode === host && patch(rec.node, it) === true) { rec.sig = s; patched++; }
    if (rec && (rec.sig !== s || rec.node.parentNode !== host)) {   // changed (or lost): the old node leaves, a new one is built
      if (ref === rec.node) ref = rec.node.nextElementSibling;
      rec.node.remove(); rec = null;
    }
    if (!rec) { rec = { node: build(it), sig: s }; cache.set(k, rec); built++; fresh.push(rec.node); } else kept++;
    skip();
    if (rec.node === ref) ref = ref.nextElementSibling; else host.insertBefore(rec.node, ref);   // already in the right place, or moved here
  }
  const gone = [];
  for (const [k, rec] of cache) if (!live.has(k)) { if (ref === rec.node) ref = rec.node.nextElementSibling; gone.push(rec.node); cache.delete(k); }
  if (gone.length) { if (leave) leave(gone); else for (const n of gone) n.remove(); }
  if (enter) for (const n of fresh) enter(n);
  return { built, kept, patched, removed: gone.length };
}
