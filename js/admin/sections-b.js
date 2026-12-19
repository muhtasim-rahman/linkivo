/**
 * Linkivo — js/admin/sections-b.js  (v2.7.2)
 * Purpose: Shared metadata (browse, edit, JSON export / import), Defaults and limits, Notices (announcement and maintenance).
 */
import { h } from '../core/dom.js';
import { call, downloadJson } from './api.js';
import { pageHead, btn, field, emptyNote, when, flash, run, askConfirm, askText } from './kit.js';
import { CATALOG } from '../features/settings/catalog.js';
import { eligibleEntries } from '../core/app-defaults.js';
import { encodeKey } from '../core/settings-sync.js';

/* ---------------------------------------------------------------- shared metadata */
export async function metadata() {
  const list = h('div', { class: 'adm-rows' }), more = btn('More', { kind: 'quiet' }), find = h('input', { class: 'adm-in', type: 'search', placeholder: 'Search title, site or key', 'aria-label': 'Search shared metadata' });
  let page = 0, q = '';
  const edit = async (row) => {
    const full = (await call('/admin/master', { op: 'get', key: row.key })).row; if (!full) return flash('That record is gone.', true);
    const text = await askText({ title: `Edit ${row.key}`, text: 'JSON of the record. The keys are short on purpose (t title, d description, h site, i image).', value: JSON.stringify(full.data, null, 2) });
    if (text == null) return;
    let data; try { data = JSON.parse(text); } catch { return flash('That is not valid JSON.', true); }
    await run(null, () => call('/admin/master', { op: 'put', key: row.key, data }), 'Saved'); load(true);
  };
  const del = async (row) => { const c = await askConfirm({ title: 'Delete this record?', text: 'Apps fetch the page again the next time someone saves that link.', word: 'delete', pin: true, action: 'Delete', danger: true }); if (c) await run(null, () => call('/admin/master', { op: 'delete', key: row.key, confirm: c.pin }), 'Deleted').then(() => load(true)); };
  const load = async (reset) => {
    if (reset) { page = 0; list.replaceChildren(); }
    const r = await call('/admin/master', { page, q });
    for (const row of r.rows) { const d = row.data || {}; list.append(h('div', { class: 'adm-row' }, h('div', { class: 'adm-row-top' }, h('div', { class: 'adm-row-main' }, h('b', { text: d.t || '(no title)' }), h('span', { class: 'adm-mono', text: `${d.h || d.s || ''} · ${row.key} · ${when(row.updated_at)}` })),
      h('div', { class: 'adm-acts' }, btn('Edit', { onClick: () => run(null, () => edit(row)) }), btn('Delete', { kind: 'quiet', onClick: () => del(row) }))))); }
    if (reset && !r.rows.length) list.append(emptyNote('No records match.')); more.hidden = !r.more; page += 1;
  };
  more.addEventListener('click', () => run(more, () => load(false))); let t = 0;
  find.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = find.value.trim(); run(null, () => load(true)); }, 300); });
  const exportBtn = btn('Download as JSON', { onClick: () => run(exportBtn, async () => { const rows = []; for (let p = 0; p < 50; p++) { const r = await call('/admin/master', { op: 'export', page: p }); rows.push(...r.rows.map((x) => ({ key: x.key, data: x.data }))); if (!r.more) break; } downloadJson(`linkivo-metadata-${new Date().toISOString().slice(0, 10)}.json`, { app: 'linkivo', kind: 'metadata', rows }); }, 'Downloaded') });
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true }), importBtn = btn('Import JSON', { onClick: () => file.click() });
  file.addEventListener('change', () => run(importBtn, async () => {
    const f = file.files[0]; file.value = ''; if (!f) return;
    let rows; try { const j = JSON.parse(await f.text()); rows = Array.isArray(j) ? j : j.rows; } catch { return flash('That file is not valid JSON.', true); }
    if (!Array.isArray(rows) || !rows.length) return flash('There are no records in that file.', true);
    const c = await askConfirm({ title: `Import ${rows.length} records?`, text: 'Records with the same key are replaced.', pin: true, action: 'Import' }); if (!c) return;
    let n = 0; for (let i = 0; i < rows.length; i += 200) n += (await call('/admin/master', { op: 'import', rows: rows.slice(i, i + 200), confirm: c.pin })).imported;
    flash(`${n} records imported`); load(true);
  }));
  await load(true);
  return [pageHead('Shared metadata', 'Page details everyone shares', 'Titles, descriptions and pictures found once and reused for every account, so each page is fetched only once. No links of yours are in here.'),
    h('div', { class: 'adm-bar-tools' }, find, exportBtn, importBtn, file), list, h('p', {}, more)];
}

