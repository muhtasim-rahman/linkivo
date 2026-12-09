/**
 * Linkivo — js/features/library/folder-actions.js  (v2.2.0)
 * Purpose: every action on a folder, used by the Library cards and the folder page header. Deleting goes to the Recycle Bin (15 days) and offers
 *          Undo; a folder with links asks for its name first (the PIN gate arrives with the app lock in v2.5.0).
 * API: folderMenuItems({ engine, router, folder }) -> menu items for openMenu()   renameFolder(engine, folder) (v2.6.5)      togglePin(engine, folder)
 *      editFolder(engine, folder)  deleteFolder(engine, folder)  duplicateFolder(engine, folder)  mergeFolder(engine, folder)
 */
import { pushUndo, undoEntry } from '../../core/undo-stack.js';
import { openSheet } from '../../ui/sheet.js';
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';   // v2.6.10 (owner: "Merge into does nothing"): openMergeChoice (v2.6.9) draws icons but this file never imported `icon`, so with a vault on the sheet threw a ReferenceError and Merge silently stopped
import { toast } from '../../ui/toast.js';
import { confirmDialog } from '../../ui/confirm.js';
import { plural } from '../../core/format.js';
import { logActivity } from '../../core/activity.js';
import { openFolderForm, openFolderPicker, openTextPrompt } from './pickers.js';
import { pref, LIB } from './lib-prefs.js';
import { requireSensitive } from '../../core/sensitive.js';
import { vaultOn, getVault, closeVault } from '../../core/vault.js';
import { getQueue, getHistory } from '../../core/app-data.js';
import { ensureVaultOpen } from '../vault/vault-unlock.js';
import { startVaultMove } from '../vault/lock-job.js';

export async function togglePin(engine, f) { await engine.updateFolder(f.id, { pinned: f.pinned ? null : true }); /* v2.6.1: no toast, the screen already shows the result */ }
export const editFolder = (engine, f) => openFolderForm({ engine, folder: f });

/** v2.6.5 (owner): \"Rename folder\" asks for the NAME only (colour and icon stay in the full form). A blank, unchanged or already used name changes nothing. Returns true when renamed. */
/** v2.6.7: the rename rules in one place (the folder page renames INLINE now; the Library menu still asks in a popup). Returns true only when the name really changed. */
export async function renameFolderTo(engine, f, text) {
  const name = String(text || '').trim();
  if (!name || name === f.name) return false;
  const dup = engine.listFolders().find((x) => x.id !== f.id && x.name.trim().toLowerCase() === name.toLowerCase());
  if (dup) { toast('A folder with this name already exists.', { type: 'error' }); return false; }
  try { await engine.updateFolder(f.id, { name: name.slice(0, 80) }); return true; } catch { toast('The folder could not be renamed.', { type: 'error' }); return false; }
}
export async function renameFolder(engine, f) {
  const text = await openTextPrompt({ title: 'Rename folder', label: 'Folder name', value: f.name, placeholder: 'Folder name', confirmLabel: 'Rename', maxLength: 80 });
  return renameFolderTo(engine, f, text);
}

/** v2.6.10 (owner: "show a toast when a folder is duplicated from the Library"): a toast right away (a big folder takes a moment), then the result with an Open button; a failure is shown too
 *  (before, an error here was silent). `router` is optional (the Library passes it so the toast can open the copy). */
