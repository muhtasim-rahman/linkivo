/**
 * Linkivo — js/ui/sticky-fade.js  (v2.6.9, reworked v2.6.10)
 * Purpose: owner: a header that stays fixed at the top while a list scrolls under it gets a soft fade below it, but only while it really is "stuck".
 *          This adds / removes `is-stuck` on the header; css/core/layout.css draws the fade (opacity transition).
 * v2.6.10 (owner: "sometimes a gap shows"): the old rule was `scrollTop > 2`, but a sticky header only sticks after the page padding above it has scrolled away, so for the first few pixels
 *          the fade showed while the header was still in its normal place (a band between header and list). Now the header counts as stuck only when its top has really reached the top of the
 *          scroller. One passive scroll listener, at most one measurement per frame.
 * API: watchSticky(header, scroller, { at = 2 }) -> stop()      isStuck({ scrollTop, headerTop, scrollerTop, at }) -> boolean   (pure, tested)
 */
export const isStuck = ({ scrollTop = 0, headerTop = 0, scrollerTop = 0, at = 2 } = {}) => scrollTop > at && headerTop - scrollerTop <= 0.5;

export function watchSticky(header, scroller, { at = 2 } = {}) {
  if (!header || !scroller) return () => {};
  let on = false, raf = 0;
  const top = (el) => (el && typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect().top : 0);
  const measure = () => {
    raf = 0;
    const v = isStuck({ scrollTop: scroller.scrollTop || 0, headerTop: top(header), scrollerTop: scroller === document.scrollingElement ? 0 : top(scroller), at });
    if (v !== on) { on = v; header.classList.toggle('is-stuck', v); }
  };
  const update = () => { if (raf) return; raf = (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 16))(measure); };
  scroller.addEventListener('scroll', update, { passive: true }); measure();
  return () => { scroller.removeEventListener('scroll', update); if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf); };
}
