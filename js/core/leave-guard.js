/**
 * Linkivo — js/core/leave-guard.js  (v2.6.4)
 * Purpose: owner request (v2.6.4): reloading the page or closing the tab while work is still running (an import, a bulk delete, a title fetch ...) or while several
 *          links are selected must ask first. The browser shows its own standard "Leave site?" box (apps cannot change its words), and only when a guard says "yes, work
 *          would be lost". Jobs are saved and resume after a reload, but the part that is running right now stops, so the question is fair.
 * API: addLeaveGuard(fn) -> remove()      fn() -> boolean (true = something would be interrupted)      installLeaveGuard() -> remove()      shouldWarn() -> boolean (pure enough to test)
 */
const guards = new Set();
export const addLeaveGuard = (fn) => { guards.add(fn); return () => guards.delete(fn); };
export function shouldWarn() { for (const fn of [...guards]) { try { if (fn()) return true; } catch { /* a broken guard never blocks leaving */ } } return false; }
export function installLeaveGuard() {
  const onUnload = (e) => { if (!shouldWarn()) return; e.preventDefault(); e.returnValue = ''; return ''; };
  window.addEventListener('beforeunload', onUnload);
  return () => window.removeEventListener('beforeunload', onUnload);
}
