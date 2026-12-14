/**
 * Linkivo — js/core/overlay-registry.js  (v2.5.2)
 * Purpose: one list of everything that sits ABOVE the page (sheets, dialogs, popover menus, the clipboard card). The app lock needs to remove all of it
 *          at once: before v2.5.2 `router.suspend()` only emptied the back-layer array, so an open popup (for example Edit profile) stayed on screen over
 *          the lock screen, kept the page inert, and its Back entry was gone, which is why closing it later never led to the PIN gate (owner report 4).
 * API: trackOverlay(forceClose, ask?) -> untrack()   requestCloseAll() -> Promise<boolean>   closeAllOverlays() -> number closed   overlayCount()
 *      forceClose is called WITHOUT any "discard changes?" question: a locked app does not ask, it closes. Unsaved typing is lost by design.
 */
const open = new Map();   // forceClose -> ask (or null)

export function trackOverlay(forceClose, ask = null) {
  open.set(forceClose, ask);
  return () => { open.delete(forceClose); };
}

/** v2.6.13 (owner): close every popup because the PERSON is going somewhere else (e.g. "Search in Linkivo" on text selected in a popup). A popup with something to lose asks
 *  first; a "no" keeps everything as it is and returns false. */
export async function requestCloseAll() {
  for (const [close, ask] of [...open].reverse()) {
    if (ask && (await ask()) === false) return false;
    try { close(); } catch { /* a popup that is already gone */ }
    open.delete(close);
  }
  return true;
}

export const overlayCount = () => open.size;

/** Closes every tracked overlay, then sweeps the DOM for any stray overlay node (defence in depth), and clears the toasts. */
export function closeAllOverlays() {
  let n = 0;
  for (const fn of [...open.keys()]) { n++; try { fn(); } catch { /* closing must never throw into the lock */ } }
  open.clear();
  if (typeof document !== 'undefined') {
    for (const el of document.querySelectorAll('.overlay, .pop-menu, .pop-backdrop, .clip-card')) el.remove();
    const host = document.getElementById('toast-host'); if (host) host.replaceChildren();
    const app = document.getElementById('app'); if (app) app.inert = false;
  }
  return n;
}
