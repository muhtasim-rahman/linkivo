/**
 * Linkivo — js/features/import/import-job.js  (v2.2.0)
 * Purpose: the import ENGINE: persisted, resumable jobs on the job queue (ARCHITECTURE section 6, steps 5 and 6).
 *   'import' job: params { items, updates?, fid, imp, dedupe, perItemFolder?, folderIds?, enrich?, speed? }. Items are written in chunks of 100,
 *                 several chunks in parallel (gentle 2 / normal 4 / fast 6). Every item has its own id from the start, so a job that is resumed
 *                 after a reload (or after Pause) never creates a link twice. Pause and Stop act between chunks.
 *   'enrich' job: params { ids, refresh? } (v2.6.1: refresh = read the pages again and write the newest details to the master list too). Fetches title, description and keywords through the Worker in groups and writes them with one update per
 *                 group. The fetched title replaces the imported one unless the user edited it (tEdit).
 *                 v2.6.0: links the first pass could not read (a blocked site, a busy free service) get a SECOND, patient pass after a short pause
 *                 (job.weak, job.pass2Done); `onlyMissing` (folder menu "Fetch missing details") skips links whose page data is already saved.
 *   Extra fields the handler sets on the job (they are saved with it): stats {saved, skipped, invalid}, live [recent hosts], startedAt, result.
 * API: registerImportJobs({ queue, engine, fetchMeta }) -> void      startImport({ queue, engine, items, fid, options, updates, folderIds }) -> Promise<job>
 *      undoImport(engine, imp) -> Promise<number>      metaPatch(link, result) -> patch|null      metaExtras(result) -> linkMeta fields|null      groupsOf(items, size)     SPEEDS
 */
import { chunk, runParallel } from '../../engine/chunker.js';
import { newId } from '../../core/utils.js';
import { cleanTracking } from '../../core/url-tools.js';
import { logActivity } from '../../core/activity.js';
import { log } from '../../core/logger.js';
import { isWeak } from '../../core/meta-fallback.js';
import { mergeTags } from '../../core/tag-merge.js';   // v2.7.2

export const SPEEDS = { gentle: 2, normal: 4, fast: 6 };
const CHUNK = 100;
export const groupsOf = (items, size) => chunk(items, size);

/** Pure: which fields a metadata result may change. Imported or fetched titles are replaced unless the user typed their own. */
export function metaPatch(link, r) {
  if (!r || !link) return null;
  const patch = {};
  const title = typeof r.title === 'string' ? r.title.trim() : '';
  if (title && !link.tEdit && (!r.partial || !link.title)) patch.title = title.slice(0, 300);
  if (r.desc && !link.desc) patch.desc = String(r.desc).slice(0, 300);
  if (r.kw && !link.kw) {
    patch.kw = String(Array.isArray(r.kw) ? r.kw.join(', ') : r.kw).slice(0, 200);
    const tags = mergeTags(link.tags, r.kw); if (tags && tags !== (link.tags || '')) patch.tags = tags;   // v2.7.2 (owner): the page's own keywords fill the Tags field at fetch time; they can be edited or removed there
  }
  if (typeof r.fl === 'string' && /^[av]{1,2}$/.test(r.fl) && r.fl !== link.fl) patch.fl = r.fl;   // v2.6.1: content flags travel with a partial answer too (a blocked adult site is still marked)
  for (const k of Object.keys(patch)) if (patch[k] === link[k]) delete patch[k];
  return Object.keys(patch).length ? patch : null;
}

/** v2.2.1 pure: the extra page data of a metadata result, named like the linkMeta fields (schema.js). Empty values are left out. The title, description
 *  and keywords still go to the link itself (metaPatch); this is everything else the Worker found in the same pass. */
