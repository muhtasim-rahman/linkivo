/**
 * Linkivo — js/features/preview/preview-fullscreen.js  (v2.6.3, owner request)
 * Purpose: who gets the Fullscreen button of the Preview, and how fullscreen is entered.
 *          - The installed app on a PHONE has no button (the app already fills the screen).
 *          - A phone's browser has the button and uses the browser's REAL fullscreen (not a CSS imitation). A browser that can not do element fullscreen (iPhone Safari) has no button.
 *          - A computer has the button, in the browser and in the installed app (real fullscreen, as before).
 * API: fullscreenPlan({ touch, standalone, supported }) -> { show, real }  (pure, tested)      requestFull(el) -> Promise<boolean>      exitFull() -> Promise<void>      canFullscreen(el)
 */
export const fullscreenPlan = ({ touch = false, standalone = false, supported = true } = {}) => ({ show: !!supported && !(touch && standalone), real: !!supported });

export const canFullscreen = (el = typeof document !== 'undefined' ? document.documentElement : null) => !!(el && (el.requestFullscreen || el.webkitRequestFullscreen));

export async function requestFull(el = document.documentElement) {
  try { if (el.requestFullscreen) await el.requestFullscreen(); else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen(); else return false; return true; } catch { return false; }
}
export async function exitFull() {
  try { if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen(); else if (document.webkitFullscreenElement && document.webkitExitFullscreen) await document.webkitExitFullscreen(); } catch { /* already out */ }
}
