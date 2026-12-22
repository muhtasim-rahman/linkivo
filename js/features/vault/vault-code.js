/**
 * Linkivo — js/features/vault/vault-code.js  (v2.7.3)
 * Purpose: the "change the folder-lock code" steps as a piece that runs INSIDE an already open PIN popup. Two places use it: Settings > Folder lock > Change code (vault-flows.js)
 *          and the unlock popup itself (vault-unlock.js, owner: "inside the vault popup there should be an option to change the vault lock"). One popup, steps swap inside it (pin-flow.js rule).
 * API: changeCodeSteps(flow) -> true (changed) | false (failed, said in a toast) | null (the popup was closed)      codeMessage(error) -> string
 * The Worker (/vault/set) checks the current code and the new one; nothing about the code is kept here. The vault session ends on the server when the code changes, so this device is emptied too.
 */
import { toast } from '../../ui/toast.js';
import { vaultCall, closeVault } from '../../core/vault.js';
import { describeError } from '../lock/pin-sheet.js';
import { stagePad, stageCreate } from '../lock/pin-flow.js';

/** One short sentence for an error of the vault routes (shared with vault-flows.js). */
export const codeMessage = (e) => {
  if (e && e.code === 'vault_not_empty') return 'Move every locked folder out first, then turn locked folders off.';
  if (e && e.code === 'sync_first') return 'Linkivo is still saving changes. Wait a moment and try again.';
  if (e && e.code === 'unlock_failed') return 'Not every folder could be unlocked, so folder lock stays on. Try again.';
  if (e && e.code === 'reauth_required') return 'Please try again: confirm it is you once more.';
  if (e && e.code === 'bad_pin') return 'That code is not allowed. Use six digits that are not all the same and not a straight run.';
  return describeError(e).text;
};

export async function changeCodeSteps(flow) {
  const current = await stagePad(flow, { digits: 6, text: 'Enter your current six-digit code.' }); if (!current) return null;
  flow.setTitle('Choose a new code');
  const next = await stageCreate(flow, { digits: 6 }); if (!next) return null;
  flow.working('Changing the code...');
  try { await vaultCall('/vault/set', { code: next, current }); }
  catch (e) { toast(codeMessage(e), { type: 'error' }); return false; }
  await closeVault({ remote: false });   // the server ended the session; empty this device too
  return true;
}
