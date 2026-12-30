/**
 * Linkivo — js/admin/backup.js  (v2.7.7; the backup button moved out of views.js and grew a restore)
 * Purpose: Data > Backup: an ENCRYPTED export of everything the panel manages and its import back into Supabase; also the encrypted "download all shared pages" of Data > Shared pages.
 *          The passphrase works exactly like the app's encrypted backups (features/export/backup-crypto.js: PBKDF2 + AES-GCM, on this device; never sent, never stored, not recoverable).
 *          Nothing is exported without one. Import never deletes: "Add what is missing" (default) or "Replace with the file" for rows with the same key. Never people's libraries or PINs.
 * API: backup() -> { el }      exportSharedPages(button) -> Promise<void>      readBackupFile(file) -> Promise<object|null>      chunkRows(rows, maxBytes?, maxRows?) -> { chunks, tooBig }  (pure, tested)
 *      importPlan(data) -> [{ table, label, rows }]  (pure, tested)
 */
import { h } from '../core/dom.js';
import { encryptBackup, decryptBackup, isEncryptedBackup, passphraseProblem } from '../features/export/backup-crypto.js';
import { call, downloadJson } from './api.js';
import { flash, run, working, btn, field, pinInput, askConfirm, choice, submitOnEnter, fmt } from './kit.js';
import { openDialog } from './overlay.js';
import { ic } from './icons.js';

const today = () => new Date().toISOString().slice(0, 10);

/* ---- one question for the passphrase (typed twice when a new file is made), with the admin PIN when the Worker needs it */
function askSecret({ title, text, again = false, pin = false, action }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'adm-dlg', 'aria-label': title }); let out = null;
    const pass = h('input', { class: 'adm-in', type: 'password', autocomplete: 'new-password', 'aria-label': 'Passphrase' });
    const twice = again ? h('input', { class: 'adm-in', type: 'password', autocomplete: 'new-password', 'aria-label': 'Passphrase again' }) : null;
    const code = pin ? pinInput() : null, bad = h('p', { class: 'adm-dlg-bad', role: 'alert' });
    const go = btn(action, { kind: 'main' }), no = btn('Cancel', { kind: 'quiet', onClick: () => dlg.close() });
    go.addEventListener('click', () => {
      const why = again ? passphraseProblem(pass.value) || (pass.value !== twice.value ? 'The two passphrases are not the same.' : '') : (pass.value ? '' : 'Type the passphrase.');
      if (why || (code && !/^\d{4,8}$/.test(code.value))) { bad.textContent = why || 'Enter the admin PIN.'; return; }
      out = { pass: pass.value, pin: code ? code.value : '' }; dlg.close();
    });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
    submitOnEnter(dlg, go);
    dlg.addEventListener('input', () => { bad.textContent = ''; });
    dlg.append(...[h('h2', { class: 'adm-dlg-t', text: title }), text ? h('p', { class: 'adm-dlg-p', text }) : null, field('Passphrase', pass), twice && field('Passphrase again', twice), code && field('Admin PIN, to be sure it is you', code), bad, h('div', { class: 'adm-dlg-row' }, no, go)].filter(Boolean));
    openDialog(dlg); pass.focus({ preventScroll: true });
  });
}
const newSecret = (title, text) => askSecret({ title, text: `${text} The file is encrypted with your passphrase (8 characters or more). Nobody can recover it if you forget it.`, again: true, pin: true, action: 'Download' });

/** Every shared page record, 200 at a time (the Worker checks the PIN window). */
async function allPages(say = () => {}) {
  const rows = [];
  for (let p = 0; p < 200; p++) { const r = await call('/admin/master', { op: 'export', page: p }); rows.push(...r.rows.map((x) => ({ key: x.key, data: x.data }))); say(rows.length); if (!r.more) break; }
  return rows;
}
const saveEncrypted = async (name, data, pass) => downloadJson(name, await encryptBackup(JSON.stringify(data), pass));

