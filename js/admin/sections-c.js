/**
 * Linkivo — js/admin/sections-c.js  (v2.7.2)
 * Purpose: Team, Audit log, Backup and Testing (the metadata tester and the service check moved here from Settings).
 */
import { h } from '../core/dom.js';
import { call, downloadJson, getJson, metaTest } from './api.js';
import { pageHead, btn, field, tag, emptyNote, when, flash, run, askConfirm } from './kit.js';

/* ---------------------------------------------------------------- team */
export async function team({ me }) {
  const r = await call('/admin/team'), list = h('div', { class: 'adm-rows' }), isOwner = me.level === 'owner';
  const reload = () => { location.hash = '#/team'; window.dispatchEvent(new HashChangeEvent('hashchange')); };
  for (const m of r.team) {
    const mine = m.uid === r.you, canTouch = !mine && m.level !== 'owner' && (isOwner || m.level === 'moderator'), acts = [];
    if (canTouch && isOwner) acts.push(btn(m.level === 'admin' ? 'Make moderator' : 'Make admin', { onClick: async () => { const c = await askConfirm({ title: 'Change this level?', text: m.email || m.uid, pin: true, action: 'Change' }); if (c && (await run(null, () => call('/admin/team', { op: 'level', uid: m.uid, level: m.level === 'admin' ? 'moderator' : 'admin', confirm: c.pin }), 'Level changed')) !== undefined) reload(); } }));
    if (canTouch) acts.push(btn('Remove', { kind: 'quiet', onClick: async () => { const c = await askConfirm({ title: 'Remove this admin?', text: `${m.email || m.uid} loses access at once, in both lists.`, word: 'remove', pin: true, action: 'Remove', danger: true }); if (c && (await run(null, () => call('/admin/team', { op: 'remove', uid: m.uid, confirm: c.pin }), 'Removed')) !== undefined) reload(); } }));
    list.append(h('div', { class: 'adm-row' }, h('div', { class: 'adm-row-top' }, h('div', { class: 'adm-row-main' }, h('b', { text: m.email || m.uid }), h('span', { class: 'adm-mono', text: `since ${when(m.since)}${mine ? ' · you' : ''}` })), h('div', { class: 'adm-acts' }, tag(m.level, m.level === 'owner' ? 'good' : ''), ...acts))));
  }
  const email = h('input', { class: 'adm-in', type: 'email', placeholder: 'name@example.com', autocomplete: 'off', 'aria-label': 'E-mail of the account to add' }), level = h('select', { class: 'adm-sel', 'aria-label': 'Level' }, h('option', { value: 'moderator', text: 'Moderator: reports, lists, metadata' }), ...(isOwner ? [h('option', { value: 'admin', text: 'Admin: also settings, accounts, team' })] : []));
  const add = btn('Add', { kind: 'main', onClick: async () => { const c = await askConfirm({ title: 'Give admin access?', text: `${email.value.trim()} as ${level.value}. They also need their own admin PIN.`, pin: true, action: 'Add' }); if (c && (await run(add, () => call('/admin/team', { op: 'add', email: email.value.trim(), level: level.value, confirm: c.pin }), 'Added')) !== undefined) reload(); } });
  return [pageHead('Team', 'Who can use this panel', 'An admin must be in the Firebase list and the Supabase list. This page keeps both in step.'), list,
    h('h2', { class: 'adm-h2', text: 'Add someone' }), h('p', { class: 'adm-lede', text: 'They must have signed in to Linkivo once.' }), h('div', { style: 'margin-top:16px;max-width:460px' }, field('E-mail', email), field('Level', level), add)];
}

/* ---------------------------------------------------------------- audit */
export async function audit() {
  const list = h('div', { class: 'adm-rows' }), more = btn('More', { kind: 'quiet' }); let page = 0;
  const load = async () => {
    const r = await call('/admin/audit', { page });
    for (const a of r.rows) { const d = a.detail && Object.keys(a.detail).length ? JSON.stringify(a.detail) : ''; list.append(h('div', { class: 'adm-row' }, h('div', { class: 'adm-row-top' }, h('div', { class: 'adm-row-main' }, h('b', { text: a.action }), h('span', { class: 'adm-mono', text: `${a.email || a.user_id} · ${when(a.at)}` }), d ? h('span', { class: 'adm-mono', text: d }) : null)))); }
    if (page === 0 && !r.rows.length) list.append(emptyNote('Nothing has been changed yet.')); more.hidden = !r.more; page += 1;
  };
  more.addEventListener('click', () => run(more, load)); await load();
  return [pageHead('Audit log', 'What was changed', 'Every change made in this panel, newest first. The last 500 are kept.'), list, h('p', {}, more)];
}