export function metaExtras(r) {
  if (!r || typeof r !== 'object') return null;
  // v2.6.0 BUG FIX: a result built only from the URL (no image, video, audio or description) used to be saved as a normal lookup (site name + Google favicon),
  // which set `checkedAt` and made Preview think the page had been read for good, so a link whose fetch failed never got another try. Now nothing is saved for it.
  if (r.partial === true && !r.image && !r.video && !r.audio && !r.desc) return null;
  const o = { image: r.image, video: r.video, audio: r.audio, long: r.desc, site: r.site, author: r.author, lang: r.lang, pub: r.published, canon: r.canonical, icon: r.favicon, type: r.type, theme: r.themeColor || r.theme, frameable: r.frameable === true ? true : undefined, nf: r.frameable === false ? true : undefined };   // v2.3.0: nf = refuses framing
  for (const k of Object.keys(o)) if (o[k] == null || o[k] === '' || o[k] === false) delete o[k];
  return Object.keys(o).length ? o : null;
}

export async function startImport({ queue, engine, items, fid, options = {}, updates = [], folderIds = [], title = 'Importing links' }) {
  const imp = newId(engine.now());
  const clean = options.cleanTracking === true;
  const t = engine.now();
  const prepared = items.map((i) => ({ ...i, id: i.id || newId(t), url: clean ? cleanTracking(i.url) : i.url, tags: i.tags || options.tags || undefined }));
  const job = await queue.enqueue({
    type: 'import', title, chip: true, volatile: !!(engine.getFolder(fid) && engine.getFolder(fid).lk),   // v2.6.3: a locked target never leaves the address list on the device
    params: { items: prepared, updates, fid, imp, dedupe: options.dedupe !== false, perItemFolder: !!options.perItemFolder, folderIds: [...new Set([fid, ...folderIds])], enrich: options.enrich !== false, meta: Array.isArray(options.meta) ? options.meta : [], speed: options.speed || 'normal', kind: options.kind || 'links' }
  });
  return job;
}

/** Removes finished import and enrich jobs older than `days` so the list of recent imports stays short. */
export async function pruneJobs(queue, now = Date.now(), days = 7) {
  for (const j of queue.list()) if ((j.type === 'import' || j.type === 'enrich') && ['done', 'stopped', 'failed'].includes(j.status) && now - (j.updatedAt || 0) > days * 86400000) await queue.remove(j.id);
}

export async function undoImport(engine, imp) {
  const ids = engine.linksOfImport(imp).map((l) => l.id);
  if (ids.length) { await engine.deleteLinks(ids); await logActivity(engine, 'delete', `Undo import: ${ids.length} links`); }
  return ids.length;
}

