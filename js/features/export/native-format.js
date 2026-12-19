/**
 * Linkivo — js/features/export/native-format.js  (v2.2.0)
 * Purpose: the Linkivo backup (.linkivo.json, ARCHITECTURE section 6b): build it from the engine's records, and recognise, validate and
 *          migrate it on the way back in. The importer in features/import/native-import.js uses validateBackup().
 *          Internal fields (imp, del, ls, ds, pw, tEdit) are not exported. `linkMeta` and `history` are part of the format but stay empty until
 *          v2.3.0 / v2.4.0 give the engine those trees; `settings` holds non-sensitive preferences only; `vault` only when asked for (v2.5.0).
 *          v2.2.1 WATERMARK: a backup is recognised by what is INSIDE it, never by its file name. Besides `format` it carries a small `watermark`
 *          (app, type, an id derived from its content). A renamed file, even without .json, is still found; an edited file still imports (the id then no longer
 *          matches, which is reported as `verified: false`, not as an error).
 * v2.6.12: `linkMeta` = [{ id: <link id>, image, video, audio, shot, long, og, site, author, lang, pub, canon, icon, type, theme, ... }] (keyed by the ORIGINAL link id; the importer maps it to the new ids), `history` = [{ lid, url, title, host, fid, src, ts }],
 *          `settings` = the synced preferences (never anything about the PIN, the lock or the vault).
 * API: FORMAT_NAME FORMAT_VERSION makeWatermark(obj) buildBackup({ folders, links, source, app, now, linkMeta, history, settings }) -> object
 *      isBackup(obj) -> boolean   validateBackup(obj) -> { ok, error?, backup }   (migrates older formatVersion values)
 */
export const FORMAT_NAME = 'linkivo-backup';
export const FORMAT_VERSION = 1;
// v2.6.12 (owner: "is the export really a full backup?"): the audit found that `pb` (best points), `fl` (content flags) and the new `rlv` (viewed after saving) were not exported, and that `linkMeta` (thumbnail, screenshot, video, audio address,
// long description, site, author...) and `history` stayed EMPTY because export-engine never passed them. Both are filled now (export-engine.js collectExtras) and restored on import (import-backup.js).
const LINK_FIELDS = ['fid', 'url', 'host', 'title', 'desc', 'kw', 'pt', 'pb', 'oc', 'lo', 'pn', 'fv', 'bl', 'rl', 'rlv', 'dd', 'tags', 'fl', 'ts', 'up'];
const FOLDER_FIELDS = ['name', 'color', 'icon', 'order', 'pinned', 'ts', 'up', 'wasLocked'];   // v2.7.2: `wasLocked` = it was in the vault when exported (restored as a normal folder, with a reminder)
const pick = (rec, keys) => { const o = { id: rec.id }; for (const k of keys) if (rec[k] !== undefined && rec[k] !== null) o[k] = rec[k]; return o; };

/** Small, readable identification mark: a 32-bit FNV-1a hash of the facts that must not change silently (not a security feature). */
export function makeWatermark(o) {
  let h = 0x811c9dc5; const feed = (str) => { for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } };
  feed(`${o.format}|${o.formatVersion}|${o.exportedAt}|${(o.folders || []).length}|${(o.links || []).length}|${(o.links || [])[0]?.url || ''}|${(o.links || []).slice(-1)[0]?.url || ''}`);
  return { app: 'Linkivo', type: 'backup', v: o.formatVersion, id: h.toString(16).padStart(8, '0') };
}

export function buildBackup({ folders, links, source = 'account', app = '', now = Date.now(), linkMeta = [], history = [], settings = {} }) {
  const body = {
    format: FORMAT_NAME, formatVersion: FORMAT_VERSION, app, exportedAt: now, source,
    counts: { folders: folders.length, links: links.length, history: history.length },
    folders: folders.map((f) => pick(f, FOLDER_FIELDS)), links: links.map((l) => pick(l, LINK_FIELDS)), linkMeta, history, settings
  };
  return { watermark: makeWatermark(body), ...body };   // watermark first: it is the first thing a quick look at the start of the file finds
}

export const isBackup = (o) => !!o && typeof o === 'object' && (o.format === FORMAT_NAME || (o.watermark?.app === 'Linkivo' && o.watermark?.type === 'backup'));

/** Migrations: when formatVersion 2 exists, add `if (v === 1) { ...; v = 2; }` here so old files keep importing. */
function migrate(o) { let v = o.formatVersion || 1; const out = { ...o }; void v; out.formatVersion = FORMAT_VERSION; return out; }

export function validateBackup(o) {
  if (!isBackup(o)) return { ok: false, error: 'This is not a Linkivo backup file.' };
  if (!Number.isInteger(o.formatVersion) || o.formatVersion < 1) return { ok: false, error: 'The backup has no valid format version.' };
  if (o.formatVersion > FORMAT_VERSION) return { ok: false, error: `This backup was made by a newer version of Linkivo (format ${o.formatVersion}). Update the app and try again.` };
  if (!Array.isArray(o.folders) || !Array.isArray(o.links)) return { ok: false, error: 'The backup is missing its folders or links.' };
  const m = migrate({ ...o, format: FORMAT_NAME });
  const verified = !!o.watermark && o.watermark.id === makeWatermark({ ...o, format: FORMAT_NAME }).id;
  const folders = m.folders.filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string' && f.name.trim());
  const ids = new Set(folders.map((f) => f.id));
  const links = m.links.filter((l) => l && typeof l.url === 'string' && typeof l.fid === 'string' && ids.has(l.fid));
  return { ok: true, backup: { ...m, verified, folders, links, dropped: { folders: m.folders.length - folders.length, links: m.links.length - links.length } } };
}
