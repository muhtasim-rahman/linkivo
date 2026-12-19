/**
 * Linkivo — js/features/import/native-import.js  (v2.2.0)
 * Purpose: the FAST PATH of the Import popup (ARCHITECTURE section 6b): a .linkivo.json backup is recognised, validated and turned into a restore
 *          plan without URL extraction and without any network metadata fetch. Every id is remapped to a new id; original creation times,
 *          points, tags and flags are kept. The plan is then written by the normal import job (chunks of 100, parallel, pause, stop, Undo).
 * Duplicate policy (same normalized URL): 'skip' | 'both' | 'update' (copy the backup's fields onto the existing link).
 * Folder mode: 'merge' (reuse a folder with the same name, case-insensitive) | 'new' (always create new folders).
 * API: readBackupText(text) -> { ok, backup, error }   describeBackup(backup) -> summary   planRestore(engine, backup, { folderMode, duplicates }) -> Promise<plan>
 *      plan = { items, updates, folderIds, createdFolders, skipped }
 */
import { validateBackup } from '../export/native-format.js';
import { isEncryptedBackup } from '../export/backup-crypto.js';
import { newId } from '../../core/utils.js';
import { dedupeKey } from '../../core/url-tools.js';

export function readBackupText(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { return { ok: false, error: 'This file is not valid JSON.' }; }
  if (isEncryptedBackup(obj)) return { ok: false, encrypted: true, envelope: obj, error: 'This backup is protected with a passphrase.' };   // v2.5.3: backup-open.js asks for it
  return validateBackup(obj);
}

export function describeBackup(b) {
  const tags = new Set();
  for (const l of b.links) for (const t of String(l.tags || '').split(',')) if (t.trim()) tags.add(t.trim().toLowerCase());
  return { exportedAt: b.exportedAt, app: b.app || 'unknown', source: b.source || 'account', folders: b.folders.length, links: b.links.length, tags: tags.size, history: (b.history || []).length, dropped: b.dropped };
}

// v2.6.12: + pb (best points), rlv (viewed after saving), fl (content flags) so a restored library is the same library
const RESTORE_FIELDS = ['url', 'host', 'title', 'desc', 'kw', 'pt', 'pb', 'oc', 'lo', 'pn', 'fv', 'bl', 'rl', 'rlv', 'dd', 'tags', 'fl', 'ts'];

export async function planRestore(engine, backup, { folderMode = 'merge', duplicates = 'skip' } = {}) {
  const t = engine.now();
  const byName = new Map(engine.listFolders().filter((f) => !f.lk).map((f) => [String(f.name || '').trim().toLowerCase(), f.id]));
  const folderMap = new Map(); const createdFolders = [];
  for (const f of backup.folders) {
    const key = f.name.trim().toLowerCase();
    if (folderMode === 'merge' && byName.has(key)) { folderMap.set(f.id, byName.get(key)); continue; }
    const rec = await engine.createFolder({ name: f.name, color: f.color, icon: f.icon, order: f.order, pinned: f.pinned === true, ts: f.ts });
    folderMap.set(f.id, rec.id); createdFolders.push(rec.id);
    if (folderMode === 'merge') byName.set(key, rec.id);
  }
  const items = [], updates = []; let skipped = 0;
  const seen = new Set(), idMap = new Map();   // v2.6.12: the backup's link id -> the id the link has now (new, or the existing one when updated), so the page data can follow it
  for (const l of backup.links) {
    const fid = folderMap.get(l.fid);
    if (!fid) continue;
    const key = dedupeKey(l.url);
    const fields = {}; for (const k of RESTORE_FIELDS) if (l[k] !== undefined && l[k] !== null) fields[k] = l[k];
    if (key && duplicates !== 'both') {
      const existing = engine.findByUrl(l.url);
      if (existing) { if (duplicates === 'update') { const { url, ts, ...patch } = fields; updates.push({ id: existing.id, patch }); idMap.set(l.id, existing.id); } else skipped++; continue; }
      if (seen.has(key)) { skipped++; continue; }
      seen.add(key);
    }
    const nid = newId(t); idMap.set(l.id, nid);
    items.push({ id: nid, fid, ...fields });
  }
  // v2.6.12 (owner: the backup must hold the thumbnail, screenshot, video and other page data too): the page data of the backup follows its links to their new ids. Applied by the import job after the links exist.
  const meta = [];
  for (const m of Array.isArray(backup.linkMeta) ? backup.linkMeta : []) { const to = m && idMap.get(m.id); if (!to) continue; const { id: _id, ...raw } = m; if (Object.keys(raw).length) meta.push([to, raw]); }
  return { items, updates, meta, folderIds: [...new Set(folderMap.values())], createdFolders, skipped };
}
