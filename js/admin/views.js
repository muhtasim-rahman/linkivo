/**
 * Linkivo — js/admin/views.js  (v2.7.3; v2.7.4: table.js + panel.js, server paging and sorting; v2.7.7: backup moved to backup.js)
 * Purpose: every LIST of the panel: reports, sensitive lists, shared pages, audit log, accounts and team. Each is one browser() spec and one details spec.
 *          (The overview is dashboard.js, the setting forms are control.js, the testing tools testing.js, export / import backup.js.) Never anyone's links, folders or locked data.
 *          v2.7.5: one record view (record.js) for shared pages and reports, a Reviewed list with 7 days to undo, the account details of account.js, the PIN before any download.
 *          v2.7.7 (owner): "Not sensitive" clears that ONE link; its arrow also offers the whole domain with all paths. Every decision for everyone asks first, at once.
 *          Sensitive lists moved under Data and grew "Allowed sites" and "Cleared links". Reviewed rows have an icon-only Undo; Accounts has an even four-column table.
 * API: reports(ctx)  lists(ctx)  metadata(ctx)  audit(ctx)  accounts(ctx)  team(ctx) -> { el, refresh(), reopen() }      coveringEntries(domains, host)  siteOf(text)   (pure, tested)
 */
import { h } from '../core/dom.js';
import { sensKey } from '../core/sensitive-lists.js';
import { hostOf } from '../core/url-tools.js';
import { call } from './api.js';
import { tag, when, fmt, flash, run, working, askConfirm, askText, askFields, iconBtn } from './kit.js';
import { avatar, emailNode, masked, personCell } from './people.js';
import { browser } from './table.js';
import { makeWhy } from './why.js';
import { judgeRecord, mediaStage, recordSections, fetchAgain, addressFor } from './record.js';
import { isShown, onShownChange } from './panel.js';
import { onMediaTimerChange } from './media-timer.js';
import { accountCard } from './account.js';
import { exportSharedPages, readBackupFile, chunkRows } from './backup.js';
import { ic } from './icons.js';

