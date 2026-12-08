/**
 * Linkivo — js/ui/virtual-list.js  (v2.2.0)
 * Purpose: window a long list so only the rows on screen exist in the DOM (10,000 links stay smooth, RULES section 4). Fixed row height; optional
 *          grid columns (cols from minColWidth). The page's own scroller (#page-root) scrolls; this only positions rows with transforms.
 * v2.6.2 (owner: "a select or any action blinks like a refresh"): a repaint used to throw every row away and build it again, so every thumbnail and site icon was
 *          created anew and showed empty for a moment. Now a row that is still the SAME item is rebuilt but keeps its picture element (`.thb` or `.pk-fav`), so nothing flashes.
 * v2.6.9 (owner: "after pin or favourite the whole list loads again"): rows are now matched by KEY (the item's id), not by position. A repaint keeps every row whose item is the same object,
 *          moves a row whose index changed (a pinned link goes up) without rebuilding it, and rebuilds only the rows whose item really changed. Two optional hooks make it cheaper still:
 *          `same(prev, next)` says two different objects look identical (no rebuild), `patch(node, next, prev, i)` updates a row in place and answers true when it did (a flag icon appears
 *          or disappears; the picture, the title and the rest of the row are not touched). `refresh()` still rebuilds every row on screen (state that lives in render, e.g. cut links).
 * API: createVirtualList({ scroller, rowHeight, minColWidth?, gap?, overscan?, render(item, index) -> Element, key?(item), same?(prev, next), patch?(node, next, prev, i) }) ->
 *        { el, setItems(items), refresh(), setLayout({ rowHeight, minColWidth }), visibleRange(), destroy() }
 *      Pure helper: keyOfItem(item, key?) -> string | object
 *      Pure helper: windowRange({ scrollTop, viewport, top, rowHeight, rows, overscan }) -> { from, to }
 */
export function windowRange({ scrollTop, viewport, top, rowHeight, rows, overscan = 6 }) {
  const first = Math.floor((scrollTop - top) / rowHeight) - overscan;
  const last = Math.ceil((scrollTop - top + viewport) / rowHeight) + overscan;
  return { from: Math.max(0, first), to: Math.min(rows, Math.max(0, last)) };
}

/** v2.6.2: two list items are "the same" when they are the same object or carry the same id (or the same group heading). Pure, tested. */
export const sameItem = (a, b) => a === b || (!!a && !!b && ((a.id != null && a.id === b.id) || (a.head != null && a.head === b.head)));
/** v2.6.2: the old row's picture (a list thumbnail, else a site icon tile) moves into the new row, so the image is not requested, decoded and faded in again. */
function keepPicture(oldRow, freshRow) {
  for (const sel of ['.thb', '.pk-fav']) {
    const a = oldRow.querySelector(sel), b = freshRow.querySelector(sel);
    if (a && b && a !== b) { b.replaceWith(a); return; }
  }
}

/** v2.6.9: the identity of a list item: the caller's `key`, else its id, else its group heading. Pure, tested. */
export const keyOfItem = (it, key = null) => (key ? key(it) : it && it.id != null ? it.id : it && it.head != null ? `head:${it.head}` : it);

