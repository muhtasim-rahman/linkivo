/**
 * Linkivo — js/ui/pull-refresh.js  (v2.2.1 ... rewritten in v2.6.9)
 * Purpose: pull down at the top of a page to refresh it (phones). The browser's own pull-to-refresh is disabled app-wide (it reloads the whole app and
 *          replays the splash), so the app provides its own. It only runs on pages that ask for it (`enabled()`), has no setting except the optional reload stage.
 * Design: the PAGE STAYS STILL. Only a small round indicator slides down from above the screen, following the finger with resistance (a thin ring that fills while pulling).
 * v2.6.11 (owner): refresh 225, reload 400, the outer reload ring starts at 270 (finger px). ! old (v2.6.10): refresh 275, reload 400, ring from 300.
 * v2.6.10 (owner): the numbers are now REFRESH_AT 275 and RELOAD_AT 400 (finger travel in px), and the outer reload ring starts 25 px AFTER the refresh height (RELOAD_START 300) and
 *          fills up to 400. Before 300 only the refresh ring shows. pullDistance is 1:1 with the finger up to RELOAD_AT (so the owner's numbers are real pull heights), then it stiffens.
 * v2.6.9 (owner: fresh code, ONE standard height for refresh and ONE for reload): two heights, no timer.
 *          REFRESH_AT (180): the ring is full; letting go refreshes the page in place.
 *          RELOAD_AT (275): keep pulling; a second, outer ring fills and turns to the caution colour; letting go RELOADS the whole app. The hint under the ring says which one a release does.
 *          Pulling back below a height cancels that stage (a release then does the lower one). A short buzz marks each stage (where the browser allows it).
 *          The old 3.5 second hold is gone. The reload stage can be switched off in Settings > Behavior (ui.pullReload); then only the refresh stage remains.
 *          ! old note (v2.6.9): the numbers were in indicator space (after resistance), about 130 px of finger travel for a refresh and about 330 px for a reload. Since v2.6.10 they are finger px.
 * API: initPullRefresh({ scroller, onRefresh, onReload, enabled, reloadEnabled }) -> destroy()
 *      pullDistance(dy, max) -> number (pure)    indicatorY(d, inset) -> px offset of the indicator (pure)    pullStage(d, reloadOn) -> 'pull' | 'refresh' | 'reload' (pure)
 *      stageHint(stage, reloadOn) -> string (pure)    stageFill(d, reloadOn) -> 0..1 fill of the outer ring (pure)    reloadRingOn(d, reloadOn) -> boolean (pure, v2.6.10)
 *      THRESHOLD (= REFRESH_AT 180), RELOAD_AT 350, RELOAD_START 220, REST (old), restY(inset), MAX
 */
import { h } from '../core/dom.js';
import { hardLayerCount } from '../core/nav-stack.js';   // v2.6.5
import { toast } from './toast.js';
import { log } from '../core/logger.js';

// v2.6.4: a LONGER pull is needed so a small drag no longer refreshes by accident; v2.6.7: 140 -> 180. v2.6.9: the reload height is ONE fixed number above it (95), the hold timer is gone.
// ! old (v2.6.9): THRESHOLD 180, RELOAD_AT 275, MAX 310 and a damped exp curve. v2.6.10 (owner): refresh 275, reload 400, a 25 px gap before the reload ring starts.
// ! old (v2.6.10): THRESHOLD 275, RELOAD_GAP 25 (ring from 300). v2.6.11 (owner): refresh 225, reload 400, the reload ring starts at 270 (so the gap is now 45 px).
// ! old (v2.6.11): THRESHOLD 225, RELOAD_AT 400, RELOAD_START 270. v2.6.12 (owner): refresh 180, reload 380, the reload ring starts at 220 (a 40 px gap).
// ! old (v2.6.12): RELOAD_AT 380. v2.6.13 (owner): refresh 180, reload 350, ring from 220.
export const THRESHOLD = 180, REST = 72, MAX = 460, RELOAD_START = 220;
export const REFRESH_AT = THRESHOLD, RELOAD_AT = 350, RELOAD_GAP = RELOAD_START - REFRESH_AT;
const CHIP = 36, HIDDEN = -(CHIP + 12);   // v2.7.3: 30 -> 36 (the look)

