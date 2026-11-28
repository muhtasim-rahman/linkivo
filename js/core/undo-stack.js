/**
 * Linkivo — js/core/undo-stack.js  (v2.6.2, owner request)
 * Purpose: Ctrl+Z brings back what was just deleted (links, folders) and Ctrl+Shift+Z (or Ctrl+Y) deletes it again. The stack lives in memory only: a reload forgets it
 *          (owner: "until the reload"). The Undo button of the toast and Ctrl+Z share the same entry, so one delete is never undone twice.
 * API: pushUndo({ label, undo(), redo() }) -> entry      undoEntry(entry) -> Promise<boolean>      undoLast() -> Promise<boolean>      redoLast() -> Promise<boolean>
 *      undoDepth() -> number      clearUndo()
 */
import { toast } from '../ui/toast.js';
import { log } from './logger.js';

const undos = [], redos = [], MAX = 30;

export function pushUndo(entry) {
  const e = { label: entry.label || 'last change', undo: entry.undo, redo: entry.redo };
  undos.push(e); if (undos.length > MAX) undos.shift();
  redos.length = 0;                       // a new action ends the redo chain
  return e;
}
export async function undoEntry(e) {
  const i = undos.indexOf(e); if (i < 0) return false;
  undos.splice(i, 1);
  try { await e.undo(); redos.push(e); return true; } catch (err) { log.warn('undo', 'undo failed', String(err && err.message || err)); toast('That could not be undone.', { type: 'error' }); return false; }
}
export async function undoLast() {
  const e = undos[undos.length - 1]; if (!e) return false;
  const ok = await undoEntry(e);
  if (ok) toast(`Undone: ${e.label}.`);
  return ok;
}
export async function redoLast() {
  const e = redos.pop(); if (!e) return false;
  try { await e.redo(); undos.push(e); toast(`Done again: ${e.label}.`); return true; } catch (err) { log.warn('undo', 'redo failed', String(err && err.message || err)); toast('That could not be done again.', { type: 'error' }); return false; }
}
export const undoDepth = () => undos.length;
export function clearUndo() { undos.length = 0; redos.length = 0; }
