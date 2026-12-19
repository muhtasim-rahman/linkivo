/**
 * Linkivo — js/engine/engine.js  (v2.1.0)
 * Purpose: the Engine interface and its shared implementation. UI code talks ONLY to an Engine, so guest mode (local engine)
 *          and account mode (cloud engine) behave the same. The Engine keeps every folder and link in memory (instant search,
 *          sort and random later), applies changes optimistically, then persists them in chunks of 100, several in parallel.
 *          Subclasses only decide WHERE data is persisted: _persistChunk(chunk).
 * Records in memory carry their id: { id, ...fields }. The id is the database key and is stripped before writing.
 * Reads:  listFolders({deleted}) getFolder(id) listLinks({fid, deleted}) getLink(id) findByUrl(url) counts() status()   v2.3.0: getLinkMeta(id) patchLinkMeta(id, fields)
 * Writes: createFolder(data) updateFolder(id, patch) deleteFolders(ids) restoreFolders(ids) purgeFolders(ids)
 *         addLinks(items, {fid, imp, dedupe, keepIds, perItemFolder, recount, chained}) updateLinks(ids, patchOrFn) deleteLinks(ids) restoreLinks(ids) moveLinks(ids, fid) purgeLinks(ids)
 *         v2.2.0: updateFolders(ids, patch) duplicateFolder(id) mergeFolders(ids, targetId) recount(fids) linksOfImport(imp) copyLinks(ids, fid)
 *         getSetting(key, fallback) setSetting(key, value)
 * Events: subscribe(fn) -> off ; fn({type:'change', folders:[ids], links:[ids]} | {type:'ready'} | {type:'sync', state, pending})
 * v2.5.3 locked folders: records of an OPEN vault live in the same maps with the in-memory marker `lk: true` (never stored under that name). The engine routes their writes to
 *         vault/<uid>/... (cloud engine) and keeps them out of the device cache; see js/engine/vault-layer.js. Moving a link between a locked and a normal folder is a cross-tree move.
 * Deleting is SOFT (field "del" = time, kept 15 days in the Recycle Bin). A folder delete also marks its links with the same time,
 * so restoring the folder brings back exactly those links. Folder link counts ("lc") are written as absolute values.
 */
import { createEmitter } from '../core/events.js';
import { newId } from '../core/utils.js';
import { dedupeKey, hostOf } from '../core/url-tools.js';

import { chunk, runParallel } from './chunker.js';
import { log } from '../core/logger.js';
import { FOLDER, LINK, LINK_META, sanitizeFolder, sanitizeLink, sanitizePatch } from './schema.js';

export const CHUNK_SIZE = 100;
/** Packs groups of entries into chunks of at most `size` entries without splitting a group (a group that is bigger than `size` gets its own chunk). */
export function packGroups(groups, size = CHUNK_SIZE) {
  const out = []; let cur = [];
  for (const g of groups) { if (cur.length && cur.length + g.length > size) { out.push(cur); cur = []; } cur.push(...g); }
  if (cur.length) out.push(cur);
  return out;
}

export class Engine {
  constructor({ kind, db, now = Date.now, sleep }) {
    this.kind = kind;
    this.db = db;
    this.now = now;
    this.sleep = sleep;
    this.folders = new Map();
    this.links = new Map();
    this.keyIndex = new Map(); // dedupe key -> link id (live links only)
    this.settings = new Map();
    this.lk = { folders: new Set(), links: new Set() };   // v2.5.3: ids that currently live in the vault tree (only while it is open)
    this.bus = createEmitter();
    this.ready = false;
    this._chain = Promise.resolve();
  }

  // ---- lifecycle ---------------------------------------------------------------------------------------------------
  async init() {
    for (const f of await this.db.getAll('folders')) if (f && typeof f.name === 'string') this.folders.set(f.id, f);   // v2.7.2: a damaged record never takes a whole page down
    for (const l of await this.db.getAll('links')) if (l && typeof l.url === 'string') this._indexLink(l);
    for (const s of await this.db.getAll('settings')) this.settings.set(s.key, s.value);
    await this._afterLoad();
    this.ready = true;
    this.bus.emit('event', { type: 'ready' });
  }
  async _afterLoad() { /* subclass hook */ }
  dispose() { this.bus.clear(); }
  subscribe(fn) { return this.bus.on('event', fn); }
  status() { return { kind: this.kind, persistent: !!this.db.persistent, state: 'idle', pending: 0 }; }

