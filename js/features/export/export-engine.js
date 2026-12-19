/**
 * Linkivo — js/features/export/export-engine.js  (v2.2.0)
 * Purpose: turns a scope ("whole library", selected folders, selected links, Favourites) into export items from the engine's in-memory
 *          index (so it works offline and for guests), then builds the chosen format. The Recycle Bin is never exported; vault data is
 *          not part of v2.2.0 (the vault arrives in v2.5.0).
 * Scope: { type: 'all' | 'folders' | 'links' | 'favourites' | 'saved', fids?: string[], lids?: string[], locked?: string[] }
 * v2.7.2 (owner): locked folders stay out unless the person picked them in the export popup (`scope.locked`, only possible while the vault is open). They are marked `wasLocked` in a backup.
 * v2.6.9 (owner: an EXACT preview with "..." limits): previewText() takes the links the way the export will (filtered, sorted), makes the real text of the first few, cuts it at a line and
 *          character limit and ends it with "..." when something is cut; the note says how much of the file the preview is. previewFrameSize() gives the sheet size of the page formats.
 * API: previewHtml({ engine, scope, formatId, options }) -> Promise<string|null>  (v2.2.1: the designed page formats show a live miniature)
 *      previewText({ engine, scope, formatId, options }) -> Promise<{ text, note, cut }>      limitPreview(raw, { shown, total, maxLines, maxChars }) -> { text, cut, lines }  (pure)
 *      previewFrameSize({ formatId, options }) -> { w, h }
 *      collect(engine, scope) -> { folders, links, items, label }     runExport({ engine, scope, formatId, options, app, now }) -> Promise<{ blob, name, count, size, text? }>
 *      previewExport({ engine, scope, formatId, options }) -> Promise<string>      NATIVE_ID
 */
import { buildBackup } from './native-format.js';
import { encryptBackup } from './backup-crypto.js';
import { getFormat } from './formats/index.js';
import { fileName, selectItems } from './formats/common.js';

export const NATIVE_ID = 'linkivo';
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function collect(engine, scope = { type: 'all' }) {
  const lockedPick = new Set(scope.locked || []);
  const folders = engine.listFolders().filter((f) => !f.lk || lockedPick.has(f.id)).map((f) => (f.lk ? { ...f, wasLocked: true } : f));   // v2.5.3: a locked folder is never written by accident; v2.7.2: only when picked on purpose
  const order = new Map(folders.map((f, i) => [f.id, i]));
  let links = engine.listLinks().filter((l) => !l.lk || lockedPick.has(l.fid));
  let label = 'library';
  if (scope.type === 'folders') { const set = new Set([...(scope.fids || []), ...lockedPick]); links = links.filter((l) => set.has(l.fid)); label = set.size === 1 ? slug(engine.getFolder([...set][0])?.name) || 'folder' : 'folders'; }
  else if (scope.type === 'links') { const set = new Set(scope.lids || []); links = links.filter((l) => set.has(l.id)); label = 'selected'; }
  else if (scope.type === 'favourites') { links = links.filter((l) => l.fv); label = 'favourites'; }
  else if (scope.type === 'saved') { links = links.filter((l) => l.rl); label = 'saved for later'; }   // v2.6.12
  links = [...links].sort((a, b) => (order.get(a.fid) ?? 1e9) - (order.get(b.fid) ?? 1e9) || a.ts - b.ts);
  const used = new Set(links.map((l) => l.fid));
  const outFolders = scope.type === 'all' ? folders : folders.filter((f) => used.has(f.id) || (scope.type === 'folders' && ((scope.fids || []).includes(f.id) || lockedPick.has(f.id))));
  const name = (fid) => engine.getFolder(fid)?.name || '';
  const items = links.map((l) => ({ id: l.id, title: l.title || '', url: l.url, host: l.host || '', desc: l.desc || '', kw: l.kw || '', tags: l.tags || '', folder: name(l.fid), fid: l.fid, added: l.ts, points: l.pt ?? 100, fv: !!l.fv, rl: !!l.rl, bl: !!l.bl, pn: !!l.pn }));
  return { folders: outFolders, links, items, label };
}

/** v2.6.12: everything a backup needs besides folders and links: the page data of the exported links, their History entries and the synced preferences. Each part may fail alone (then it is left out, never the whole backup). */
export async function collectExtras({ engine, links, history = null, settings = null }) {
  const ids = links.map((l) => l.id), set = new Set(ids), out = { linkMeta: [], history: [], settings: {} };
  try { out.linkMeta = engine.exportLinkMeta ? await engine.exportLinkMeta(ids) : []; } catch { /* left out */ }
  try { const list = history && history.list ? history.list() : []; out.history = list.filter((e) => e && (!e.lid || set.has(e.lid) || !engine.getLink(e.lid))).map(({ lid, url, title, host, fid, src, ts }) => ({ lid, url, title, host, fid, src, ts })); } catch { /* left out */ }
  try { out.settings = settings && typeof settings === 'function' ? settings() : (settings || {}); } catch { /* left out */ }
  return out;
}

