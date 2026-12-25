/**
 * Linkivo — js/admin/views.js  (v2.7.3; v2.7.4: table.js + panel.js, server paging and sorting, covered sensitive records)
 * Purpose: every LIST of the panel: reports, sensitive lists, shared pages, audit log, accounts, team, and the backup button. Each is one browser() spec and one details spec.
 *          (The overview is dashboard.js, the setting forms are control.js, the testing tools testing.js.) Never anyone's links, folders or locked data.
 *          v2.7.5: one record view (record.js) for shared pages and reports, a Reviewed list with 7 days to undo, the account details of account.js, the PIN before any download.
 * API: reports(ctx)  lists(ctx)  metadata(ctx)  audit(ctx)  accounts(ctx)  team(ctx) -> { el, refresh(), reopen() }      backup() -> Element
 */
import { h } from '../core/dom.js';
import { sensKey } from '../core/sensitive-lists.js';
import { call, downloadJson } from './api.js';
import { tag, when, fmt, flash, run, askConfirm, askText, askFields, iconBtn, emptyState } from './kit.js';
import { browser } from './table.js';
import { makeWhy } from './why.js';
import { judgeRecord, mediaStage, recordSections, fetchAgain } from './record.js';
import { accountCard } from './account.js';
import { ic } from './icons.js';

