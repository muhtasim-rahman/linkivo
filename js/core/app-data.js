/**
 * Linkivo — js/core/app-data.js  (v2.1.0)
 * Purpose: owns the data layer for the current session: the Engine (local for guests, cloud for accounts) and its job queue.
 *          Features call getEngine() / getQueue(); nothing else decides which engine is used.
 * API: initData(session) -> Promise<void>   teardownData() -> Promise<void>   getEngine() getQueue() getImportLog() getHistory() recordOpen(link, src) dataReady() -> boolean
 */
import { watchQueue } from './wake-lock.js';
import { closeVaultLocal, bindVaultEngine, subscribeVault } from './vault.js';
import { registerVaultMoveJob } from '../features/vault/lock-job.js';   // v2.5.3
import { toast } from '../ui/toast.js';
import { createLocalEngine } from '../engine/local-engine.js';
import { createCloudEngine } from '../engine/cloud-engine.js';
import { createSupabaseAdapter } from '../engine/supabase-adapter.js';
import { CACHE_DB } from './config.js';
import { createJobQueue } from '../engine/job-queue.js';
import { registerImportJobs, pruneJobs } from '../features/import/import-job.js';
import { registerCheckJob } from '../features/check/check-job.js';
import { checkLinks } from './worker-client.js';
import { fetchMeta, whoami, setMasterReader } from './worker-client.js';
import { createDeviceService } from './devices.js';
import { loadFirebase } from './firebase-loader.js';
import { log } from './logger.js';
import { prefs } from './local-prefs.js';
import { createSettingsSync } from './settings-sync.js';
import { createImportLog } from './import-log.js';
import { createHistory } from './history.js';   // v2.4.1
import { isAdminView } from './admin.js';
import { getBox } from './lock.js';   // v2.5.0
import { openDbSafe } from '../engine/idb.js';
import { openEncryptedDb, openPlainDb } from '../engine/encrypted-db.js';
import { GUEST_DB } from '../engine/local-engine.js';

/** v2.5.0: while the app lock is on (and unlocked) the copy on this device is opened through the encrypted wrapper. A plain copy is encrypted in place, a copy made with another PIN
 *  is thrown away for an account (it is downloaded again) and refused for a guest. No key (lock off) = the normal plain database. */
async function openSessionDb(session) {
  const box = getBox();
  const inner = await openDbSafe(session.mode === 'guest' ? GUEST_DB : CACHE_DB(session.user.uid));
  if (!box) return openPlainDb(inner, { account: session.mode !== 'guest' });   // v2.7.2: a sealed copy left from a lock that is off now must not be read as it is
  return openEncryptedDb(inner, box, { discardUnreadable: session.mode !== 'guest' });
}
let engine = null, queue = null, scope = null, settingsSync = null, importLog = null, devices = null, history = null, stopAwake = null;

