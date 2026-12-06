/**
 * Linkivo — js/ui/float-scroll.js  (v2.6.3)
 * Purpose: the ONLY visible scrollbar on mouse screens (owner: the native bar shifted layouts and looked heavy). The native bar is hidden
 *          (class `fscroll` on <html>, see css/components/feedback.css) and a thin thumb floats over the scrolling area instead: it appears while
 *          the area scrolls or when the pointer comes near its right edge, widens on hover, and can be dragged. Touch screens keep their own
 *          default overlay scrollbar: nothing in this file runs there.
 *          One document-wide listener serves every scroller (the page, sheets, menus, lists), so no page has to attach anything.
 *          Vertical scrolling only: horizontal rows already hide their bar and have edge fades or arrows (ui/scroll-row.js).
 * API: startFloatScroll() -> stop()          thumbGeometry({ scrollTop, scrollHeight, clientHeight, trackHeight, min }) -> { size, offset } | null (pure)
 */
const HIDE_MS = 900, EDGE = 22, INSET = 6, MIN_THUMB = 36, GRAB = 20;

/** Thumb size and offset inside a track, or null when nothing scrolls. Pure, so it is unit-tested without a browser. */
export function thumbGeometry({ scrollTop, scrollHeight, clientHeight, trackHeight, min = MIN_THUMB }) {
  const range = scrollHeight - clientHeight;
  if (!(range > 1) || !(trackHeight > min)) return null;
  const size = Math.min(trackHeight, Math.max(min, trackHeight * (clientHeight / scrollHeight)));
  const pos = Math.min(1, Math.max(0, scrollTop / range));
  return { size, offset: (trackHeight - size) * pos };
}

const fine = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

