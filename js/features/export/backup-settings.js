/**
 * Linkivo — js/features/export/backup-settings.js  (v2.6.12)
 * Purpose: the preferences that go into a Linkivo backup (`settings`): the ones that sync with the account (the same list as Settings > Account > Select which settings to sync), with their current values.
 *          Never anything of the PIN, the app lock, the vault or a sign-in (keys starting lock., guest., vault., sync., auth., device.).
 * API: backupSettings(store?) -> { [key]: value }
 */
import { CATALOG } from '../settings/catalog.js';
import { syncedEntries } from '../../core/sync-choice.js';
import { prefs } from '../../core/local-prefs.js';
const NEVER = /^(lock|guest|vault|sync|auth|device|accounts|login)\./;
export function backupSettings(store = prefs) {
  const out = {};
  for (const e of syncedEntries(CATALOG, store)) { if (!e.key || NEVER.test(e.key)) continue; const v = store.get(e.key, undefined); if (v !== undefined && v !== null) out[e.key] = v; }
  return out;
}
