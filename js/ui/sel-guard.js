/**
 * Linkivo — js/ui/sel-guard.js  (v2.6.5)
 * Purpose: owner items 11 and 49. While a list is in select mode (folder page, History, Recycle Bin) the browser Back button, the header back button, Esc and a page reload
 *          must not throw the picks away without asking. With nothing picked there is nothing to lose, so select mode simply closes.
 *          Back goes through a SOFT back layer (core/nav-stack.js): it owns the Back button but keyboard shortcuts and pull-to-refresh keep working.
 *          The reload / close-tab question is the browser's own box (core/leave-guard.js), shown only while at least one item is picked.
 * v2.6.7 (owner): leaving is asked too. A tab / page change (router page guard) and the header Back ask once, and a YES drops the selection AND goes on; Back (browser) does the same
 *          (`back` option). Cancel leaves the selection exactly as it was.
 * v2.6.10 (owner): Back (browser, phone) with something picked asks once; a YES unselects and STAYS on the page (it used to go back to the previous page as well).
 * v2.6.9 (owner): after Ctrl+C / Ctrl+X the picks stay, and closing the selection (Back, page switch, Esc, reload) asks nothing while they are unchanged: `skipAsk()` says so.
 * API: createSelGuard({ count() -> number, drop(), noun?, back?, skipAsk?() -> boolean }) -> { start(), stop(), ask({ leaving? }) -> Promise<boolean> }
 *        start()  select mode turned on          stop()  select mode turned off (always call it, also on unmount)
 *        ask()    for header back and Esc: closes select mode (after a question when something is picked); true = select mode is closed now
 */
import { pushLayer } from '../core/nav-stack.js';
import { addLeaveGuard, addPageLeaveGuard } from '../core/leave-guard.js';
import { confirmDialog } from './confirm.js';
import { plural } from '../core/format.js';

export function createSelGuard({ count, drop, noun = 'link', back = null, skipAsk = () => false }) {
  let layer = null, offLeave = null, offPage = null, asking = null, live = false;

  /** Closes select mode, asking first when something is picked. Two quick calls share one question. */
  function ask({ leaving = false } = {}) {
    const n = count();
    if (n <= 0 || skipAsk()) { drop(); return Promise.resolve(true); }   // v2.6.9: nothing to lose, or the picks were just copied / cut
    if (asking) return asking;
    asking = confirmDialog(leaving
      ? { title: 'Leave and unselect?', message: `${plural(n, noun)} will be unselected.`, confirmLabel: 'Leave', cancelLabel: 'Keep selecting' }
      : { title: 'Close the selection?', message: `${plural(n, noun)} will be unselected.`, confirmLabel: 'Close selection', cancelLabel: 'Keep selecting' })
      .then((ok) => { asking = null; if (ok) drop(); return ok; });
    return asking;
  }
  // The browser Back button popped our layer already: ask, and when the person keeps selecting, put the layer back for the next Back press.
  // v2.6.10 (owner): a YES closes the selection and the page STAYS where it is (everything unselected). v2.6.7 / v2.6.8 also ran `back` here, which took the person to the previous page.
  // ! old: else if (ok && back) setTimeout(back, 150);   (the `back` option is still accepted so callers keep working; it is no longer used)
  const onBack = () => { layer = null; ask({ leaving: true }).then((ok) => { if (!ok && live) layer = pushLayer(onBack, { soft: true }); }); };   // v2.6.7: a YES also goes back. v2.6.8 (owner: after the question the page stayed): the question's own back entry is removed first (next tick), THEN Back runs; called at once it only removed that entry

  return {
    start() { if (live) return; live = true; layer = pushLayer(onBack, { soft: true }); offLeave = addLeaveGuard(() => live && count() > 0 && !skipAsk()); offPage = addPageLeaveGuard(() => (live && count() > 0 && !skipAsk() ? ask({ leaving: true }) : true)); },
    stop() { live = false; if (layer) { layer.remove(); layer = null; } if (offLeave) { offLeave(); offLeave = null; } if (offPage) { offPage(); offPage = null; } },
    ask
  };
}