  // ---- reads -------------------------------------------------------------------------------------------------------
  listFolders({ deleted = false } = {}) {
    return [...this.folders.values()].filter((f) => !!f.del === deleted)
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (a.order || 0) - (b.order || 0) || String(a.name || '').localeCompare(String(b.name || '')));
  }
  getFolder(id) { return this.folders.get(id) || null; }
  listLinks({ fid = null, deleted = false } = {}) {
    const out = [];
    for (const l of this.links.values()) if (!!l.del === deleted && (fid == null || l.fid === fid)) out.push(l);
    return out;
  }
  getLink(id) { return this.links.get(id) || null; }
  findByUrl(url) { const k = dedupeKey(url); const id = k && this.keyIndex.get(k); return id ? this.links.get(id) : null; }
  counts() {
    let links = 0, deletedLinks = 0;
    for (const l of this.links.values()) l.del ? deletedLinks++ : links++;
    const folders = [...this.folders.values()].filter((f) => !f.del).length;
    return { folders, links, deletedFolders: this.folders.size - folders, deletedLinks };
  }
  getSetting(key, fallback = null) { return this.settings.has(key) ? this.settings.get(key) : fallback; }
  async setSetting(key, value) {
    this.settings.set(key, value);
    await this.db.put('settings', { key, value });
    await this._persistSetting(key, value);
  }
  async _persistSetting() { /* subclass hook */ }

  // ---- internal index helpers --------------------------------------------------------------------------------------
  _indexLink(l) {
    const old = this.links.get(l.id);
    if (old && !old.del) { const k = dedupeKey(old.url); if (k && this.keyIndex.get(k) === old.id) this.keyIndex.delete(k); }
    this.links.set(l.id, l);
    if (!l.del) { const k = dedupeKey(l.url); if (k) this.keyIndex.set(k, l.id); }
  }
  _unindexLink(id) {
    const old = this.links.get(id);
    if (old && !old.del) { const k = dedupeKey(old.url); if (k && this.keyIndex.get(k) === id) this.keyIndex.delete(k); }
    this.links.delete(id);
  }
  _newChanges() { return { folders: new Map(), links: new Map() }; }
  _putFolder(ch, rec) { this.folders.set(rec.id, rec); ch.folders.set(rec.id, rec); }
  /** v2.5.3: a link belongs to the vault exactly when its folder does. A change of that moves the record to the other tree (ch.cross says from where; the commit writes both sides in ONE update). */
  _putLink(ch, rec) {
    const f = this.folders.get(rec.fid), want = !!(f && f.lk), was = this.lk.links.has(rec.id);
    if (want !== was && this.links.has(rec.id)) (ch.cross ||= new Map()).set(rec.id, was ? 'vault' : 'normal');
    if (want) { this.lk.links.add(rec.id); if (!rec.lk) rec = { ...rec, lk: true }; }
    else { this.lk.links.delete(rec.id); if (rec.lk) { const { lk, ...rest } = rec; rec = rest; } }
    this._indexLink(rec); ch.links.set(rec.id, rec);
  }

  /** Writes the real link count of every folder touched by this batch (absolute value, never incremented). */
  _recount(ch, fids) {
    const wanted = new Set([...fids].filter((f) => this.folders.has(f)));
    if (!wanted.size) return;
    const counts = new Map();
    for (const l of this.links.values()) if (!l.del && wanted.has(l.fid)) counts.set(l.fid, (counts.get(l.fid) || 0) + 1);
    const t = this.now();
    for (const fid of wanted) {
      const f = this.folders.get(fid);
      const lc = counts.get(fid) || 0;
      if ((f.lc || 0) !== lc) this._putFolder(ch, { ...f, lc, up: t });
    }
  }

  async _finish(ch, fids = new Set(), { chained = true } = {}) {
    this._recount(ch, fids);
    const ids = { folders: [...ch.folders.keys()], links: [...ch.links.keys()] };
    if (!ids.folders.length && !ids.links.length) return;
    this.bus.emit('event', { type: 'change', ...ids }); // optimistic: the UI updates now, persistence follows
    await this._commit(ch, { chained });
  }

  /** Commits run one after another (so two writes to the same record keep their order); chunks inside a commit run in parallel. */
  _commit(ch, { chained = true } = {}) {
    const groups = [];
    for (const [id, rec] of ch.folders) groups.push([{ tree: 'folders', id, rec }]);
    for (const [id, rec] of ch.links) { const g = [{ tree: 'links', id, rec }], from = ch.cross && ch.cross.get(id); if (from && rec) g.push({ tree: 'links', id, rec: null, from }); groups.push(g); }   // a cross-tree move never splits across chunks
    const run = async () => {
      const res = await runParallel(packGroups(groups, CHUNK_SIZE), (c) => this._persistChunk(c), { concurrency: 4, sleep: this.sleep });
      if (res.failed.length) { const e = new Error(`${res.failed.length} chunk(s) could not be saved`); e.failed = res.failed; throw e; }
    };
    // chained=false (v2.2.0 import): the chunks of one import touch only NEW records, so they may be written while other chunks are still in flight.
    if (!chained) return run();
    const p = this._chain.then(run);
    this._chain = p.catch(() => {});
    return p;
  }

  /** Default persistence = the local database. Subclasses extend this (cloud: also the remote database). */
  async _persistChunk(entries) {
    for (const tree of ['folders', 'links', 'linkMeta']) {
      const puts = entries.filter((e) => e.tree === tree && e.rec).map((e) => e.rec);
      const dels = entries.filter((e) => e.tree === tree && !e.rec).map((e) => e.id);
      if (puts.length) await this.db.putMany(tree, puts);
      if (dels.length) await this.db.deleteMany(tree, dels);
    }
  }

  // ---- folders -----------------------------------------------------------------------------------------------------
  async createFolder(data) {
    const t = this.now();
    const rec = { id: newId(t), ...sanitizeFolder(data, t) };
    const ch = this._newChanges();
    this._putFolder(ch, rec);
    await this._finish(ch);
    return rec;
  }

  async updateFolder(id, patch) {
    const f = this.folders.get(id);
    if (!f) return null;
    const { set, unset } = sanitizePatch(FOLDER, patch);
    const rec = { ...f, ...set, up: this.now() };
    for (const k of unset) delete rec[k];
    const ch = this._newChanges();
    this._putFolder(ch, rec);
    await this._finish(ch);
    return rec;
  }

  async deleteFolders(ids) {
    const t = this.now();
    const set = new Set(ids);
    const ch = this._newChanges();
    for (const id of set) { const f = this.folders.get(id); if (f && !f.del) this._putFolder(ch, { ...f, del: t, up: t }); }
    for (const l of [...this.links.values()]) if (set.has(l.fid) && !l.del) this._putLink(ch, { ...l, del: t, up: t });
    await this._finish(ch, set);
    return ch.folders.size;
  }

  async restoreFolders(ids) {
    const t = this.now();
    const ch = this._newChanges();
    const delAt = new Map();
    for (const id of ids) { const f = this.folders.get(id); if (f && f.del) { delAt.set(id, f.del); const { del, ...rest } = f; this._putFolder(ch, { ...rest, up: t }); } }
    for (const l of [...this.links.values()]) if (delAt.has(l.fid) && l.del === delAt.get(l.fid)) { const { del, ...rest } = l; this._putLink(ch, { ...rest, up: t }); }
    await this._finish(ch, new Set(delAt.keys()));
    return delAt.size;
  }

  /** Permanent removal (Recycle Bin "delete forever" and the 15-day purge). Links of the folder go with it. */
  async purgeFolders(ids) {
    const set = new Set(ids);
    const ch = this._newChanges();
    for (const id of set) if (this.folders.has(id)) { this.folders.delete(id); ch.folders.set(id, null); }
    for (const l of [...this.links.values()]) if (set.has(l.fid)) { this._unindexLink(l.id); ch.links.set(l.id, null); }
    await this._finish(ch);
    return ch.folders.size;
  }

  // ---- links -------------------------------------------------------------------------------------------------------
  /** items: [{ url, title?, desc?, tags?, ts?, id?, fid?, ... }]. Returns { added:[links], skipped:n, invalid:n, existing:n }.
   *  v2.2.0 options: keepIds (use item.id: an id that already exists counts as `existing`, so a resumed import never duplicates),
   *  perItemFolder (item.fid wins when that folder exists: native restore), recount=false (the caller recounts once at the end),
   *  chained=false (import chunks are written in parallel). */
  async addLinks(items, { fid, imp = null, dedupe = true, keepIds = false, perItemFolder = false, recount = true, chained = true } = {}) {
    if (!this.folders.has(fid)) throw new Error('Folder not found');
    const t = this.now();
    const ch = this._newChanges();
    const added = [], touched = new Set([fid]);
    let skipped = 0, invalid = 0, existing = 0;
    for (const item of items) {
      if (keepIds && item.id && this.links.has(item.id)) { existing++; continue; }
      const key = dedupeKey(item.url);
      if (!key) { invalid++; continue; }
      if (dedupe && this.keyIndex.has(key)) { skipped++; continue; }
      const target = perItemFolder && item.fid && this.folders.has(item.fid) ? item.fid : fid;
      let rec;
      try { rec = { id: keepIds && item.id ? item.id : newId(t), ...sanitizeLink({ host: hostOf(item.url), ...item, fid: target, imp: imp || item.imp }, t) }; } catch { invalid++; continue; }
      this._putLink(ch, rec);
      touched.add(target);
      added.push(rec);
    }
    await this._finish(ch, recount ? touched : new Set(), { chained });
    return { added, skipped, invalid, existing };
  }

  /** Writes the real link count of these folders once (import jobs call it after the last chunk). */
  async recount(fids) { const ch = this._newChanges(); await this._finish(ch, new Set(fids)); }

  /** Live links written by one import run (Undo and the run summary use it). */
  linksOfImport(imp) { const out = []; for (const l of this.links.values()) if (l.imp === imp && !l.del) out.push(l); return out; }

  /** patch is an object or a function(link) -> object. null removes a field. */
  async updateLinks(ids, patch) {
    const t = this.now();
    const ch = this._newChanges();
    for (const id of ids) {
      const l = this.links.get(id);
      if (!l) continue;
      const { set, unset } = sanitizePatch(LINK, typeof patch === 'function' ? patch(l) : patch);
      const rec = { ...l, ...set, up: t };
      for (const k of unset) delete rec[k];
      this._putLink(ch, rec);
    }
    await this._finish(ch);
    return ch.links.size;
  }

  async deleteLinks(ids) {
    const t = this.now();
    const ch = this._newChanges();
    const fids = new Set();
    for (const id of ids) { const l = this.links.get(id); if (l && !l.del) { fids.add(l.fid); this._putLink(ch, { ...l, del: t, up: t }); } }
    await this._finish(ch, fids);
    return ch.links.size;
  }

  async restoreLinks(ids) {
    const t = this.now();
    const ch = this._newChanges();
    const fids = new Set();
    for (const id of ids) { const l = this.links.get(id); if (l && l.del) { fids.add(l.fid); const { del, ...rest } = l; this._putLink(ch, { ...rest, up: t }); } }
    await this._finish(ch, fids);
    return ch.links.size;
  }

  async moveLinks(ids, fid) {
    if (!this.folders.has(fid)) throw new Error('Folder not found');
    const t = this.now();
    const ch = this._newChanges();
    const fids = new Set([fid]);
    for (const id of ids) { const l = this.links.get(id); if (l && l.fid !== fid) { fids.add(l.fid); this._putLink(ch, { ...l, fid, up: t }); } }
    await this._finish(ch, fids);
    return ch.links.size;
  }

  async purgeLinks(ids) {
    const ch = this._newChanges();
    const fids = new Set();
    for (const id of ids) { const l = this.links.get(id); if (l) { fids.add(l.fid); this._unindexLink(id); ch.links.set(id, null); } }
    await this._finish(ch, fids);
    await this._dropLinkMeta([...ch.links.keys()]);      // v2.2.1: the extra page data goes with the link, nothing is left behind in the database
    return ch.links.size;
  }

  /** v2.2.1: extra page data per link (image, site, author, language, published, canonical, icon, type, theme, long description) in its OWN tree, so the
   *  link list stays light. entries: [[linkId, rawMeta]]. Fields outside the schema are dropped; returns how many links got data. */
  async saveLinkMeta(entries) {
    const t = this.now(), out = [];
    for (const [id, raw] of entries) {
      if (!this.links.has(id)) continue;
      const { set } = sanitizePatch(LINK_META, { ...raw, checkedAt: t });
      if (Object.keys(set).length > 1) out.push({ tree: 'linkMeta', id, rec: { id, ...set } });   // more than checkedAt alone
    }
    if (!out.length) return 0;
    const res = await runParallel(chunk(out, CHUNK_SIZE), (c) => this._persistChunk(c), { concurrency: 3, sleep: this.sleep });
    if (res.failed.length) log.warn('engine', `${res.failed.length} link-data chunk(s) could not be saved`);
    return out.length;
  }
  /** v2.3.0: the extra page data of ONE link (Preview reads it). Local cache first; the cloud engine also asks the database when this device never saw it. */
  async getLinkMeta(id) { try { return (await this.db.get('linkMeta', id)) || null; } catch { return null; } }
  /** v2.6.12: every saved page-data record of the given link ids (for the backup): this device's copy. CloudEngine adds what only the account holds. */
  async exportLinkMeta(ids) { const want = new Set(ids); try { return (await this.db.getAll('linkMeta')).filter((m) => m && want.has(m.id)).map(({ checkedAt: _c, ...rest }) => rest); } catch { return []; } }
  /** v2.6.12: the page data of a link, with whatever the account has and this device lacks filled in (CloudEngine overrides it; here, on this device only, it is the same as getLinkMeta). */
  async getLinkMetaFresh(id) { return this.getLinkMeta(id); }
  /** v2.4.2: this device's saved extra data only. Never asks the account (CloudEngine overrides getLinkMeta to do that); the Profile slider uses it so it makes no network call. */
  async peekLinkMeta(id) { try { return (await this.db.get('linkMeta', id)) || null; } catch { return null; } }
  /** v2.3.0: merge fields into a link's extra data. saveLinkMeta writes the whole record, so this reads, merges, then writes. */
  async patchLinkMeta(id, raw) { const cur = (await this.getLinkMeta(id)) || {}; const { id: _id, checkedAt: _c, ...rest } = cur; return this.saveLinkMeta([[id, { ...rest, ...raw }]]); }
  async _dropLinkMeta(ids) {
    if (!ids.length) return;
    await runParallel(chunk(ids.map((id) => ({ tree: 'linkMeta', id, rec: null })), CHUNK_SIZE), (c) => this._persistChunk(c), { concurrency: 3, sleep: this.sleep });
  }

  // ---- v2.2.0: folder and link helpers ----------------------------------------------------------------------------
  /** One patch for several folders (pin, color and icon from the bulk menu). */
  async updateFolders(ids, patch) {
    const t = this.now();
    const { set, unset } = sanitizePatch(FOLDER, patch);
    const ch = this._newChanges();
    for (const id of ids) {
      const f = this.folders.get(id);
      if (!f || f.del) continue;
      const rec = { ...f, ...set, up: t };
      for (const k of unset) delete rec[k];
      this._putFolder(ch, rec);
    }
    await this._finish(ch);
    return ch.folders.size;
  }

  /** Copies the folder and every live link in it (new ids, same fields, flags and points). Returns the new folder. */
  async duplicateFolder(id, name) {
    const src = this.folders.get(id);
    if (!src || src.del) return null;
    const { id: _id, lc, up, del, pinned, lk: _lk, ...rest } = src;
    const data = { ...rest, name: (name || `${src.name} copy`).slice(0, 80), order: (src.order || 0) + 1 };
    let copy;
    if (this.lk.folders.has(id)) {
      // v2.6.9 (owner: copying a locked folder must leave NO plaintext window): the sanitiser drops the in-memory `lk` marker, so a plain createFolder would make a NORMAL folder and its links would
      // be written to the normal tree. The copy is made LOCKED from its first write: the record carries the marker and is registered as locked BEFORE anything is saved, so the engine routes the
      // folder and then every link (addLinks asks the folder) to the vault tree only. If the save fails (the vault session ended) the half-made copy is removed from memory again.
      const t = this.now(), rec = { id: newId(t), ...sanitizeFolder(data, t), lk: true };
      this.lk.folders.add(rec.id);
      try { const ch = this._newChanges(); this._putFolder(ch, rec); await this._finish(ch); }
      catch (e) { this.lk.folders.delete(rec.id); this.folders.delete(rec.id); throw e; }
      copy = rec;
    } else copy = await this.createFolder(data);
    const srcLinks = this.listLinks({ fid: id }), links = srcLinks.map(({ id: _l, fid, up: _u, del: _d, imp, ...fields }) => fields);
    if (links.length) { const r = await this.addLinks(links, { fid: copy.id, dedupe: false }); await this._copyMeta(r.added.map((rec, i) => [srcLinks[i].id, rec.id]), r.added.length === srcLinks.length); }   // v2.6.10: the copies keep the page pictures
    return this.folders.get(copy.id);
  }

  /** Copies links into another folder (same fields, new ids). Duplicates are allowed on purpose: that is what copy means. */
  async copyLinks(ids, fid) {
    if (!this.folders.has(fid)) throw new Error('Folder not found');
    const items = [], srcIds = [];
    for (const id of ids) { const l = this.links.get(id); if (l && !l.del) { const { id: _i, fid: _f, up, del, imp, ...fields } = l; items.push(fields); srcIds.push(id); } }
    const r = await this.addLinks(items, { fid, dedupe: false });
    await this._copyMeta(r.added.map((rec, i) => [srcIds[i], rec.id]), r.added.length === srcIds.length);   // v2.6.10 (owner): the copy keeps the page picture
    return r.added.length;
  }

  /** v2.6.10 (owner: after copy / duplicate a link showed a SCREENSHOT although the original had a thumbnail, and a refresh did not help): the page picture lives in linkMeta under the link's id, and a copy
   *  is a NEW id with no linkMeta. This copies the saved page data of the originals to the copies, so the copy looks like the original at once. `pairs` = [[fromId, toId]].
   *  This device's copy is read first (no network); only for the first 200 links the account is asked too. A picture that cannot be read is skipped: the copy itself is never affected. */
  async _copyMeta(pairs, aligned = true) {
    if (!aligned || !pairs.length) return;
    const out = [];
    const take = async ([from, to], i) => {
      try {
        let m = await this.peekLinkMeta(from);
        if (!m && i < 200) m = await this.getLinkMeta(from);
        if (m) { const { id: _i, checkedAt: _c, ...rest } = m; if (Object.keys(rest).length) out.push([to, rest]); }
      } catch { /* no picture to copy */ }
    };
    for (let i = 0; i < pairs.length; i += 8) await Promise.all(pairs.slice(i, i + 8).map((p, j) => take(p, i + j)));
    if (out.length) { try { await this.saveLinkMeta(out); } catch (e) { log.warn('engine', 'could not copy the page pictures', String(e && e.message || e)); } }
  }

  /** Moves the live links of the source folders into the target (a link whose address is already in the target is dropped), then deletes the sources. */
  async mergeFolders(ids, targetId) {
    const target = this.folders.get(targetId);
    if (!target || target.del) throw new Error('Folder not found');
    const sources = ids.filter((i) => i !== targetId && this.folders.has(i));
    const inTarget = new Set(this.listLinks({ fid: targetId }).map((l) => dedupeKey(l.url)));
    const move = [], drop = [];
    for (const sid of sources) for (const l of this.listLinks({ fid: sid })) { const k = dedupeKey(l.url); if (inTarget.has(k)) drop.push(l.id); else { inTarget.add(k); move.push(l.id); } }
    if (move.length) await this.moveLinks(move, targetId);
    if (drop.length) await this.deleteLinks(drop);
    await this.deleteFolders(sources);
    return { moved: move.length, dropped: drop.length, folders: sources.length };
  }

  /** Recycle Bin purge on app open: removes everything deleted more than `days` ago. */
  async purgeExpired(days = 15) {
    const cutoff = this.now() - days * 86400000;
    const f = [...this.folders.values()].filter((x) => x.del && x.del < cutoff).map((x) => x.id);
    const l = [...this.links.values()].filter((x) => x.del && x.del < cutoff && !f.includes(x.fid)).map((x) => x.id);
    if (f.length) await this.purgeFolders(f);
    if (l.length) await this.purgeLinks(l);
    return f.length + l.length;
  }
}

