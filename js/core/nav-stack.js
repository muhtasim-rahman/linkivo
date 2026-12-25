/**
 * Linkivo — js/core/nav-stack.js  (v2.1.0, history-backed since v2.3.1)
 * Purpose: back-layer stack. Every overlay (sheet, dialog, popover, preview panel, minimized-job details) registers
 *          here when it opens, so the Back button closes the topmost overlay before any page navigation (ARCHITECTURE s.7).
 *          v2.3.1 (owner: "Back with a three-dot menu open goes to the previous page and the menu stays"): since v2.2.4 Back is the browser's own and the
 *          router showed the page of the address bar without asking the overlays, so NO overlay closed on Back. Now each layer pushes ONE history entry
 *          when it opens; the router asks handlePop() first, which closes the top layer when that entry is popped. When a layer is closed another way
 *          (a tap, Escape, a button) its entry is removed again in the next tick, but only while it is still the top entry: a navigation that happened
 *          in between (a menu item that opens a page) must not be undone. A leftover entry is skipped automatically the next time Back reaches it.
 * API: pushLayer(close, { soft? }) -> { remove() }   closeTopLayer() -> boolean   layerCount()   hardLayerCount() (v2.6.5)   resetLayers()   handlePop() -> boolean (true = the popstate was consumed)
 *   `close` must dismiss the overlay (it normally calls handle.remove() itself).
 */
const layers = [];
let skip = 0;        // popstate events that WE caused with history.back(): the router must not see them
let nextId = 1;
let busy = 0;        // v2.6.8: > 0 while the router is opening a page; a closing layer must not step Back in that time (it would undo the new address)
let leaving = false; // v2.7.5: a full page load is under way; no closing layer may step Back now (that step CANCELS the load)
if (typeof addEventListener === 'function') addEventListener('pageshow', () => { leaving = false; });
const hist = () => (typeof history !== 'undefined' && typeof history.pushState === 'function' ? history : null);
const marker = (id) => ({ lk: 'layer', id });
const isMarker = (s) => !!s && s.lk === 'layer';

export function pushLayer(close, { soft = false } = {}) {   // v2.6.5: `soft` = a layer that only owns the Back button (the select mode of a list); keyboard shortcuts and pull-to-refresh still work
  const layer = { close, id: nextId++, entry: false, soft };
  layers.push(layer);
  const H = hist();
  if (H) { try { H.pushState(marker(layer.id), '', location.href); layer.entry = true; } catch { /* no history: Back just leaves the page, as before */ } }
  return {
    remove() {
      const i = layers.indexOf(layer); if (i >= 0) layers.splice(i, 1);
      if (!layer.entry) return;
      layer.entry = false;
      // next tick, only when this layer's entry is still the current one (no navigation happened since)
      // v2.6.8 (owner: after "Show in folder" the address bar and the page title stayed at the OLD place): a menu item that opens a page starts the navigation, but the page module loads
      // asynchronously, so this timer used to fire BEFORE the new address was pushed and stepped Back from the menu's entry, which then won. Now it waits while the router is busy.
      const tryBack = (n) => {
        if (leaving) return;
        if (busy > 0 && n < 60) { setTimeout(() => tryBack(n + 1), 50); return; }
        const h = hist(); if (h && isMarker(h.state) && h.state.id === layer.id) { skip++; h.back(); }
      };
      setTimeout(() => tryBack(0), 0);
    }
  };
}

/** v2.7.5 (owner: "Admin panel" in the sidebar menu did nothing): leave the app for another full page (/admin). The menu that was just closed must not
 *  step Back (that cancelled the load), and the new page takes the place of the menu's history entry, so one Back returns to where the person was. */
export function leaveTo(url) {
  leaving = true;
  const h = hist();
  if (h && isMarker(h.state)) location.replace(url); else location.assign(url);
}

/** Close the top layer from code (not from the Back button). Its history entry is left for handlePop() to skip later. */
export function closeTopLayer() {
  const top = layers[layers.length - 1];
  if (!top) return false;
  layers.pop(); top.entry = false;
  try { top.close(); } catch { /* closing must never throw into the router */ }
  return true;
}

/** Called by the router on every popstate. Returns true when the event was ours (the router then does nothing). */
export function handlePop() {
  if (skip > 0) { skip--; return true; }
  if (layers.length) {
    const top = layers.pop(); top.entry = false;   // its entry has just been popped by the browser
    try { top.close(); } catch { /* ignore */ }
    return true;
  }
  const h = hist();
  // v2.6.9 (owner: after "Show in folder" the browser Back changed only the address bar and a second Back went to the Library): the old code counted this step as OUR event and also swallowed
  // the NEXT popstate, so the router never showed the page the browser had arrived at. Now only the step itself is ours; the arrival is routed (a second leftover entry is stepped over the same way).
  if (h && isMarker(h.state)) { h.back(); return true; }   // a leftover entry of a layer that is long closed: step over it
  return false;
}

/** v2.6.8: the router calls this at the start of every navigation and calls the returned function when it is done. */
export function holdLayerBack() { busy++; let released = false; return () => { if (!released) { released = true; busy = Math.max(0, busy - 1); } }; }
export const layerCount = () => layers.length;
/** v2.6.5: layers that really cover the page (sheets, menus, dialogs). Shortcuts and pull-to-refresh look at this one, not at soft layers. */
export const hardLayerCount = () => layers.reduce((c, l) => c + (l.soft ? 0 : 1), 0);
export const resetLayers = () => { layers.length = 0; };
