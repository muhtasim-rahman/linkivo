/**
 * Linkivo — js/admin/views.js  (v2.7.3; v2.7.4: table.js + panel.js, server paging and sorting; v2.7.7: backup moved to backup.js)
 * Purpose: every LIST of the panel: reports, sensitive lists, shared pages, audit log, accounts and team. Each is one browser() spec and one details spec.
 *          (The overview is dashboard.js, the setting forms are control.js, the testing tools testing.js, export / import backup.js.) Never anyone's links, folders or locked data.
 *          v2.7.5: one record view (record.js) for shared pages and reports, a Reviewed list with 7 days to undo, the account details of account.js, the PIN before any download.
 *          v2.7.7 (owner): "Not sensitive" clears that ONE link; its arrow also offers the whole domain with all paths. Every decision for everyone asks first, at once.
 *          v2.7.8 (owner): moderation rebuilt: Sensitive / Safe rules for a link, a site or a word (Data > Rules), many added at once. Reviewed rows have an icon-only Undo; Accounts has an even four-column table.
 * API: reports(ctx)  lists(ctx)  metadata(ctx)  audit(ctx)  accounts(ctx)  team(ctx) -> { el, refresh(), reopen() }      coveringEntries(domains, host)  siteOf(text)   (pure, tested)
 */
import { h } from '../core/dom.js';
import { sensKey } from '../core/sensitive-lists.js';
import { metaKey } from '../core/meta-key.js';
import { scopeChoices } from '../core/site-scope.js';
import { openDialog } from './overlay.js';
import { hostOf } from '../core/url-tools.js';
import { call } from './api.js';
import { tag, when, fmt, flash, run, working, askConfirm, askText, askFields, iconBtn, btn, guarded } from './kit.js';
import { avatar, emailNode, idNode, masked, personCell } from './people.js';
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

/* ---- v2.7.8 (owner: moderation rebuilt): two verdicts only, Sensitive and Safe. A rule is about a link, a site or a word; the panel judges exactly like the app. */
let listsAt = 0, listsData = null;
export async function sensitiveLists(force = false) {
  if (!force && listsData && Date.now() - listsAt < 120000) return listsData;
  const d = await call('/admin/lists');
  let rows = []; try { rows = (await call('/admin/lists', { op: 'cleared' })).cleared || []; } catch (e) { if (e.code !== 'not_ready') throw e; }
  const blur = new Set(d.blur || []), safe = new Set(d.safe || []), addr = new Map();
  for (const r of rows) if (r.url && (blur.has(r.key) || safe.has(r.key))) addr.set(await metaKey(r.url), r.url);   // a page without a stored address still finds its rule
  listsAt = Date.now();
  listsData = { domains: d.domains || [], words: d.words || [], allow: d.allow || [], blur, safe, rows, addr, why: makeWhy(d) };
  return listsData;
}

const UNDO_NOTE = 'You can undo this under Reports > Reviewed for 30 days.';
const b_ = (text) => h('b', { text });
const markedText = (verdict, c) => (c.scope === 'link' ? `This link is marked ${verdict}` : `${c.site} is marked ${verdict}`);
function confirmMark(verdict, c) {
  const S = verdict === 'sensitive', link = c.scope === 'link';
  return askConfirm({ title: link ? `Mark this link ${verdict}?` : `Mark ${c.site} ${verdict}?`, action: S ? 'Mark sensitive' : 'Mark safe', text: [
    h('p', {}, b_(link ? 'Only this address' : `Every link on ${c.site} and its subdomains`), S ? ' is blurred for everyone.' : ' is shown without blur for everyone.'),
    link ? null : h('p', { text: `A domain above ${c.site} does not change. Older rules for names under it are replaced.` }),
    h('p', { text: UNDO_NOTE })].filter(Boolean) });
}
/** The two buttons every page shows: a press marks this link; the arrow offers link, subdomain or whole domain. */
function markButtons(address, go) {
  const choices = scopeChoices(address);
  return [['sensitive', 'Mark sensitive', 'eyeoff'], ['safe', 'Mark safe', 'check']].map(([verdict, label, icon]) => ({ label, icon, run: (b) => go(b, verdict, choices[0]),
    menu: choices.length > 1 ? choices.map((c) => ({ label: c.label, hint: c.hint, icon: c.scope === 'link' ? 'link' : 'globe', run: (b) => go(b, verdict, c) })) : null }));
}
const statusChip = (j) => (j.sensitive ? ['Sensitive', 'warn'] : ['Safe', 'good']);
const whySection = (j) => ({ title: j.sensitive ? 'Why it is sensitive' : 'Why it is safe', tags: j.reasons.length ? j.reasons : ['Nothing marks it'] });

