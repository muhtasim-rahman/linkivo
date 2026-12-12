/**
 * Linkivo — js/core/accent-surfaces.js  (v2.6.12)
 * Purpose: the browser-bar colour (meta theme-color) for every accent in both looks. Owner v2.6.12: EVERY accent colour has its own minimal accent-based theme (tinted background, cards and lines), not only the primary one.
 *          The surfaces themselves are CSS (css/core/tokens.css, `:root[data-accent=...]:not([data-neutral])`); this file only keeps the matching bar colours in one place for the app (core/appearance.js), the public pages
 *          (public.js) and the 404 page (notfound.js). A look is "tinted" when Settings > Appearance > Accent color > "Use accent-based theme" is on (default off = neutral black-gray surfaces).
 * API: barColor(accent, theme, tinted) -> '#rrggbb'     TINT_BAR     NEUTRAL_BAR     ACCENT_IDS
 */
export const ACCENT_IDS = Object.freeze(['blue', 'emerald', 'violet', 'rose', 'amber', 'slate']);
export const NEUTRAL_BAR = Object.freeze({ light: '#f5f5f6', dark: '#09090b' });
// keep each pair equal to --bg of that accent's tinted palette in css/core/tokens.css
export const TINT_BAR = Object.freeze({
  blue: { light: '#eef2f8', dark: '#060d1a' }, emerald: { light: '#eef6f2', dark: '#05120d' }, violet: { light: '#f2f0fa', dark: '#0d0919' },
  rose: { light: '#faf0f2', dark: '#170810' }, amber: { light: '#faf5ea', dark: '#130d03' }, slate: { light: '#f0f3f6', dark: '#0a0e13' }
});
export function barColor(accent, theme, tinted) {
  const t = theme === 'dark' ? 'dark' : 'light';
  return tinted ? (TINT_BAR[accent] || TINT_BAR.blue)[t] : NEUTRAL_BAR[t];
}