export async function exportSharedPages(button) {
  const s = await newSecret('Download all shared pages?', 'Every shared page record.'); if (!s) return;
  await run(button, () => working(button, async () => {
    await call('/admin/backup', { grantOnly: true, confirm: s.pin });
    await saveEncrypted(`linkivo-shared-pages-${today()}.json`, { app: 'linkivo', kind: 'metadata', rows: await allPages() }, s.pass);
  }), 'Downloaded');
}

/** A file the panel wrote -> its content. Asks the passphrase for an encrypted one; a plain file from v2.7.6 or older is still read. null = cancelled. */
export async function readBackupFile(file) {
  let outer;
  try { outer = JSON.parse(await file.text()); } catch { throw Object.assign(new Error('That file is not valid JSON.'), { code: 'bad_file' }); }
  if (!isEncryptedBackup(outer)) return { ...(Array.isArray(outer) ? { rows: outer } : outer), plain: true };
  const s = await askSecret({ title: 'Enter the passphrase', text: 'The one that was chosen when this file was downloaded.', action: 'Open file' }); if (!s) return null;
  return JSON.parse(await decryptBackup(outer, s.pass));
}

/** The order matters: settings and lists first, the large table after, people's access last. */
export function importPlan(data) {
  const d = data || {}, list = (x) => (Array.isArray(x) ? x : []);
  // never sent, so never reported as a problem: the Worker's own stamp, and the owner row (a file can not make an owner)
  return [
    ['config', 'Settings, notices and lists', list(d.config).filter((r) => r && r.key !== 'safeStamp')],
    ['sensitive', 'Cleared and counted addresses', list(d.sensitive).length ? list(d.sensitive) : list(d.safe).map((key) => ({ key, safe: true }))],
    ['cleared', 'Cleared links', list(d.cleared)], ['votes', 'Reports', list(d.votes)], ['reviews', 'Report decisions', list(d.reviews)],
    ['metadata', 'Shared pages', list(d.metadata || d.rows)], ['admins', 'Admins (added only)', list(d.admins).filter((r) => r && r.level !== 'owner')], ['audit', 'Audit log', list(d.audit)]
  ].map(([table, label, rows]) => ({ table, label, rows })).filter((x) => x.rows.length);
}

/** Splits rows so each request stays under the Worker's 64 KB limit. A single row that is too big on its own is counted, not sent. */
export function chunkRows(rows, maxBytes = 55000, maxRows = 200) {
  const enc = new TextEncoder(), chunks = []; let cur = [], size = 0, tooBig = 0;
  for (const r of rows) {
    const n = enc.encode(JSON.stringify(r)).length + 1;
    if (n > maxBytes) { tooBig++; continue; }
    if (cur.length && (size + n > maxBytes || cur.length >= maxRows)) { chunks.push(cur); cur = []; size = 0; }
    cur.push(r); size += n;
  }
  if (cur.length) chunks.push(cur);
  return { chunks, tooBig };
}

async function restore(plan, mode, pin, progress) {
  await call('/admin/restore', { op: 'grant', confirm: pin });
  const parts = plan.map((p) => ({ ...p, ...chunkRows(p.rows) })), total = parts.reduce((n, p) => n + p.chunks.length, 0);
  let done = 0, written = 0, same = 0, bad = 0;
  for (const p of parts) {
    bad += p.tooBig;
    for (const rows of p.chunks) {
      progress(done / total, `${p.label}…`);
      const r = await call('/admin/restore', { table: p.table, rows, mode, last: done === total - 1 });
      written += r.written; same += r.skipped; bad += r.bad; done++;
    }
  }
  progress(1, 'Done');
  return { written, same, bad };
}

const card = (icon, title, text, ...rest) => h('section', { class: 'adm-bk' }, h('div', { class: 'adm-bk-h' }, h('span', { class: 'adm-badge is-icon' }, ic(icon, 20)), h('div', null, h('h2', { text: title }), h('p', { text }))), ...rest);