export function registerImportJobs({ queue, engine, fetchMeta, lookup = null }) {
  queue.register('import', async (job, ctx) => {
    const p = job.params;
    const chunks = chunk(p.items, CHUNK);
    const total = p.items.length + p.updates.length;
    job.startedAt = job.startedAt || engine.now();
    job.stats = job.stats || { saved: 0, skipped: 0, invalid: 0, byChunk: {} };
    job.live = job.live || [];
    const finished = new Set();
    let prefix = job.cursor || 0;                       // number of chunks, from the start, that are certainly saved
    for (let i = 0; i < prefix; i++) finished.add(i);
    const todo = []; for (let i = prefix; i < chunks.length; i++) todo.push(i);
    const sizeDone = () => { let n = 0; for (const i of finished) n += chunks[i].length; return n; };

    // v2.7.9 (owner): what the shared list already knows is written WITH the links, so a known page never waits for the Worker or any other service.
    // A restored backup carries its own data. A list that can not be reached only means the links are read afterwards, as before.
    let known = new Map();
    if (lookup && p.kind !== 'native' && todo.length) known = await lookup(todo.flatMap((i) => chunks[i].map((x) => x.url))).catch((e) => { log.warn('import', 'the shared list could not be asked', e); return new Map(); });
    job.filled = job.filled || [];   // ids that got their details from the list: the title fetch leaves them alone

    const res = await runParallel(todo, async (idx) => {
      const found = new Map();
      const items = chunks[idx].map((x) => { const m = known.get(x.url); if (!m) return x; found.set(x.id, m); return { ...x, ...(metaPatch(x, m) || {}) }; });
      const r = await engine.addLinks(items, { fid: p.fid, imp: p.imp, dedupe: p.dedupe, keepIds: true, perItemFolder: p.perItemFolder, recount: false, chained: false });
      const extras = []; for (const rec of r.added) { if (!found.has(rec.id)) continue; job.filled.push(rec.id); const x = metaExtras(found.get(rec.id)); if (x) extras.push([rec.id, x]); }
      if (extras.length) await engine.saveLinkMeta(extras).catch((e) => log.warn('import', 'page data of known pages not saved', e));
      if (!job.stats.byChunk[idx]) job.stats.byChunk[idx] = [r.added.length + r.existing, r.skipped, r.invalid];
      finished.add(idx);
      while (finished.has(prefix)) prefix++;
      const sums = Object.values(job.stats.byChunk);
      job.stats.saved = sums.reduce((n, s) => n + s[0], 0); job.stats.skipped = sums.reduce((n, s) => n + s[1], 0); job.stats.invalid = sums.reduce((n, s) => n + s[2], 0);
      job.live = chunks[idx].slice(-8).map((x) => x.url);
      ctx.progress({ done: sizeDone(), total, cursor: prefix });
    }, { concurrency: SPEEDS[p.speed] || 4, min: 1, max: 6, shouldStop: () => !!ctx.shouldStop(), retries: 2 });

    if (res.failed.length) { job.failed = res.failed.length; throw new Error(`${res.failed.length} group(s) of links could not be saved. Press Retry.`); }
    if (res.stopped) return;                              // paused or stopped: the queue records the status, the cursor stays

    // native restore with "update existing": copy the backup's fields onto the links that were already there
    if (p.updates.length && !job.updatesDone) {
      for (const group of chunk(p.updates, CHUNK)) {
        const byId = new Map(group.map((u) => [u.id, u.patch]));
        await engine.updateLinks([...byId.keys()], (l) => byId.get(l.id) || {});
      }
      job.updatesDone = true; job.stats.saved += p.updates.length;
      ctx.progress({ done: total, total });
    }
    // v2.6.12: the page data of a restored backup (thumbnail, screenshot, video, audio address, description...) is written once the links exist
    if (p.meta && p.meta.length && !job.metaDone) { for (const group of chunk(p.meta, CHUNK)) await engine.saveLinkMeta(group).catch((e) => log.warn('import', 'page data of the backup not saved', e)); job.metaDone = true; }
    await engine.recount(p.folderIds);
    job.live = [];
    ctx.progress({ done: total, total, cursor: chunks.length });
    job.result = { saved: job.stats.saved, skipped: job.stats.skipped, invalid: job.stats.invalid, imp: p.imp, fid: p.fid };
    await logActivity(engine, 'import', `${job.stats.saved} links saved, ${job.stats.skipped} duplicates skipped${job.filled.length ? `, ${job.filled.length} with details from the shared list` : ''}`);
    job.params = { ...p, items: [], updates: [], meta: [] };       // the finished job keeps only what Undo and the summary need, not thousands of links

    if (p.enrich && p.kind !== 'native') {
      const done = new Set(job.filled);
      const ids = engine.linksOfImport(p.imp).map((l) => l.id).filter((id) => !done.has(id));
      if (ids.length) await queue.enqueue({ type: 'enrich', title: 'Fetching titles', params: { ids }, chip: true });
    }
  });

  queue.register('enrich', async (job, ctx) => {
    const ids = job.params.ids;
    const GROUP = 36;                                    // 3 URLs per Worker call (v2.6.0), three calls at a time (worker-client)
    const PASS2_GROUP = 12;
    let at = job.cursor || 0;
    job.startedAt = job.startedAt || engine.now();
    job.weak = job.weak || [];                           // link ids the first pass could not read properly (saved with the job, so a reload keeps them)
    job.stats = job.stats || { read: 0 };
    ctx.progress({ done: at, total: ids.length });

    /** Writes one group's answers (title/desc/keywords to the link, the rest to linkMeta) and returns the links that stayed weak. */
    const apply = async (group, results) => {
      const patches = new Map(), weak = [];
      for (const l of group) {
        const r = results.get(l.url);
        const patch = metaPatch(l, r); if (patch) patches.set(l.id, patch);
        if (isWeak(r)) weak.push(l.id); else job.stats.read += 1;
      }
      if (patches.size) await engine.updateLinks([...patches.keys()], (l) => patches.get(l.id) || {});
      // v2.2.1: everything else the page offered (image, site, author, language, ...) is kept in the separate linkMeta tree
      const extras = []; for (const l of group) { const x = metaExtras(results.get(l.url)); if (x) extras.push([l.id, x]); }
      if (extras.length) await engine.saveLinkMeta(extras).catch((e) => log.warn('enrich', 'extra page data not saved', e));
      return weak;
    };
    // v2.6.1: links of a locked folder (`lk`) follow their own sharing switch, all others the main one; `refresh` (folder menu "Refresh details") skips the master list and writes the newest back.
    const fetchGroup = async (group, o = {}) => {
      const vault = group.filter((l) => l.lk), rest = group.filter((l) => !l.lk), refresh = job.params.refresh === true;
      const [a, b] = await Promise.all([rest.length ? fetchMeta(rest.map((l) => l.url), { ...o, refresh }) : new Map(), vault.length ? fetchMeta(vault.map((l) => l.url), { ...o, refresh, vault: true }) : new Map()]);
      return new Map([...a, ...b]);
    };
    // ! removed (v2.6.10, owner: the old Fetch missing details is deleted): `needing(links)` / params.onlyMissing, which only that old action used

    while (at < ids.length) {
      if (ctx.shouldStop()) return;
      const all = ids.slice(at, at + GROUP).map((id) => engine.getLink(id)).filter((l) => l && !l.del);
      try {
        const group = all;   // v2.6.10: every link in the group is read (was: needing(all) for onlyMissing)
        if (group.length) job.weak.push(...await apply(group, await fetchGroup(group)));
      } catch (e) { log.warn('enrich', 'a group of links could not be enriched', e); job.failed = (job.failed || 0) + all.length; }
      at += GROUP;
      ctx.progress({ done: Math.min(at, ids.length), total: ids.length, cursor: at });
    }

    // v2.6.0: second, patient pass for the weak ones. The free services (Jina: 20 a minute) answer more when asked slowly, and a site that
    // was busy a minute ago often answers now. One pause, then twelve links at a time, waiting for each service's minute window.
    if (!job.pass2Done && job.weak.length) {
      // v2.6.3 (owner: the chip said 100% for a long time): the first pass is over, so the NEXT part has its own live progress: a spinning ring while it waits, then "second try" with its own count
      const weakTotal = job.weak.length;
      ctx.progress({ done: 0, total: 0, phase: `Trying ${weakTotal} again` });
      const pause = (ms) => (engine.sleep ? engine.sleep(ms) : new Promise((res) => setTimeout(res, ms)));   // tests inject a sleep that returns at once
      for (let w = 0; w < 20 && !job.pass2At; w++) { if (ctx.shouldStop()) return; await pause(1000); }
      job.pass2At = job.pass2At || engine.now();
      const left = [];
      for (let i = job.at2 || 0; i < job.weak.length; i += PASS2_GROUP) {
        if (ctx.shouldStop()) return;
        const group = job.weak.slice(i, i + PASS2_GROUP).map((id) => engine.getLink(id)).filter((l) => l && !l.del);
        try { if (group.length) left.push(...await apply(group, await fetchGroup(group, { patient: true }))); } catch (e) { log.warn('enrich', 'second pass failed for a group', e); }
        job.at2 = i + PASS2_GROUP;
        ctx.progress({ done: Math.min(job.at2, weakTotal), total: weakTotal, phase: 'Second try' });
      }
      job.weak = left; job.pass2Done = true;
    }
    job.result = { read: job.stats.read, unread: job.weak.length, total: ids.length };
  });
}
