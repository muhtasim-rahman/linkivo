/**
 * Linkivo — js/ui/virtual-list.js  (v2.2.0)
 * Purpose: window a long list so only the rows on screen exist in the DOM (10,000 links stay smooth, RULES section 4). Fixed row height; optional
 *          grid columns (cols from minColWidth). The page's own scroller (#page-root) scrolls; this only positions rows with transforms.
 * v2.6.2 (owner: "a select or any action blinks like a refresh"): a repaint used to throw every row away and build it again, so every thumbnail and site icon was
 *          created anew and showed empty for a moment. Now a row that is still the SAME item is rebuilt but keeps its picture element (`.thb` or `.pk-fav`), so nothing flashes.
 * API: createVirtualList({ scroller, rowHeight, minColWidth?, gap?, overscan?, render(item, index) -> Element, key?(item) }) ->
 *        { el, setItems(items), refresh(), setLayout({ rowHeight, minColWidth }), visibleRange(), destroy() }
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

export function createVirtualList({ scroller, rowHeight, minColWidth = 0, gap = 0, overscan = 6, render, key = null }) {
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

  function paint(force) {
    if (dead) return;
    const { from, to } = windowRange({ scrollTop: scroller.scrollTop, viewport: scroller.clientHeight || 800, top: top(), rowHeight: rh + gap, rows: rows(), overscan });
    const want = new Set();
    for (let r = from; r < to; r++) for (let c = 0; c < cols; c++) { const i = r * cols + c; if (i < items.length) want.add(i); }
    for (const [i, node] of [...shown]) {
      if (want.has(i) && !force) continue;                                   // still in view, nothing to do
      if (want.has(i) && sameItem(shownItem.get(i), items[i])) {             // v2.6.2: same item, new state (selected, flags): rebuild in place and keep the picture
        const fresh = render(items[i], i); keepPicture(node, fresh); place(fresh, i);
        node.replaceWith(fresh); shown.set(i, fresh); shownItem.set(i, items[i]); continue;
      }
      node.remove(); shown.delete(i); shownItem.delete(i);
    }
    const frag = document.createDocumentFragment();
    for (const i of want) {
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
    setItems(next) { items = next; layoutCols(); paint(true); },
    refresh() { paint(true); },
    /** v2.6.3: bring item `i` into the middle of the screen (Show in folder). Items are windowed, so the row is placed by arithmetic, then painted. */
    scrollToIndex(i) { const r = Math.floor(Math.max(0, i) / cols), vp = scroller.clientHeight || 800; scroller.scrollTo({ top: Math.max(0, top() + r * (rh + gap) - (vp - rh) / 2), behavior: 'auto' }); paint(true); },
    setLayout(o) { if (o.rowHeight) rh = o.rowHeight; if (o.minColWidth != null) minW = o.minColWidth; layoutCols(); paint(true); },
    visibleRange: () => [...shown.keys()].sort((a, b) => a - b),
    destroy() { dead = true; cancelAnimationFrame(raf); scroller.removeEventListener('scroll', schedule); ro?.disconnect(); shown.clear(); el.remove(); }
  };
}
