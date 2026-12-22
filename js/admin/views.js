/**
 * Linkivo — js/admin/views.js  (v2.7.3, replaces sections-a.js, sections-b.js and sections-c.js)
 * Purpose: what each group of the panel shows. Built from the SAME few pieces (kit.js): browser() for every list (reports, sensitive lists, shared metadata, audit log, accounts, team) and form blocks for the
 *          two setting groups (defaults and limits, notices). A Supabase table does not get a page of its own: it gets one browser() spec.
 * Groups:  overview | moderate (reports, lists) | data (metadata, audit, backup) | people (accounts, team) | control (defaults, notices) | testing (testing.js)
 * Each view is `async (ctx) -> Node`; ctx = { me, openDetail, closeDetail, fail, setBadge, go }. The panel never shows anyone's links, folders or locked data.
 */
import { h } from '../core/dom.js';
import { call, downloadJson } from './api.js';
import { btn, field, tag, when, fmt, flash, run, askConfirm, askText, askFields, browser, detailNode, iconBtn, statusLine, emptyState, switchEl } from './kit.js';
import { ic } from './icons.js';
import { CATALOG } from '../features/settings/catalog.js';
import { eligibleEntries } from '../core/app-defaults.js';
import { encodeKey } from '../core/settings-sync.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const iso = (d) => new Date(d).toISOString().slice(0, 10);

/* ============================================================================================================== overview */
const meter = (label, text, pct) => h('div', { class: 'adm-meter' }, h('div', { class: 'adm-meter-top' }, h('span', { text: label }), h('b', { text })), h('div', { class: ['adm-meter-bar', pct > 80 && 'is-hot'], role: 'img', 'aria-label': `${label}: ${Math.round(pct)} percent of the free limit` }, h('i', { style: `width:${Math.min(100, pct)}%` })));

export async function overview(ctx) {
  const o = await call('/admin/overview'), s = o.stats || {}, level = ctx.me.level;
  ctx.setBadge('moderate', o.reports || 0);
  let maint = false; if (level !== 'moderator') { try { const n = (await call('/admin/config', { key: 'notice' })).value || {}; maint = !!(n.maintenance && n.maintenance.on); } catch { /* not allowed or not there: no row */ } }
  const kpis = [['users', 'Accounts', s.users], ['pulse', 'Active, 7 days', s.active7d], ['list', 'Links', s.links], ['db', 'Folders', s.folders], ['file', 'Shared pages', s.metaMaster]];
  const need = [];
  const row = (icon, text, n, to, kind) => h('button', { type: 'button', class: ['adm-need', kind && `is-${kind}`], on: { click: () => to && ctx.go(...to) } }, ic(icon, 18), h('span', { text }), h('b', { text: String(n) }));
  if (o.reports) need.push(row('flag', 'Reports', o.reports, ['moderate', 'reports'], 'warn'));
  if (s.deleting) need.push(row('trash', 'Deleting', s.deleting, ['people', 'accounts']));
  if (maint) need.push(row('mega', 'Maintenance on', 'on', ['control', 'notices'], 'bad'));
  if (!need.length) need.push(emptyState('check', 'All clear'));
  return h('div', { class: 'adm-ov' },
    h('div', { class: 'adm-kpis' }, ...kpis.map(([i, l, v]) => h('div', { class: 'adm-kpi', title: l }, h('span', { class: 'adm-kpi-l' }, ic(i, 15), l), h('b', { text: fmt(v) })))),
    h('div', { class: 'adm-ov-grid' },
      h('section', { class: 'adm-card' }, h('h3', { class: 'adm-h' }, ic('db', 16), 'Free plan'),
        s.dbBytes !== undefined ? [meter('Database', `${(s.dbBytes / 1048576).toFixed(1)} / ${Math.round(o.free.dbBytes / 1048576)} MB`, (s.dbBytes / o.free.dbBytes) * 100), meter('Accounts', `${fmt(s.users)} / ${fmt(o.free.users)}`, (s.users / o.free.users) * 100)] : null,
        h('div', { class: 'adm-meter' }, h('div', { class: 'adm-meter-top' }, h('span', { text: 'Worker' }), statusLine(ctx.worker && ctx.worker.old ? 'bad' : 'good', o.version || ''))),
        h('p', { class: 'adm-fine', text: 'Requests and hosting are counted in the Cloudflare and Firebase consoles.' })),
      h('section', { class: 'adm-card' }, h('h3', { class: 'adm-h' }, ic('alert', 16), 'Needs you'), h('div', { class: 'adm-needs' }, ...need))));
}

