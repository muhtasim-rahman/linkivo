/**
 * Linkivo — js/ui/global-drop.js  (v2.6.9)
 * Purpose: owner: ONE drag-and-drop for the whole app. Dragging files over ANY page shows one full-page overlay; dropping supported files opens the Import page with the Files tab
 *          active and the files already added. Where an import form is open (the Import page, the Import popup, the Restore popup) the files go straight into it instead.
 *          A page can be excluded (the admin panel will use `blockDropOn(path)`); the login page, the lock screen and the public pages never take drops.
 *          The old per-page highlight and the drop box's own drag handlers are gone: the drop box on the Import page only needs a click (choose files).
 * API: installGlobalDrop({ router }) -> destroy()      registerDropTarget(fn(files) -> void) -> unregister()      blockDropOn(path) -> unblock()
 *      Pure, tested: dropAllowed({ mode, locked, path, blocked }) -> boolean     splitDropped(files, exts) -> { ok, skipped }     extOf(name) -> string
 */
import { h } from '../core/dom.js';
import { icon } from './icons.js';
import { toast } from './toast.js';
import { loadCss } from '../core/css-loader.js';
import { stashFiles } from '../features/import/import-form.js';

export const extOf = (name) => { const m = /\.([a-z0-9]+)$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
/** Which of the dropped files can the importer read? Compared by extension (a file name is all a drop shows); `exts` come from the importer's own format list. Pure. */
export function splitDropped(files, exts) {
  const set = new Set((exts || []).map((e) => String(e).toLowerCase())), ok = [], skipped = [];
  for (const f of [...(files || [])]) (set.has(extOf(f && f.name)) ? ok : skipped).push(f);
  return { ok, skipped };
}
/** May this page take a drop right now? Only a signed-in (or guest) app that is not locked, on a page that was not blocked. Pure. */
export const dropAllowed = ({ mode, locked = false, path = '/', blocked = new Set() }) => (mode === 'account' || mode === 'guest') && !locked && !blocked.has(path) && !/^\/(docs|privacy|terms|login)(\/|$)/.test(path);

const targets = [], blocked = new Set();
export function registerDropTarget(fn) { targets.push(fn); return () => { const i = targets.indexOf(fn); if (i >= 0) targets.splice(i, 1); }; }
export function blockDropOn(path) { blocked.add(path); return () => blocked.delete(path); }
const hasFiles = (e) => !!(e.dataTransfer && e.dataTransfer.types && [...e.dataTransfer.types].includes('Files'));

export function installGlobalDrop({ router }) {
  loadCss('/css/components/global-drop.css').catch(() => {});   // ready before the first drag
  let depth = 0, shown = false, node = null;
  const allowed = () => dropAllowed({ mode: document.documentElement.dataset.mode || 'none', locked: !!document.documentElement.dataset.locked, path: location.pathname, blocked });
  const build = () => h('div', { class: 'gdrop', role: 'status', 'aria-live': 'polite', 'aria-label': 'Drop files to import' },
    h('div', { class: 'gdrop-frame' }, h('span', { class: 'gdrop-ic', 'aria-hidden': 'true' }, icon('upload', { size: 30 })), h('strong', { class: 'gdrop-t', text: 'Drop to import' }), h('span', { class: 'gdrop-s', text: 'Links in your files are found on the Import page.' })));
  const show = () => { if (shown) return; shown = true; node = node || build(); document.body.appendChild(node); requestAnimationFrame(() => node && node.classList.add('is-on')); };
  const hide = () => { depth = 0; if (!shown) return; shown = false; const n = node; n.classList.remove('is-on'); setTimeout(() => { if (!shown && n.parentNode) n.remove(); }, 200); };
  const enter = (e) => { if (!hasFiles(e) || !allowed()) return; depth++; e.preventDefault(); show(); };
  const over = (e) => { if (!hasFiles(e) || !allowed()) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; show(); };
  const leave = (e) => { if (!shown) return; depth = Math.max(0, depth - 1); if (depth === 0 || e.relatedTarget === null) hide(); };
  const drop = async (e) => {
    if (!hasFiles(e)) return;
    if (!allowed()) { return; }
    e.preventDefault(); hide();
    const files = [...(e.dataTransfer.files || [])]; if (!files.length) return;
    let exts = [];
    try { exts = (await import('../features/import/parsers.js')).FORMATS.flatMap((f) => f.exts); } catch { exts = []; }
    const { ok, skipped } = exts.length ? splitDropped(files, exts) : { ok: files, skipped: [] };
    if (!ok.length) { toast('These files cannot be imported. Open the Import page to see the supported types.', { type: 'error' }); return; }
    if (skipped.length) toast(`${skipped.length} file${skipped.length === 1 ? '' : 's'} skipped: not a supported type.`);
    const target = targets[targets.length - 1];
    if (target) { target(ok); return; }
    stashFiles(ok);   // the Import page picks them up when it opens (Files tab active)
    router.navigate('/import');
  };
  const key = (e) => { if (e.key === 'Escape' && shown) hide(); };
  window.addEventListener('dragenter', enter); window.addEventListener('dragover', over); window.addEventListener('dragleave', leave);
  window.addEventListener('drop', drop); window.addEventListener('dragend', hide); window.addEventListener('blur', hide); document.addEventListener('keydown', key);
  return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop); window.removeEventListener('dragend', hide); window.removeEventListener('blur', hide); document.removeEventListener('keydown', key); node?.remove(); };
}
