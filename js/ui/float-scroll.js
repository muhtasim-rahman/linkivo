/**
 * Linkivo — js/ui/float-scroll.js  (v2.6.3)
 * Purpose: the ONLY visible scrollbar on mouse screens (owner: the native bar shifted layouts and looked heavy). The native bar is hidden
 *          (class `fscroll` on <html>, see css/components/feedback.css) and a thin thumb floats over the scrolling area instead: it appears while
 *          the area scrolls or when the pointer comes near its right edge, widens on hover, and can be dragged. Touch screens keep their own
 *          default overlay scrollbar: nothing in this file runs there.
 *          One document-wide listener serves every scroller (the page, sheets, menus, lists), so no page has to attach anything.
 *          Vertical scrolling only: horizontal rows already hide their bar and have edge fades or arrows (ui/scroll-row.js).
 *          v2.7.4: the thumb stays while the pointer is anywhere along the right edge (full height, also for the page itself), and pressing above or below it pages towards the pointer,
 *          again and again while held, like a native bar.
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
  let near = null, holding = 0;   // v2.7.4: the scroller whose edge the pointer is on; the repeat timer of a press on the track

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
    if (el === document.scrollingElement) return oy !== 'hidden' && getComputedStyle(document.body).overflowY !== 'hidden';   // v2.7.4: the page scrolls with overflow "visible"
    return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
  };
  const drop = (el) => { const b = bars.get(el); if (!b) return; clearTimeout(b.timer); b.thumb.remove(); bars.delete(el); };
  const hideSoon = (el, ms = HIDE_MS) => { const b = bars.get(el); if (!b) return; clearTimeout(b.timer); b.timer = setTimeout(() => { if (b.drag || b.hover || near === el || holding) return hideSoon(el, 400); b.thumb.classList.remove('is-on'); }, ms); };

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
  // Pointer on the right edge of a scrollable area (anywhere along its height): show its thumb and keep it while the pointer stays.
  const edgeAt = (e) => {
    let el = e.target && e.target.classList && e.target.classList.contains('fsb') ? [...bars].find(([, b]) => b.thumb === e.target)?.[0] : e.target, depth = 0;
    while (el && el.nodeType === 1 && depth++ < 24) {
      const sc = el === document.documentElement || el === document.body ? document.scrollingElement : el;
      if (canScroll(sc)) { const f = frame(sc), d = f.right - e.clientX; return d <= EDGE && d >= -2 && e.clientY >= f.top && e.clientY <= f.top + f.height ? sc : null; }
      el = el.parentElement;
    }
    const page = document.scrollingElement;   // over a fixed header or bar: the page's own edge
    if (page && e.target !== layer && innerWidth - e.clientX <= EDGE && canScroll(page) && !e.target.closest?.('dialog, .sheet, .pop')) return page;
    return null;
  };
  let last = 0;
  const onMove = (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    const now = performance.now(); if (now - last < 60) return; last = now;
    near = edgeAt(e); if (near) show(near);
  };
  const stopHold = () => { clearTimeout(holding); holding = 0; removeEventListener('pointerup', stopHold, true); removeEventListener('blur', stopHold); };
  /** A press on the empty part of the track: one page towards the pointer, then repeated while held, until the thumb is under the pointer. */
  const onDown = (e) => {
    if (e.button !== 0 || (e.pointerType && e.pointerType !== 'mouse') || e.target.closest?.('button, a, input, select, textarea, label, [role="button"], .fsb')) return;
    const sc = edgeAt(e); if (!sc || innerWidth <= 0) return;
    const f = frame(sc); if (f.right - e.clientX > GRAB - 4) return;   // only the narrow strip where the bar is drawn
    const height = () => (f.whole ? innerHeight : sc.clientHeight);
    const where = () => { const g = thumbGeometry({ scrollTop: sc.scrollTop, scrollHeight: sc.scrollHeight, clientHeight: height(), trackHeight: f.height - INSET * 2 }); if (!g) return 0; const top = f.top + INSET + g.offset; return e.clientY < top ? -1 : e.clientY > top + g.size ? 1 : 0; };
    const dir = where(); if (!dir) return;
    e.preventDefault(); e.stopPropagation();
    const step = (wait) => { if (where() !== dir) return; sc.scrollBy({ top: dir * height() * 0.9, behavior: 'auto' }); show(sc); holding = setTimeout(() => step(90), wait); };
    stopHold(); addEventListener('pointerup', stopHold, true); addEventListener('blur', stopHold);
    step(320);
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
  document.addEventListener('pointerdown', onDown, true);
  addEventListener('resize', onResize);
  return function stop() {
    document.removeEventListener('scroll', onScroll, true); document.removeEventListener('pointermove', onMove); document.removeEventListener('pointerdown', onDown, true); stopHold(); removeEventListener('resize', onResize); removeEventListener('popstate', onPop); if (watch) watch.disconnect(); cancelAnimationFrame(sweeping);
    [...bars.keys()].forEach(drop); layer.remove(); root.classList.remove('fscroll');
  };
}
