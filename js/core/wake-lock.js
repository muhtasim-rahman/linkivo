/**
 * Linkivo — js/core/wake-lock.js  (v2.2.1; v2.7.4: every long task, not only an import)
 * Purpose: a phone that goes to sleep pauses the browser, and a long task (import, title fetch, link check, moving locked folders, export) stops with it. While one runs this asks the
 *          Screen Wake Lock API (where the browser has it) to keep the screen on, and lets go when the last one ends. It only works while Linkivo is in front: a browser cannot stop
 *          a person from switching the screen off, and nothing keeps a CLOSED browser working.
 * API: holdAwake() -> release()      withAwake(fn) -> Promise (the result of fn)      watchQueue(queue, enabled) -> stop()   (queue: isBusy(), subscribe(fn) -> off)
 */
let lock = null, holders = 0, asking = false, bound = false;
const can = () => typeof navigator !== 'undefined' && !!navigator.wakeLock && typeof document !== 'undefined';

async function sync() {
  if (!holders) { const l = lock; lock = null; try { await l?.release(); } catch { /* already gone */ } return; }
  if (lock || asking || document.visibilityState !== 'visible') return;
  asking = true;
  try { const l = await navigator.wakeLock.request('screen'); lock = l; l.addEventListener('release', () => { if (lock === l) lock = null; }); }
  catch { /* refused (battery saver): the task runs without it */ }
  finally { asking = false; if (!holders) sync(); }
}

export function holdAwake() {
  if (!can()) return () => {};
  if (!bound) { bound = true; document.addEventListener('visibilitychange', sync); }   // the browser drops the lock when the tab is hidden
  holders += 1; sync();
  let done = false;
  return () => { if (done) return; done = true; holders -= 1; sync(); };
}

export async function withAwake(fn) { const release = holdAwake(); try { return await fn(); } finally { release(); } }

export function watchQueue(queue, enabled = () => true) {
  let release = null, timer = 0;
  const check = () => { const busy = queue.isBusy() && enabled(); if (busy && !release) release = holdAwake(); else if (!busy && release) { release(); release = null; } };
  const off = queue.subscribe(() => { check(); clearTimeout(timer); timer = setTimeout(check, 600); });   // the last job is counted out just after its last message
  check();
  return () => { off && off(); clearTimeout(timer); release?.(); release = null; };
}
