/**
 * Linkivo — js/features/export/export-sheet.js  (v2.2.1)
 * Purpose: the Export popup, redesigned (owner request): minimal, icon first, little text. The Linkivo backup (the app's own format, it restores fast) is the
 *          big highlighted tile; the other formats are icon tiles. Every format shows only ITS options, in small groups (content, layout, style,
 *          order, filter) built from the option lists in formats/*.js: segmented icon choices, color dots, chips, switches and the shared dropdown.
 *          The designed formats (Web page, Print) show a live miniature of the page; the others a short text preview. Last format and options are remembered.
 *          Opened from the Library menu (whole library), a folder menu (that folder), the selection bar (selected links) and Settings.
 * v2.2.3 (owner): when the whole library is exported (Settings, Library menu) a row of folder chips shows every folder SELECTED; tap a chip to leave a
 *          folder out (the scope becomes those folders), the first chip selects or clears all.
 * API: openExport({ engine, scope, title? }) -> Promise<void>      downloadBlob(blob, name)
 */
import { withAwake } from '../../core/wake-lock.js';
import { backupSettings } from './backup-settings.js';   // v2.6.12
import { getHistory } from '../../core/app-data.js';
import { h } from '../../core/dom.js';
import { secretUser, markSecret, secretName } from '../../ui/secret-field.js';   // v2.6.7
import { setDetails } from '../../ui/motion.js';   // v2.6.10: animated accordion
import { icon } from '../../ui/icons.js';
import { openSheet } from '../../ui/sheet.js';
import { toast } from '../../ui/toast.js';
import { createSelect } from '../../ui/select.js';
import { loadCss } from '../../core/css-loader.js';
import { plural, formatBytes } from '../../core/format.js';
import { logActivity } from '../../core/activity.js';
import { copyToClipboard } from './copy-clipboard.js';   // v2.6.1
import appInfo from '../../core/app-info.js';
import { FORMATS, getFormat, defaultOptions } from './formats/index.js';
import { passphraseProblem } from './backup-crypto.js';
import { markBackupDone } from './backup-reminder.js';
import { NATIVE_ID, collect, runExport, previewExport, previewHtml, previewText, previewFrameSize } from './export-engine.js';   // v2.6.9: previewText (exact, with ...), previewFrameSize (the sheet)
import { pref, setPref, LIB } from '../library/lib-prefs.js';
import { getVault, vaultOn } from '../../core/vault.js';   // v2.7.2
import { ensureVaultOpen } from '../vault/vault-unlock.js';

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const NATIVE = { id: NATIVE_ID, label: 'Linkivo backup', icon: 'archive', ext: 'linkivo.json', options: [] };
const ICONS = { copy: 'copy', pdf: 'file', json: 'code', csv: 'table', xlsx: 'table', txt: 'file', md: 'file', bookmarks: 'bookmark', opml: 'share' };
const GROUPS = { content: ['Content', 'list'], layout: ['Layout', 'panel'], style: ['Style', 'palette'], order: ['Order', 'sort'], filter: ['Filter', 'filter'] };
const GROUP_BY_ID = { sort: 'order', group: 'order', dateFormat: 'order', skipBlocked: 'filter', onlyFavourites: 'filter', onlyTag: 'filter', delimiter: 'style', lineEnding: 'style', bom: 'style', pretty: 'style', header: 'layout', sheets: 'layout' };
/** Which group an option belongs to: its own `group`, else by id, else by control type. Pure, tested. */
export const groupOf = (o) => o.group || GROUP_BY_ID[o.id] || (o.type === 'multi' ? 'content' : o.type === 'switch' ? 'layout' : 'style');
export const iconOf = (f) => f.icon || ICONS[f.id] || 'file';

