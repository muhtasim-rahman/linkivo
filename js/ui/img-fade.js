/**
 * Linkivo - js/ui/img-fade.js  (v2.6.8)
 * Purpose: owner request: every picture (thumbnails, screenshots, previews, avatars, site icons) fades in for a short moment instead of blinking in.
 *          ONE capturing `load` listener on the document marks each image that finished loading with `lk-in` (css/core/motion.css runs a 200 ms fade on it). The class is taken
 *          off and put back on every load, so an image whose address changes fades again. Images can opt out with data-no-fade (or sit inside such an element).
 *          Nothing runs when the person has turned page transitions off or asks for reduced motion (the css rule is wrapped in the same checks).
 * API: initImageFade() -> stop()
 */
export function initImageFade(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return () => {};
  const onLoad = (e) => {
    const t = e.target;
    if (!t || t.tagName !== 'IMG' || t.hasAttribute('data-no-fade') || (t.closest && t.closest('[data-no-fade]'))) return;
    t.classList.remove('lk-in'); void t.offsetWidth; t.classList.add('lk-in');
  };
  doc.addEventListener('load', onLoad, true);
  return () => doc.removeEventListener('load', onLoad, true);
}