const day = (v) => (v ? new Date(v).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const date = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
const dot = (kind, title) => h('i', { class: ['adm-dot', `is-${kind}`], title, role: 'img', 'aria-label': title });
const initial = (text) => h('span', { class: 'adm-badge', 'aria-hidden': 'true', text: (text || '?').charAt(0).toUpperCase() });
const bare = (x) => String(x || '').toLowerCase().replace(/^v:/, '').replace(/^www\./, '');
/** The entries of the list that cover this site (the site itself or a parent of it). */
export const coveringEntries = (domains, host) => { const h0 = bare(host); return (domains || []).filter((x) => { const d = bare(x); return !!h0 && !!d && (h0 === d || h0.endsWith(`.${d}`)); }); };
/** What a person typed as a site -> its host name ('' when it is not one). */
export const siteOf = (text) => {
  const t = String(text || '').trim().toLowerCase(); if (!t || /\s/.test(t)) return '';
  let host = ''; try { host = new URL(/^[a-z]+:\/\//.test(t) ? t : `https://${t}`).hostname; } catch { return ''; }
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  return host.includes('.') && host.length <= 78 ? host : '';
};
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
  listsAt = Date.now(); listsData = { domains: d.domains || [], words: d.words || [], allow: d.allow || [], safe: new Set(d.safe), why: makeWhy(d) };
  return listsData;
}
/** Reads the lists again, changes them and saves: two admins (or a report decision in between) never overwrite each other. */
async function changeLists(change) {
  const cur = await sensitiveLists(true);
  const next = change({ domains: [...cur.domains], words: [...cur.words], allow: [...cur.allow] });
  await call('/admin/lists', { op: 'set', ...next });
  await sensitiveLists(true);
}
async function coverSite(host) {
  if (!(await askConfirm({ title: `Cover ${host} for everyone?`, text: 'Every link to this site and its sub-domains is blurred in the app. You can remove it under Data > Sensitive lists.', action: 'Cover the site' }))) return false;
  await changeLists((l) => ({ ...l, domains: [...new Set([...l.domains, host])], allow: l.allow.filter((e) => !coveringEntries([e], host).length) }));
  flash('Site covered'); return true;
}

/** The question before "Not sensitive". It opens at once: everything it says is already on the screen. */
function confirmSafe(host, scope, domains = []) {
  const entries = scope === 'domain' ? coveringEntries(domains, host).map((e) => e.replace(/^v:/, '')) : [];
  return askConfirm(scope === 'domain'
    ? { title: `All of ${host} is not sensitive?`, text: `${entries.length ? `${entries.join(', ')} comes off the sensitive list. ` : ''}Every page of ${host} and its sub-domains is shown again, for everyone. You can undo this under Reports > Reviewed for 7 days.`, action: 'Not sensitive' }
    : { title: 'This link is not sensitive?', text: `Only this address is shown again, for everyone.${host ? ` The rest of ${host} stays as it is.` : ''} You can undo this under Reports > Reviewed for 7 days.`, action: 'Not sensitive' });
}
/** The split button (owner): the press clears this link; the arrow offers the whole domain. */
const notSensitive = (host, go) => ({ label: 'Not sensitive', icon: 'check', run: (b) => go(b, 'link'), menu: host ? [
  { label: 'Only this link', hint: 'The rest of the site stays as it is', icon: 'link', run: (b) => go(b, 'link') },
  { label: 'Domain with all paths', hint: `Every page of ${host}`, icon: 'globe', run: (b) => go(b, 'domain') }] : null });

/* ============================================================================================================ moderate */
const DECIDED = { safe: ['Not sensitive', 'good'], blur: ['Site covered', 'warn'], dismiss: ['Dismissed', ''] };
export function reports(ctx) {
  let L = null;
  /* v2.7.5 (owner: "the column shows nothing"): the address is readable again and each report brings the shared record of its page. */
  const judge = (g) => judgeRecord(L, { data: g.page && g.page.data, url: g.url, reasons: g.reasons });
  const shown = (g) => (!g.url ? g.key : g.url.replace(/^https?:\/\//, ''));
  const load = async () => {
    const [open, l] = await Promise.all([call('/admin/reports'), sensitiveLists()]); L = l; ctx.setBadge('moderate', open.reports.length);
    let done = []; try { done = (await call('/admin/reports', { op: 'reviewed' })).reviewed || []; } catch (e) { if (e.code !== 'not_ready') throw e; }
    return { rows: [...open.reports, ...done.map((x) => ({ ...x, done: true }))] };
  };
  const send = async (g, body, text, api) => {
    const r = await call('/admin/reports', { key: g.key, url: g.url, ...body }); L = await sensitiveLists(true); await api.advance();
    flash(r.kept === false ? `${text}. It cannot be undone: run sql/v2.7/v2.7.5.sql.` : `${text}. Undo it under Reviewed within 7 days.`, r.kept === false);
  };
  const safe = (g, host, api) => (b, scope) => run(b, async () => {
    if (!(await confirmSafe(host, scope, L.domains))) return;
    await working(b, () => send(g, { action: 'safe', scope }, scope === 'domain' ? `${host} is marked not sensitive` : 'This link is marked not sensitive', api));
  });
  const cover = (g, host, api) => (b) => run(b, async () => {
    if (!(await askConfirm({ title: `Cover ${host} for everyone?`, text: 'Every link to this site and its sub-domains is blurred. You can undo this under Reviewed for 7 days.', action: 'Cover the site' }))) return;
    await working(b, () => send(g, { action: 'blur' }, 'Site added to the covered list', api));
  });
  const askUndo = async (g, b) => {
    if (!(await askConfirm({ title: 'Undo this decision?', text: 'The reports come back to the open list and the change is reversed for everyone.', action: 'Undo' }))) return false;
    await working(b, async () => { await call('/admin/reports', { action: 'undo', id: g.id }); L = await sensitiveLists(true); });
    flash('Undone'); return true;
  };
  const undo = (g, api) => (b) => run(b, async () => { if (await askUndo(g, b)) await api.advance(); });
  /** v2.7.6 (owner): Undo right in the Reviewed row; v2.7.7: an icon in its own column. */
  const rowUndo = (g) => { const b = iconBtn('undo', 'Undo this decision', () => run(b, async () => { if (await askUndo(g, b)) await table.refresh(); }), { kind: 'small' }); return b; };
  const detail = (g, api) => {
    const j = judge(g), data = (g.page && g.page.data) || {};
    const record = g.page ? recordSections(g.page.key, g.page, j) : [{ note: 'No page details are saved for this address yet. "Fetch again" reads them now.' }, { title: 'Page', rows: [['Site', j.host], ['Address', g.url, { link: true, copy: true, wide: true }]] }];
    const decided = g.done ? DECIDED[g.action] || [g.action, ''] : null;
    return { kicker: g.done ? 'Reviewed report' : 'Report', badge: iconBadge('flag'), title: data.t || j.host || 'Address not sent', sub: g.url ? shown(g) : 'Only a hashed key was sent',
      stage: g.url || g.page ? mediaStage(g.page ? g.page.key : g.key, data, j) : null,
      chips: [decided, j.cleared ? ['Cleared', 'good'] : null, j.adult ? ['Adult', 'warn'] : null, j.flags.includes('v') ? ['Violence', 'warn'] : null],
      stats: [['Said sensitive', fmt(g.s)], ['Said not', fmt(g.n)], [g.done ? 'Decided' : 'Last', when(g.ts) || '-']],
      sections: [{ title: 'What people chose', tags: Object.entries(g.reasons || {}).map(([k, n]) => `${k}${n > 1 ? ` × ${n}` : ''}`) },
        { title: 'Messages', quotes: g.messages || [] },
        { title: 'Why it is marked', tags: j.reasons },
        ...record,
        { title: 'Report', rows: [['Report key', g.key, { copy: true, wide: true }], ['Decided by', g.done ? g.by : ''], ['Undo until', g.done ? day(g.until) : '']] }],
      actions: g.done ? [{ label: 'Undo', icon: 'undo', run: undo(g, api) }] : [
        notSensitive(g.url ? j.host : '', safe(g, j.host, api)),
        g.url && (!j.listed || j.cleared) ? { label: 'Cover this site', icon: 'eyeoff', run: cover(g, j.host, api) } : null,
        g.url ? { label: 'Fetch again', icon: 'refresh', run: (b) => fetchAgain({ row: g.page, key: g.page ? g.page.key : '', url: j.url, graphic: j.graphic }, b).then((ok) => (ok ? api.reload() : null)) } : null,
        { label: 'Dismiss', icon: 'x', kind: 'quiet', run: (b) => run(b, () => working(b, () => send(g, { action: 'dismiss' }, 'Dismissed', api))) }] };
  };
  const state = (g) => (g.done ? ['off', 'Reviewed'] : g.s >= g.n ? ['warn', 'Mostly reported sensitive'] : ['good', 'Mostly reported not sensitive']);
  const table = browser({ ctx, signal: ctx.signal, client: true, load, detail, cls: 'is-reports', rowKey: (g) => (g.done ? `r${g.id}` : g.key), search: 'Search address', filters: [['all', 'Open'], ['sens', 'Sensitive'], ['safe', 'Not sensitive'], ['done', 'Reviewed']], empty: ['flag', 'Nothing here'], sort: { key: 'ts', dir: 'desc' },
    match: (g, q, f) => (f === 'done' ? !!g.done : !g.done && (f === 'all' || (f === 'sens' ? g.s >= g.n : g.n > g.s))) && (!q || (g.url || g.key).toLowerCase().includes(q)),
    columns: [{ key: 'st', label: '', sr: 'State', phone: 'end', render: (g) => dot(...state(g)) },
      { key: 'url', label: 'Address', sort: true, mono: true, phone: 'title', value: (g) => g.url || g.key, render: shown },
      { key: 's', label: 'Sensitive', sort: true, mid: true, value: (g) => g.s || 0 }, { key: 'n', label: 'Not', sort: true, mid: true, value: (g) => g.n || 0 },
      { key: 'what', label: 'Decision', phone: 'sub', render: (g) => (g.done ? tag(...(DECIDED[g.action] || [g.action])) : '') },
      { key: 'ts', label: 'When', sort: true, num: true, value: (g) => g.ts || 0, render: (g) => when(g.ts) },
      { key: 'act', label: '', sr: 'Undo', phone: 'act', render: (g) => (g.done ? rowUndo(g) : '') }] });
  return table;
}

/* ================================================================================================================= data */
const KINDS = { site: ['Site', 'domains'], word: ['Word', 'words'], allow: ['Allowed site', 'allow'] };
/** The sensitive lists: the row `sensitiveLists` of app_config (covered sites and words, allowed sites) and the links marked "Not sensitive" one by one. */
export function lists(ctx) {
  let table = null;
  const entry = (text, kind) => ({ kind, text, topic: kind === 'allow' ? 'whole site' : text.startsWith('v:') ? 'violence' : 'adult', name: text.replace(/^v:/, '') });
  const load = async () => {
    const d = await sensitiveLists(true);
    let cleared = []; try { cleared = (await call('/admin/lists', { op: 'cleared' })).cleared || []; } catch (e) { if (e.code !== 'not_ready') throw e; }
    return { rows: [...d.domains.map((t) => entry(t, 'site')), ...d.words.map((t) => entry(t, 'word')), ...d.allow.map((t) => entry(t, 'allow')),
      ...cleared.filter((x) => d.safe.has(x.key)).map((x) => ({ kind: 'cleared', text: x.key, name: x.url ? x.url.replace(/^https?:\/\//, '') : x.key, url: x.url, topic: 'one link', by: x.by_email, at: x.at }))] };
  };
  const save = async (change, text) => { await changeLists(change); if (text) flash(text); await table.refresh(); };
  const clean = (kind, value) => (kind === 'word' ? value.trim().toLowerCase().slice(0, 78) : siteOf(value));
  const add = h('button', { type: 'button', class: 'adm-btn is-main adm-add', 'aria-label': 'Add entry', title: 'Add entry' }, ic('plus', 16), h('span', { text: 'Add entry' }));
  add.addEventListener('click', async () => {
    const v = await askFields({ title: 'Add to the lists', text: 'A site also covers its sub-domains. A word matches whole words only. An allowed site is never covered.', action: 'Add',
      fields: [{ name: 'text', label: 'Site or word', placeholder: 'example.com' }, { name: 'kind', label: 'Kind', options: [['site', 'Covered site'], ['word', 'Covered word'], ['allow', 'Allowed site']] }, { name: 'topic', label: 'Topic (not for allowed sites)', options: [['', 'Adult'], ['v:', 'Violence']] }] });
    if (!v) return;
    const value = clean(v.kind, v.text), k = KINDS[v.kind][1];
    if (!value) return flash(v.kind === 'word' ? 'Type a word first.' : 'Type a site such as example.com.', true);
    const t = v.kind === 'allow' ? value : `${v.topic}${value}`;
    return run(add, () => working(add, () => save((l) => ({ ...l, [k]: [...new Set([...l[k], t])],
      ...(v.kind === 'allow' ? { domains: l.domains.filter((e) => bare(e) !== value) } : v.kind === 'site' ? { allow: l.allow.filter((e) => e !== value) } : {}) }), 'Added')));
  });
  const edit = (r, api) => (b) => run(b, async () => {
    const k = KINDS[r.kind][1];
    const v = await askFields({ title: 'Edit the entry', action: 'Save', fields: [{ name: 'text', label: r.kind === 'word' ? 'Word' : 'Site', value: r.name }, ...(r.kind === 'allow' ? [] : [{ name: 'topic', label: 'Topic', options: [['', 'Adult'], ['v:', 'Violence']], value: r.topic === 'violence' ? 'v:' : '' }])] });
    if (!v) return;
    const value = clean(r.kind, v.text); if (!value) return flash(r.kind === 'word' ? 'Type a word first.' : 'Type a site such as example.com.', true);
    const t = `${v.topic || ''}${value}`;
    await working(b, () => save((l) => ({ ...l, [k]: [...new Set(l[k].map((x) => (x === r.text ? t : x)))] }), 'Saved')); await api.advance();
  });
  const remove = (r, api) => (b) => run(b, async () => {
    const cleared = r.kind === 'cleared';
    const text = cleared ? 'The link is judged by the lists again, so it may be blurred.' : r.kind === 'allow' ? 'Links of this site are judged by the lists again.' : 'Links it covered are shown again.';
    if (!(await askConfirm({ title: cleared ? 'Judge this link again?' : `Remove ${r.name}?`, text, action: cleared ? 'Judge again' : 'Remove', danger: !cleared }))) return;
    await working(b, async () => {
      if (cleared) { await call('/admin/lists', { op: 'unclear', key: r.text }); await sensitiveLists(true); flash('Removed from the cleared links'); }
      else { const k = KINDS[r.kind][1]; await save((l) => ({ ...l, [k]: l[k].filter((x) => x !== r.text) }), 'Removed'); }
      await api.advance();
    });
  });
  const kindTag = (r) => tag(r.kind === 'cleared' ? 'cleared' : r.kind === 'allow' ? 'allowed' : r.kind, r.kind === 'allow' || r.kind === 'cleared' ? 'good' : '');
  table = browser({ ctx, signal: ctx.signal, client: true, load, rowKey: (r) => r.kind + r.text, search: 'Search entries', filters: [['all', 'All'], ['site', 'Sites'], ['word', 'Words'], ['allow', 'Allowed'], ['cleared', 'Cleared']], empty: ['eyeoff', 'No entries'], tools: [add], sort: { key: 'name', dir: 'asc' },
    match: (r, q, f) => (f === 'all' || r.kind === f) && (!q || r.name.toLowerCase().includes(q)),
    columns: [{ key: 'name', label: 'Entry', sort: true, mono: true, phone: 'title' }, { key: 'kind', label: 'Kind', sort: true, phone: 'end', render: kindTag }, { key: 'topic', label: 'Topic', sort: true, phone: 'sub' }],
    detail: (r, api) => (r.kind === 'cleared'
      ? { kicker: 'Cleared link', badge: iconBadge('check'), title: hostOf(r.url) || 'Address not sent', sub: r.url ? r.name : 'Only a hashed key was sent',
        sections: [{ title: 'Marked "Not sensitive"', rows: [['Address', r.url, { link: true, copy: true, wide: true }], ['By', r.by], ['When', day(r.at)]] }, { note: 'Never blurred, in the app and in this panel. Only this one address.' }],
        actions: [{ label: 'Judge again', icon: 'undo', run: remove(r, api) }] }
      : { kicker: r.kind === 'allow' ? 'Allowed list' : 'Covered list', badge: iconBadge(r.kind === 'allow' ? 'check' : 'eyeoff'), title: r.name,
        sub: r.kind === 'site' ? 'Covers this site and its sub-domains' : r.kind === 'word' ? 'Covers links with this whole word' : 'Never covered, with all its paths and sub-domains',
        chips: [[KINDS[r.kind][0]], r.kind === 'allow' ? null : [r.topic, 'warn']],
        actions: [{ label: 'Edit', icon: 'file', run: edit(r, api) }, { label: 'Remove', icon: 'trash', kind: 'danger', run: remove(r, api) }] }) });
  return table;
}

export function metadata(ctx) {
  let L = null, table = null;
  const judge = (r) => judgeRecord(L, { data: r.data || {} });
  const load = async ({ page, size, q, sort, dir }) => { const [r, l] = await Promise.all([call('/admin/master', { page, size, q, sort, dir }), sensitiveLists()]); L = l; return { rows: r.rows, total: r.total }; };
  const getFull = async (key) => (await call('/admin/master', { op: 'get', key })).row;
  const patch = async (r, change) => { const full = await getFull(r.key); if (!full) throw Object.assign(new Error('gone'), { code: 'not_found' }); const data = { ...full.data, ...change }; for (const k of Object.keys(change)) if (change[k] === null) delete data[k]; await call('/admin/master', { op: 'put', key: r.key, data }); };
  /** v2.7.7 (owner: the column closed after "Not sensitive"): the row is changed where it is; a new sort order comes with the next refresh. */
  const refreshRow = async (key) => { const full = await getFull(key); if (full) table.update({ key, data: full.data, updated_at: full.updated_at }); else await table.refresh(); };
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  const imp = iconBtn('upload', 'Import shared pages from a file', () => file.click());
  file.addEventListener('change', () => run(imp, async () => {
    const f = file.files[0]; file.value = ''; if (!f) return;
    let data; try { data = await readBackupFile(f); } catch (e) { return flash(e.message || 'That file could not be opened.', true); }
    if (!data) return;
    const rows = data.rows || data.metadata;
    if (!Array.isArray(rows) || !rows.length) return flash('There are no records in that file.', true);
    const c = await askConfirm({ title: `Import ${fmt(rows.length)} records?`, text: 'Records with the same key are replaced.', pin: true, action: 'Import' }); if (!c) return;
    await working(imp, async () => {
      let n = 0; for (const part of chunkRows(rows).chunks) n += (await call('/admin/master', { op: 'import', rows: part, confirm: c.pin })).imported;
      flash(`${fmt(n)} records imported`); await table.refresh();
    });
  }));
  const clear = (r, host) => (b, scope) => run(b, async () => {
    const d = r.data || {}, url = await addressFor(r.key, judge(r)); if (!url) return;
    const site = hostOf(url) || host;
    if (!(await confirmSafe(site, scope, L.domains))) return;
    await working(b, async () => {
      await call('/admin/reports', { action: 'safe', scope, key: sensKey(url), url, record: { key: r.key, prev: { ok: d.ok ?? null, rv: d.rv ?? null, fl: d.fl ?? null } } });
      await patch(r, { ok: 1, rv: 1, fl: null });
      L = await sensitiveLists(true); await refreshRow(r.key);
    });
    flash(scope === 'domain' ? `${site} is marked not sensitive` : 'This link is marked not sensitive');
  });
  const cover = (r, j) => (b) => run(b, async () => {
    if (!(await coverSite((r.data || {}).h))) return;
    await working(b, async () => {
      if ((r.data || {}).ok) await patch(r, { ok: null });
      if (j.url && L.safe.has(sensKey(j.url))) await call('/admin/lists', { op: 'unclear', key: sensKey(j.url) });
      L = await sensitiveLists(true); await refreshRow(r.key);
    });
  });
  const spec = (r, api) => {
    const d = r.data || {}, j = judge(r), covered = !!j.flags || j.graphic;
    return { kicker: d.h || 'Shared page', badge: covered ? iconBadge('eyeoff') : favicon(d.f, d.h || d.t), shownBadge: covered ? () => favicon(d.f, d.h || d.t) : null, title: d.t || d.h || '(no title)', sub: d.s && d.s !== d.h ? d.s : '',
      stage: mediaStage(r.key, d, j),
      chips: [[d.ty || 'website'], d.l ? [d.l] : null, j.adult ? ['Adult', 'warn'] : null, j.flags.includes('v') ? ['Violence', 'warn'] : null, j.cleared ? ['Cleared', 'good'] : d.rv ? ['Reviewed', 'good'] : null, d.w ? ['No page text', 'bad'] : null],
      stats: [['Updated', when(r.updated_at)], ['Quality', d.q ?? '-'], ['Retries', d.n || 0]],
      sections: [{ title: 'Why it is marked', tags: j.reasons }, j.url ? null : { note: 'The shared list keeps no link address for this page. "Fetch again" asks you to paste it and checks it against the record.' }, ...recordSections(r.key, r, j)].filter(Boolean),
      actions: [
        covered && !d.rv && !j.listed ? { label: 'Keep covered', icon: 'lock', run: (b) => run(b, () => working(b, async () => { await patch(r, { rv: 1 }); await refreshRow(r.key); flash('Marked as reviewed'); })) } : null,
        covered ? notSensitive(j.host, clear(r, j.host)) : null,
        !covered && d.h && (!j.listed || j.cleared) ? { label: 'Cover this site', icon: 'eyeoff', run: cover(r, j) } : null,
        { label: 'Fetch again', icon: 'refresh', run: (b) => fetchAgain({ row: r, key: r.key, url: j.url, graphic: j.graphic, host: d.h }, b).then((ok) => (ok ? refreshRow(r.key) : null)) },
        { label: 'Edit', icon: 'file', run: (b) => run(b, async () => { const full = await working(b, () => getFull(r.key)); if (!full) return flash('That record is gone.', true);
          const text = await askText({ title: 'Edit the record', text: 't title · d description · h site · i picture · sh screenshot · v video · c address', value: JSON.stringify(full.data, null, 2),
            check: (v) => { try { const x = JSON.parse(v); if (!x || typeof x !== 'object' || Array.isArray(x)) return 'The record must be one object { ... }.'; return JSON.stringify(x).length > 4000 ? 'Too long: a record holds 4,000 characters.' : ''; } catch (e) { return `Not valid JSON: ${e.message}`; } } });
          if (text == null) return; await working(b, async () => { await call('/admin/master', { op: 'put', key: r.key, data: JSON.parse(text) }); await refreshRow(r.key); }); flash('Saved'); }) },
        { label: 'Delete', icon: 'trash', kind: 'danger', run: (b) => run(b, async () => { const c = await askConfirm({ title: 'Delete this record?', text: 'Apps fetch the page again the next time someone saves that link.', word: 'delete', pin: true, action: 'Delete', danger: true }); if (!c) return; await working(b, () => call('/admin/master', { op: 'delete', key: r.key, confirm: c.pin })); await api.advance(); flash('Deleted'); }) }] };
  };
  table = browser({ ctx, signal: ctx.signal, load, detail: spec, rowKey: (r) => r.key, search: 'Search title, site or key', empty: ['db', 'No records'], sort: { key: 'updated', dir: 'desc' },
    tools: [iconBtn('download', 'Download all (encrypted)', (e) => exportSharedPages(e.currentTarget)), imp, file],
    columns: [{ key: 'title', label: 'Title', sort: true, phone: 'title', render: (r) => (judge(r).flags && !isShown(r.key) ? coveredCell() : (r.data && r.data.t) || '(no title)') },
      { key: 'site', label: 'Site', sort: true, mono: true, phone: 'sub', render: (r) => (r.data && (r.data.h || r.data.s)) || '' },
      { key: 'type', label: 'Type', phone: 'end', render: (r) => (judge(r).flags ? tag(judge(r).flags.includes('a') ? 'adult' : 'violence', 'warn') : tag((r.data && r.data.ty) || 'website')) },
      { key: 'updated', label: 'Updated', sort: true, num: true, render: (r) => when(r.updated_at) }] });
  onShownChange(() => table.repaint());
  onMediaTimerChange(() => table.repaint());
  return table;
}

export function audit(ctx) {
  const load = async ({ page, size, q, sort, dir }) => { const r = await call('/admin/audit', { page, size, q, sort, dir }); return { rows: r.rows, total: r.total }; };
  return browser({ ctx, signal: ctx.signal, load, rowKey: (a) => a.id, search: 'Search action or e-mail', empty: ['clock', 'Nothing changed yet'], sort: { key: 'at', dir: 'desc' },
    columns: [{ key: 'action', label: 'Action', sort: true, mono: true, phone: 'title' }, { key: 'email', label: 'Who', sort: true, phone: 'sub', render: (a) => a.name || masked(a.email) || a.user_id }, { key: 'at', label: 'When', sort: true, num: true, render: (a) => when(a.at) }],
    detail: (a) => ({ kicker: 'Audit entry', badge: iconBadge('clock'), title: a.action, sub: a.name || masked(a.email) || a.user_id,
      sections: [{ title: 'Who', rows: [['Name', a.name, { wide: true }], ['E-mail', a.email ? emailNode(a.email) : '', { wide: true }], ['Account id', a.user_id, { copy: true, wide: true }]] }, { title: 'When', rows: [['Date', day(a.at), { wide: true }]] }, { title: 'Detail', code: a.detail && Object.keys(a.detail).length ? JSON.stringify(a.detail, null, 2) : '' }] }) });
}

/* ============================================================================================================== people */
const state = (u) => (u.disabled ? ['bad', 'Disabled'] : u.deleteAt ? ['warn', 'Being deleted'] : ['good', 'Active']);
export function accounts(ctx) {
  const load = async ({ page, size, q, sort, dir }) => { const r = await call('/admin/users', { page, size, q, sort, dir }); return { rows: r.users, total: r.total }; };
  const card = accountCard(ctx);
  return browser({ ctx, signal: ctx.signal, load, cls: 'is-people', warm: card.warm, rowKey: (u) => u.uid, search: 'Search by name or e-mail', empty: ['users', 'No accounts match'], sort: { key: 'seen', dir: 'desc' },
    columns: [{ key: 'email', label: 'Account', sort: true, phone: 'title', render: (u) => personCell(u) },
      { key: 'state', label: 'Status', phone: 'end', render: (u) => tag(state(u)[1], state(u)[0]) },
      { key: 'seen', label: 'Last seen', sort: true, phone: 'sub', render: (u) => when(u.seen) || '-' },
      { key: 'created', label: 'Joined', sort: true, render: (u) => date(u.created) }],
    detail: (u, api) => card(u, api, { row: u }) });
}

/* v2.7.6 (owner): an admin's column is about access; their library belongs to People > Accounts. */
const ROLE_CAN = { moderator: ['Reports', 'Sensitive lists', 'Shared pages'], admin: ['Everything a moderator can', 'Accounts', 'Defaults and notices', 'Audit log and backup', 'Add moderators'], owner: ['Everything an admin can', 'Add and remove admins', 'Change levels'] };
export function team(ctx) {
  const isOwner = ctx.me.level === 'owner'; let table = null, you = '';
  const load = async () => { const r = await call('/admin/team'); you = r.you; return { rows: r.team }; };
  const add = h('button', { type: 'button', class: 'adm-btn is-main adm-add', 'aria-label': 'Add admin', title: 'Add admin' }, ic('plus', 16), h('span', { text: 'Add admin' }));
  add.addEventListener('click', async () => {
    const v = await askFields({ title: 'Give admin access', text: 'They must have signed in to Linkivo once, and they need their own admin PIN.', fields: [{ name: 'email', label: 'E-mail', type: 'email', placeholder: 'name@example.com' }, { name: 'level', label: 'Level', options: [['moderator', 'Moderator: reports, lists, shared pages'], ...(isOwner ? [['admin', 'Admin: also settings, accounts, team']] : [])] }], pin: true, action: 'Add' });
    if (v) await run(add, async () => { await call('/admin/team', { op: 'add', email: v.email, level: v.level, confirm: v.pin }); flash('Added'); await table.refresh(); });
  });
  table = browser({ ctx, signal: ctx.signal, client: true, load, cls: 'is-people', rowKey: (m) => m.uid, search: 'Search team', empty: ['users', 'No team'], tools: [add], sort: { key: 'since', dir: 'asc' }, match: (m, q) => !q || `${m.name || ''} ${m.email || m.uid}`.toLowerCase().includes(q),
    columns: [{ key: 'email', label: 'Person', sort: true, phone: 'title', value: (m) => m.name || m.email || m.uid, render: (m) => personCell(m) }, { key: 'level', label: 'Job', sort: true, phone: 'end', render: (m) => tag(m.level, m.level === 'owner' ? 'good' : '') }, { key: 'since', label: 'Since', sort: true, phone: 'sub', render: (m) => date(m.since) }],
    detail: (m, api) => {
      const mine = m.uid === you, can = !mine && m.level !== 'owner' && (isOwner || m.level === 'moderator'), name = m.name || masked(m.email) || m.uid, acts = [];
      if (can && isOwner) { const to = m.level === 'admin' ? 'moderator' : 'admin'; acts.push({ label: `Make ${to}`, icon: 'key', run: (b) => run(b, async () => { const c = await askConfirm({ title: `${name} becomes ${to}?`, text: `They get: ${ROLE_CAN[to].join(', ')}.`, pin: true, action: 'Change role' }); if (!c) return; await call('/admin/team', { op: 'level', uid: m.uid, level: to, confirm: c.pin }); flash('Role changed'); await api.reload(); }) }); }
      if (m.email) acts.push({ label: 'Write e-mail', icon: 'mega', run: () => location.assign(`mailto:${m.email}`) });
      if (can) acts.push({ label: 'Remove access', icon: 'trash', kind: 'danger', run: (b) => run(b, async () => { const c = await askConfirm({ title: 'Remove this admin?', text: `${name} loses access at once.`, word: 'remove', pin: true, action: 'Remove', danger: true }); if (!c) return; await call('/admin/team', { op: 'remove', uid: m.uid, confirm: c.pin }); flash('Removed'); await api.advance(); }) });
      return { kicker: mine ? 'You' : 'Admin', big: true, badge: avatar(m.photo, m.name || m.email, { big: true }), title: name, sub: m.email ? emailNode(m.email) : '',
        chips: [[m.level, m.level === 'owner' ? 'good' : '']],
        sections: [{ title: 'Admin access', rows: [['Level', m.level], ['Since', day(m.since)], ['Last seen', day(m.seen), { wide: true }]] },
          { title: 'What this role can do', tags: ROLE_CAN[m.level] || [] },
          { fold: { label: 'Account', rows: [['Account id', m.uid, { copy: true, wide: true }]] } },
          { note: 'An admin is in the Firebase list and the Supabase list; this panel keeps both in step.' }],
        actions: acts };
    } });
  return table;
}