/* ============================================================================================================ moderate */
const DECIDED = { safe: ['Marked safe', 'good'], blur: ['Marked sensitive', 'warn'], dismiss: ['Dismissed', ''] };
/** What "Undo" brings back, in bold, so the admin is sure before pressing it. */
function undoText(g) {
  const r = g.restores || { rules: g.action !== 'dismiss', removes: [], back: { sensitive: [], safe: [] }, link: '' }, total = (g.s || 0) + (g.n || 0);
  const li = [h('li', {}, b_(`${total} report${total === 1 ? '' : 's'}`), total === 1 ? ' goes back to ' : ' go back to ', b_('Open'), '.')];
  if (!r.rules) li.push(h('li', {}, b_('No rule changes'), ': nothing changes for people using the app.'));
  else {
    if (r.site && r.removes.length) li.push(h('li', {}, 'The rule for ', b_(r.removes.map(bare).join(', ')), ' is ', b_('removed'), '.'));
    for (const [v, list] of [['Sensitive', r.back.sensitive], ['Safe', r.back.safe]]) if (list.length) li.push(h('li', {}, b_(list.map(bare).join(', ')), ' is ', b_(v), ' again.'));
    li.push(h('li', {}, 'This link: ', b_(r.link === 'safe' ? 'Safe again' : r.link === 'sensitive' ? 'Sensitive again' : 'no rule of its own'), r.link ? '.' : ' (site rules and words decide).'));
  }
  return h('ul', { class: 'adm-undo' }, ...li);
}