/* ---------------------------------------------------------------- backup */
export async function backup() {
  const go = btn('Download backup', { kind: 'main', onClick: () => run(go, async () => {
    const { backup: b } = await call('/admin/backup'); b.metadata = [];
    for (let p = 0; p < 60; p++) { const r = await call('/admin/master', { op: 'export', page: p }); b.metadata.push(...r.rows.map((x) => ({ key: x.key, data: x.data }))); if (!r.more) break; }
    downloadJson(`linkivo-admin-backup-${new Date().toISOString().slice(0, 10)}.json`, b);
  }, 'Backup downloaded') });
  return [pageHead('Backup', 'Keep a copy of the shared data', 'The free database has no automatic backups. Download this now and then and keep it somewhere safe.'),
    h('p', { class: 'adm-note', text: 'Included: settings defaults and locks, notices, sensitive lists, the shared “not sensitive” list, shared metadata, the admin team and the audit log. Not included, on purpose: anyone’s links, folders or locked data. People keep their own copy with Export.' }), go];
}

/* ---------------------------------------------------------------- testing */
export async function testing() {
  const url = h('input', { class: 'adm-in', type: 'url', placeholder: 'https://example.com/page', 'aria-label': 'Address to test', inputmode: 'url', autocomplete: 'off' });
  const engine = h('select', { class: 'adm-sel', 'aria-label': 'Which engines run' }, ...[['full', 'All engines'], ['cf', 'Worker only'], ['gas', 'Apps Script only'], ['hybrid', 'Worker then Apps Script']].map(([v, l]) => h('option', { value: v, text: l })));
  const fresh = h('input', { type: 'checkbox' }), out = h('div'), status = h('div');
  const go = btn('Test', { kind: 'main', onClick: () => run(go, async () => {
    const u = url.value.trim(); if (!u) return flash('Type an address first.', true);
    out.replaceChildren(emptyNote('Testing...')); const r = await metaTest(u, { engine: engine.value, noCache: fresh.checked }), x = (r.results || [])[0] || {};
    out.replaceChildren(h('div', { class: 'adm-rows' }, ...[['Title', x.title], ['Description', x.desc], ['Keywords', x.kw], ['Site', x.site], ['Image', x.image], ['Icon', x.favicon], ['Type', x.type], ['Engine', `${x.engine || ''} · ${x.ms ?? ''} ms`]].map(([k, v]) => h('div', { class: 'adm-row' }, h('span', { class: 'adm-mono', text: k }), h('b', { text: String(v || '-') })))),
      h('h2', { class: 'adm-h2', text: 'Engines tried' }), h('code', { class: 'adm-code', text: (x.log || []).map((l) => `${l.ok ? 'ok  ' : 'fail'}  ${l.engine}  ${l.ms ?? ''}ms  ${l.error || ''}`).join('\n') || 'No engine log.' }));
  }) });
  const check = btn('Check the services', { onClick: () => run(check, async () => { status.replaceChildren(h('code', { class: 'adm-code', text: JSON.stringify(await getJson('/health?check=1'), null, 2) })); }) });
  return [pageHead('Testing', 'Try the machinery', 'Fetch a page the way the app does and see which engine answered. These tests read pages only; they never touch anyone’s account.'),
    h('div', { style: 'max-width:640px' }, field('Address', url), h('div', { class: 'adm-two' }, field('Engines', engine), h('label', { class: 'adm-lock', style: 'align-self:end;font-size:15px;color:var(--text)' }, fresh, 'Ignore the shared cache')), go), out,
    h('h2', { class: 'adm-h2', text: 'Service check' }), h('p', { class: 'adm-lede', text: 'Shows what the Worker has set up and whether Google, the database and the Apps Script answer. Never a secret value.' }), h('div', { style: 'margin-top:16px' }, check), status];
}
