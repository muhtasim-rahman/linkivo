/**
 * Linkivo — js/ui/live.js  (v2.6.12)
 * Purpose: the ONE rule for changing what is on screen (RULES.md section 11, owner v2.6.12): when a function changes something, only the info that changed is updated, with a
 *          short transition, so it never looks like the whole list, card or section was fetched again. A page does not throw a list away and build it again; it hands the new
 *          items to `liveList` (keyed, moved, patched in place) and changes single texts with `fadeText`.
 * API: fadeText(el, text, { ms }) -> boolean            set a text; a changed text eases in, an unchanged one is not touched at all
 *      fadeSwap(el, nodes, { ms }) -> void               replace the children of ONE small element (an icon, a thumbnail, a badge row) and ease them in; skipped when `same`
 *      toggleClass(el, name, on) -> boolean              classList.toggle that reports whether anything changed (CSS transitions do the rest)
 *      liveList(host, items, opts) -> { built, kept, patched, removed }
 *          opts: key(item), sig(item), build(item), patch?(node, item) -> true when the node was updated in place, enter? (boolean, default true: new nodes fade in),
 *                flipMs? (glide of moved nodes). Removed nodes fade out together (ui/motion.js fadeRemove) and the rest glide into the gap.
 *      liveReveal(host, build, { gate }) -> void         the first paint of data that arrives LATER (after a skeleton or a reload): the content eases in, never blinks
 * Every helper honours the Motion setting (ui/motion.js motionOk) and degrades to an instant change where the Web Animations API is missing (old browsers, jsdom).
 */
import { reconcileList } from './keyed.js';
import { flip, fadeRemove, softIn, motionOk } from './motion.js';

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const canAnimate = (el) => motionOk() && el && typeof el.animate === 'function';

/** Set the text of `el`. Returns true when it changed. A change eases in (a short fade from 25% to 100%), so a number or a name never just snaps. */
export function fadeText(el, text, { ms = 180 } = {}) {
  if (!el) return false;
  const next = text == null ? '' : String(text);
  if (el.textContent === next) return false;
  el.textContent = next;
  if (canAnimate(el)) { try { el.getAnimations().forEach((a) => { if (a.__live) a.cancel(); }); const a = el.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: ms, easing: EASE }); a.__live = true; } catch { /* the text is already there */ } }
  return true;
}

/** Replace the children of one small element and ease them in. Pass `same: true` (the caller knows nothing changed) to leave the element alone. */
export function fadeSwap(el, nodes, { ms = 200, same = false } = {}) {
  if (!el || same) return;
  el.replaceChildren(...[].concat(nodes).filter((n) => n != null && n !== false));
  softIn(el, { from: 0.2, ms });
}

/** classList.toggle that tells whether the class really changed. Pair it with a CSS transition on the property it changes. */
export function toggleClass(el, name, on) {
  if (!el) return false;
  const was = el.classList.contains(name), want = !!on;
  if (was === want) return false;
  el.classList.toggle(name, want);
  return true;
}

/**
 * A list that follows its data. Nodes that look the same stay (no rebuild, no image reload, no blink); a node whose data changed is PATCHED in place when the page gives a `patch`,
 * otherwise rebuilt; new nodes fade in, gone nodes fade out together and the others glide to their new place.
 * `enter: false` (the very first paint) skips the fade-in of the new nodes: the caller reveals the whole list itself (liveReveal).
 */
export function liveList(host, items, { key, sig, build, patch = null, enter = true, flipMs = 260 }) {
  let res = { built: 0, kept: 0, patched: 0, removed: 0 };
  flip(host, () => { res = reconcileList(host, items, { key, sig, build, patch, enter: enter ? (n) => softIn(n, { from: 0, ms: 240 }) : null, leave: (nodes) => { fadeRemove(nodes); } }); }, { ms: flipMs });
  return res;
}

/**
 * The first content of a place that was waiting for data (a skeleton, an empty host after a reload): `build()` fills the host, then it eases in from invisible.
 * With `gate` (ui/skeleton.js createSkelGate) the skeleton stays at least its minimum time first; returns the ms the caller must wait before calling again (0 = painted now).
 */
export function liveReveal(host, build, { gate = null, from = 0, ms = 300 } = {}) {
  if (gate) { const w = gate.wait(); if (w) return w; }
  const wasSkeleton = gate ? gate.reveal() : false;
  build();
  if (wasSkeleton || from === 0) softIn(host, { from, ms });
  return 0;
}