export function backup() {
  const out = btn([ic('download', 18), h('span', { text: 'Download backup' })], { kind: 'main' });
  const step = h('p', { class: 'adm-fine', role: 'status' });
  out.addEventListener('click', async () => {
    const s = await newSecret('Download the backup?', 'Settings, notices, lists, reports, shared pages, team and audit log.'); if (!s) return;
    await run(out, () => working(out, async () => {
      step.textContent = 'Reading the database…';
      const { backup: b } = await call('/admin/backup', { confirm: s.pin });
      b.metadata = await allPages((n) => { step.textContent = `Reading shared pages… ${fmt(n)}`; });
      step.textContent = 'Encrypting…';
      await saveEncrypted(`linkivo-admin-backup-${today()}.json`, b, s.pass);
      flash('Backup downloaded');
    }));
    step.textContent = '';
  });

  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  const pick = btn([ic('upload', 18), h('span', { text: 'Choose a backup file' })]);
  const found = h('div', { class: 'adm-bk-found' });
  pick.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files[0]; file.value = ''; if (!f) return;
    let data;
    try { data = await readBackupFile(f); } catch (e) { flash(e.message || 'That file could not be opened.', true); return; }
    if (data) preview(data);
  });
  function preview(data) {
    const plan = importPlan(data);
    if (!plan.length || data.app !== 'linkivo') { found.replaceChildren(h('p', { class: 'adm-fine', text: 'This is not a Linkivo panel backup.' })); return; }
    const mode = choice([['add', 'Add what is missing (keeps what is there now)'], ['replace', 'Replace with the file (same key: the file wins)']], 'add', 'How to import');
    const go = btn('Import', { kind: 'main' });
    const bar = h('div', { class: 'adm-meter-bar', role: 'progressbar', 'aria-label': 'Import progress', 'aria-valuemin': '0', 'aria-valuemax': '100', hidden: true }, h('i'));
    const note = h('p', { class: 'adm-fine', role: 'status', text: 'Nothing is deleted. Admins are only ever added. The maintenance switch stays as it is now.' });
    go.addEventListener('click', async () => {
      const replace = mode.value === 'replace';
      const c = await askConfirm({ title: replace ? 'Replace with the file?' : 'Import what is missing?', text: replace ? 'Rows with the same key take the values from the file, for everyone. This cannot be undone.' : 'Only rows that are not there yet are written.', word: replace ? 'replace' : '', pin: true, action: 'Import', danger: replace });
      if (!c) return;
      bar.hidden = false;
      await run(go, () => working(go, async () => {
        const r = await restore(plan, mode.value, c.pin, (part, text) => { bar.firstChild.style.width = `${Math.round(part * 100)}%`; bar.setAttribute('aria-valuenow', String(Math.round(part * 100))); note.textContent = text; });
        note.textContent = `${fmt(r.written)} written, ${fmt(r.same)} already there${r.bad ? `, ${fmt(r.bad)} not valid` : ''}.`;
        flash('Imported');
      }));
    });
    found.replaceChildren(...[
      h('p', { class: 'adm-bk-meta', text: `${data.at ? `Made ${new Date(data.at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}` : 'No date in the file'}${data.plain ? ' · older file without encryption' : ''}` }),
      h('ul', { class: 'adm-bk-list' }, ...plan.map((p) => h('li', null, h('span', { text: p.label }), h('b', { text: fmt(p.rows.length) })))),
      mode.el, note, bar, h('div', { class: 'adm-bk-row' }, go)]);
  }

  return { el: h('div', { class: 'adm-bkwrap' },
    card('download', 'Export', 'An encrypted file with the panel’s data. Never anyone’s links.', h('div', { class: 'adm-bk-row' }, out), step),
    card('upload', 'Import', 'Bring a downloaded file back into the database.', h('div', { class: 'adm-bk-row' }, pick), file, found)) };
}
