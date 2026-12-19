/**
 * Linkivo — js/admin/sections-a.js  (v2.7.2)
 * Purpose: Overview, Accounts, Reports and Sensitive lists. Each export is `async ({ me }) -> Node[]`.
 * Reminder: the panel never shows anyone's links or folders. A report shows the cleaned address its sender chose to send, as plain text.
 */
import { h } from '../core/dom.js';
import { call } from './api.js';
import { pageHead, btn, field, tag, emptyNote, when, fmt, flash, run } from './kit.js';

const meter = (label, value, text, pct) => h('div', { class: 'adm-meter' }, h('div', { class: 'adm-meter-top' }, h('span', { text: label }), h('b', { text })), h('div', { class: ['adm-bar', pct > 80 && 'is-hot'], role: 'img', 'aria-label': `${label}: ${Math.round(pct)} percent of the free limit` }, h('i', { style: `width:${Math.min(100, pct)}%` })));

export async function home({ me }) {
  const o = await call('/admin/overview'), s = o.stats;
  const todo = [];
  if (o.reports) todo.push(h('a', { class: 'adm-todo', href: '#/reports' }, h('span', { text: `${o.reports} ${o.reports === 1 ? 'report' : 'reports'} to look at` }), h('span', { text: 'Open' })));
  if (s && s.deleting) todo.push(h('div', { class: 'adm-todo' }, h('span', { text: `${s.deleting} ${s.deleting === 1 ? 'account is' : 'accounts are'} waiting to be deleted` }), tag('automatic', 'good')));
  const out = [pageHead('Overview', 'Today', 'What needs you, and how much of the free plan is used. Counts only: nobody’s links or folders are shown here, by design.'),
    h('h2', { class: 'adm-h2', text: 'Waiting for you' }), todo.length ? h('div', { class: 'adm-rows' }, ...todo) : emptyNote('Nothing is waiting. Good.')];
  if (s) {
    out.push(h('h2', { class: 'adm-h2' }, 'The numbers', h('small', { text: `Worker ${o.version}` })),
      h('div', { class: 'adm-ledger' }, ...[['Accounts', fmt(s.users)], ['Active, 7 days', fmt(s.active7d)], ['Links', fmt(s.links)], ['Folders', fmt(s.folders)], ['Shared metadata', fmt(s.metaMaster)], ['Admins', fmt(s.admins)]].map(([l, v]) => h('div', { class: 'adm-fig' }, h('b', { text: v }), h('span', { text: l })))),
      h('h2', { class: 'adm-h2', text: 'Free plan' }),
      meter('Database', s.dbBytes, `${(s.dbBytes / 1048576).toFixed(1)} of ${Math.round(o.free.dbBytes / 1048576)} MB`, (s.dbBytes / o.free.dbBytes) * 100),
      meter('Accounts', s.users, `${fmt(s.users)} of ${fmt(o.free.users)}`, (s.users / o.free.users) * 100),
      h('p', { class: 'adm-empty', text: 'Worker requests and Firebase Hosting are counted in the Cloudflare and Firebase consoles; this panel can only see its own database.' }));
  }
  return out;
}

export async function accounts() {
  const body = h('div', { class: 'adm-rows' }), more = btn('More', { kind: 'quiet' }), find = h('input', { class: 'adm-in', type: 'search', placeholder: 'Search by e-mail', 'aria-label': 'Search accounts by e-mail' });
  let page = 0, q = '';
  const load = async (reset) => {
    if (reset) { page = 0; body.replaceChildren(); }
    const r = await call('/admin/users', { page, q });
    for (const u of r.users) body.append(h('div', { class: 'adm-row' }, h('div', { class: 'adm-row-top' }, h('div', { class: 'adm-row-main' }, h('b', { text: u.email || u.uid }), h('span', { class: 'adm-mono', text: `seen ${when(u.seen)} · joined ${when(u.created)}` })),
      u.disabled ? tag('disabled', 'bad') : u.deleteAt ? tag('deleting', 'warn') : tag('active', 'good'))));
    if (reset && !r.users.length) body.append(emptyNote('No accounts match.')); more.hidden = !r.more; page += 1;
  };
  more.addEventListener('click', () => run(more, () => load(false))); let t = 0;
  find.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = find.value.trim(); run(null, () => load(true)); }, 300); });
  await load(true);
  return [pageHead('Accounts', 'Accounts', 'Who has signed in, when they were last here and whether an account is being deleted. Only the e-mail and dates.'), h('div', { class: 'adm-bar-tools' }, find), body, h('p', {}, more)];
}