/* ============================================================================================================ moderate */
export function reports(ctx) {
  let all = [];
  const load = async ({ q, filter }) => {
    all = (await call('/admin/reports')).reports; ctx.setBadge('moderate', all.length);
    const rows = all.filter((g) => (filter === 'all' || (filter === 'sens' ? g.s >= g.n : g.n > g.s)) && (!q || (g.url || g.key).toLowerCase().includes(q.toLowerCase())));
    return { rows, more: false };
  };
  const decide = (g, action, text, api) => (b) => run(b, async () => { await call('/admin/reports', { action, key: g.key, url: g.url }); api.close(); await api.reload(); }, text);
  return browser({ ctx, search: 'Search address', filters: [['all', 'All'], ['sens', 'Sensitive'], ['safe', 'Not sensitive']], empty: ['flag', 'No open reports'], rowKey: (g) => g.key, load,
    columns: [{ key: 'st', label: '', phone: 'end', render: (g) => h('i', { class: ['adm-dot', g.s >= g.n ? 'is-warn' : 'is-good'], title: g.s >= g.n ? 'Mostly reported sensitive' : 'Mostly reported not sensitive' }) },
      { key: 'url', label: 'Address', mono: true, phone: 'title', render: (g) => g.url || g.key }, { key: 'v', label: 'Votes', num: true, phone: 'sub', render: (g) => `${g.s || 0} / ${g.n || 0}` }, { key: 'ts', label: 'When', num: true, render: (g) => when(g.ts) }],
    detail: (g, api) => detailNode({ title: g.url || g.key, sub: g.url ? '' : 'Only a hashed key was sent', facts: [['Said sensitive', g.s || 0], ['Said not sensitive', g.n || 0], ['Reasons', Object.entries(g.reasons || {}).map(([k, n]) => `${k}${n > 1 ? ` ×${n}` : ''}`).join(', ')], ['When', when(g.ts)]], quote: (g.messages || [])[0] || '',
      actions: [{ label: 'Not sensitive for everyone', icon: 'check', run: decide(g, 'safe', 'Marked as not sensitive for everyone', api) }, g.url ? { label: 'Blur this site for everyone', icon: 'eyeoff', run: decide(g, 'blur', 'Site added to the blur list', api) } : null, { label: 'Dismiss', icon: 'x', kind: 'quiet', run: decide(g, 'dismiss', 'Dismissed', api) }].filter(Boolean) }) });
}