export function reports(ctx) {
  let L = null;
  const judge = (g) => judgeRecord(L, { data: g.page && g.page.data, url: g.url, reasons: g.reasons, key: g.page ? g.page.key : '' });
  const shown = (g) => (!g.url ? g.key : g.url.replace(/^https?:\/\//, ''));
  const load = async () => {
    const [open, l] = await Promise.all([call('/admin/reports'), sensitiveLists()]); L = l; ctx.setBadge('moderate', open.reports.length);
    let done = []; try { done = (await call('/admin/reports', { op: 'reviewed' })).reviewed || []; } catch (e) { if (e.code !== 'not_ready') throw e; }
    return { rows: [...open.reports, ...done.map((x) => ({ ...x, done: true }))] };
  };
  const send = async (g, body, text, api) => {
    const r = await call('/admin/reports', { key: g.key, url: g.url, ...body }); L = await sensitiveLists(true); await api.advance();
    flash(r.kept === false ? `${text}. It cannot be undone: run sql/v2.7/v2.7.5.sql.` : `${text}. Undo it under Reviewed within 30 days.`, r.kept === false);
  };
  const mark = (g, api) => (b, verdict, c) => run(b, async () => {
    if (!(await confirmMark(verdict, c))) return;
    await working(b, () => send(g, { action: verdict, scope: c.scope, site: c.site }, markedText(verdict, c), api));
  });
  const askUndo = async (g, b) => {
    if (!(await askConfirm({ title: 'Undo this decision?', text: undoText(g), action: 'Undo' }))) return false;
    await working(b, async () => { await call('/admin/reports', { action: 'undo', id: g.id }); L = await sensitiveLists(true); });
    flash('Undone'); return true;
  };
  const undo = (g, api) => (b) => run(b, async () => { if (await askUndo(g, b)) await api.advance(); });
  const rowUndo = (g) => { const b = iconBtn('undo', 'Undo this decision', () => run(b, async () => { if (await askUndo(g, b)) await table.refresh(); }), { kind: 'small' }); return b; };
  const detail = (g, api) => {
    const j = judge(g), data = (g.page && g.page.data) || {};
    const record = g.page ? recordSections(g.page.key, g.page, j) : [{ note: 'No page details are saved for this address yet. "Fetch again" reads them now.' }, { title: 'Page', rows: [['Site', j.host], ['Address', g.url, { link: true, copy: true, wide: true }]] }];
    const marks = markButtons(g.url, mark(g, api));
    return { kicker: g.done ? 'Reviewed report' : 'Report', badge: iconBadge('flag'), title: data.t || j.host || 'Address not sent', sub: g.url ? shown(g) : 'Only a hashed key was sent',
      stage: g.url || g.page ? mediaStage(g.page ? g.page.key : g.key, data, j) : null,
      chips: [g.done ? DECIDED[g.action] || [g.action, ''] : null, g.url ? statusChip(j) : null],
      stats: [['Said sensitive', fmt(g.s)], ['Said safe', fmt(g.n)], [g.done ? 'Decided' : 'Last', when(g.ts) || '-']],
      sections: [{ title: 'What people chose', tags: Object.entries(g.reasons || {}).map(([k, n]) => `${k}${n > 1 ? ` × ${n}` : ''}`) },
        { title: 'Messages', quotes: g.messages || [] },
        g.url ? whySection(j) : null,
        ...record,
        { title: 'Report', rows: [['Report key', g.key, { copy: true, wide: true }], ['Decided by', g.done && g.by ? emailNode(g.by) : '', { wide: true }], ['Undo until', g.done ? day(g.until) : '']] }].filter(Boolean),
      actions: g.done ? [{ label: 'Undo', icon: 'undo', run: undo(g, api) }] : [
        ...marks,
        g.url ? { label: 'Fetch again', icon: 'refresh', run: (b) => fetchAgain({ row: g.page, key: g.page ? g.page.key : '', url: j.url, graphic: j.graphic }, b).then((ok) => (ok ? api.reload() : null)) } : null,
        { label: 'Dismiss', icon: 'x', kind: 'quiet', run: (b) => run(b, () => working(b, () => send(g, { action: 'dismiss' }, 'Dismissed', api))) }] };
  };
  const state = (g) => (g.done ? ['off', 'Reviewed'] : g.s >= g.n ? ['warn', 'Mostly reported sensitive'] : ['good', 'Mostly reported safe']);
  const table = browser({ ctx, signal: ctx.signal, client: true, load, detail, cls: 'is-reports', rowKey: (g) => (g.done ? `r${g.id}` : g.key), search: 'Search address', filters: [['all', 'Open'], ['done', 'Reviewed']], empty: ['flag', 'Nothing here'], sort: { key: 'ts', dir: 'desc' },
    match: (g, q, f) => (f === 'done' ? !!g.done : !g.done) && (!q || (g.url || g.key).toLowerCase().includes(q)),
    columns: [{ key: 'st', label: '', sr: 'State', phone: 'end', render: (g) => dot(...state(g)) },
      { key: 'url', label: 'Address', sort: true, mono: true, phone: 'title', value: (g) => g.url || g.key, render: shown },
      { key: 's', label: 'Sensitive', sort: true, mid: true, value: (g) => g.s || 0 }, { key: 'n', label: 'Safe', sort: true, mid: true, value: (g) => g.n || 0 },
      { key: 'what', label: 'Result', phone: 'sub', render: (g) => (g.done ? tag(...(DECIDED[g.action] || [g.action])) : '') },
      { key: 'ts', label: 'When', sort: true, num: true, value: (g) => g.ts || 0, render: (g) => when(g.ts) },
      { key: 'act', label: '', sr: 'Undo', phone: 'act', render: (g) => (g.done ? rowUndo(g) : '') }] });
  return table;
}

/* ================================================================================================================= data */
/** One rule per line -> links (an address with a path), sites (a bare host) and words. Words can only be Sensitive. Pure, tested. */
export function parseRuleLines(text, verdict = 'sensitive') {
  const out = { links: [], sites: [], words: [], skipped: [] }, seen = new Set();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const t = raw.trim(); if (!t) continue;
    const host = siteOf(t);
    let kind = 'words', value = t.toLowerCase();
    if (host) {
      const u = new URL(/^[a-z]+:\/\//i.test(t) ? t : `https://${t}`);
      if (u.pathname !== '/' || u.search || u.hash) { kind = 'links'; value = u.href; } else { kind = 'sites'; value = host; }
    } else if (verdict === 'safe' || t.length > 78 || /:\/\//.test(t)) { kind = 'skipped'; value = t; }
    if (!seen.has(kind + value)) { seen.add(kind + value); out[kind].push(value); }
  }
  return out;
}

/** v2.7.8 (owner): many links, sites and words at once, one per line. -> { verdict, links, sites, words } | null */
function askRules() {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'adm-dlg is-editor adm-addr', 'aria-label': 'Add rules' });
    let verdict = 'sensitive', out = null;
    const ta = h('textarea', { class: 'adm-ta adm-addr-ta', rows: '7', spellcheck: 'false', 'aria-label': 'Links, sites and words, one per line', placeholder: 'https://example.com/page\nexample.com\nblog.example.com\na word' });
    const sum = h('p', { class: 'adm-addr-sum', 'aria-live': 'polite' });
    const go = btn('Add', { kind: 'main' }), no = btn('Cancel', { kind: 'quiet', onClick: () => dlg.close() });
    const update = () => {
      const p = parseRuleLines(ta.value, verdict), n = p.links.length + p.sites.length + p.words.length;
      const chip = (count, one) => (count ? tag(`${count} ${one}${count === 1 ? '' : 's'}`, one === 'skipped line' ? 'warn' : '') : null);
      sum.replaceChildren(...[chip(p.links.length, 'link'), chip(p.sites.length, 'site'), chip(p.words.length, 'word'), chip(p.skipped.length, 'skipped line')].filter(Boolean));
      go.disabled = !n; go.textContent = n ? `Add ${n}` : 'Add';
    };
    const pick = h('div', { class: 'adm-seg', role: 'radiogroup', 'aria-label': 'Mark as' }, ...[['sensitive', 'Sensitive'], ['safe', 'Safe']].map(([v, l]) => h('button', { type: 'button', role: 'radio', class: 'adm-seg-b', 'aria-checked': String(v === verdict), 'aria-pressed': String(v === verdict), text: l,
      on: { click: (e) => { verdict = v; for (const x of pick.children) { const on = x === e.currentTarget; x.setAttribute('aria-checked', String(on)); x.setAttribute('aria-pressed', String(on)); } update(); } } })));
    ta.addEventListener('input', update);
    go.addEventListener('click', () => { out = { verdict, ...parseRuleLines(ta.value, verdict) }; dlg.close(); });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(out); });
    dlg.append(h('h2', { class: 'adm-dlg-t', text: 'Add rules' }), h('p', { class: 'adm-dlg-p', text: 'One per line: a full link, a site (with its subdomains) or a word. Words can only be Sensitive.' }), pick, ta, sum, h('div', { class: 'adm-dlg-row' }, no, go));
    openDialog(dlg); update(); ta.focus();
  });
}

