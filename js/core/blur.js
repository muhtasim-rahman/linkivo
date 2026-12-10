/**
 * Linkivo — js/core/blur.js  (v2.6.1, owner request)
 * v2.6.2: DECIDING which links are sensitive moved to core/sensitive-lists.js (domain and word lists + reports). This file keeps the old Worker-flag helpers; revealOnTap() was removed in v2.6.11
 *          (the preview shows one cover with "See anyway" instead of a zoomed, blurred picture).
 * Purpose (v2.6.1): one place that knows which links are "sensitive". The Worker marks a page with content flags when the page says so itself or its site name/words say so
 *          (a = adult, v = violence; see worker.js sensitiveFlags). NOTHING is blocked: with the Settings switch "Blur sensitive content" on, the PICTURE of a marked link is
 *          blurred (CSS: html[data-blur="on"]) and a tap on a large picture shows it. The same flag letters can later carry other kinds (the owner named blood and fighting).
 * API: isSensitive(fl) -> boolean      markSensitive(el, fl) -> el   (adds data-sx to a thumbnail box)
 */
export const isSensitive = (fl) => typeof fl === 'string' && /[av]/.test(fl);
export function markSensitive(el, fl) { if (el && isSensitive(fl)) el.setAttribute('data-sx', fl); return el; }
// ! removed in v2.6.11 (owner: delete unused code after checking): revealOnTap() (tap a big picture to show it) was not used since v2.6.2 and its CSS hooks (data-sx-img, data-revealed) do not exist.