export async function duplicateFolder(engine, f, { router = null } = {}) {
  const open = (copy) => (router && copy ? { action: { label: 'Open', onClick: () => router.navigate(`/folder/${encodeURIComponent(copy.id)}`) } } : {});
  if (f.lk) {   // v2.6.9 (owner): a LOCKED folder is copied INSIDE the vault (engine.duplicateFolder writes the copy to the vault tree from its first write; nothing plain is ever created)
    const gate = await ensureVaultOpen({ title: 'Enter your code to copy this folder' });
    if (!gate.ok) return;
    const wait = toast('Duplicating...', { duration: 1500 });
    try { const copy = await engine.duplicateFolder(f.id); wait(); if (copy) { toast('Copied inside the locked folders.', open(copy)); await logActivity(engine, 'duplicate', nameFor(f)); } }
    catch { wait(); toast('Could not copy it. Nothing was lost: try again.', { type: 'error' }); }
    return;
  }
  const wait = toast(`Duplicating \"${f.name}\"...`, { duration: 1500 });
  try {
    const copy = await engine.duplicateFolder(f.id); wait();
    if (copy) { toast(`Duplicated as \"${copy.name}\".`, open(copy)); await logActivity(engine, 'duplicate', nameFor(f)); }
  } catch { wait(); toast('Could not duplicate it. Nothing was lost: try again.', { type: 'error' }); }
}

function typedConfirm(f) {
  return new Promise((resolve) => {
    let ok = false;
    const input = h('input', { class: 'input', placeholder: f.name, 'aria-label': 'Type the folder name', autocomplete: 'off' });
    const sheet = openSheet({ title: 'Delete this folder?', body: h('div', { class: 'form' },
      h('p', { text: `"${f.name}" and its ${plural(f.lc || 0, 'link')} move to the Recycle Bin. You can restore them for 15 days.` }), h('label', { class: 'label', text: `Type the folder name to confirm` }), input),
    actions: [{ label: 'Cancel', variant: 'quiet', closes: false, onClick: () => sheet.close() }, { label: 'Delete folder', variant: 'danger', closes: false, onClick: () => { if (input.value.trim().toLowerCase() !== f.name.trim().toLowerCase()) { toast('The name does not match.', { type: 'error' }); return; } ok = true; sheet.close(); } }], onClose: () => resolve(ok) });
    setTimeout(() => input.focus(), 60);
  });
}

/** v2.5.3: the Activity log is kept while the vault is locked, so it never records the NAME of a locked folder. */
const nameFor = (f) => (f && f.lk ? 'a locked folder' : f.name);

/** v2.5.3: lock a folder = a persisted job that moves the folder and its links behind the code. If the vault is closed the code is asked first and the vault closes again when the move is done,
 *  so the folder disappears at once (nothing stays visible just because it was locked). */
export async function lockFolderAction(engine, router, f) {
  const ok = await confirmDialog({ title: `Lock \"${f.name}\"?`, message: `The folder and its ${plural(f.lc || 0, 'link')} move behind your code. They disappear from Library, search, history and everywhere else until you unlock locked folders.`, confirmLabel: 'Lock folder' });
  if (!ok) return false;
  const gate = await ensureVaultOpen({ title: 'Enter your code to lock this folder' });
  if (!gate.ok) return false;
  try {
    const job = await startVaultMove({ queue: getQueue(), dir: 'lock', fids: [f.id], closeAfter: !gate.wasOpen, title: 'Locking a folder' });
    if (router.current()?.route.id === 'folder' && !gate.wasOpen) router.navigate('/library', { replace: true });
    /* v2.6.1: the task chip shows the work, no toast */
    return !!job;
  } catch { if (!gate.wasOpen) await closeVault(); toast('Could not lock it. Nothing was lost: try again.', { type: 'error' }); return false; }
}

/** v2.5.3: take a folder out of the locked folders (back into the normal library). Only possible while they are unlocked. */
export async function removeLockAction(engine, router, f) {
  const ok = await confirmDialog({ title: `Remove the lock from \"${f.name}\"?`, message: 'The folder and its links go back to your normal library. They stay visible even when locked folders are locked.', confirmLabel: 'Remove lock' });
  if (!ok) return false;
  try { await startVaultMove({ queue: getQueue(), dir: 'unlock', fids: [f.id], title: 'Removing a lock' }); return true; }
  catch { toast('Could not remove the lock. Nothing was lost: try again.', { type: 'error' }); return false; }
}

