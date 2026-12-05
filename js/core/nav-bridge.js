/**
 * Linkivo — js/core/nav-bridge.js  (v2.6.7)
 * Purpose: lets code that has no `router` in hand (a link menu item, a toast action) open an app page. boot.js gives it the router's navigate function once; nothing else may set it.
 * API: setNavigator(fn)   goTo(path) -> boolean (false when no router is registered yet)
 */
let nav = null;
export const setNavigator = (fn) => { nav = typeof fn === 'function' ? fn : null; };
export function goTo(path) { if (!nav) return false; nav(path); return true; }
