/**
 * Linkivo — js/ui/sel-guard.js  (v2.6.5)
 * Purpose: owner items 11 and 49. While a list is in select mode (folder page, History, Recycle Bin) the browser Back button, the header back button, Esc and a page reload
 *          must not throw the picks away without asking. With nothing picked there is nothing to lose, so select mode simply closes.
 *          Back goes through a SOFT back layer (core/nav-stack.js): it owns the Back button but keyboard shortcuts and pull-to-refresh keep working.
 *          The reload / close-tab question is the browser's own box (core/leave-guard.js), shown only while at least one item is picked.
 * v2.6.6 (owner): (1) the Back button now asks and, when confirmed, closes the selection AND goes back (it used to stay on the page); (2) opening another tab or page (sidebar, bottom bar,
 *          any link) asks first through the router's leave guard (`router` option); Cancel keeps the selection exactly as it was.
 * API: createSelGuard({ count() -> number, drop(), noun?, router? }) -> { start(), stop(), ask() -> Promise<boolean> }
 *        start()  select mode turned on          stop()  select mode turned off (always call it, also on unmount)
 *        ask()    for header back and Esc: closes select mode (after a question when something is picked); true = select mode is closed now
 */
import { pushLayer } from '../core/nav-stack.js';
import { addLeaveGuard } from '../core/leave-guard.js';
import { confirmDialog } from './confirm.js';
import { plural } from '../core/format.js';

export function createSelGuard({ count, drop, noun = 'link', router = null }) {
  let layer = null, offLeave = null, asking = null, live = false;

  /** Closes select mode, asking first when something is picked. Two quick calls share one question. */
  function ask() {
    const n = count();
    if (n <= 0) { drop(); return Promise.resolve(true); }
    if (asking) return asking;
    asking = confirmDialog({ title: 'Close the selection?', message: `${plural(n, noun)} will be unselected.`, confirmLabel: 'Close selection', cancelLabel: 'Keep selecting' })
      .then((ok) => { asking = null; if (ok) drop(); return ok; });
    return asking;
  }
  // The browser Back button popped our layer already: ask, and when the person keeps selecting, put the layer back for the next Back press.
  // v2.6.6: confirmed (or nothing picked) = the selection is off and the page goes back, as the person pressed Back
  const onBack = () => { layer = null; ask().then((ok) => { if (!ok && live) layer = pushLayer(onBack, { soft: true }); else if (ok) { try { history.back(); } catch { /* no history */ } } }); };

  return {
    start() { if (live) return; live = true; layer = pushLayer(onBack, { soft: true }); offLeave = addLeaveGuard(() => live && count() > 0); if (router && router.setLeaveGuard) router.setLeaveGuard(() => (live && count() > 0 ? ask() : true)); },
    stop() { live = false; if (layer) { layer.remove(); layer = null; } if (offLeave) { offLeave(); offLeave = null; } if (router && router.setLeaveGuard) router.setLeaveGuard(null); },
    ask
  };
}