export async function runExport({ engine, scope, formatId, options = {}, app = '', now = Date.now(), history = null, settings = null }) {
  const { folders, links, items, label } = collect(engine, scope);
  if (formatId === NATIVE_ID) {
  const extras = await collectExtras({ engine, links, history, settings });
    const backup = buildBackup({ folders, links, source: engine.kind === 'guest' ? 'guest' : 'account', app, now, ...extras });
    // v2.5.3: with a passphrase the whole backup text is encrypted in the browser (backup-crypto.js); the file then ends in .linkivo.enc.json
    if (options.passphrase) {
      const blob = new Blob([JSON.stringify(await encryptBackup(JSON.stringify(backup), options.passphrase, { now }))], { type: 'application/json' });
      return { blob, name: fileName(options.fileName, label, 'linkivo.enc.json', now), count: links.length, size: blob.size, folders: folders.length, encrypted: true };
    }
    const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
    return { blob, name: fileName(options.fileName, label, 'linkivo.json', now), count: links.length, size: blob.size, folders: folders.length };
  }
  const fmt = getFormat(formatId);
  if (!fmt) throw new Error('Unknown export format');
  const blob = await fmt.build(items, options, { label, now });
  const out = { blob, name: fileName(options.fileName, label, fmt.ext, now), count: items.length, size: blob.size, folders: folders.length };
  if (fmt.text) out.text = () => blob.text();
  return out;
}

export async function previewExport({ engine, scope, formatId, options = {} }) {
  const { items, folders, links } = collect(engine, scope);
  if (formatId === NATIVE_ID) return `Linkivo backup\n${folders.length} folders, ${links.length} links\nFolders, links, points, flags, tags, page data (pictures, screenshots, videos, descriptions), History and settings are kept. Import it again from the Import page.`;
  const fmt = getFormat(formatId);
  return fmt ? fmt.preview(items, options, { label: collect(engine, scope).label }) : '';
}

/** v2.6.9: cuts a preview text at `maxLines` lines and `maxChars` characters; a cut text ends with a line "..." so it is plain that the file goes on. `cut` is also true when only the first `shown` of `total` links were used. Pure. */
export function limitPreview(raw, { shown = 0, total = 0, maxLines = 14, maxChars = 1200 } = {}) {
  const all = String(raw || '').replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
  let lines = all.slice(0, maxLines), text = lines.join('\n'), cut = all.length > maxLines || shown < total;
  if (text.length > maxChars) { text = text.slice(0, maxChars).replace(/\s+\S*$/, ''); cut = true; }
  if (cut) text += '\n...';
  return { text, cut, lines: Math.min(all.length, maxLines) };
}
export async function previewText({ engine, scope, formatId, options = {} }) {
  const { items, folders, links, label } = collect(engine, scope);
  if (formatId === NATIVE_ID) return { text: `Linkivo backup\n${folders.length} folders, ${links.length} links\nFolders, points, flags and tags are kept. Import it again from the Import page.`, note: '', cut: false };
  const fmt = getFormat(formatId); if (!fmt) return { text: '', note: '', cut: false };
  if (fmt.visual) return { text: '', note: '', cut: false };
  const sel = selectItems(items, options), head = sel.slice(0, 6);   // the links in the order the file will have them
  const raw = await fmt.preview(head, options, { label });
  if (fmt.summaryOnly) return { text: String(raw || '').trim(), note: '', cut: false };   // PDF / Excel: a description of the file, not its start: no "..."
  const r = limitPreview(raw, { shown: head.length, total: sel.length });
  const n = sel.length;
  return { text: r.text, cut: r.cut, note: fmt.summaryOnly ? '' : `Exact start of the file: ${Math.min(6, n)} of ${n} link${n === 1 ? '' : 's'}${r.cut ? ', cut where it says ...' : ''}` };
}
/** v2.6.9: how big the previewed page is (a sheet of paper for Print, a laptop window for the Web page). */
export function previewFrameSize({ formatId, options = {} }) { const fmt = getFormat(formatId); return fmt && fmt.previewSize ? fmt.previewSize(options) : { w: 900, h: 506 }; }

/** v2.2.1: the HTML of a small live preview for the designed page formats; null for every other format. */
export async function previewHtml({ engine, scope, formatId, options = {} }) {
  const fmt = getFormat(formatId);
  if (!fmt || !fmt.previewHtml) return null;
  const { items, label } = collect(engine, scope);
  return fmt.previewHtml(items, options, { label });
}