/** v2.6.10: 1:1 with the finger up to the reload height (so 225 and 400 are real pull heights), then it stiffens and never passes `max`. */
export const pullDistance = (dy, max = MAX) => (dy <= 0 ? 0 : dy <= RELOAD_AT ? Math.min(dy, max) : Math.min(max, RELOAD_AT + (dy - RELOAD_AT) * 0.3));
/** Vertical position of the indicator for a pull of `d` pixels: hidden above the screen at 0, below the status bar at the threshold. */
export const indicatorY = (d, inset = 0) => HIDDEN + inset + d * 0.3875;   // v2.6.11: 0.255 -> 0.31; v2.6.12: 0.31 -> 0.3875, so with THRESHOLD 180 the indicator still ends at the same place as it did with 225
/** v2.6.12 (owner): after the release the spinner rests where the ring was when the refresh height was reached, never lower than the finger pulled it (it used to drop to a fixed 72 px spot). A longer pull glides it UP to this spot. */
export const restY = (inset = 0) => indicatorY(REFRESH_AT, inset);
/** What a release does at pull distance `d`: nothing yet ('pull'), refresh the page ('refresh') or reload the app ('reload', only when the reload stage is on). */
export const pullStage = (d, reloadOn = true) => (reloadOn && d >= RELOAD_AT ? 'reload' : d >= REFRESH_AT ? 'refresh' : 'pull');
/** The one muted line under the indicator: it only appears once a release would refresh, and only when a further stage exists. */
/** v2.7.2: after this long a refresh asks whether to reload instead. */
export const SLOW_MS = 15000;

export function stageHint(stage, reloadOn = true, d = Infinity) {
  if (!reloadOn || stage === 'pull') return '';
  if (stage === 'reload') return 'Release to reload the app';
  return d < RELOAD_START ? 'Release to refresh' : 'Release to refresh, or keep pulling to reload';   // v2.6.13 (owner): 180 to 219 = the refresh note, from 220 also the reload note
}
/** How full the outer (reload) ring is: 0 until RELOAD_START (270, a little above the refresh height), 1 at the reload height. */
export const stageFill = (d, reloadOn = true) => (!reloadOn || d <= RELOAD_START ? 0 : Math.min(1, (d - RELOAD_START) / (RELOAD_AT - RELOAD_START)));
/** v2.6.10: does the outer ring show yet? It starts at RELOAD_START (v2.6.11: 270), a little after the refresh height, not together with it. */
export const reloadRingOn = (d, reloadOn = true) => reloadOn && d >= RELOAD_START;