/** The sensitive lists. The built-in lists are gone from the app code (v2.7.3): this IS the list, the row `sensitiveLists` of the database table app_config. */
export function lists(ctx) {
  let data = null, safeCount = 0, br = null;
  const flat = () => [...data.domains.map((t) => ({ kind: 'site', text: t })), ...data.words.map((t) => ({ kind: 'word', text: t }))];
  const norm = (t) => String(t).trim().toLowerCase().slice(0, 80);
  const save = async (next, text) => { const r = await call('/admin/lists', { op: 'set', domains: next.domains, words: next.words }); data = { domains: r.domains, words: r.words }; if (text) flash(text); await br.reload(); };
  const load = async ({ page, q, filter }) => {
    if (!data || page === 0) { const d = await call('/admin/lists'); data = { domains: d.domains, words: d.words }; safeCount = d.safe.length; }
    const rows = flat().filter((r) => (filter === 'all' || (filter === 'sites' ? r.kind === 'site' : filter === 'words' ? r.kind === 'word' : r.text.startsWith('v:'))) && (!q || r.text.includes(q.toLowerCase())));
    const from = page * 150; return { rows: rows.slice(from, from + 150), more: rows.length > from + 150 };
  };
  const add = h('input', { class: 'adm-in adm-add', type: 'text', placeholder: 'example.com or a word', 'aria-label': 'New entry', autocomplete: 'off', spellcheck: 'false' });
  const kind = h('select', { class: 'adm-sel adm-kind', 'aria-label': 'Kind' }, h('option', { value: 'site', text: 'Site' }), h('option', { value: 'word', text: 'Word' }));
  const doAdd = () => { const t = norm(add.value); if (!t) return flash('Type an entry first.', true); const k = kind.value === 'site' ? 'domains' : 'words', cur = data[k]; if (cur.includes(t)) return flash('Already in the list.', true); run(null, () => save({ ...data, [k]: [...cur, t] }, 'Added')).then(() => { add.value = ''; }); };
  add.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } });
  const tip = h('span', { class: 'adm-fine', title: 'A leading v: marks violence, no prefix = adult. A site also matches its sub-domains; a word matches whole words only.' }, ic('alert', 14), 'v:');
  br = browser({ ctx, search: 'Search entries', filters: [['all', 'All'], ['sites', 'Sites'], ['words', 'Words'], ['v', 'Violence']], empty: ['eyeoff', 'No entries'], rowKey: (r) => r.kind + r.text, load, tools: [add, kind, tip, iconBtn('plus', 'Add the entry', doAdd)],
    columns: [{ key: 'kind', label: '', phone: 'end', render: (r) => tag(r.kind) }, { key: 'text', label: 'Entry', mono: true, phone: 'title' }, { key: 'k', label: 'Kind', phone: 'sub', render: (r) => (r.text.startsWith('v:') ? 'violence' : 'adult') }],
    detail: (r, api) => detailNode({ title: r.text, sub: r.kind === 'site' ? 'Blurs links to this site and its sub-domains' : 'Blurs links with this whole word', facts: [['Kind', r.kind], ['Topic', r.text.startsWith('v:') ? 'violence' : 'adult'], ['Shared “not sensitive”', `${safeCount} addresses`]],
      actions: [{ label: 'Remove from the list', icon: 'trash', kind: 'danger', run: (b) => run(b, async () => { const k = r.kind === 'site' ? 'domains' : 'words'; api.close(); await save({ ...data, [k]: data[k].filter((x) => x !== r.text) }, 'Removed'); }) }] }) });
  return br;
}