let folderDeleteAsked = false;   // v2.5.2: the PIN gate for deleting a folder is asked the FIRST time after logging in (the 5-minute window then covers the rest); a page reload counts as a new login
export async function deleteFolder(engine, f) {
  if (!folderDeleteAsked) { if (!(await requireSensitive('delete-folder'))) return false; folderDeleteAsked = true; }
  const needsName = (f.lc || 0) > 0 && pref(LIB.confirmDelete);
  const ok = needsName ? await typedConfirm(f) : await confirmDialog({ title: 'Delete this folder?', message: `"${f.name}" moves to the Recycle Bin for 15 days.`, confirmLabel: 'Delete folder', danger: true });
  if (!ok) return false;
  await engine.deleteFolders([f.id]);
  await logActivity(engine, 'folder-delete', `${nameFor(f)} (${f.lc || 0} links)`);
  const entry = pushUndo({ label: `deleted folder "${f.name}"`, undo: () => engine.restoreFolders([f.id]), redo: () => engine.deleteFolders([f.id]) });   // v2.6.2: Ctrl+Z / Ctrl+Shift+Z
  toast(`Deleted "${f.name}".`, { duration: 7000, many: true, action: { label: 'Undo', onClick: async () => { await undoEntry(entry); } } });
  return true;
}

/** v2.6.9 (owner): Merge asks whether the MERGED folder is locked or not. Returns true (locked), false (not locked) or null (cancelled). The choice sheet also carries the merge summary, so there is
 *  one step, not two. Which folder survives and how the lock is applied is decided in mergeFolder(). */
function openMergeChoice({ source, target, locked }) {
  return new Promise((resolve) => {
    let pick = locked, done = false;
    const opts = [[true, 'lock', 'Locked', 'Hidden behind your code, like the vault folders.'], [false, 'unlock', 'Not locked', 'Visible in the Library as a normal folder.']];
    const row = (v, ic, label, desc) => h('button', { type: 'button', class: 'mg-opt', role: 'radio', 'aria-checked': String(pick === v), on: { click: () => { pick = v; for (const b of group.children) b.setAttribute('aria-checked', String(b.dataset.v === String(pick))); } }, 'data-v': String(v) },
      h('span', { class: 'mg-ic', 'aria-hidden': 'true' }, icon(ic, { size: 18 })), h('span', { class: 'mg-t' }, h('strong', { text: label }), h('span', { class: 'help', text: desc })));
    const group = h('div', { class: 'mg-group', role: 'radiogroup', 'aria-label': 'The merged folder' }, opts.map((o) => row(...o)));
    const note = (source.lk && !target.lk) || (!source.lk && target.lk) ? 'One of the two folders is locked; the links of the locked one follow the choice below.' : '';
    const sheet = openSheet({ title: 'Merge folders', body: h('div', { class: 'form' },
      h('p', { text: `All links of "${source.name}" move into "${target.name}". Links that are already there are dropped, and "${source.name}" goes to the Recycle Bin.` }), note && h('p', { class: 'help', text: note }),
      h('p', { class: 'label', text: 'The merged folder is' }), group),
      actions: [{ label: 'Cancel', variant: 'quiet', closes: false, onClick: () => sheet.close() }, { label: 'Merge', variant: 'danger', closes: false, onClick: () => { done = true; sheet.close(); } }],
      onClose: () => resolve(done ? pick : null) });
  });
}