/* ---------------------------------------------------------------- defaults and limits */
const LIMITS = [['maxUrlsGuest', 'Links per request, guests', 10], ['maxUrlsAccount', 'Links per request, accounts', 25], ['guestPerMinute', 'Guest requests a minute', 120], ['accountPerMinute', 'Account requests a minute', 400]];
export async function defaults() {
  const [dRes, lRes, limRes] = await Promise.all([call('/admin/config', { key: 'appDefaults' }), call('/admin/config', { key: 'appLocks' }), call('/admin/config', { key: 'limits' })]);
  const cur = dRes.value || {}, locked = new Set(Array.isArray(lRes.value) ? lRes.value : []), rows = [], bySection = new Map();
  for (const e of eligibleEntries(CATALOG)) { if (!bySection.has(e.section)) bySection.set(e.section, []); bySection.get(e.section).push(e); }
  const blocks = [];
  for (const [section, entries] of bySection) {
    const body = [];
    for (const e of entries) {
      const opts = e.type === 'switch' ? [['true', 'On'], ['false', 'Off']] : (e.options || []).map((o) => [String(o.value), o.label]); if (!opts.length) continue;
      const k = encodeKey(e.key), sel = h('select', { class: 'adm-sel', 'aria-label': `${e.label} default` }, h('option', { value: '', text: 'App default' }), ...opts.map(([v, l]) => h('option', { value: v, text: l })));
      sel.value = cur[k] === undefined ? '' : String(cur[k]);
      const lock = h('input', { type: 'checkbox', 'aria-label': `Lock ${e.label}` }); lock.checked = locked.has(k);
      rows.push({ e, k, sel, lock });
      body.push(h('div', { class: 'adm-form-row' }, h('div', { class: 'adm-row-main' }, h('b', { text: e.label }), e.desc ? h('span', { class: 'adm-hint', text: e.desc }) : null), sel, h('label', { class: 'adm-lock' }, lock, 'Lock')));
    }
    if (body.length) blocks.push(h('h2', { class: 'adm-h2', text: section.charAt(0).toUpperCase() + section.slice(1) }), h('div', { class: 'adm-rows' }, ...body));
  }
  const save = btn('Save defaults', { kind: 'main', onClick: () => run(save, async () => {
    const next = {}, locks = [];
    for (const r of rows) { if (r.sel.value !== '') next[r.k] = r.e.type === 'switch' ? r.sel.value === 'true' : r.sel.value; if (r.lock.checked) locks.push(r.k); }
    await call('/admin/config', { op: 'set', key: 'appDefaults', value: next }); await call('/admin/config', { op: 'set', key: 'appLocks', value: locks });
  }, 'Defaults saved. Apps pick them up within a few minutes.') });
  const lim = limRes.value || {}, fields = LIMITS.map(([k, label, max]) => { const i = h('input', { class: 'adm-in', type: 'number', min: '1', max: String(max), inputmode: 'numeric', value: String(lim[k] ?? max), 'aria-label': label }); return { k, i, node: field(label, i, `Up to ${max}`) }; });
  const saveLim = btn('Save limits', { kind: 'main', onClick: () => run(saveLim, async () => { const v = {}; for (const f of fields) v[f.k] = Number(f.i.value); const r = await call('/admin/config', { op: 'set', key: 'limits', value: v }); for (const f of fields) f.i.value = String(r.value[f.k] ?? f.i.value); }, 'Limits saved') });
  return [pageHead('Defaults and limits', 'How new people start', 'A default is what a setting is for someone who never changed it. A locked setting is the same for everyone and cannot be changed in the app. Security settings are not listed: they cannot be set from here.'),
    save, ...blocks,
    h('h2', { class: 'adm-h2', text: 'Limits' }), h('p', { class: 'adm-lede', text: 'These can only go down from the built-in numbers. They keep the free plans safe when traffic grows.' }), h('div', { class: 'adm-two', style: 'margin-top:16px' }, ...fields.map((f) => f.node)), saveLim];
}

/* ---------------------------------------------------------------- notices */
export async function notices() {
  const v = (await call('/admin/config', { key: 'notice' })).value || {}, a = v.announce || {}, m = v.maintenance || {};
  const aOn = h('input', { type: 'checkbox' }), aText = h('textarea', { class: 'adm-ta', style: 'min-height:90px;font-family:var(--font-ui);font-size:15px', maxlength: '280', 'aria-label': 'Announcement text' }), aTone = h('select', { class: 'adm-sel', 'aria-label': 'Style' }, h('option', { value: 'info', text: 'Information' }), h('option', { value: 'warn', text: 'Warning' }));
  const mOn = h('input', { type: 'checkbox' }), mText = h('textarea', { class: 'adm-ta', style: 'min-height:90px;font-family:var(--font-ui);font-size:15px', maxlength: '280', 'aria-label': 'Maintenance message' });
  aOn.checked = !!a.on; aText.value = a.text || ''; aTone.value = a.tone === 'warn' ? 'warn' : 'info'; mOn.checked = !!m.on; mText.value = m.text || '';
  const check = (c, label) => h('label', { class: 'adm-lock', style: 'font-size:15px;color:var(--text)' }, c, label);
  const save = btn('Save notices', { kind: 'main', onClick: () => run(save, async () => {
    if (mOn.checked && !m.on) { const c = await askConfirm({ title: 'Turn maintenance on?', text: 'Everyone except admins sees the message and cannot use the app until you turn it off.', word: 'maintenance', action: 'Turn on', danger: true }); if (!c) return; }
    const same = a.on && aText.value.trim() === (a.text || '') && aTone.value === a.tone;
    const r = await call('/admin/config', { op: 'set', key: 'notice', value: { announce: { on: aOn.checked, text: aText.value, tone: aTone.value, id: same ? a.id : String(Date.now()) }, maintenance: { on: mOn.checked, text: mText.value } } });
    Object.assign(a, r.value.announce); Object.assign(m, r.value.maintenance);
  }, 'Notices saved. Apps see them within a few minutes.') });
  return [pageHead('Notices', 'Tell everyone something', 'An announcement is a small bar people can dismiss. Maintenance stops the app for everyone except admins; use it only when you must.'),
    h('h2', { class: 'adm-h2', text: 'Announcement' }), check(aOn, 'Show the announcement'), field('Text', aText, 'Up to 280 characters'), field('Style', aTone),
    h('h2', { class: 'adm-h2', text: 'Maintenance' }), check(mOn, 'Maintenance mode'), field('Message', mText, 'What people should know, and when it should be over'), save];
}