export function startFloatScroll() {
  if (typeof document === 'undefined' || !fine()) return () => {};
  const root = document.documentElement;
  const layer = document.createElement('div'); layer.className = 'fsb-layer'; layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  root.classList.add('fscroll');
  const bars = new Map();   // scroller -> { thumb, timer, drag }

  const frame = (el) => {   // the visible box of the scroller (the document scrolls as a whole on the public pages)
    if (el === document.scrollingElement || el === document.documentElement || el === document.body) return { top: 0, left: 0, right: innerWidth, height: innerHeight, whole: true };
    const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, right: r.right, height: r.height, whole: false };
  };
  const canScroll = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (el.scrollHeight - el.clientHeight < 2) return false;
    // v2.6.4 (owner): menus (.pop) and the side columns of the docs pages scroll without any bar. Anything can opt out with data-no-fsb.
    if (el.closest && el.closest('.pop, .pub-side, .pub-right, [data-no-fsb]')) return false;
    const oy = getComputedStyle(el).overflowY;
    return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
  };
  const drop = (el) => { const b = bars.get(el); if (!b) return; clearTimeout(b.timer); b.thumb.remove(); bars.delete(el); };
  const hideSoon = (el, ms = HIDE_MS) => { const b = bars.get(el); if (!b) return; clearTimeout(b.timer); b.timer = setTimeout(() => { if (b.drag || b.hover) return hideSoon(el, 400); b.thumb.classList.remove('is-on'); }, ms); };

  function show(el) {
    if (!el.isConnected) { drop(el); return; }
    const f = frame(el), sc = el === document.documentElement || el === document.body ? (document.scrollingElement || el) : el;
    const track = f.height - INSET * 2;
    const g = thumbGeometry({ scrollTop: sc.scrollTop, scrollHeight: sc.scrollHeight, clientHeight: f.whole ? innerHeight : sc.clientHeight, trackHeight: track });
    let b = bars.get(el);
    if (!g) { if (b) b.thumb.classList.remove('is-on'); return; }
    if (!b) {
      const thumb = document.createElement('div'); thumb.className = 'fsb';
      b = { thumb, timer: 0, drag: null, hover: false }; bars.set(el, b); layer.appendChild(thumb);
      thumb.addEventListener('pointerenter', () => { b.hover = true; });
      thumb.addEventListener('pointerleave', () => { b.hover = false; hideSoon(el); });
      thumb.addEventListener('pointerdown', (e) => {
        e.preventDefault(); thumb.setPointerCapture?.(e.pointerId);
        b.drag = { y: e.clientY, top: sc.scrollTop, smooth: sc.style.scrollBehavior }; sc.style.scrollBehavior = 'auto'; thumb.classList.add('is-drag');
      });
      thumb.addEventListener('pointermove', (e) => {
        if (!b.drag) return;
        const fr = frame(el), gg = thumbGeometry({ scrollTop: b.drag.top, scrollHeight: sc.scrollHeight, clientHeight: fr.whole ? innerHeight : sc.clientHeight, trackHeight: fr.height - INSET * 2 });
        if (!gg) return;
        const room = fr.height - INSET * 2 - gg.size;
        sc.scrollTop = b.drag.top + (e.clientY - b.drag.y) * ((sc.scrollHeight - (fr.whole ? innerHeight : sc.clientHeight)) / Math.max(1, room));
      });
      const end = () => { if (!b.drag) return; sc.style.scrollBehavior = b.drag.smooth; b.drag = null; thumb.classList.remove('is-drag'); hideSoon(el); };
      thumb.addEventListener('pointerup', end); thumb.addEventListener('pointercancel', end); thumb.addEventListener('lostpointercapture', end);
    }
    b.thumb.style.height = `${g.size}px`;
    b.thumb.style.transform = `translate(${Math.round(f.right - GRAB)}px, ${Math.round(f.top + INSET + g.offset)}px)`;   // v2.6.8 (owner): the grab area reaches the very edge (it left a 4px gap that made the bar hard to catch)
    b.thumb.classList.add('is-on'); hideSoon(el);
  }

  const onScroll = (e) => {
    const t = e.target === document ? document.scrollingElement : e.target;
    if (!t || t.nodeType !== 1) return;
    if (!bars.has(t) && !canScroll(t) && t !== document.scrollingElement) return;
    show(t);
  };
  // Pointer near the right edge of a scrollable area: show its thumb so it can be grabbed (checked at most every 90 ms).
  let last = 0;
  const onMove = (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const now = performance.now(); if (now - last < 90) return; last = now;
    let el = e.target, depth = 0;
    while (el && el.nodeType === 1 && depth++ < 14) {
      if (el === layer || (el.classList && el.classList.contains('fsb'))) return;
      if (canScroll(el)) { const f = frame(el); if (f.right - e.clientX <= EDGE && f.right - e.clientX >= -2) show(el); return; }
      el = el.parentElement;
    }
  };
  const onResize = () => { bars.forEach((b) => b.thumb.classList.remove('is-on')); };
  // v2.6.8 (owner): when a popup closes (or Back leaves a page) its thumb stayed for a second. A watcher on the document drops every thumb whose scroller is gone or hidden, in the next frame.
  let sweeping = 0;
  const sweep = () => { sweeping = 0; for (const [el] of [...bars]) { if (!el.isConnected || (el !== document.scrollingElement && el.getClientRects().length === 0)) drop(el); } };
  const watch = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (!sweeping && bars.size) sweeping = requestAnimationFrame(sweep); }) : null;
  if (watch) watch.observe(document.body, { childList: true, subtree: true });
  const onPop = () => { setTimeout(sweep, 0); };
  addEventListener('popstate', onPop);

  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  document.addEventListener('pointermove', onMove, { passive: true });
  addEventListener('resize', onResize);
  return function stop() {
    document.removeEventListener('scroll', onScroll, true); document.removeEventListener('pointermove', onMove); removeEventListener('resize', onResize); removeEventListener('popstate', onPop); if (watch) watch.disconnect(); cancelAnimationFrame(sweeping);
    [...bars.keys()].forEach(drop); layer.remove(); root.classList.remove('fscroll');
  };
}
