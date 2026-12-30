/**
 * Linkivo — js/features/vault/vault-flows.js  (v2.5.2)
 * Purpose: the popups behind Settings > Security > Locked folders. Each flow is ONE popup (pin-flow.js) like the app-lock flows. The code is a separate six-digit code: it is never
 *          the app PIN, and the Worker (/vault/*) is the only place that checks it.
 * API: setupVaultFlow() changeVaultCodeFlow() removeVaultFlow() forgotVaultCodeFlow()   (each resolves true when it changed something)
 */
import { toast } from '../../ui/toast.js';
import { getSession } from '../../core/session.js';
import { getLock, verifyPin } from '../../core/lock.js';
import { vaultCall, closeVault, openVault } from '../../core/vault.js';
import { getEngine } from '../../core/app-data.js';
import { vaultEntries } from '../../engine/vault-layer.js';
import { describeError } from '../lock/pin-sheet.js';
import { h } from '../../core/dom.js';
import { offerShareVault } from './share-notice.js';   // v2.6.1
import { openPinFlow, stagePad, stageCreate, stageForm } from '../lock/pin-flow.js';
import { verifiedPin, forgetVerifiedPin, GATE_MS } from '../../core/security-gate.js';   // v2.6.2
import { confirmItsYou } from '../lock/forgot-pin.js';
import { changeCodeSteps, codeMessage } from './vault-code.js';   // v2.7.3

const message = codeMessage;   // v2.7.3: the text lives in vault-code.js now (the unlock popup uses it too)

/** Turn folder lock on: the six-digit code, typed twice. Nothing is saved until the second entry matches; closing the popup earlier sets nothing. The app PIN is NOT asked here: it was
 *  confirmed to open these settings (security-gate.js keeps it in memory for the 3 minute window; the Worker still checks it). Only when that memory is gone is it asked once, first.
 *  v2.7.7 (owner): the second step (choosing a symbol for the search box) is gone, because the search box no longer unlocks. */
export async function setupVaultFlow() {
  const flow = await openPinFlow({ title: 'Choose your code' });
  let current;
  if (getLock().hasPin) {
    current = verifiedPin(GATE_MS);
    if (!current) {
      flow.setTitle('Confirm your PIN');
      current = await stagePad(flow, { text: 'Enter your app PIN to continue.', known: true, check: async (p) => { await verifyPin(p); return ''; } });
      if (!current) return false;
      flow.setTitle('Choose your code');
    }
  }
  const code = await stageCreate(flow, { digits: 6, text: 'Choose six digits (not all the same, not a straight run). It is not your app PIN. You will type it twice.' });
  if (!code) { forgetVerifiedPin(); return false; }
  flow.working('Turning on folder lock...');
  try { await vaultCall('/vault/set', { code, current }); }
  catch (e) { forgetVerifiedPin(); await flow.finish(); toast(message(e), { type: 'error' }); return false; }
  forgetVerifiedPin();   // used: the PIN leaves memory now
  await flow.finish();
  if (!(await offerShareVault())) toast('Folder lock is on.');   // v2.6.3 (owner): after EVERY setup: the permission popup when "Include locked folders" is off, else the one-time notice (it doubles as the confirmation)
  return true;
}

export async function changeVaultCodeFlow() {
  const flow = await openPinFlow({ title: 'Change the code' });
  const r = await changeCodeSteps(flow);   // v2.7.3: the steps are shared with the unlock popup (vault-code.js)
  if (r === null) return false;
  await flow.finish();
  if (r) { toast('Code changed.'); await offerShareVault({ noticeWhenOn: false }); }   // v2.6.3 (owner): a new code asks again when sharing for locked folders is off
  return r === true;
}

export async function removeVaultFlow() {
  const flow = await openPinFlow({ title: 'Turn off folder lock' });
  const code = await stagePad(flow, { digits: 6, text: 'Enter your code to turn off folder lock.' }); if (!code) return false;
  flow.working('Turning off...');
  let moved = 0;
  try {
    try { await vaultCall('/vault/remove', { code }); }
    catch (e) {
      if (!(e && e.code === 'vault_not_empty')) throw e;
      // v2.5.6 (owner): no more "move every folder out yourself". The code is already right (the Worker checks it BEFORE it looks inside), so open the vault with it, show ONE red popup and,
      // on confirm, unlock everything and turn the lock off. The code is used again from memory for the last step; the person types it once and it is never stored.
      moved = await unlockEverything(flow, code);
      if (moved < 0) return false;                                  // cancelled: the vault was closed again
      flow.working('Turning off...');
      await vaultCall('/vault/remove', { code });
    }
  } catch (e) { await flow.finish(); toast(message(e), { type: 'error' }); return false; }
  await closeVault({ remote: false });
  await flow.finish(); toast(moved ? `Folder lock is off. ${plural(moved, 'folder')} back in your library.` : 'Folder lock is off.'); return true;
}

const plural = (n, w) => `${n} ${w}${n === 1 ? ' is' : 's are'}`;

/**
 * The red step of turning folder lock off. Opens the vault, tells the person exactly what happens, then moves every locked folder (with its links and their pictures) back to the library.
 * Returns the number of folders moved, or -1 when the person chose to keep folder lock (the vault is closed again). Throws when the move fails; the vault is then left on and open.
 */
async function unlockEverything(flow, code) {
  const engine = getEngine();
  flow.working('Opening locked folders...');
  await openVault(code);
  const fids = [...engine.lk.folders], { links } = vaultEntries(engine);
  flow.setTitle('Unlock all locked folders?');   // v2.6.2 (owner): the popup keeps the normal theme; only the main button is red
  const yes = await stageForm(flow, {
    text: `Turning folder lock off unlocks ${fids.length === 1 ? '1 locked folder' : `all ${fids.length} locked folders`} (${links === 1 ? '1 link' : `${links} links`}). They move back to your library and show up everywhere again: Library, search, Random Discover and every other page. Nothing is deleted.`,
    go: { label: 'Unlock all and turn off', onClick: async () => true }, cancelLabel: 'Keep folder lock', danger: true
  });
  if (!yes) { flow.tone(null); await closeVault(); return -1; }
  let last = 0;
  const progress = (done, total) => { if (Date.now() - last < 250 && done < total) return; last = Date.now(); flow.working(`Unlocking... ${done} of ${total} links`); };
  progress(0, links);
  try { await engine.unlockFolders(fids, progress); }
  catch (e) { flow.tone(null); throw Object.assign(e || new Error('move_failed'), { code: (e && e.code) === 'sync_first' ? 'sync_first' : 'unlock_failed' }); }
  flow.tone(null);
  return fids.length;
}

/** Forgot the code: sign in again (password or Google), choose a new code. Every locked folder and link is kept. */
export async function forgotVaultCodeFlow() {
  const session = getSession(); if (session.mode !== 'account') return false;
  const flow = await openPinFlow({ title: 'Reset the code' });
  const ok = await confirmItsYou(flow, session.user, 'You will sign in again to prove it is you, then choose a new code. Your locked folders and links stay exactly as they are.');
  if (!ok) return false;
  flow.setTitle('Choose a new code');
  const code = await stageCreate(flow, { digits: 6 }); if (!code) return false;
  flow.working('Saving the new code...');
  try { await vaultCall('/vault/reset', { code }); }
  catch (e) { await flow.finish(); toast(message(e), { type: 'error' }); return false; }
  await closeVault({ remote: false });
  await flow.finish(); toast('Your code was reset.'); return true;
}
