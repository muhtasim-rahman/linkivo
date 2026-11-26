/**
 * Linkivo — js/core/blur.js  (v2.6.1, owner request)
 * Purpose: one place that knows which links are "sensitive". The Worker marks a page with content flags when the page says so itself or its site name/words say so
 *          (a = adult, v = violence; see worker.js sensitiveFlags). NOTHING is blocked: with the Settings switch "Blur sensitive content" on, the PICTURE of a marked link is
 *          blurred (CSS: html[data-blur="on"]) and a tap on a large picture shows it. The same flag letters can later carry other kinds (the owner named blood and fighting).
 * API: isSensitive(fl) -> boolean      markSensitive(el, fl) -> el   (adds data-sx to a thumbnail box)      revealOnTap(img, fl) -> img   (large pictures: tap to show)
 */
export const isSensitive = (fl) => typeof fl === 'string' && /[av]/.test(fl);
export function markSensitive(el, fl) { if (el && isSensitive(fl)) el.setAttribute('data-sx', fl); return el; }
export function revealOnTap(img, fl) {
  if (!img || !isSensitive(fl)) return img;
  img.setAttribute('data-sx-img', fl);
  img.addEventListener('click', () => { if (document.documentElement.dataset.blur === 'on') img.toggleAttribute('data-revealed'); });
  return img;
}