function control(opt, value, set) {
  const label = h('span', { class: 'ex-label', text: opt.label });
  if (opt.type === 'switch') return h('label', { class: 'ex-toggle' }, h('input', { type: 'checkbox', checked: !!value, on: { change: (e) => set(e.target.checked) } }), h('span', { text: opt.label }));
  if (opt.type === 'seg') {
    const seg = h('div', { class: 'seg ex-seg', role: 'radiogroup', 'aria-label': opt.label }, opt.choices.map((c) => h('button', { type: 'button', role: 'radio', 'data-v': c.value, 'aria-checked': String(c.value === value), 'data-tip': c.label,
      on: { click: () => { set(c.value); for (const b of seg.children) b.setAttribute('aria-checked', String(b.dataset.v === c.value)); } } }, c.icon && icon(c.icon, { size: 16 }), h('span', { text: c.label }))));
    return h('div', { class: 'ex-field' }, label, seg);
  }
  if (opt.type === 'swatch') {
    const row = h('div', { class: 'ex-swatches', role: 'radiogroup', 'aria-label': opt.label }, opt.choices.map((c) => h('button', { type: 'button', role: 'radio', class: 'ex-dot', style: { '--dot': c.color }, 'data-v': c.value, 'aria-label': c.label, 'aria-checked': String(c.value === value),
      on: { click: () => { set(c.value); for (const b of row.children) b.setAttribute('aria-checked', String(b.dataset.v === c.value)); } } }, icon('check', { size: 14 }))));
    return h('div', { class: 'ex-field' }, label, row);
  }
  if (opt.type === 'select') return h('div', { class: 'ex-field' }, label, createSelect({ options: opt.choices, value, label: opt.label, block: true, small: true, onChange: set }));
  if (opt.type === 'multi') {
    let cur = new Set(value || []);
    const chips = opt.choices.map((c) => { const b = h('button', { type: 'button', class: ['chip', cur.has(c.value) && 'is-on'], 'aria-pressed': String(cur.has(c.value)) }, c.label); b.addEventListener('click', () => { const next = new Set(cur); if (next.has(c.value)) next.delete(c.value); else next.add(c.value); if (!next.size) return; cur = next; b.classList.toggle('is-on', cur.has(c.value)); b.setAttribute('aria-pressed', String(cur.has(c.value))); set([...cur]); }); return b; });
    return h('div', { class: 'ex-field' }, label, h('div', { class: 'ex-multi' }, chips));
  }
  return h('div', { class: 'ex-field' }, label, h('input', { class: 'input', type: 'text', value: value ?? '', placeholder: opt.placeholder || '', 'aria-label': opt.label, on: { input: (e) => set(e.target.value) } }));
}

