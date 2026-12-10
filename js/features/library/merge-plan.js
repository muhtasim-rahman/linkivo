/**
 * Linkivo — js/features/library/merge-plan.js  (v2.6.11)
 * Purpose: the pure decisions of "Merge into": is the lock a question, is the name a question, which folder survives and which one moves.
 *          No DOM and no engine here, so tests can pin every rule (folder-actions.js draws the sheet and runs the merge).
 * Owner rules (v2.6.11):
 *   - The locked / not locked choice is asked ONLY when exactly one of the two folders is locked. Both locked = locked, both normal = normal, no question.
 *   - When the two names differ, the person picks which name (and with it the colour and icon) the merged folder keeps. The default is the folder it was merged INTO.
 *   - The folder with FEWER links is the one that moves (less time, fewer reads and writes): the bigger folder survives. When one is locked and one is not, the survivor is the folder whose
 *     lock state is the wanted result, so only the links that must change state are touched (nothing is locked or unlocked twice).
 * API: needsLockChoice(a, b) -> bool     needsNameChoice(a, b) -> bool     planMerge(source, target, { lock, name }) -> { wantLock, keep, gone, nameFrom, rename, moves }
 */

/** True when exactly one of the two folders is locked: only then the person decides whether the merged folder is locked. */
export const needsLockChoice = (a, b) => !!(a && a.lk) !== !!(b && b.lk);

const norm = (s) => String(s == null ? '' : s).trim().toLowerCase();
/** True when the two names differ (ignoring case and outer spaces): only then the person picks a name. */
export const needsNameChoice = (a, b) => norm(a && a.name) !== norm(b && b.name);

/**
 * @param source  the folder the person started the merge from (its links move into `target` in the person's mind)
 * @param target  the folder it was merged into
 * @param opts    lock: true | false | null (null = the default, locked, used only when exactly one folder is locked)
 *                name: 'source' | 'target' (which folder's name, colour and icon the merged folder keeps; default 'target')
 */
export function planMerge(source, target, { lock = null, name = 'target' } = {}) {
  const sl = !!source.lk, tl = !!target.lk;
  const wantLock = sl && tl ? true : !sl && !tl ? false : lock === null ? true : !!lock;
  let keep, gone;
  if (sl !== tl) { keep = sl === wantLock ? source : target; gone = keep === source ? target : source; }   // mixed: the survivor already has the wanted lock state
  else { const sc = source.lc || 0, tc = target.lc || 0; keep = sc > tc ? source : target; gone = keep === source ? target : source; }   // equal lock state: the bigger folder stays, the smaller one moves (a tie keeps the target)
  const nameFrom = name === 'source' ? source : target;
  return { wantLock, keep, gone, nameFrom, rename: nameFrom.id !== keep.id, moves: gone.lc || 0 };
}