/* ============================================================================================================== data */
export function metadata(ctx) {
  let br = null;
  const load = async ({ page, q }) => { const r = await call('/admin/master', { page, q }); return { rows: r.rows, more: r.more }; };
  const exportAll = async (b) => run(b, async () => { const rows = []; for (let p = 0; p < 50; p++) { const r = await call('/admin/master', { op: 'export', page: p }); rows.push(...r.rows.map((x) => ({ key: x.key, data: x.data }))); if (!r.more) break; } downloadJson(`linkivo-metadata-${iso(Date.now())}.json`, { app: 'linkivo', kind: 'metadata', rows }); }, 'Downloaded');
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  const imp = iconBtn('upload', 'Import a JSON file', () => file.click());
  file.addEventListener('change', () => run(imp, async () => {
    const f = file.files[0]; file.value = ''; if (!f) return;
    let rows; try { const j = JSON.parse(await f.text()); rows = Array.isArray(j) ? j : j.rows; } catch { return flash('That file is not valid JSON.', true); }
    if (!Array.isArray(rows) || !rows.length) return flash('There are no records in that file.', true);
    const c = await askConfirm({ title: `Import ${rows.length} records?`, text: 'Records with the same key are replaced.', pin: true, action: 'Import' }); if (!c) return;
    let n = 0; for (let i = 0; i < rows.length; i += 200) n += (await call('/admin/master', { op: 'import', rows: rows.slice(i, i + 200), confirm: c.pin })).imported;
    flash(`${n} records imported`); br.reload();
  }));
  br = browser({ ctx, search: 'Search title, site or key', empty: ['db', 'No records'], rowKey: (r) => r.key, load, tools: [iconBtn('download', 'Download all as JSON', (e) => exportAll(e.currentTarget)), imp, file],
    columns: [{ key: 't', label: 'Title', phone: 'title', render: (r) => (r.data && r.data.t) || '(no title)' }, { key: 'h', label: 'Site', mono: true, phone: 'sub', render: (r) => (r.data && (r.data.h || r.data.s)) || '' }, { key: 'u', label: 'Updated', num: true, render: (r) => when(r.updated_at) }],
    detail: (r, api) => { const d = r.data || {}; return detailNode({ title: d.t || '(no title)', sub: d.h || d.s || '', facts: [['Key', r.key], ['Updated', when(r.updated_at)], ['Description', (d.d || '').slice(0, 160)], ['Image', d.i ? 'yes' : 'no']],
      actions: [{ label: 'Edit the JSON', icon: 'file', run: (b) => run(b, async () => { const full = (await call('/admin/master', { op: 'get', key: r.key })).row; if (!full) return flash('That record is gone.', true); const text = await askText({ title: `Edit ${r.key}`, text: 'The keys are short on purpose: t title, d description, h site, i image.', value: JSON.stringify(full.data, null, 2) }); if (text == null) return; let data; try { data = JSON.parse(text); } catch { return flash('That is not valid JSON.', true); } await call('/admin/master', { op: 'put', key: r.key, data }); flash('Saved'); await api.reload(); }) },
        { label: 'Delete', icon: 'trash', kind: 'danger', run: (b) => run(b, async () => { const c = await askConfirm({ title: 'Delete this record?', text: 'Apps fetch the page again the next time someone saves that link.', word: 'delete', pin: true, action: 'Delete', danger: true }); if (!c) return; await call('/admin/master', { op: 'delete', key: r.key, confirm: c.pin }); flash('Deleted'); api.close(); await api.reload(); }) }] }); } });
  return br;
}

export function audit(ctx) {
  const load = async ({ page, q }) => { const r = await call('/admin/audit', { page }); const rows = q ? r.rows.filter((a) => `${a.action} ${a.email || a.user_id}`.toLowerCase().includes(q.toLowerCase())) : r.rows; return { rows, more: r.more }; };
  return browser({ ctx, search: 'Filter this page', empty: ['clock', 'Nothing changed yet'], rowKey: (a) => `${a.at}${a.action}${a.user_id}`, load,
    columns: [{ key: 'action', label: 'Action', mono: true, phone: 'title' }, { key: 'who', label: 'Who', phone: 'sub', render: (a) => a.email || a.user_id }, { key: 'at', label: 'When', num: true, render: (a) => when(a.at) }],
    detail: (a) => detailNode({ title: a.action, sub: a.email || a.user_id, facts: [['When', `${new Date(a.at).toLocaleString()} (${when(a.at)})`], ['Detail', a.detail && Object.keys(a.detail).length ? JSON.stringify(a.detail, null, 2) : '']] }) });
}

export function backup() {
  const go = h('button', { type: 'button', class: 'adm-act is-main', title: 'Download backup', 'aria-label': 'Download backup' }, ic('download', 18), h('span', { text: 'Download backup' }));
  go.addEventListener('click', () => run(go, async () => { const { backup: b } = await call('/admin/backup'); b.metadata = []; for (let p = 0; p < 60; p++) { const r = await call('/admin/master', { op: 'export', page: p }); b.metadata.push(...r.rows.map((x) => ({ key: x.key, data: x.data }))); if (!r.more) break; } downloadJson(`linkivo-admin-backup-${iso(Date.now())}.json`, b); }, 'Backup downloaded'));
  return h('div', { class: 'adm-solo' }, emptyState('download', 'Shared data only: defaults, notices, lists, shared pages, team, audit. Never anyone’s links.', go));
}