export async function openExport({ engine, scope = { type: 'all' }, title = 'Export' }) {
  await Promise.all([loadCss('/css/pages/data.css'), loadCss('/css/pages/library.css')]);   // library.css: the chip look
  let { links, folders } = collect(engine, scope);
  const allFolders = scope.type === 'all' ? engine.listFolders().filter((f) => !f.lk) : [];   // v2.5.3: locked folders are never exported   // v2.2.3: the folder chips exist only when the whole library is the scope
  const picked = new Set(allFolders.map((f) => f.id));
  // v2.7.2 (owner): locked folders are not searched by default. The list row asks for the vault code; with an open vault they are listed at once. None is ticked until tapped.
  const canLocked = scope.type === 'all' && vaultOn(), lockedPicked = new Set();
  let showLocked = canLocked && getVault().open;
  const lockedList = () => (showLocked && getVault().open ? engine.listFolders().filter((f) => f.lk) : []);
  if (!links.length && scope.type !== 'folders' && scope.type !== 'all') { toast('There are no links to export.'); return; }
  const all = [NATIVE, ...FORMATS];
  let fmtId = NATIVE_ID;   // v2.6.8 (owner): the popup ALWAYS opens on the Linkivo backup (it used to reopen on the last format; the choice is still remembered for the options but not for the start)
  // ! old: let fmtId = all.some((f) => f.id === pref(LIB.exportFormat)) ? pref(LIB.exportFormat) : NATIVE_ID;
  const saved = () => pref(LIB.exportOpts) || {};
  let opts = {}, fileName = '';
  const cur = () => all.find((f) => f.id === fmtId);
  const nativeTile = h('button', { type: 'button', class: 'ex-native', role: 'radio', on: { click: () => pick(NATIVE_ID) } },
    h('span', { class: 'ex-native-ic' }, icon('archive', { size: 24 })), h('span', { class: 'ex-native-t' }, h('strong', { text: 'Linkivo backup' }), h('span', { text: 'Everything, restores fast' })), h('span', { class: 'badge', text: 'Recommended' }));
  const grid = h('div', { class: 'ex-grid', role: 'radiogroup', 'aria-label': 'Format' });
  const previewBox = h('div', { class: 'ex-preview-wrap' });
  const optsBox = h('div', { class: 'ex-opts' });
  const fileInput = h('input', { class: 'input', type: 'text', placeholder: 'linkivo-{scope}-{date}', 'aria-label': 'File name', maxlength: '80', on: { input: (e) => { fileName = e.target.value; } } });
  const go = h('button', { type: 'button', class: 'btn btn-primary' });
  const scopeRow = h('div', { class: 'ex-scope' });
  // v2.5.3: optional passphrase for the Linkivo backup. The passphrase lives only in these two fields and is wiped when the popup closes; it is never saved with the remembered options.
  const secret = { on: false };
  const pass1 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', 'aria-label': 'Passphrase', placeholder: 'Passphrase (8 or more characters)' }), pass2 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', 'aria-label': 'Repeat passphrase', placeholder: 'Repeat passphrase' });
  const secretErr = h('p', { class: 'help is-error', role: 'alert', 'aria-live': 'polite' });
  const user = secretUser();
  const secretFields = h('div', { class: 'ex-secret-fields', hidden: true }, user, markSecret(pass1, { kind: 'new' }), markSecret(pass2, { kind: 'new' }),   // v2.6.7 (owner): a hidden username keeps the browser from offering to update the ACCOUNT password
    secretErr, h('p', { class: 'help is-warn', role: 'note', text: 'The file is encrypted on this device. Linkivo cannot recover a lost passphrase, so remember it or keep it somewhere safe.' }));
  const secretBox = h('div', { class: 'ex-secret', hidden: true }, h('label', { class: 'ex-toggle' }, h('input', { type: 'checkbox', on: { change: (e) => { secret.on = e.target.checked; secretFields.hidden = !secret.on; secretErr.textContent = ''; if (secret.on) pass1.focus(); } } }), h('span', { text: 'Protect with a passphrase' })), secretFields);
  const wipeSecret = () => { pass1.value = ''; pass2.value = ''; };
  const folderBox = h('div', { class: 'ex-folders', role: 'group', 'aria-label': 'Folders to export', hidden: allFolders.length < 2 });
  const lockedBox = h('div', { class: 'ex-locked', hidden: !canLocked });
  function paintLocked() {
    if (!canLocked) return;
    const list = lockedList(), open = showLocked && getVault().open;
    if (!open) { lockedBox.replaceChildren(h('button', { type: 'button', class: 'row ex-lockrow', on: { click: async () => { const gate = await ensureVaultOpen({ title: 'Enter your code to show locked folders' }); if (gate.ok) { showLocked = true; recollect(); } } } }, h('span', { class: 'row-ic' }, icon('lock', { size: 18 })), h('span', { class: 'row-main' }, h('span', { class: 'row-label', text: 'Search locked folders' })), h('span', { class: 'row-end' }, icon('chevron-right', { size: 16 })))); return; }
    if (!list.length) { lockedBox.replaceChildren(h('p', { class: 'help', text: 'There are no locked folders.' })); return; }
    lockedBox.replaceChildren(h('span', { class: 'ex-label', text: 'Locked folders' }),
      h('div', { class: 'ex-folders' }, list.map((f) => { const on = lockedPicked.has(f.id); return h('button', { type: 'button', class: ['chip', on && 'is-on'], 'aria-pressed': String(on), on: { click: () => { if (on) lockedPicked.delete(f.id); else lockedPicked.add(f.id); recollect(); } } }, icon('lock', { size: 14 }), f.name, h('span', { class: 'chip-n', text: String(f.lc || 0) })); })),
      lockedPicked.size > 0 && h('p', { class: 'help is-warn', role: 'note', text: 'Locked folders are readable inside the file, so protect it with a passphrase. After an import they are normal folders: lock them again by hand.' }));
  }
  const paintScope = () => scopeRow.replaceChildren(h('span', { class: 'ex-chip' }, icon('folder', { size: 16 }), plural(folders.length, 'folder')), h('span', { class: 'ex-chip' }, icon('link', { size: 16 }), plural(links.length, 'link')));
  /** Pure-ish: every folder selected = the whole library; fewer = just those folders. */
  function recollect() {
    const locked = lockedList().filter((f) => lockedPicked.has(f.id)).map((f) => f.id);
    scope = { ...(picked.size === allFolders.length ? { type: 'all' } : { type: 'folders', fids: [...picked] }), ...(locked.length ? { locked } : {}) };
    ({ links, folders } = collect(engine, scope));
    paintScope(); paintFolders(); paintLocked();
    go.textContent = goLabel(); go.disabled = !links.length && fmtId !== NATIVE_ID; preview();
  }
  function paintFolders() {
    const allOn = picked.size === allFolders.length;
    const chip = (label, on, fn, n) => h('button', { type: 'button', class: ['chip', on && 'is-on'], 'aria-pressed': String(on), on: { click: fn } }, label, n != null && h('span', { class: 'chip-n', text: String(n) }));
    folderBox.replaceChildren(chip(allOn ? 'All folders' : 'Select all', allOn, () => { if (allOn) picked.clear(); else for (const f of allFolders) picked.add(f.id); recollect(); }),
      ...allFolders.map((f) => chip(f.name, picked.has(f.id), () => { if (picked.has(f.id)) picked.delete(f.id); else picked.add(f.id); recollect(); }, f.lc || 0)));
  }

  const goLabel = () => `${cur() && cur().copy ? 'Copy' : 'Export'} ${plural(links.length, 'link')}`;   // v2.6.1
  function pick(id) { fmtId = id; setPref(LIB.exportFormat, id); paint(); }
  let timer = 0, token = 0;
  function preview() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const my = ++token, f = cur();
      try {
        if (fmtId === NATIVE_ID) { previewBox.replaceChildren(); return; }
        const html = f.visual ? await previewHtml({ engine, scope, formatId: fmtId, options: opts }) : null;
        if (my !== token) return;
        if (html) {
          // v2.6.9 (owner): the preview is drawn at the REAL page size (a sheet of paper for Print, a laptop window for the Web page) and scaled to fit the popup, so what you see is the page you get
          const size = previewFrameSize({ formatId: fmtId, options: opts });
          const frame = h('iframe', { class: 'ex-frame', sandbox: '', title: 'Preview', srcdoc: html, tabindex: '-1', loading: 'lazy', scrolling: 'no', style: { width: `${size.w}px`, height: `${size.h}px` } });
          const box = h('div', { class: 'ex-pv', style: { '--pw': String(size.w), '--ph': String(size.h) } }, frame); previewBox.replaceChildren(box, h('p', { class: 'ex-pv-note help', text: size.h > size.w ? 'The first page, as it will print.' : size.w < 900 ? 'The first page, as it will print.' : 'The first links, as the page will look.' }));
          const fit = () => { frame.style.transform = `scale(${(box.clientWidth || 360) / size.w})`; }; fit();
          if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(box);
        } else {
          const t = await previewText({ engine, scope, formatId: fmtId, options: opts });
          if (my === token) previewBox.replaceChildren(...(t.text ? [h('pre', { class: 'ex-preview', 'aria-label': 'Preview', tabindex: '0', text: t.text }), t.note && h('p', { class: 'ex-pv-note help', text: t.note })].filter(Boolean) : []));   // v2.6.9: exact start of the file, "..." where it is cut, and how much it is
        }
      } catch { if (my === token) previewBox.replaceChildren(); }
    }, 180);
  }
  function paint() {
    const f = cur(); opts = fmtId === NATIVE_ID ? {} : defaultOptions(f, saved()[fmtId] || {});
    secretBox.hidden = fmtId !== NATIVE_ID;
    nativeTile.setAttribute('aria-checked', String(fmtId === NATIVE_ID)); nativeTile.classList.toggle('is-on', fmtId === NATIVE_ID);
    grid.replaceChildren(...FORMATS.map((x) => h('button', { type: 'button', class: ['ex-fmt', x.id === fmtId && 'is-on'], role: 'radio', 'aria-checked': String(x.id === fmtId), 'data-tip': x.desc || x.label, on: { click: () => pick(x.id) } }, icon(iconOf(x), { size: 22 }), h('span', { text: x.label }))));
    const groups = new Map();
    for (const o of f.options.filter((x) => x.id !== 'fileName')) { const g = groupOf(o); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(o); }
    const order = Object.keys(GROUPS).filter((g) => groups.has(g));
    // v2.6.9 (owner): an accordion, ONE section open at a time (the first at the start).
    // v2.6.10 (owner): and it ANIMATES: a click on the heading opens / closes the section with a height + fade (ui/motion.js setDetails); the section that was open closes at the same time.
    // ! old: the details `name` attribute (the browser closed the others instantly) and a toggle listener that set open = false
    const toggleSec = (e) => {
      e.preventDefault(); const d = e.currentTarget.parentNode;
      if (d.open) { setDetails(d, false); return; }
      for (const o of optsBox.querySelectorAll('details.ex-sec[open]')) if (o !== d) setDetails(o, false);
      setDetails(d, true);
    };
    optsBox.replaceChildren(...order.map((g, idx) => h('details', { class: 'ex-sec', open: idx === 0 }, h('summary', { on: { click: toggleSec } }, icon(GROUPS[g][1], { size: 16 }), h('span', { text: GROUPS[g][0] })),
      h('div', { class: 'ex-sec-body' }, groups.get(g).map((o) => control(o, opts[o.id], (v) => { opts[o.id] = v; setPref(LIB.exportOpts, { ...saved(), [fmtId]: opts }); preview(); }))))));
    // v2.6.1: the Copy card puts the text on the clipboard, so it has no file name
    if (!f.copy) optsBox.appendChild(h('div', { class: 'ex-file' }, icon('file', { size: 16 }), fileInput, h('span', { class: 'ex-ext', text: '.' + f.ext })));
    go.textContent = goLabel(); go.disabled = !links.length && fmtId !== NATIVE_ID;
    preview();
  }
  go.addEventListener('click', async () => {
    if (fmtId === NATIVE_ID && secret.on) {
      const bad = passphraseProblem(pass1.value) || (pass1.value !== pass2.value ? 'The two passphrases are not the same.' : '');
      if (bad) { secretErr.textContent = bad; return; }
    }
    go.disabled = true; go.textContent = 'Preparing...';
    if (fmtId === NATIVE_ID && secret.on) user.value = secretName(fileName.trim() || `linkivo-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`);   // v2.7.2: one entry per file in the password manager
    if (cur().copy) {   // v2.6.1: the Copy card: same text as the Text format, to the clipboard, nothing is downloaded
      try {
        // the clipboard write must START inside this tap (Safari), so the text is passed as a promise, not awaited first
        const built = runExport({ engine, scope, formatId: fmtId, options: { ...opts }, app: appInfo.version, history: getHistory(), settings: backupSettings });
        const how = await copyToClipboard(built.then((x) => x.text()));
        const r = await built;
        if (how === 'manual') { showManualCopy(await r.text()); go.disabled = false; go.textContent = goLabel(); return; }
        await logActivity(engine, 'export', `${r.count} links copied`);
        toast(`Copied ${plural(r.count, 'link')}.`); sheet.close();
      } catch (e) { toast('Could not copy. Try the Text format instead.', { type: 'error' }); go.disabled = false; go.textContent = goLabel(); }
      return;
    }
    try {
      const r = await withAwake(() => runExport({ engine, scope, formatId: fmtId, options: { ...opts, fileName: fileName.trim() || undefined, passphrase: fmtId === NATIVE_ID && secret.on ? pass1.value : undefined }, app: appInfo.version, history: getHistory(), settings: backupSettings }));
      downloadBlob(r.blob, r.name); await logActivity(engine, 'export', `${r.count} links as ${fmtId}${r.encrypted ? ' (protected)' : ''}`);
      if (fmtId === NATIVE_ID) markBackupDone();   // v2.5.3: the backup reminder counts from here
      toast(`Exported ${plural(r.count, 'link')} (${formatBytes(r.size)}).`); wipeSecret(); sheet.close();
    } catch (e) { toast('The export failed. Try another format.', { type: 'error' }); go.disabled = false; go.textContent = goLabel(); }
  });
  /** The browser refused the clipboard: show the text in a box, selected, so one long press or Ctrl+C finishes the job. */
  function showManualCopy(text) {
    const ta = h('textarea', { class: 'input ex-manual', readonly: true, rows: '6', 'aria-label': 'Text to copy', text });
    previewBox.replaceChildren(h('p', { class: 'help', text: 'The browser blocked the clipboard. Select the text below and copy it.' }), ta);
    ta.focus(); ta.select();
  }
  const body = h('div', { class: 'form ex' }, scopeRow, folderBox, lockedBox, nativeTile, grid, previewBox, secretBox, optsBox, h('div', { class: 'imp-foot' }, h('button', { type: 'button', class: 'btn', on: { click: () => sheet.close() } }, 'Cancel'), go));
  const sheet = openSheet({ title, wide: true, body, actions: [], onClose: wipeSecret });
  paintScope(); if (allFolders.length > 1) paintFolders(); paintLocked();
  paint();
}