export async function initData(session) {
  const wanted = session.mode === 'guest' ? 'guest' : session.mode === 'account' ? session.user.uid : null;
  if (!wanted || wanted === scope) return;
  await teardownData();
  try {
    const db = await openSessionDb(session);
    if (session.mode === 'guest') engine = await createLocalEngine({ db });
    else { const firebase = await loadFirebase(); engine = await createCloudEngine({ uid: session.user.uid, adapter: createSupabaseAdapter({ firebase }), db }); }
    queue = createJobQueue({ db: engine.db, now: () => engine.now() });
    registerCheckJob({ queue, engine, check: checkLinks }); // v2.3.0: dead-link checker (must be registered before start() resumes jobs)
    bindVaultEngine(engine);   // v2.5.3: locked folders live in this engine while the vault is open
    registerVaultMoveJob({ queue, engine, getHistory: () => history });
    engine.subscribe((e) => { if (e.type === 'write-rejected') toast('Some changes could not be saved to your account. They are still on this device.', { type: 'error' }); });
    engine.subscribe((e) => { if (e.type === 'vault-failed') { closeVaultLocal(); toast('Locked folders were closed because they could not be saved. Unlock again and retry.', { type: 'error' }); } });
    setMasterReader(session.mode === 'account' ? (key) => engine.adapter.get(`metaMaster/${key}`) : null);   // v2.6.1: an account reads single records of the shared list straight from the database (guests ask the Worker)
    registerImportJobs({ queue, engine, fetchMeta }); // v2.2.0: import and title-fetch handlers must exist before start() resumes interrupted jobs
    stopAwake = watchQueue(queue, () => prefs.get('import.keepAwake', true) !== false);   // v2.7.4: any background task keeps the screen on
    await queue.start();
    pruneJobs(queue).catch(() => {});
    importLog = createImportLog({ adapter: session.mode === 'account' ? engine.adapter : null, uid: session.mode === 'account' ? session.user.uid : null, queue, autoDays: () => (prefs.get('import.autoClear', true) ? 3 : 0) }); // v2.2.2: Recent imports follow the account
    prefs.onChange('import.autoClear', (v) => { if (v) importLog?.purgeOld().catch(() => {}); });   // v2.2.3: turning the setting on cleans the list at once
    startHistory(session);   // v2.4.1
    engine.purgeExpired().catch((e) => log.warn('data', 'recycle bin purge failed', e)); // v2.2.0: items deleted more than 15 days ago go for good
    scope = wanted;
    if (session.mode === 'account') { startSettingsSync(session.user.uid); startDevices(session.user.uid); startAdmin(session.user.uid); } // v2.2.1: the account's settings follow the user across devices
    if (typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__linkivo = { engine, queue }; // development only
  } catch (e) { log.error('data', 'data layer failed to start', e); engine = null; queue = null; scope = null; throw e; }
}

/** v2.4.1: the History list. Where it is kept (this device or the account) and for how long are settings; a failure here never breaks the app. */
function startHistory(session) {
  try {
    const account = session.mode === 'account';
    history = createHistory({ db: engine.db, adapter: account ? engine.adapter : null, uid: account ? session.user.uid : null, now: () => engine.now(),
      getKeep: () => prefs.get('history.keep', '7d'), getWhere: () => prefs.get('history.where', 'local'), isAdmin: () => isAdminView() });
    const h = history;
    h.load().then(() => h.prune()).then(() => h.mergeLocal()).catch(() => {});   // v2.6.8: entries left on this device after a switch to Account move over
    prefs.onChange('history.where', () => { if (history === h) h.load().then(() => h.mergeLocal()).catch(() => {}); });   // another store is shown: read it (v2.6.8: and Account takes over what this device kept, in the background)
    prefs.onChange('history.keep', () => { if (history === h) h.prune().catch(() => {}); });
    subscribeVault((v) => { if (history !== h) return; if (!v.open || v.quiet) h.wipeLocked(); else h.loadLocked().catch(() => {}); });   // v2.5.4/2.5.7: the history of locked links is stored in the vault; it is on screen only while they are unlocked
  } catch (e) { log.warn('data', 'history did not start', e); history = null; }
}
export const getHistory = () => history;
/** Records that a link was opened. `src` is "click" (opened the site), "preview" (opened in the preview) or "random". Never throws. */
export const recordOpen = (link, src) => {
  try { window.dispatchEvent(new Event('lk:opened')); } catch { /* no window (tests) */ }   // v2.7.4: the app lock gives reading a link more time (away-watch.js)
  try { return history ? history.record({ link, src }) : null; } catch { return null; }
};

/** v2.2.1: mirrors the settings catalog's preferences to users/<uid>/settings (js/core/settings-sync.js). A failure here must never break the app. */
async function startSettingsSync(uid) {
  try {
    const { CATALOG } = await import('../features/settings/catalog.js');
    const { syncedEntries, syncedKeySet, choiceKeys, EXTRA_SYNC_KEYS } = await import('./sync-choice.js');
    const entries = syncedEntries(CATALOG, prefs);   // v2.3.1: the person's choice (Settings > Account > Select which settings to sync); `device: true` and `local: true` settings start off
    const defaults = Object.fromEntries(entries.map((e) => [e.key, e.default]));
    // v2.6.5 (owner): "Use accent-based theme" is a box under the accent swatches, not a catalog row, so it was never synced. It now travels with the Accent color choice (same row in the sync picker).
    const tintKeys = entries.some((e) => e.key === 'ui.accent') ? ['ui.accentTheme'] : []; defaults['ui.accentTheme'] = false;
    if (!engine || scope !== uid || !engine.adapter) return;
    // v2.3.2: the choices themselves (sync.c.<id>) are always synced, so every device sees the same list
    settingsSync = createSettingsSync({ adapter: engine.adapter, uid, store: prefs, keys: [...entries.map((e) => e.key), ...choiceKeys(CATALOG), ...EXTRA_SYNC_KEYS, ...tintKeys], defaults });   // v2.5.7: + the Random panel's own options
    settingsSync.start();
    // a choice that arrives from another device changes WHICH keys are synced here: rebuild the sync with the new list (only when the list really changed)
    const was = syncedKeySet(CATALOG, prefs); let t = 0;
    for (const off of choiceWatch) { try { off(); } catch { /* ignore */ } } choiceWatch = [];
    for (const k of choiceKeys(CATALOG)) choiceWatch.push(prefs.onChange(k, () => { clearTimeout(t); t = setTimeout(() => { if (scope === uid && syncedKeySet(CATALOG, prefs) !== was) restartSettingsSync(); }, 400); }));
  } catch (e) { log.warn('data', 'settings sync did not start', e); }
}
/** v2.2.2: this device registers itself in users/<uid>/devices and signs out when another device asks it to. Failure never breaks the app. */
async function startDevices(uid) {
  try {
    const { signOutUser } = await import('../features/auth/auth-service.js');
    if (!engine || scope !== uid || !engine.adapter) return;
    const standalone = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches;
    devices = createDeviceService({ adapter: engine.adapter, uid, store: prefs, ua: navigator.userAgent, via: standalone ? 'pwa' : 'web', where: whoami, now: () => engine.now(), signOut: signOutUser });
    await devices.start();
  } catch (e) { log.warn('data', 'device list did not start', e); }
}
/** v2.3.1: is this account in the `admins` list? One read; a failure just means a normal user. */
async function startAdmin(uid) {
  try { const { loadAdmin } = await import('./admin.js'); if (engine && scope === uid && engine.adapter && (await loadAdmin(engine.adapter, uid))) { const P = await import('./profile-data.js'); P.applyProfileLook(P.cachedProfile(uid)); P.loadProfile(engine.adapter, uid).then((p) => P.applyProfileLook(p)).catch(() => {}); } } catch (e) { log.warn('data', 'admin check did not run', e); }
}
/** v2.3.1: the sync choice changed: stop the running sync and start it again with the new list of keys. */
let choiceWatch = [];
export async function restartSettingsSync() {
  const uid = scope; if (!uid || uid === 'test') return;
  try { settingsSync?.dispose(); } catch { /* ignore */ }
  settingsSync = null; await startSettingsSync(uid);
}
export const getSettingsSync = () => settingsSync;
export const getDevices = () => devices;

export async function teardownData() {
  stopAwake?.(); stopAwake = null;
  setMasterReader(null);   // v2.6.1: nobody is signed in on this engine any more
  closeVaultLocal();   // v2.5.2: logout, account switch and the app lock all empty the vault's memory
  bindVaultEngine(null);
  try { (await import('./admin.js')).clearAdmin(); } catch { /* ignore */ }
  try { settingsSync?.dispose(); } catch { /* ignore */ }
  settingsSync = null; for (const off of choiceWatch) { try { off(); } catch { /* ignore */ } } choiceWatch = [];
  try { devices?.stop(); } catch { /* ignore */ }
  devices = null;
  try { importLog?.dispose(); } catch { /* ignore */ }
  importLog = null; try { history?.dispose(); } catch { /* ignore */ } history = null;   // v2.5.7: stops the live history listener
  if (engine) { try { engine.dispose(); engine.db.close(); } catch { /* ignore */ } }
  engine = null; queue = null; scope = null;
}

/** Tests only: installs an engine and queue built elsewhere (jsdom has no IndexedDB). */
export function installDataForTests(e, q, l = null, hist = null) { engine = e; queue = q; importLog = l; history = hist; scope = 'test'; }

export const getEngine = () => engine;
export const getQueue = () => queue;
export const getImportLog = () => importLog;
export const dataReady = () => !!engine;