/* ============================================================================================================== people */
export function accounts(ctx) {
  const load = async ({ page, q }) => { const r = await call('/admin/users', { page, q }); return { rows: r.users, more: r.more }; };
  return browser({ ctx, search: 'Search by e-mail', empty: ['users', 'No accounts match'], rowKey: (u) => u.uid, load,
    columns: [{ key: 's', label: '', phone: 'end', render: (u) => h('i', { class: ['adm-dot', u.disabled ? 'is-bad' : u.deleteAt ? 'is-warn' : 'is-good'], title: u.disabled ? 'Disabled' : u.deleteAt ? 'Being deleted' : 'Active' }) }, { key: 'email', label: 'Account', phone: 'title', render: (u) => u.email || u.uid },
      { key: 'seen', label: 'Seen', num: true, phone: 'sub', render: (u) => `seen ${when(u.seen)}` }, { key: 'created', label: 'Joined', num: true, render: (u) => when(u.created) }],
    detail: (u) => detailNode({ title: u.email || u.uid, sub: u.disabled ? 'Disabled' : u.deleteAt ? 'Waiting to be deleted' : 'Active', facts: [['Last seen', when(u.seen)], ['Joined', when(u.created)], ['Id', u.uid]], note: 'Only the e-mail and dates are shown. Nobody’s links or folders, by design.' }) });
}

export function team(ctx) {
  const isOwner = ctx.me.level === 'owner'; let br = null, you = '';
  const load = async () => { const r = await call('/admin/team'); you = r.you; return { rows: r.team, more: false }; };
  const add = iconBtn('plus', 'Add someone', async () => {
    const v = await askFields({ title: 'Give admin access', text: 'They must have signed in to Linkivo once, and they need their own admin PIN.', fields: [{ name: 'email', label: 'E-mail', type: 'email', placeholder: 'name@example.com' }, { name: 'level', label: 'Level', options: [['moderator', 'Moderator: reports, lists, metadata'], ...(isOwner ? [['admin', 'Admin: also settings, accounts, team']] : [])] }], pin: true, action: 'Add' });
    if (v) await run(null, () => call('/admin/team', { op: 'add', email: v.email, level: v.level, confirm: v.pin }), 'Added').then(() => br.reload());
  });
  br = browser({ ctx, search: false, empty: ['users', 'No team'], rowKey: (m) => m.uid, load, tools: [add],
    columns: [{ key: 'email', label: 'Account', phone: 'title', render: (m) => m.email || m.uid }, { key: 'level', label: 'Level', phone: 'sub', render: (m) => tag(m.level, m.level === 'owner' ? 'good' : '') }, { key: 'since', label: 'Since', num: true, render: (m) => when(m.since) }],
    detail: (m, api) => {
      const mine = m.uid === you, can = !mine && m.level !== 'owner' && (isOwner || m.level === 'moderator'), acts = [];
      if (can && isOwner) acts.push({ label: m.level === 'admin' ? 'Make moderator' : 'Make admin', icon: 'key', run: (b) => run(b, async () => { const c = await askConfirm({ title: 'Change this level?', text: m.email || m.uid, pin: true, action: 'Change' }); if (!c) return; await call('/admin/team', { op: 'level', uid: m.uid, level: m.level === 'admin' ? 'moderator' : 'admin', confirm: c.pin }); flash('Level changed'); api.close(); await api.reload(); }) });
      if (can) acts.push({ label: 'Remove access', icon: 'trash', kind: 'danger', run: (b) => run(b, async () => { const c = await askConfirm({ title: 'Remove this admin?', text: `${m.email || m.uid} loses access at once, in both lists.`, word: 'remove', pin: true, action: 'Remove', danger: true }); if (!c) return; await call('/admin/team', { op: 'remove', uid: m.uid, confirm: c.pin }); flash('Removed'); api.close(); await api.reload(); }) });
      return detailNode({ title: m.email || m.uid, sub: mine ? 'You' : '', facts: [['Level', m.level], ['Since', when(m.since)]], note: 'An admin must be in the Firebase list and the Supabase list. This keeps both in step.', actions: acts });
    } });
  return br;
}