export async function reports({ onCount }) {
  const r = await call('/admin/reports'), list = h('div', { class: 'adm-rows' });
  const draw = () => { onCount?.(r.reports.length); if (!r.reports.length) list.replaceChildren(emptyNote('No open reports.')); };
  const act = (g, action, row, b) => run(b, async () => { await call('/admin/reports', { action, key: g.key, url: g.url }); r.reports = r.reports.filter((x) => x !== g); row.remove(); draw(); }, action === 'blur' ? 'Site added to the blur list' : action === 'safe' ? 'Marked as not sensitive for everyone' : 'Dismissed');
  for (const g of r.reports) {
    const row = h('article', { class: 'adm-row' });
    const reasons = Object.entries(g.reasons).map(([k, n]) => tag(`${k}${n > 1 ? ` ×${n}` : ''}`));
    row.append(h('div', { class: 'adm-row-top' }, h('div', { class: 'adm-row-main' }, h('span', { class: 'adm-mono', text: g.url || g.key }), h('span', { class: 'adm-mono', text: `${g.s ? `${g.s} said sensitive` : ''}${g.s && g.n ? ' · ' : ''}${g.n ? `${g.n} said not sensitive` : ''} · ${when(g.ts)}` })), h('div', { class: 'adm-acts' }, ...reasons)),
      ...g.messages.map((m) => h('p', { class: 'adm-note', text: m })),
      h('div', { class: 'adm-acts' }, btn('Not sensitive for everyone', { onClick: (e) => act(g, 'safe', row, e.currentTarget) }), g.url ? btn('Blur this site for everyone', { onClick: (e) => act(g, 'blur', row, e.currentTarget) }) : null, btn('Dismiss', { kind: 'quiet', onClick: (e) => act(g, 'dismiss', row, e.currentTarget) })));
    list.append(row);
  }
  draw();
  return [pageHead('Reports', 'Reports', 'What people sent with “Report as sensitive” or “not sensitive”. Decide once; the answer reaches everyone.'), list];
}

export async function lists() {
  const d = await call('/admin/lists'), dom = h('textarea', { class: 'adm-ta', spellcheck: 'false', 'aria-label': 'Sites to blur' }), words = h('textarea', { class: 'adm-ta', spellcheck: 'false', 'aria-label': 'Words that blur' });
  dom.value = d.domains.join('\n'); words.value = d.words.join('\n');
  const save = btn('Save lists', { kind: 'main', onClick: () => run(save, async () => { const r = await call('/admin/lists', { op: 'set', domains: dom.value.split('\n'), words: words.value.split('\n') }); dom.value = r.domains.join('\n'); words.value = r.words.join('\n'); }, 'Lists saved. Apps pick them up within half a day.') });
  return [pageHead('Sensitive lists', 'What gets blurred', 'Links to these sites, or with these words in the title or description, are blurred for everyone who has blur turned on. One entry per line.'),
    h('div', { class: 'adm-two' }, field('Sites', dom, 'For example example.com'), field('Words', words, 'A line starting with v: also matches look-alike spellings')),
    h('p', { class: 'adm-note', text: `${d.safe.length} ${d.safe.length === 1 ? 'address is' : 'addresses are'} on the shared “not sensitive” list (from reports and votes).` }), save];
}