export async function mergeFolder(engine, f) {
  const target = await openFolderPicker({ engine, title: `Merge "${f.name}" into`, exclude: [f.id], allowNew: false });
  if (!target) return;
  const t = engine.getFolder(target);
  // v2.6.9 (owner): the person picks whether the merged folder is locked. Without a vault and without a locked folder involved there is nothing to choose: the old confirmation stays.
  let wantLock = false;
  if (vaultOn() || f.lk || t.lk) { const c = await openMergeChoice({ source: f, target: t, locked: !!(f.lk || t.lk) }); if (c === null) return; wantLock = c; }
  else {
    const ok = await confirmDialog({ title: 'Merge folders?', message: `All links of "${f.name}" move into "${t.name}". Links that are already there are dropped, and "${f.name}" goes to the Recycle Bin.`, confirmLabel: 'Merge', danger: true });
    if (!ok) return;
  }
  // Locking a plain result needs the vault open (the lock job runs after the merge). Asked FIRST, so a refusal leaves everything as it was.
  if (wantLock && !t.lk && !f.lk) { const gate = await ensureVaultOpen({ title: 'Enter your code to lock the merged folder' }); if (!gate.ok) return; }
  // A locked SOURCE merged into a plain target that must end up locked: merging the other way round (the plain target's links go into the locked folder, which then takes the target's look) means a
  // locked link never passes through the normal tree. Everything else is a plain merge followed by the lock move the choice asks for.
  const swap = wantLock && f.lk && !t.lk;
  const keep = swap ? f : t, gone = swap ? t : f;
  const r = await engine.mergeFolders([gone.id], keep.id);
  if (swap) await engine.updateFolder(keep.id, { name: t.name, color: t.color, icon: t.icon });
  const merged = engine.getFolder(keep.id);
  try {
    if (wantLock && merged && !merged.lk) await startVaultMove({ queue: getQueue(), dir: 'lock', fids: [merged.id], closeAfter: false, title: 'Locking the merged folder' });
    else if (!wantLock && merged && merged.lk) await startVaultMove({ queue: getQueue(), dir: 'unlock', fids: [merged.id], title: 'Removing the lock' });
  } catch { toast('Merged, but the lock could not be changed. Use the folder menu to lock or unlock it.', { type: 'error' }); }
  await logActivity(engine, 'merge', `${nameFor(f)} into ${nameFor(t)}`);
  toast(`Merged: ${plural(r.moved, 'link')} moved${r.dropped ? `, ${r.dropped} duplicate${r.dropped === 1 ? '' : 's'} dropped` : ''}.`);
}

export function folderMenuItems({ engine, router, folder: f }) {   // v2.6.5: the old onSelectMode option (select mode) is gone from the Library menu
  const locked = !!f.lk;
  return [
    { label: f.pinned ? 'Unpin' : 'Pin to top', icon: 'pin', onSelect: () => togglePin(engine, f) },
    { label: 'Rename, color and icon', icon: 'edit', onSelect: () => editFolder(engine, f) },
    { label: 'Import links here', icon: 'plus', onSelect: () => import('../import/import-sheet.js').then((m) => m.openImport({ engine, router, fid: f.id })) },   // v2.5.3: an import job is kept on this device while it runs, so locked folders are not import targets
    { label: 'Export this folder', icon: 'download', onSelect: () => import('../export/export-sheet.js').then((m) => m.openExport({ engine, scope: { type: 'folders', fids: [f.id] }, title: `Export \"${f.name}\"` })) },
    { separator: true },
    // v2.6.9: Duplicate of a LOCKED folder is created INSIDE the vault (engine.duplicateFolder) and Merge asks whether the merged folder is locked (openMergeChoice)
    { label: 'Duplicate', icon: 'layers', onSelect: () => duplicateFolder(engine, f, { router }) },   // v2.6.10: its own icon (it shared `copy` with Find duplicates)   // v2.6.9: also for a locked folder (the copy is made inside the vault)
    { label: 'Find duplicate links', icon: 'dup-find', onSelect: () => router.navigate(`/duplicates?fid=${encodeURIComponent(f.id)}`) },   // v2.6.9 (owner): scan just this folder
    { label: 'Merge into...', icon: 'merge', onSelect: () => mergeFolder(engine, f) },
    vaultOn() && (locked ? { label: 'Remove lock', icon: 'unlock', onSelect: () => removeLockAction(engine, router, f) } : { label: 'Lock folder', icon: 'lock', onSelect: () => lockFolderAction(engine, router, f) }),   // v2.5.3: no separate page: the lock is a property of the folder
    { label: 'Delete', icon: 'trash', danger: true, onSelect: async () => { if (await deleteFolder(engine, f) && router.current()?.route.id === 'folder') router.navigate('/library', { replace: true }); } }
  ].filter(Boolean);
}