/* ============================================================================================================== control */
const LIMITS = [['maxUrlsGuest', 'Links per request, guests', 10], ['maxUrlsAccount', 'Links per request, accounts', 25], ['guestPerMinute', 'Guest requests a minute', 120], ['accountPerMinute', 'Account requests a minute', 400]];
/** A bar that appears when something changed: how many changes, and the one Save. */
function saveBar(onSave) { const n = h('span', { class: 'adm-dirty-n' }), b = h('button', { type: 'button', class: 'adm-act is-main', title: 'Save', 'aria-label': 'Save' }, ic('check', 16), h('span', { text: 'Save' })), el = h('div', { class: 'adm-savebar', hidden: true }, n, b); b.addEventListener('click', () => run(b, onSave)); return { el, mark: (count) => { el.hidden = !count; n.textContent = `${count} change${count === 1 ? '' : 's'}`; } }; }

export async function defaults() {
  const [dRes, lRes, limRes] = await Promise.all([call('/admin/config', { key: 'appDefaults' }), call('/admin/config', { key: 'appLocks' }), call('/admin/config', { key: 'limits' })]);
  const cur = dRes.value || {}, locked = new Set(Array.isArray(lRes.value) ? lRes.value : []), lim = limRes.value || {}, rows = [], blocks = [];
  const bySection = new Map(); for (const e of eligibleEntries(CATALOG)) { if (!bySection.has(e.section)) bySection.set(e.section, []); bySection.get(e.section).push(e); }
  const bar = saveBar(async () => {
    const next = {}, locks = []; for (const r of rows) { if (r.sel.value !== '') next[r.k] = r.e.type === 'switch' ? r.sel.value === 'true' : r.sel.value; if (r.lock.input.checked) locks.push(r.k); }
    const v = {}; for (const f of limFields) v[f.k] = Number(f.i.value);
    await call('/admin/config', { op: 'set', key: 'appDefaults', value: next }); await call('/admin/config', { op: 'set', key: 'appLocks', value: locks }); const r = await call('/admin/config', { op: 'set', key: 'limits', value: v });
    for (const f of limFields) f.i.value = String(r.value[f.k] ?? f.i.value); for (const r2 of rows) r2.was = snap(r2); limFields.forEach((f) => { f.was = f.i.value; }); count(); flash('Saved. Apps pick it up within a few minutes.');
  });
  const snap = (r) => `${r.sel.value}|${r.lock.input.checked}`, count = () => bar.mark(rows.filter((r) => r.was !== snap(r)).length + limFields.filter((f) => f.was !== f.i.value).length);
  for (const [section, entries] of bySection) {
    const body = [];
    for (const e of entries) {
      const opts = e.type === 'switch' ? [['true', 'On'], ['false', 'Off']] : (e.options || []).map((o) => [String(o.value), o.label]); if (!opts.length) continue;
      const k = encodeKey(e.key), sel = h('select', { class: 'adm-sel', 'aria-label': `${e.label} default` }, h('option', { value: '', text: 'App default' }), ...opts.map(([v, l]) => h('option', { value: v, text: l })));
      sel.value = cur[k] === undefined ? '' : String(cur[k]); const lock = switchEl(locked.has(k), `Lock ${e.label} for everyone`); const r = { e, k, sel, lock }; r.was = snap(r); rows.push(r);
      sel.addEventListener('change', count); lock.input.addEventListener('change', count);
      body.push(h('div', { class: 'adm-frow', title: e.desc || '' }, h('span', { class: 'adm-frow-l', text: e.label }), sel, h('span', { class: 'adm-frow-k', title: 'Locked: the same for everyone and not changeable in the app' }, ic('lock', 14), lock.el)));
    }
    if (body.length) blocks.push(h('section', { class: 'adm-card' }, h('h3', { class: 'adm-h', text: cap(section) }), ...body));
  }
  const limFields = LIMITS.map(([k, label, max]) => { const i = h('input', { class: 'adm-in adm-num', type: 'number', min: '1', max: String(max), inputmode: 'numeric', value: String(lim[k] ?? max), 'aria-label': `${label} (up to ${max})` }); i.addEventListener('input', count); return { k, i, was: i.value, node: h('div', { class: 'adm-frow', title: `Up to ${max}. Limits can only go down from the built-in numbers.` }, h('span', { class: 'adm-frow-l', text: label }), i, h('span', { class: 'adm-fine', text: `≤ ${max}` })) }; });
  return h('div', { class: 'adm-forms' }, h('section', { class: 'adm-card' }, h('h3', { class: 'adm-h' }, ic('sliders', 16), 'Limits'), ...limFields.map((f) => f.node)), ...blocks, bar.el);
}

