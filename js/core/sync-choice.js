/**
 * Linkivo — js/core/sync-choice.js  (v2.3.1, storage changed v2.3.2)
 * Purpose: which settings follow the account (owner request: "Select which settings to sync"). Everything syncs EXCEPT the settings the person turned off
 *          in the popup. A few settings are off from the start because they describe THIS device (theme, accent, sidebar): they carry `local: true` in the
 *          catalog. The popup list is built from the catalog every time, so a setting added in a later version is in it automatically (ticked, unless it
 *          says `local: true`).
 *          v2.3.2 (owner: "the sync list itself must sync"): the choice is stored as ONE pref per setting, `sync.c.<id>` = true | false, written only when the person
 *          changes it (no value = the default). These prefs are always part of the synced keys, so a choice made on one device reaches the others, and the
 *          other devices then rebuild their list of synced keys (core/app-data.js). Arrays were too long for the 200-character limit of a synced value.
 * API: EXTRA_SYNC_KEYS (v2.5.7)     choiceKey(entry) -> 'sync.c.<id>'      choiceKeys(catalog) -> string[] (every setting that can be chosen)
 *      isSynced(entry, store) -> boolean      setSynced(entry, on, store)      syncedEntries(catalog, store) -> entries that sync
 *      syncedKeySet(catalog, store) -> string  (stable text of the synced keys, to detect a change)
 *      syncGroups(catalog, sections, store) -> [{ section, entries:[{ entry, on }] }]   (rows with `key` only; custom rows hold no value)
 */
/** v2.5.7 (owner: "settings do not sync"): preferences that are changed on a page and are not rows of the Settings catalog (Random's Options panel: next link by itself, point influence,
 *  points drift). They were never sent to the account. They always sync, with no row in the sync popup (the catalog keeps its six Random defaults, owner decision v2.4.2). */
// v2.6.12 (owner: "some settings do not sync; the ones that stay outside sync must be in the Select which settings to sync list"): these preferences are changed on a PAGE and are not rows of the Settings
// catalog, so the popup could not list them (v2.5.7 sent the first three to the account with no way to turn that off, and the two Random switches for Microlink and thum.io were never synced). They are now ENTRIES of
// the popup (section Random Discover, synced by default like any setting) without becoming rows in Settings (the catalog keeps its six Random defaults, owner decision v2.4.2).
export const EXTRA_ENTRIES = Object.freeze([
  { id: 'rndAuto', key: 'random.auto', section: 'random', label: 'Next link by itself (Random)', desc: 'The automatic mode timing set in the Random page options.' },
  { id: 'rndGamma', key: 'random.gamma', section: 'random', label: 'Point influence (Random)', desc: 'How strongly points matter, set in the Random page options.' },
  { id: 'rndDrift', key: 'random.drift', section: 'random', label: 'Let points drift to 100 (Random)', desc: 'Set in the Random page options.' },
  { id: 'rndMicro', key: 'random.microlink', section: 'random', label: 'Microlink inside Random', desc: 'Whether Random may ask Microlink for page data (off by default).' },
  { id: 'rndThum', key: 'random.thum', section: 'random', label: 'thum.io inside Random', desc: 'Whether Random may take thum.io screenshots (off by default).' }
]);
export const EXTRA_SYNC_KEYS = Object.freeze([]);   // ! old (v2.5.7): ['random.auto', 'random.gamma', 'random.drift'] always synced, with no row in the popup. They are EXTRA_ENTRIES now.
const withExtras = (catalog) => (catalog.some((e) => e.id === EXTRA_ENTRIES[0].id) ? catalog : [...catalog, ...EXTRA_ENTRIES]);
export const choiceKey = (entry) => 'sync.c.' + entry.id;
const choosable = (e) => !!(e && e.key && !e.device);
export const choiceKeys = (catalog) => withExtras(catalog).filter(choosable).map(choiceKey);

export function isSynced(entry, store) {
  if (!choosable(entry)) return false;                  // `device: true` never syncs (not even offered)
  const v = store.get(choiceKey(entry), undefined);
  if (typeof v === 'boolean') return v;
  return !entry.local;                                  // no choice made: the default
}
export function setSynced(entry, on, store) {
  if (!choosable(entry)) return;
  if (isSynced(entry, store) === !!on && store.get(choiceKey(entry), undefined) === undefined) return;   // same as the default and never chosen: nothing to store
  store.set(choiceKey(entry), !!on);
}
export const syncedEntries = (catalog, store) => withExtras(catalog).filter((e) => isSynced(e, store));
export const syncedKeySet = (catalog, store) => syncedEntries(catalog, store).map((e) => e.key).sort().join('|');
export function syncGroups(catalog, sections, store) {
  return sections.map((s) => ({ section: s, entries: withExtras(catalog).filter((e) => e.section === s.id && choosable(e)).map((e) => ({ entry: e, on: isSynced(e, store) })) })).filter((g) => g.entries.length);
}