export function createVirtualList({ scroller, rowHeight, minColWidth = 0, gap = 0, overscan = 6, render, key = null, same = null, patch = null }) {
  const el = document.createElement('div');
  el.className = 'vlist'; el.style.position = 'relative';
  let items = [], rh = rowHeight, minW = minColWidth, cols = 1, shown = new Map(), shownItem = new Map(), raf = 0, dead = false;

  const rows = () => Math.ceil(items.length / cols);
  function layoutCols() { const w = el.clientWidth || 0; cols = minW > 0 && w > 0 ? Math.max(1, Math.floor((w + gap) / (minW + gap))) : 1; el.style.height = Math.max(0, rows() * (rh + gap) - (rows() ? gap : 0)) + 'px'; }
  function top() { return el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop; }

  function place(node, i) {
    const r = Math.floor(i / cols), c = i % cols;
    Object.assign(node.style, { position: 'absolute', top: '0', left: '0', height: rh + 'px', width: `calc((100% - ${(cols - 1) * gap}px) / ${cols})`, transform: `translate(calc(${c} * (100% + ${gap}px)), ${r * (rh + gap)}px)` });
    node.dataset.i = String(i);
  }

  /** `all` = rebuild every row that stays on screen (state that render() reads changed). Otherwise only rows whose item changed are touched. */
  function paint(all = false) {
    if (dead) return;
    const { from, to } = windowRange({ scrollTop: scroller.scrollTop, viewport: scroller.clientHeight || 800, top: top(), rowHeight: rh + gap, rows: rows(), overscan });
    const want = new Map();   // key -> index, for every row that should exist now
    for (let r = from; r < to; r++) for (let c = 0; c < cols; c++) { const i = r * cols + c; if (i < items.length) want.set(keyOfItem(items[i], key), i); }
    const kept = new Map();   // key -> { node, item, i }
    for (const [i, node] of shown) {
      const prev = shownItem.get(i), k = keyOfItem(prev, key), ni = want.get(k);
      if (ni === undefined || kept.has(k)) { node.remove(); continue; }   // out of the window, or gone
      const next = items[ni];
      if (all || (next !== prev && !(same && same(prev, next)))) {
        if (!all && patch && patch(node, next, prev, ni)) { place(node, ni); kept.set(k, { node, item: next, i: ni }); continue; }   // updated in place
        const fresh = render(next, ni); keepPicture(node, fresh); place(fresh, ni);   // rebuilt, but the picture element moves over (no flash)
        node.replaceWith(fresh); kept.set(k, { node: fresh, item: next, i: ni }); continue;
      }
      if (ni !== i) place(node, ni);   // same row, new place (a pinned link moved up)
      kept.set(k, { node, item: next, i: ni });
    }
    shown = new Map(); shownItem = new Map();
    for (const v of kept.values()) { shown.set(v.i, v.node); shownItem.set(v.i, v.item); }
    const frag = document.createDocumentFragment();
    for (const i of want.values()) {
      if (shown.has(i)) continue;
      const node = render(items[i], i); place(node, i);
      shown.set(i, node); shownItem.set(i, items[i]); frag.appendChild(node);
    }
    el.appendChild(frag);
  }
  const schedule = () => { if (!raf && !dead) raf = requestAnimationFrame(() => { raf = 0; paint(false); }); };
  scroller.addEventListener('scroll', schedule, { passive: true });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { const before = cols; layoutCols(); paint(before !== cols); }) : null;
  ro?.observe(el);

  return {
    el,
    setItems(next) { items = next; layoutCols(); paint(false); },   // v2.6.9: only what changed is rebuilt (was: every row)
    refresh() { paint(true); },
    /** v2.6.3: bring item `i` into the middle of the screen (Show in folder). Items are windowed, so the row is placed by arithmetic, then painted. */
    scrollToIndex(i) { const r = Math.floor(Math.max(0, i) / cols), vp = scroller.clientHeight || 800; scroller.scrollTo({ top: Math.max(0, top() + r * (rh + gap) - (vp - rh) / 2), behavior: 'auto' }); paint(false); },
    setLayout(o) { let changed = false; if (o.rowHeight && o.rowHeight !== rh) { rh = o.rowHeight; changed = true; } if (o.minColWidth != null && o.minColWidth !== minW) { minW = o.minColWidth; changed = true; } layoutCols(); if (changed) paint(true); },   // v2.6.9: the same layout again changes nothing (every page update used to rebuild every row here)
    visibleRange: () => [...shown.keys()].sort((a, b) => a - b),
    /** v2.6.9 (drag-select): the item indexes a rectangle touches. `r` is in CLIENT coordinates; rows are laid out by arithmetic, so rows that are not painted (outside the window) count too. */
    hitClient(r) {
      if (!items.length) return [];
      const b = el.getBoundingClientRect(), W = Math.max(1, b.width), colW = (W - (cols - 1) * gap) / cols;
      const x1 = r.left - b.left, x2 = r.right - b.left, y1 = r.top - b.top, y2 = r.bottom - b.top, rowH = rh + gap;
      const r1 = Math.max(0, Math.floor(y1 / rowH)), r2 = Math.min(rows() - 1, Math.floor(y2 / rowH));
      const c1 = Math.max(0, Math.min(cols - 1, Math.floor(x1 / (colW + gap)))), c2 = Math.max(0, Math.min(cols - 1, Math.floor(x2 / (colW + gap))));
      if (y2 < 0 || y1 > rows() * rowH || x2 < 0 || x1 > W) return [];
      const out = []; for (let rr = r1; rr <= r2; rr++) for (let cc = c1; cc <= c2; cc++) { const i = rr * cols + cc; if (i < items.length) out.push(i); }
      return out;
    },
    destroy() { dead = true; cancelAnimationFrame(raf); scroller.removeEventListener('scroll', schedule); ro?.disconnect(); shown.clear(); el.remove(); }
  };
}
