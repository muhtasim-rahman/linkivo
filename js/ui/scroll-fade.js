/**
 * Linkivo — js/ui/scroll-fade.js  (v2.1.0)
 * Purpose: edge fades for horizontally scrollable bars (filters, tabs, chips). The fade only shows on a side that can scroll.
 * API: attachScrollFade(el) -> detach()      (el must have the class "fade-x")
 */
const EDGE = 8;
export function attachScrollFade(el) {
  const update = () => {
    const max = el.scrollWidth - el.clientWidth;
    // v2.6.4 (owner): no blur on the left while the row is at its start. A row with padding and scroll-snap rests a few pixels in
    // (scrollLeft 2 to 6), which used to count as "scrolled"; an edge fade needs a real 8 px now. Same rule on the right.
    el.style.setProperty('--fl', el.scrollLeft > EDGE ? '1' : '0');
    el.style.setProperty('--fr', max - el.scrollLeft > EDGE ? '1' : '0');
  };
  el.addEventListener('scroll', update, { passive: true });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
  ro?.observe(el);
  update();
  return () => { el.removeEventListener('scroll', update); ro?.disconnect(); };
}