export async function notices() {
  const v = (await call('/admin/config', { key: 'notice' })).value || {}, a = v.announce || {}, m = v.maintenance || {};
  const aOn = switchEl(a.on, 'Show the announcement'), mOn = switchEl(m.on, 'Maintenance mode');
  const aText = h('textarea', { class: 'adm-ta adm-ta-s', maxlength: '280', 'aria-label': 'Announcement text', placeholder: 'Announcement (up to 280 characters)' }), aTone = h('select', { class: 'adm-sel', 'aria-label': 'Style' }, h('option', { value: 'info', text: 'Information' }), h('option', { value: 'warn', text: 'Warning' }));
  const mText = h('textarea', { class: 'adm-ta adm-ta-s', maxlength: '280', 'aria-label': 'Maintenance message', placeholder: 'What people should know, and when it should be over' });
  aText.value = a.text || ''; aTone.value = a.tone === 'warn' ? 'warn' : 'info'; mText.value = m.text || '';
  const bar = saveBar(async () => {
    if (mOn.input.checked && !m.on) { const c = await askConfirm({ title: 'Turn maintenance on?', text: 'Everyone except admins sees the message and cannot use the app until you turn it off.', word: 'maintenance', action: 'Turn on', danger: true }); if (!c) return; }
    const same = a.on && aText.value.trim() === (a.text || '') && aTone.value === a.tone;
    const r = await call('/admin/config', { op: 'set', key: 'notice', value: { announce: { on: aOn.input.checked, text: aText.value, tone: aTone.value, id: same ? a.id : String(Date.now()) }, maintenance: { on: mOn.input.checked, text: mText.value } } });
    Object.assign(a, r.value.announce); Object.assign(m, r.value.maintenance); was = snapAll(); dirty(); flash('Saved. Apps see it within a few minutes.');
  });
  const snapAll = () => [aOn.input.checked, aText.value, aTone.value, mOn.input.checked, mText.value].join('|'); let was = snapAll(); const dirty = () => bar.mark(was === snapAll() ? 0 : 1);
  for (const el of [aOn.input, aText, aTone, mOn.input, mText]) el.addEventListener('input', dirty), el.addEventListener('change', dirty);
  return h('div', { class: 'adm-forms' },
    h('section', { class: 'adm-card' }, h('h3', { class: 'adm-h' }, ic('mega', 16), 'Announcement', h('span', { class: 'adm-sp' }), aOn.el), h('p', { class: 'adm-fine', text: 'A small bar people can dismiss.' }), aText, aTone),
    h('section', { class: 'adm-card is-danger' }, h('h3', { class: 'adm-h' }, ic('alert', 16), 'Maintenance', h('span', { class: 'adm-sp' }), mOn.el), h('p', { class: 'adm-fine', text: 'Stops the app for everyone except admins. Use only when you must.' }), mText), bar.el);
}