const RULE_KIND = { link: 'Link', site: 'Site', word: 'Word' };
export function lists(ctx) {
  let table = null;
  const load = async () => {
    const d = await sensitiveLists(true);
    const site = (value, verdict) => ({ kind: 'site', verdict, value, name: bare(value) });
    const known = new Map(d.rows.map((x) => [x.key, x]));
    const link = (key, verdict) => { const x = known.get(key) || {}; return { kind: 'link', verdict, value: key, name: x.url ? x.url.replace(/^https?:\/\//, '') : key, url: x.url || '', by: x.by_email, at: x.at }; };
    return { rows: [...d.domains.map((t) => site(t, 'sensitive')), ...d.allow.map((t) => site(t, 'safe')), ...d.words.map((t) => ({ kind: 'word', verdict: 'sensitive', value: t, name: bare(t) })),
      ...[...d.blur].map((k) => link(k, 'sensitive')), ...d.rows.filter((x) => d.safe.has(x.key) && !d.blur.has(x.key)).map((x) => link(x.key, 'safe'))] };
  };
  const after = async (text, api) => { listsData = null; flash(text); if (api) await api.advance(); else await table.refresh(); };
  const add = h('button', { type: 'button', class: 'adm-btn is-main adm-add', 'aria-label': 'Add rules', title: 'Add rules' }, ic('plus', 16), h('span', { text: 'Add rules' }));
  add.addEventListener('click', async () => {
    const v = await askRules(); if (!v) return;
    await run(add, () => working(add, () => guarded('Rules are still being added.', async () => {
      const links = v.links.map((url) => ({ key: sensKey(url), url })).filter((x) => x.key);
      let done = 0;
      for (let i = 0; i === 0 || i < links.length; i += 200) {
        const part = links.slice(i, i + 200), r = await call('/admin/lists', { op: 'add', verdict: v.verdict, links: part, sites: i ? [] : v.sites, words: i ? [] : v.words });
        done += r.added.links + r.added.sites + r.added.words;
      }
      await after(`${fmt(done)} rule${done === 1 ? '' : 's'} added`);
    })));
  });
  const flip = (r, api) => (b) => run(b, async () => {
    const to = r.verdict === 'safe' ? 'sensitive' : 'safe';
    if (!(await askConfirm({ title: `Change to ${to === 'safe' ? 'Safe' : 'Sensitive'}?`, text: h('p', {}, b_(r.name), to === 'safe' ? ' is shown without blur for everyone.' : ' is blurred for everyone.'), action: 'Change' }))) return;
    await working(b, async () => { await call('/admin/lists', { op: 'add', verdict: to, ...(r.kind === 'link' ? { links: [{ key: r.value, url: r.url }] } : { sites: [r.name] }) }); await after('Changed', api); });
  });
  const remove = (r, api) => (b) => run(b, async () => {
    if (!(await askConfirm({ title: 'Remove this rule?', text: [h('p', {}, b_(r.name), ` is ${r.verdict === 'safe' ? 'Safe' : 'Sensitive'} now.`), h('p', {}, 'After removing, ', b_(r.kind === 'word' ? 'this word is no longer checked' : 'site rules and words decide again'), '.')], action: 'Remove rule', danger: true }))) return;
    await working(b, async () => { await call('/admin/lists', { op: 'remove', kind: r.kind, value: r.value }); await after('Rule removed', api); });
  });
  const verdictTag = (r) => tag(r.verdict === 'safe' ? 'Safe' : 'Sensitive', r.verdict === 'safe' ? 'good' : 'warn');
  table = browser({ ctx, signal: ctx.signal, client: true, load, rowKey: (r) => r.kind + r.verdict + r.value, search: 'Search rules', filters: [['all', 'All'], ['sensitive', 'Sensitive'], ['safe', 'Safe'], ['word', 'Words']], empty: ['eyeoff', 'No rules'], tools: [add], sort: { key: 'name', dir: 'asc' },
    match: (r, q, f) => (f === 'all' || (f === 'word' ? r.kind === 'word' : r.verdict === f)) && (!q || r.name.toLowerCase().includes(q)),
    columns: [{ key: 'name', label: 'Rule for', sort: true, mono: true, phone: 'title' }, { key: 'verdict', label: 'Verdict', sort: true, phone: 'end', render: verdictTag }, { key: 'kind', label: 'Applies to', sort: true, phone: 'sub', render: (r) => RULE_KIND[r.kind] }],
    detail: (r, api) => ({ kicker: `${RULE_KIND[r.kind]} rule`, badge: iconBadge(r.verdict === 'safe' ? 'check' : 'eyeoff'), title: r.kind === 'link' ? hostOf(r.url) || 'Address not stored' : r.name,
      sub: r.kind === 'site' ? 'This site and its subdomains, not the domain above it' : r.kind === 'word' ? 'Links with this whole word' : 'Only this one address',
      chips: [r.verdict === 'safe' ? ['Safe', 'good'] : ['Sensitive', 'warn']],
      sections: r.kind === 'link' ? [{ title: 'Link', rows: [['Address', r.url, { link: true, copy: true, wide: true }], ['By', r.by ? emailNode(r.by) : '', { wide: true }], ['When', day(r.at), { wide: true }]] }] : [],
      actions: [r.kind === 'site' || (r.kind === 'link' && r.url) ? { label: r.verdict === 'safe' ? 'Change to Sensitive' : 'Change to Safe', icon: r.verdict === 'safe' ? 'eyeoff' : 'check', run: flip(r, api) } : null, { label: 'Remove rule', icon: 'trash', kind: 'danger', run: remove(r, api) }] }) });
  return table;
}

export function metadata(ctx) {
  let L = null, table = null;
  const judge = (r) => judgeRecord(L, { data: r.data || {}, key: r.key });
  const load = async ({ page, size, q, sort, dir }) => { const [r, l] = await Promise.all([call('/admin/master', { page, size, q, sort, dir }), sensitiveLists()]); L = l; return { rows: r.rows, total: r.total }; };
  const getFull = async (key) => (await call('/admin/master', { op: 'get', key })).row;
  const patch = async (r, change) => { const full = await getFull(r.key); if (!full) throw Object.assign(new Error('gone'), { code: 'not_found' }); const data = { ...full.data, ...change }; for (const k of Object.keys(change)) if (change[k] === null) delete data[k]; await call('/admin/master', { op: 'put', key: r.key, data }); };
  /** v2.7.7 (owner: the column closed after a decision): the row is changed where it is; a new sort order comes with the next refresh. */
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
    await working(imp, () => guarded('Shared pages are still being imported.', async () => {
      let n = 0; for (const part of chunkRows(rows).chunks) n += (await call('/admin/master', { op: 'import', rows: part, confirm: c.pin })).imported;
      flash(`${fmt(n)} records imported`); await table.refresh();
    }));
  }));
  const mark = (r, j) => (b, verdict, c) => run(b, async () => {
    const d = r.data || {};
    let url = j.url;
    if (c.scope === 'link') { url = await addressFor(r.key, j); if (!url) return; } else url = url || `https://${c.site}/`;
    if (!(await confirmMark(verdict, c))) return;
    await working(b, async () => {
      await call('/admin/reports', { action: verdict, scope: c.scope, site: c.site, key: sensKey(url), url, record: { key: r.key, prev: { ok: d.ok ?? null, rv: d.rv ?? null, fl: d.fl ?? null } } });
      await patch(r, verdict === 'safe' ? { ok: 1, rv: null, fl: null } : { ok: null, rv: null });
      L = await sensitiveLists(true); await refreshRow(r.key);
    });
    flash(markedText(verdict, c));
  });
  const spec = (r, api) => {
    const d = r.data || {}, j = judge(r), covered = j.sensitive || j.graphic;
    return { kicker: d.h || 'Shared page', badge: covered ? iconBadge('eyeoff') : favicon(d.f, d.h || d.t), shownBadge: covered ? () => favicon(d.f, d.h || d.t) : null, title: d.t || d.h || '(no title)', sub: d.s && d.s !== d.h ? d.s : '',
      stage: mediaStage(r.key, d, j),
      chips: [statusChip(j), [d.ty || 'website'], d.l ? [d.l] : null, d.w ? ['No page text', 'bad'] : null],
      stats: [['Updated', when(r.updated_at)], ['Quality', d.q ?? '-'], ['Retries', d.n || 0]],
      sections: [whySection(j), j.url ? null : { note: 'No link address is kept for this page. Marking one link, or "Fetch again", asks you to paste it and checks it against the record.' }, ...recordSections(r.key, r, j)].filter(Boolean),
      actions: [
        ...markButtons(j.url || d.h, mark(r, j)),
        { label: 'Fetch again', icon: 'refresh', run: (b) => fetchAgain({ row: r, key: r.key, url: j.url, graphic: j.graphic, host: d.h }, b).then((ok) => (ok ? refreshRow(r.key) : null)) },
        { label: 'Edit', icon: 'file', run: (b) => run(b, async () => { const full = await working(b, () => getFull(r.key)); if (!full) return flash('That record is gone.', true);
          const text = await askText({ title: 'Edit the record', text: 't title · d description · h site · i picture · sh screenshot · v video', value: JSON.stringify(full.data, null, 2),
            check: (v) => { try { const x = JSON.parse(v); if (!x || typeof x !== 'object' || Array.isArray(x)) return 'The record must be one object { ... }.'; return JSON.stringify(x).length > 4000 ? 'Too long: a record holds 4,000 characters.' : ''; } catch (e) { return `Not valid JSON: ${e.message}`; } } });
          if (text == null) return; await working(b, async () => { await call('/admin/master', { op: 'put', key: r.key, data: JSON.parse(text) }); await refreshRow(r.key); }); flash('Saved'); }) },
        { label: 'Delete', icon: 'trash', kind: 'danger', run: (b) => run(b, async () => { const c = await askConfirm({ title: 'Delete this record?', text: 'Apps fetch the page again the next time someone saves that link.', word: 'delete', pin: true, action: 'Delete', danger: true }); if (!c) return; await working(b, () => call('/admin/master', { op: 'delete', key: r.key, confirm: c.pin })); await api.advance(); flash('Deleted'); }) }] };
  };
  table = browser({ ctx, signal: ctx.signal, load, detail: spec, rowKey: (r) => r.key, search: 'Search title, site or key', empty: ['db', 'No records'], sort: { key: 'updated', dir: 'desc' },
    tools: [iconBtn('download', 'Download all (encrypted)', (e) => exportSharedPages(e.currentTarget)), imp, file],
    columns: [{ key: 'title', label: 'Title', sort: true, phone: 'title', render: (r) => (judge(r).sensitive && !isShown(r.key) ? coveredCell() : (r.data && r.data.t) || '(no title)') },
      { key: 'site', label: 'Site', sort: true, mono: true, phone: 'sub', render: (r) => (r.data && (r.data.h || r.data.s)) || '' },
      { key: 'type', label: 'Type', phone: 'end', render: (r) => (judge(r).sensitive ? tag('sensitive', 'warn') : tag((r.data && r.data.ty) || 'website')) },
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
      sections: [{ title: 'Who', rows: [['Name', a.name, { wide: true }], ['E-mail', a.email ? emailNode(a.email) : '', { wide: true }], ['Account id', idNode(a.user_id), { wide: true }]] }, { title: 'When', rows: [['Date', day(a.at), { wide: true }]] }, { title: 'Detail', code: a.detail && Object.keys(a.detail).length ? JSON.stringify(a.detail, null, 2) : '' }] }) });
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
const ROLE_CAN = { moderator: ['Reports', 'Sensitive rules', 'Shared pages'], admin: ['Everything a moderator can', 'Accounts', 'Defaults and notices', 'Audit log and backup', 'Add moderators'], owner: ['Everything an admin can', 'Add and remove admins', 'Change levels'] };
export function team(ctx) {
  const isOwner = ctx.me.level === 'owner'; let table = null, you = '';
  const load = async () => { const r = await call('/admin/team'); you = r.you; return { rows: r.team }; };
  const add = h('button', { type: 'button', class: 'adm-btn is-main adm-add', 'aria-label': 'Add admin', title: 'Add admin' }, ic('plus', 16), h('span', { text: 'Add admin' }));
  add.addEventListener('click', async () => {
    const v = await askFields({ title: 'Give admin access', text: 'They must have signed in to Linkivo once, and they need their own admin PIN.', fields: [{ name: 'email', label: 'E-mail', type: 'email', placeholder: 'name@example.com' }, { name: 'level', label: 'Level', options: [['moderator', 'Moderator: reports, rules, shared pages'], ...(isOwner ? [['admin', 'Admin: also settings, accounts, team']] : [])] }], pin: true, action: 'Add' });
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
          { fold: { label: 'Account', rows: [['Account id', idNode(m.uid), { wide: true }]] } },
          { note: 'Admin access is kept in one place, the database. The Firebase list is no longer used.' }],
        actions: acts };
    } });
  return table;
}
