/**
 * Linkivo — js/features/vault/vault-unlock.js  (v2.5.3)
 * Purpose: the way to open the locked folders: the code popup (the Locked folders card in Menu, Profile and Settings, the account menu, Find duplicates, and before locking a folder).
 *          Success is a toast with the padlock opening inside it. A wrong code says nothing about WHY (it counts toward the lockout like a wrong PIN).
 *          v2.7.7 (owner): the search box no longer unlocks anything.
 * v2.7.3 (owner): both code pads have a "Change code" link. It runs the change steps inside the same popup, then shows the pad again so the new code can be typed at once.
 * API: unlockFlow({ title }) -> Promise<boolean>   ensureVaultOpen({ title }) -> Promise<{ ok, wasOpen }>   remainingText() -> string
 */
import { toast } from '../../ui/toast.js';
import { playUnlockBurst, unlockToastLead } from '../../ui/unlock-burst.js';   // v2.7.7: moved here from the search page
import { getVault, openVault } from '../../core/vault.js';
import { getLock } from '../../core/lock.js';   // v2.5.5
import { openPinFlow, stagePad, PAD_EXTRA } from '../lock/pin-flow.js';
import { changeCodeSteps } from './vault-code.js';   // v2.7.3

/** v2.5.4: "open" for the person = the locked folders are loaded. A quiet session (locking a folder) is open for the server only. */
const isOpen = () => { const v = getVault(); return !!v.open && !v.quiet; };

/** The code pad shared by both popups: loops while the person changes the code from inside it. Resolves the code, or null when the popup was closed. */
async function codePad(flow, { title, text, submitLabel, quiet = false }) {
  let say = text;
  for (;;) {
    const done = await stagePad(flow, { digits: 6, text: say, submitLabel, extra: 'Change code', check: async (code) => { if (quiet) await openVault(code, { quiet: true }); else await openVault(code); return ''; } });   // a wrong code throws: the pad shows the same message as a wrong PIN
    if (done !== PAD_EXTRA) return done;
    flow.setTitle('Change the code');
    const r = await changeCodeSteps(flow); if (r === null) return null;
    flow.setTitle(title); say = r ? 'Code changed. Enter the new code to continue.' : text;
  }
}

/** The code pad. Resolves true when the vault is open afterwards. */
export async function unlockFlow({ title = 'Unlock locked folders' } = {}) {
  if (isOpen()) return true;
  const flow = await openPinFlow({ title });
  const done = await codePad(flow, { title, text: 'Enter your six-digit code.', submitLabel: 'Unlock' });
  if (!done) return false;
  await flow.finish();
  const lead = unlockToastLead(); toast('Locked folders are open.', { lead, duration: 2400 }); playUnlockBurst(lead, { inline: true, hold: 1500 });
  return true;
}

/** For actions that need the vault (locking a folder): opens it when it is closed and says whether it was open before (the caller closes it again afterwards). */
export async function ensureVaultOpen({ title } = {}) {
  const wasOpen = isOpen();
  if (wasOpen) return { ok: true, wasOpen: true };
  const flow = await openPinFlow({ title: title || 'Enter your code' });
  const done = await codePad(flow, { title: title || 'Enter your code', text: 'Enter your six-digit code to continue.', submitLabel: 'Continue', quiet: true });   // v2.5.4: quiet = only the server session, the folders that are already locked stay hidden
  if (!done) return { ok: false, wasOpen: false };
  await flow.finish(); return { ok: true, wasOpen: false };
}

/** v2.5.5 (owner): there is no timer setting. Says when the locked folders close again. */
export function remainingText() {
  const v = getVault(); if (!v.open) return '';
  return getLock().enabled ? 'Locked again when the app locks.' : 'Locked again after a reload or 15 minutes without use.';
}