export function initPullRefresh({ scroller, onRefresh, onReload = () => location.reload(), enabled = () => true, reloadEnabled = () => true }) {
  const ring = h('span', { class: 'ptr-ring' });
  const outer = h('span', { class: 'ptr-hold' });   // the second (reload) ring around the indicator, conic fill driven by --h
  const hint = h('span', { class: 'ptr-hint' });
  const chip = h('div', { class: 'ptr', 'aria-hidden': 'true' }, ring, outer, hint);
  document.body.appendChild(chip);
  let startY = 0, startX = 0, pull = 0, tracking = false, busy = false, inset = 0, reloadOn = true, lastStage = 'pull';

  /** The phone's top safe-area inset in pixels (notch / status bar); measured with a probe because env() is not readable directly. */
  function measureInset() {
    const probe = h('div', { style: { position: 'fixed', top: '0', visibility: 'hidden', paddingTop: 'var(--safe-t)' } });
    document.body.appendChild(probe);
    const px = parseFloat(typeof getComputedStyle === 'function' ? getComputedStyle(probe).paddingTop : '0') || 0;
    probe.remove();
    return px;
  }
  function place(y, { animate = false } = {}) {
    chip.style.transition = animate ? 'transform 300ms cubic-bezier(0.2, 0.9, 0.3, 1), opacity 200ms ease' : 'none';
    chip.style.transform = `translate3d(0, ${y}px, 0)`;
  }
  const buzz = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch { /* not every browser */ } };
  function render(d) {
    const p = Math.max(0, Math.min(1, d / REFRESH_AT)), stage = pullStage(d, reloadOn);
    place(indicatorY(d, inset));
    chip.style.setProperty('--p', p.toFixed(3));
    chip.style.setProperty('--h', stageFill(d, reloadOn).toFixed(3));
    chip.classList.toggle('is-ready', p >= 1);
    chip.classList.toggle('is-on', d > 2);
    chip.classList.toggle('is-holding', reloadRingOn(d, reloadOn));   // v2.6.10: the outer ring starts 25 px after the refresh height (class names kept from the old hold design)
    chip.classList.toggle('is-holdready', stage === 'reload');
    hint.textContent = stageHint(stage, reloadOn, d);
    if (stage !== lastStage) { if (stage !== 'pull') buzz(stage === 'reload' ? 25 : 10); lastStage = stage; }   // one short buzz on entering a stage, none when going back
  }
  function resetStage() { lastStage = 'pull'; chip.classList.remove('is-holding', 'is-holdready'); chip.style.setProperty('--h', '0'); hint.textContent = ''; }
  function leave() {
    resetStage();
    chip.classList.remove('is-loading', 'is-ready'); chip.classList.add('is-leaving');
    place(HIDDEN + inset - 8, { animate: true });
    setTimeout(() => { if (!busy && !tracking) { chip.classList.remove('is-on', 'is-leaving'); chip.style.setProperty('--p', '0'); place(HIDDEN, {}); } }, 320);
  }

  function onStart(e) {
    if (busy || !enabled() || hardLayerCount() > 0 || e.touches.length !== 1 || scroller.scrollTop > 0) return;
    if (e.target.closest && e.target.closest('.sheet, .pop, input, textarea, .set-nav, .fade-x')) return;
    inset = measureInset(); resetStage(); try { reloadOn = reloadEnabled() !== false; } catch { reloadOn = true; }
    tracking = true; pull = 0; startY = e.touches[0].clientY; startX = e.touches[0].clientX;
    chip.classList.remove('is-leaving');
  }
  function onMove(e) {
    if (!tracking) return;
    const dy = e.touches[0].clientY - startY, dx = Math.abs(e.touches[0].clientX - startX);
    if (dy <= 0 || dx > dy || scroller.scrollTop > 0) { tracking = false; leave(); return; }
    pull = pullDistance(dy);
    render(pull);
  }
  async function onEnd() {
    if (!tracking) return;
    tracking = false;
    const stage = pullStage(pull, reloadOn);
    if (stage === 'pull') { leave(); return; }
    busy = true;
    chip.classList.add('is-loading');
    chip.style.setProperty('--p', '1');
    if (stage === 'reload') {   // the whole app starts again (the page is replaced, nothing to wait for); if it is still here after 4 seconds the reload did not happen: the indicator leaves and a new pull works
      resetStage();
      try { onReload(); } catch (e) { log.warn('pull-refresh', 'reload failed', e); busy = false; leave(); return; }
      const t = setTimeout(() => { busy = false; leave(); }, 4000); if (t && typeof t.unref === 'function') t.unref();
      return;
    }
    resetStage();
    place(restY(inset), { animate: true });          // v2.6.12: settle where the full ring was (never lower than the pull); the ring spins right there. ! old: place(REST + inset - CHIP) = a fixed spot below it
    let ask = null;
    const slow = setTimeout(() => { ask = toast('Refreshing is taking a while. Reload the app?', { sticky: true, action: { label: 'Reload', onClick: onReload } }); }, SLOW_MS);   // v2.7.2 (owner)
    if (slow && typeof slow.unref === 'function') slow.unref();
    try { await onRefresh(); } catch (e) { log.warn('pull-refresh', 'refresh failed', e); } // never an unhandled rejection from a touch handler
    finally { clearTimeout(slow); ask?.(); busy = false; leave(); }
  }
  place(HIDDEN);
  scroller.addEventListener('touchstart', onStart, { passive: true });
  scroller.addEventListener('touchmove', onMove, { passive: true });
  scroller.addEventListener('touchend', onEnd, { passive: true });
  scroller.addEventListener('touchcancel', () => { if (tracking) { tracking = false; leave(); } }, { passive: true });
  return () => { chip.remove(); };
}
