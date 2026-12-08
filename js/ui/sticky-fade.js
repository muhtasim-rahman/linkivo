/**
 * Linkivo — js/ui/sticky-fade.js  (v2.6.9)
 * Purpose: owner: a header that stays fixed at the top while a list scrolls under it gets a soft fade below it, but only while it really is "stuck" (the page is scrolled).
 *          This adds / removes `is-stuck` on the header; css/core/layout.css draws the fade (opacity transition). One passive scroll listener, no layout reads.
 * API: watchSticky(header, scroller, { at = 2 }) -> stop()
 */
export function watchSticky(header, scroller, { at = 2 } = {}) {
  if (!header || !scroller) return () => {};
  let on = false;
  const update = () => { const v = (scroller.scrollTop || 0) > at; if (v !== on) { on = v; header.classList.toggle('is-stuck', v); } };
  scroller.addEventListener('scroll', update, { passive: true }); update();
  return () => scroller.removeEventListener('scroll', update);
}