const iso = (d) => new Date(d).toISOString().slice(0, 10);
const day = (v) => (v ? new Date(v).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const dot = (kind, title) => h('i', { class: ['adm-dot', `is-${kind}`], title });
const initial = (text) => h('span', { class: 'adm-badge', 'aria-hidden': 'true', text: (text || '?').charAt(0).toUpperCase() });
const iconBadge = (name) => h('span', { class: 'adm-badge is-icon' }, ic(name, 20));
/** The site's own icon; the first letter when there is none or it cannot load. */
function favicon(url, name) {
  if (!/^https:\/\//i.test(url || '')) return initial(name);
  const img = h('img', { alt: '', referrerpolicy: 'no-referrer', loading: 'lazy' }), box = h('span', { class: 'adm-fav' }, img);
  img.addEventListener('error', () => box.replaceWith(initial(name)), { once: true }); img.src = url; return box;
}
const coveredCell = () => h('span', { class: 'adm-covered' }, ic('eyeoff', 14), h('span', { text: 'Covered' }));

/* ---- the sensitive lists, shared by the views that need to say why something is covered */
let listsAt = 0, listsData = null;
export async function sensitiveLists(force = false) {
  if (!force && listsData && Date.now() - listsAt < 120000) return listsData;
  const d = await call('/admin/lists');
  listsAt = Date.now(); listsData = { domains: d.domains, words: d.words, safe: new Set(d.safe), why: makeWhy(d) };
  return listsData;
}
async function coverSite(host) {
  const c = await askConfirm({ title: `Cover ${host} for everyone?`, text: 'Every link to this site and its sub-domains is blurred in the app. You can remove it under Sensitive lists.', action: 'Cover the site' }); if (!c) return false;
  const cur = await sensitiveLists(true);
  await call('/admin/lists', { op: 'set', domains: [...new Set([...cur.domains, host])], words: cur.words });
  await sensitiveLists(true); flash('Site covered'); return true;
}

/* ============================================================================================================ moderate */
const DECIDED = { safe: ['Not sensitive', 'good'], blur: ['Site covered', 'warn'], dismiss: ['Dismissed', ''] };
export function reports(ctx) {
  let L = null;
  /* v2.7.5 (owner: "the column shows nothing"): the address is readable again and each report brings the shared record of its page. */
  const judge = (g) => judgeRecord(L, { data: g.page && g.page.data, url: g.url, reasons: g.reasons });
  const shown = (g) => (!g.url ? g.key : judge(g).graphic ? `${hostOf(g.url)} / path covered` : g.url.replace(/^https?:\/\//, ''));
  const load = async () => {
    const [open, l] = await Promise.all([call('/admin/reports'), sensitiveLists()]); L = l; ctx.setBadge('moderate', open.reports.length);
    let done = []; try { done = (await call('/admin/reports', { op: 'reviewed' })).reviewed || []; } catch (e) { if (e.code !== 'not_ready') throw e; }
    return { rows: [...open.reports, ...done.map((x) => ({ ...x, done: true }))] };
  };
  const decide = (g, action, text, api) => (b) => run(b, async () => {
    const r = await call('/admin/reports', { action, key: g.key, url: g.url }); await sensitiveLists(true); api.close(); await api.reload();
    flash(r.kept === false ? `${text}. It cannot be undone: run sql/v2.7/v2.7.5.sql.` : `${text}. Undo it under Reviewed within 7 days.`, r.kept === false);
  });
  const undo = (g, api) => (b) => run(b, async () => {
    const c = await askConfirm({ title: 'Undo this decision?', text: 'The reports come back to the open list and the change is reversed for everyone.', action: 'Undo' }); if (!c) return;
    await call('/admin/reports', { action: 'undo', id: g.id }); await sensitiveLists(true); api.close(); await api.reload(); flash('Undone');
  });
  const detail = (g, api) => {
    const j = judge(g), data = (g.page && g.page.data) || {};
    const record = g.page ? recordSections(g.page.key, g.page, j) : [{ note: 'No page details are saved for this address yet. "Fetch again" reads them now.' }, { title: 'Page', rows: [['Site', j.host], ['Address', g.url, { link: !j.graphic, copy: true, wide: true }]] }];
    const decided = g.done ? DECIDED[g.action] || [g.action, ''] : null;
    return { kicker: g.done ? 'Reviewed report' : 'Report', badge: iconBadge('flag'), title: j.graphic ? j.host || 'Covered page' : data.t || j.host || 'Address not sent', sub: g.url ? shown(g) : 'Only a hashed key was sent',
      stage: g.url || g.page ? mediaStage(g.page ? g.page.key : g.key, data, j) : null,
      chips: [decided, j.adult ? ['Adult', 'warn'] : null, j.flags.includes('v') ? ['Violence', 'warn'] : null],
      stats: [['Said sensitive', fmt(g.s)], ['Said not', fmt(g.n)], [g.done ? 'Decided' : 'Last', when(g.ts) || '-']],
      sections: [{ title: 'What people chose', tags: Object.entries(g.reasons || {}).map(([k, n]) => `${k}${n > 1 ? ` × ${n}` : ''}`) },
        { title: 'Messages', quotes: g.messages || [] },
        { title: 'Why it is marked', tags: j.reasons },
        ...record,
        { title: 'Report', rows: [['Report key', g.key, { copy: true, wide: true }], ['Decided by', g.done ? g.by : ''], ['Undo until', g.done ? day(g.until) : '']] }],
      actions: g.done ? [{ label: 'Undo', icon: 'back', run: undo(g, api) }] : [
        j.listed ? null : { label: 'Not sensitive', icon: 'check', run: decide(g, 'safe', 'Marked as not sensitive for everyone', api) },
        g.url && !j.listed ? { label: 'Cover this site', icon: 'eyeoff', run: decide(g, 'blur', 'Site added to the covered list', api) } : null,
        g.url ? { label: 'Fetch again', icon: 'refresh', run: (b) => fetchAgain({ row: g.page, key: g.page ? g.page.key : '', url: j.url, graphic: j.graphic }, b).then((ok) => (ok ? api.reload() : null)) } : null,
        { label: 'Dismiss', icon: 'x', kind: 'quiet', run: decide(g, 'dismiss', 'Dismissed', api) }] };
  };
  return browser({ ctx, client: true, load, detail, rowKey: (g) => (g.done ? `r${g.id}` : g.key), search: 'Search address', filters: [['all', 'Open'], ['sens', 'Sensitive'], ['safe', 'Not sensitive'], ['done', 'Reviewed']], empty: ['flag', 'Nothing here'], sort: { key: 'ts', dir: 'desc' },
    match: (g, q, f) => (f === 'done' ? !!g.done : !g.done && (f === 'all' || (f === 'sens' ? g.s >= g.n : g.n > g.s))) && (!q || (g.url || g.key).toLowerCase().includes(q)),
    columns: [{ key: 'st', label: '', phone: 'end', render: (g) => dot(g.done ? 'off' : g.s >= g.n ? 'warn' : 'good', g.done ? 'Reviewed' : g.s >= g.n ? 'Mostly reported sensitive' : 'Mostly reported not sensitive') },
      { key: 'url', label: 'Address', sort: true, mono: true, phone: 'title', value: (g) => g.url || g.key, render: shown },
      { key: 's', label: 'Sensitive', sort: true, num: true, value: (g) => g.s || 0 }, { key: 'n', label: 'Not', sort: true, num: true, value: (g) => g.n || 0 },
      { key: 'what', label: 'Decision', phone: 'sub', render: (g) => (g.done ? tag(...(DECIDED[g.action] || [g.action])) : '') },
      { key: 'ts', label: 'When', sort: true, num: true, value: (g) => g.ts || 0, render: (g) => when(g.ts) }] });
}

/** The sensitive lists: the row `sensitiveLists` of app_config. One search, one choice (all, sites, words), one Add button. */
export function lists(ctx) {
  let data = { domains: [], words: [] }, table = null;
  const entry = (text, kind) => ({ kind, text, topic: text.startsWith('v:') ? 'violence' : 'adult', name: text.replace(/^v:/, '') });
  const load = async () => { const d = await sensitiveLists(true); data = { domains: d.domains, words: d.words }; return { rows: [...d.domains.map((t) => entry(t, 'site')), ...d.words.map((t) => entry(t, 'word'))] }; };
  const save = async (next, text) => { await call('/admin/lists', { op: 'set', domains: next.domains, words: next.words }); if (text) flash(text); await table.refresh(); };
  const add = h('button', { type: 'button', class: 'adm-btn is-main adm-add' }, ic('plus', 16), h('span', { text: 'Add entry' }));
  add.addEventListener('click', async () => {
    const v = await askFields({ title: 'Add to the covered lists', text: 'A site also covers its sub-domains. A word matches whole words only.', action: 'Add',
      fields: [{ name: 'text', label: 'Site or word', placeholder: 'example.com' }, { name: 'kind', label: 'Kind', options: [['domains', 'Site'], ['words', 'Word']] }, { name: 'topic', label: 'Topic', options: [['', 'Adult'], ['v:', 'Violence']] }] });
    if (!v) return;
    const t = `${v.topic}${v.text.trim().toLowerCase().slice(0, 78)}`;
    if (!v.text.trim()) return flash('Type a site or a word first.', true);
    if (data[v.kind].includes(t)) return flash('Already in the list.', true);
    return run(add, () => save({ ...data, [v.kind]: [...data[v.kind], t] }, 'Added'));
  });
  table = browser({ ctx, client: true, load, rowKey: (r) => r.kind + r.text, search: 'Search entries', filters: [['all', 'All'], ['site', 'Sites'], ['word', 'Words']], empty: ['eyeoff', 'No entries'], tools: [add], sort: { key: 'name', dir: 'asc' },
    match: (r, q, f) => (f === 'all' || r.kind === f) && (!q || r.text.includes(q)),
    columns: [{ key: 'name', label: 'Entry', sort: true, mono: true, phone: 'title' }, { key: 'kind', label: 'Kind', sort: true, phone: 'end', render: (r) => tag(r.kind) }, { key: 'topic', label: 'Topic', sort: true, phone: 'sub' }],
    detail: (r, api) => ({ kicker: 'Covered list', badge: iconBadge('eyeoff'), title: r.name, sub: r.kind === 'site' ? 'Covers this site and its sub-domains' : 'Covers links with this whole word',
      chips: [[r.kind], [r.topic, 'warn']],
      actions: [{ label: 'Remove from the list', icon: 'trash', kind: 'danger', run: (b) => run(b, async () => { const k = r.kind === 'site' ? 'domains' : 'words'; api.close(); await save({ ...data, [k]: data[k].filter((x) => x !== r.text) }, 'Removed'); }) }] }) });
  return table;
}

/* ============================================================================================================== data */
/** Asks the admin PIN, then opens the page-by-page export for a few minutes (owner v2.7.5: no download without the PIN). */
async function exportGrant(title, text) {
  const c = await askConfirm({ title, text, pin: true, action: 'Download' }); if (!c) return null;
  return c.pin;
}
const allPages = async () => { const rows = []; for (let p = 0; p < 60; p++) { const r = await call('/admin/master', { op: 'export', page: p }); rows.push(...r.rows.map((x) => ({ key: x.key, data: x.data }))); if (!r.more) break; } return rows; };

export function metadata(ctx) {
  let L = null, table = null;
  const judge = (r) => judgeRecord(L, { data: r.data || {} });
  const load = async ({ page, size, q, sort, dir }) => { const [r, l] = await Promise.all([call('/admin/master', { page, size, q, sort, dir }), sensitiveLists()]); L = l; return { rows: r.rows, total: r.total }; };
  const getFull = async (key) => (await call('/admin/master', { op: 'get', key })).row;
  const patch = async (r, change) => { const full = await getFull(r.key); if (!full) throw Object.assign(new Error('gone'), { code: 'bad_request' }); const data = { ...full.data, ...change }; for (const k of Object.keys(change)) if (change[k] === null) delete data[k]; await call('/admin/master', { op: 'put', key: r.key, data }); };
  const exportAll = async (b) => { const pin = await exportGrant('Download all shared pages?', 'The admin PIN opens the download for a few minutes.'); if (!pin) return;
    await run(b, async () => { await call('/admin/backup', { grantOnly: true, confirm: pin }); downloadJson(`linkivo-metadata-${iso(Date.now())}.json`, { app: 'linkivo', kind: 'metadata', rows: await allPages() }); }, 'Downloaded'); };
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  const imp = iconBtn('upload', 'Import a JSON file', () => file.click());
  file.addEventListener('change', () => run(imp, async () => {
    const f = file.files[0]; file.value = ''; if (!f) return;
    let rows; try { const j = JSON.parse(await f.text()); rows = Array.isArray(j) ? j : j.rows; } catch { return flash('That file is not valid JSON.', true); }
    if (!Array.isArray(rows) || !rows.length) return flash('There are no records in that file.', true);
    const c = await askConfirm({ title: `Import ${rows.length} records?`, text: 'Records with the same key are replaced.', pin: true, action: 'Import' }); if (!c) return;
    let n = 0; for (let i = 0; i < rows.length; i += 200) n += (await call('/admin/master', { op: 'import', rows: rows.slice(i, i + 200), confirm: c.pin })).imported;
    flash(`${n} records imported`); table.refresh();
  }));
  const spec = (r, api) => {
    const d = r.data || {}, j = judge(r), covered = !!j.flags || j.graphic, done = async (text) => { flash(text); await api.reload(); };
    return { kicker: d.h || 'Shared page', badge: covered ? iconBadge('eyeoff') : favicon(d.f, d.h || d.t), title: j.graphic ? d.h || 'Covered page' : d.t || '(no title)', sub: !j.graphic && d.s && d.s !== d.h ? d.s : '',
      stage: mediaStage(r.key, d, j),
      chips: [[d.ty || 'website'], d.l ? [d.l] : null, j.adult ? ['Adult', 'warn'] : null, j.flags.includes('v') ? ['Violence', 'warn'] : null, d.ok ? ['Cleared', 'good'] : d.rv ? ['Reviewed', 'good'] : null, d.w ? ['No page text', 'bad'] : null],
      stats: [['Updated', when(r.updated_at)], ['Quality', d.q ?? '-'], ['Retries', d.n || 0]],
      sections: [{ title: 'Why it is marked', tags: j.reasons }, ...recordSections(r.key, r, j)],
      actions: [
        covered && !d.rv && !j.listed ? { label: 'Keep covered', icon: 'lock', run: (b) => run(b, async () => { await patch(r, { rv: 1 }); await done('Marked as reviewed'); }) } : null,
        covered && !j.listed ? { label: 'Not sensitive', icon: 'check', run: (b) => run(b, async () => { const c = await askConfirm({ title: 'Clear the mark for everyone?', text: 'Do this only when the details above show the page is safe. You can undo it under Reports > Reviewed for 7 days.', action: 'Not sensitive' }); if (!c) return;
          await patch(r, { ok: 1, rv: 1, fl: null }); if (j.url) await call('/admin/reports', { action: 'safe', key: sensKey(j.url), url: j.url, record: { key: r.key, prev: { ok: d.ok ?? null, rv: d.rv ?? null, fl: d.fl ?? null } } }); await sensitiveLists(true); await done('Cleared'); }) } : null,
        !covered && d.h && !j.listed ? { label: 'Cover this site', icon: 'eyeoff', run: (b) => run(b, async () => { if (await coverSite(d.h)) await api.reload(); }) } : null,
        j.url ? { label: 'Fetch again', icon: 'refresh', run: (b) => fetchAgain({ row: r, key: r.key, url: j.url, graphic: j.graphic }, b).then((ok) => (ok ? api.reload() : null)) } : null,
        { label: 'Edit', icon: 'file', run: (b) => run(b, async () => { const full = await getFull(r.key); if (!full) return flash('That record is gone.', true);
          const text = await askText({ title: 'Edit the record', text: 't title · d description · h site · i picture · sh screenshot · v video · c address', value: JSON.stringify(full.data, null, 2),
            check: (v) => { try { const x = JSON.parse(v); if (!x || typeof x !== 'object' || Array.isArray(x)) return 'The record must be one object { ... }.'; return JSON.stringify(x).length > 4000 ? 'Too long: a record holds 4,000 characters.' : ''; } catch (e) { return `Not valid JSON: ${e.message}`; } } });
          if (text == null) return; await call('/admin/master', { op: 'put', key: r.key, data: JSON.parse(text) }); await done('Saved'); }) },
        { label: 'Delete', icon: 'trash', kind: 'danger', run: (b) => run(b, async () => { const c = await askConfirm({ title: 'Delete this record?', text: 'Apps fetch the page again the next time someone saves that link.', word: 'delete', pin: true, action: 'Delete', danger: true }); if (!c) return; await call('/admin/master', { op: 'delete', key: r.key, confirm: c.pin }); api.close(); await done('Deleted'); }) }] };
  };
  table = browser({ ctx, load, detail: spec, rowKey: (r) => r.key, search: 'Search title, site or key', empty: ['db', 'No records'], sort: { key: 'updated', dir: 'desc' },
    tools: [iconBtn('download', 'Download all as JSON', (e) => exportAll(e.currentTarget)), imp, file],
    columns: [{ key: 'title', label: 'Title', sort: true, phone: 'title', render: (r) => (judge(r).flags ? coveredCell() : (r.data && r.data.t) || '(no title)') },
      { key: 'site', label: 'Site', sort: true, mono: true, phone: 'sub', render: (r) => (r.data && (r.data.h || r.data.s)) || '' },
      { key: 'type', label: 'Type', phone: 'end', render: (r) => (judge(r).flags ? tag(judge(r).flags.includes('a') ? 'adult' : 'violence', 'warn') : tag((r.data && r.data.ty) || 'website')) },
      { key: 'updated', label: 'Updated', sort: true, num: true, render: (r) => when(r.updated_at) }] });
  return table;
}

export function audit(ctx) {
  const load = async ({ page, size, q, sort, dir }) => { const r = await call('/admin/audit', { page, size, q, sort, dir }); return { rows: r.rows, total: r.total }; };
  return browser({ ctx, load, rowKey: (a) => a.id, search: 'Search action or e-mail', empty: ['clock', 'Nothing changed yet'], sort: { key: 'at', dir: 'desc' },
    columns: [{ key: 'action', label: 'Action', sort: true, mono: true, phone: 'title' }, { key: 'email', label: 'Who', sort: true, phone: 'sub', render: (a) => a.email || a.user_id }, { key: 'at', label: 'When', sort: true, num: true, render: (a) => when(a.at) }],
    detail: (a) => ({ kicker: 'Audit entry', badge: iconBadge('clock'), title: a.action, sub: a.email || a.user_id,
      sections: [{ title: 'When', rows: [['Date', day(a.at), { wide: true }], ['Account id', a.user_id, { copy: true, wide: true }]] }, { title: 'Detail', code: a.detail && Object.keys(a.detail).length ? JSON.stringify(a.detail, null, 2) : '' }] }) });
}

export function backup() {
  const go = h('button', { type: 'button', class: 'adm-btn is-main' }, ic('download', 18), h('span', { text: 'Download backup' }));
  go.addEventListener('click', async () => {
    const pin = await exportGrant('Download the backup?', 'It holds the shared data of everyone who uses Linkivo. Enter the admin PIN.'); if (!pin) return;
    await run(go, async () => { const { backup: b } = await call('/admin/backup', { confirm: pin }); b.metadata = await allPages(); downloadJson(`linkivo-admin-backup-${iso(Date.now())}.json`, b); }, 'Backup downloaded');
  });
  return h('div', { class: 'adm-solo' }, emptyState('download', 'Shared data only: defaults, notices, lists, shared pages, team, audit. Never anyone’s links.', go));
}

/* ============================================================================================================== people */
const state = (u) => (u.disabled ? ['bad', 'Disabled'] : u.deleteAt ? ['warn', 'Being deleted'] : ['good', 'Active']);
export function accounts(ctx) {
  const load = async ({ page, size, q, sort, dir }) => { const r = await call('/admin/users', { page, size, q, sort, dir }); return { rows: r.users, total: r.total }; };
  const card = accountCard(ctx);
  return browser({ ctx, load, rowKey: (u) => u.uid, search: 'Search by e-mail', empty: ['users', 'No accounts match'], sort: { key: 'seen', dir: 'desc' },
    columns: [{ key: 's', label: '', phone: 'end', render: (u) => dot(...state(u)) }, { key: 'email', label: 'Account', sort: true, phone: 'title', render: (u) => u.email || u.uid },
      { key: 'seen', label: 'Seen', sort: true, num: true, phone: 'sub', render: (u) => when(u.seen) }, { key: 'created', label: 'Joined', sort: true, num: true, render: (u) => when(u.created) }],
    detail: (u, api) => card(u, api) });
}

export function team(ctx) {
  const isOwner = ctx.me.level === 'owner'; let table = null, you = '';
  const card = accountCard(ctx);
  const load = async () => { const r = await call('/admin/team'); you = r.you; return { rows: r.team }; };
  const add = h('button', { type: 'button', class: 'adm-btn is-main adm-add' }, ic('plus', 16), h('span', { text: 'Add admin' }));
  add.addEventListener('click', async () => {
    const v = await askFields({ title: 'Give admin access', text: 'They must have signed in to Linkivo once, and they need their own admin PIN.', fields: [{ name: 'email', label: 'E-mail', type: 'email', placeholder: 'name@example.com' }, { name: 'level', label: 'Level', options: [['moderator', 'Moderator: reports, lists, shared pages'], ...(isOwner ? [['admin', 'Admin: also settings, accounts, team']] : [])] }], pin: true, action: 'Add' });
    if (v) await run(add, async () => { await call('/admin/team', { op: 'add', email: v.email, level: v.level, confirm: v.pin }); flash('Added'); await table.refresh(); });
  });
  table = browser({ ctx, client: true, load, rowKey: (m) => m.uid, search: 'Search team', empty: ['users', 'No team'], tools: [add], sort: { key: 'since', dir: 'asc' }, match: (m, q) => !q || String(m.email || m.uid).toLowerCase().includes(q),
    columns: [{ key: 'email', label: 'Account', sort: true, phone: 'title', render: (m) => m.email || m.uid }, { key: 'level', label: 'Level', sort: true, phone: 'sub', render: (m) => tag(m.level, m.level === 'owner' ? 'good' : '') }, { key: 'since', label: 'Since', sort: true, num: true, render: (m) => when(m.since) }],
    detail: (m, api) => {
      const mine = m.uid === you, can = !mine && m.level !== 'owner' && (isOwner || m.level === 'moderator'), acts = [];
      if (can && isOwner) acts.push({ label: m.level === 'admin' ? 'Make moderator' : 'Make admin', icon: 'key', run: (b) => run(b, async () => { const c = await askConfirm({ title: 'Change this level?', text: m.email || m.uid, pin: true, action: 'Change' }); if (!c) return; await call('/admin/team', { op: 'level', uid: m.uid, level: m.level === 'admin' ? 'moderator' : 'admin', confirm: c.pin }); flash('Level changed'); await api.reload(); }) });
      if (can) acts.push({ label: 'Remove access', icon: 'trash', kind: 'danger', run: (b) => run(b, async () => { const c = await askConfirm({ title: 'Remove this admin?', text: `${m.email || m.uid} loses access at once, in both lists.`, word: 'remove', pin: true, action: 'Remove', danger: true }); if (!c) return; await call('/admin/team', { op: 'remove', uid: m.uid, confirm: c.pin }); flash('Removed'); api.close(); await api.reload(); }) });
      const access = { title: 'Admin access', rows: [['Level', m.level], ['Since', day(m.since), { wide: true }]], note: 'An admin must be in the Firebase list and the Supabase list. This panel keeps both in step.' };
      if (ctx.me.level === 'moderator') return { kicker: mine ? 'You' : 'Team member', badge: initial(m.email), title: m.email || m.uid, sections: [access], actions: acts };
      return card({ uid: m.uid, email: m.email }, api, { kicker: mine ? 'You' : 'Team member', first: access, actions: acts, row: m, self: mine });
    } });
  return table;
}
