/**
 * Linkivo — js/features/shell/pages/my-reports.js  (v2.7.5; v2.7.7)
 * Purpose: the Profile row "My reports" and its popup (owner). v2.7.7: one card per report: what it is about, what you said, what an admin did about it (in words), and named
 *          buttons: Preview (when the link is in your library), Open (new tab), Cancel report (while nobody has decided). The account's list comes from the Worker (/reports/mine),
 *          which keeps a decision for 30 days; a guest sees this device's list.
 * API: mergeReports(server | null, local, account) -> [{ key, state, t, c, o, m, u, ts }]   (pure, tested)
 *      stateLabel(report, now?) -> [text, kind, explanation, icon]      myReportsRow({ engine, router, guest }) -> { el, refresh() }
 */
import { h } from '../../../core/dom.js';
import { icon } from '../../../ui/icons.js';
import { openSheet } from '../../../ui/sheet.js';
import { toast } from '../../../ui/toast.js';
import { relativeTime } from '../../../core/format.js';
import { securePost } from '../../../core/worker-client.js';
import { localReports, undoReport } from '../../../core/sensitive-reports.js';

const WHY = { adult: 'Adult content', violence: 'Violence', hate: 'Hate', other: 'Other', mistake: 'Wrong mark', news: 'News or education', safe: 'It is safe' };

/** The server is the truth for an account; a report only this device knows says so instead of pretending to wait. */
export function mergeReports(server, local, account) {
  const out = new Map((server || []).map((r) => [r.key, { ...r }]));
  for (const l of local || []) {
    const have = out.get(l.key);
    if (have) { if (!have.u && l.u) have.u = l.u; continue; }
    out.set(l.key, { key: l.key, t: l.t, c: l.c, o: l.o || '', m: l.m || '', u: l.u || '', ts: l.ts || 0, state: account && server ? 'local' : 'waiting' });
  }
  return [...out.values()].sort((a, b) => (b.ts || 0) - (a.ts || 0));
}
/** v2.7.7 (owner: "show what the admin did"): a short name, a colour, a full sentence and an icon. Pure. */
export function stateLabel(r, now = Date.now()) {
  const safeSaid = r.t === 'n';
  if (r.state === 'waiting') return ['Waiting', 'wait', 'No admin has looked at it yet.', 'clock'];
  if (r.state === 'safe') return safeSaid ? ['Accepted', 'good', 'An admin marked it not sensitive. It is shown normally for everyone.', 'check']
    : ['Not changed', '', 'An admin decided it is not sensitive, so it stays visible.', 'eye'];
  if (r.state === 'blur') return safeSaid ? ['Not accepted', '', 'An admin kept this site covered for everyone.', 'eye-off']
    : ['Accepted', 'good', 'An admin covered this site: it is blurred for everyone.', 'check'];
  if (r.state === 'dismiss') return ['Closed', '', 'An admin closed it without changing anything.', 'check'];
  if (r.state === 'local' && r.ts && now - r.ts > 30 * 864e5) return ['Closed', '', 'It is no longer in the waiting list. Decisions are shown for 30 days.', 'check'];
  return ['On this device', '', 'Kept on this device only.', 'flag'];
}

export function myReportsRow({ engine, router, guest = false }) {
  const count = h('span', { class: 'pf2-kv-v', text: '' });
  const el = h('button', { type: 'button', class: 'pf2-kv is-link pf2-reports', 'aria-haspopup': 'dialog', on: { click: () => open() } },
    h('span', { class: 'pf2-kv-ic', 'aria-hidden': 'true' }, icon('flag', { size: 18 })), h('span', { class: 'pf2-kv-k', text: 'My reports' }), count);
  let list = mergeReports(null, localReports(), !guest), sheet = null, box = null;
  const paintCount = () => { count.replaceChildren(list.length ? String(list.length) : 'None', icon('chevron-right', { size: 18 })); };
  async function refresh() {
    let server = null;
    if (!guest && (typeof navigator === 'undefined' || navigator.onLine !== false)) { try { server = (await securePost('/reports/mine')).reports; } catch { /* offline or an older Worker: this device's list */ } }
    list = mergeReports(server, localReports(), !guest); paintCount(); paint();
  }
  const linkOf = (r) => (engine && r.u ? engine.findByUrl(r.u) : null);
  const action = (name, label, onClick, { href = null, kind = '' } = {}) => h(href ? 'a' : 'button', { class: ['pf2-rep-b', kind && `is-${kind}`], ...(href ? { href, target: '_blank', rel: 'noopener noreferrer nofollow' } : { type: 'button', on: { click: onClick } }) }, icon(name, { size: 18 }), h('span', { text: label }));
  async function cancel(r, link, button) {
    button.disabled = true;
    const res = await undoReport({ link: link || (r.u ? { url: r.u } : null), key: r.key, adapter: engine?.adapter || null, uid: engine?.uid || '' });
    if (!res.undone || (!guest && !res.sent && r.state === 'waiting')) { button.disabled = false; toast('Could not cancel it. Check the connection and try again.', { type: 'error' }); refresh(); return; }
    list = list.filter((x) => x.key !== r.key); paintCount(); paint(); toast('Report cancelled.');
  }
  function item(r) {
    const link = linkOf(r), [text, kind, why, mark] = stateLabel(r), web = /^https?:\/\//i.test(r.u);
    let host = ''; try { host = new URL(r.u).hostname.replace(/^www\./, ''); } catch { /* an old report without an address */ }
    const title = (link && link.title) || host || 'A link', open = r.state === 'waiting' || (r.state === 'local' && text !== 'Closed');
    const acts = [
      link ? action('eye', 'Preview', () => { sheet?.close(); router.navigate(`/link/${encodeURIComponent(link.id)}`); }) : null,
      web ? action('external', 'Open', null, { href: r.u }) : null,
      open ? action('undo', 'Cancel report', (e) => cancel(r, link, e.currentTarget), { kind: 'cancel' }) : null
    ].filter(Boolean);
    return h('li', { class: 'pf2-rep' },
      h('div', { class: 'pf2-rep-top' }, h('span', { class: 'pf2-rep-av', 'aria-hidden': 'true', text: (host || title).charAt(0).toUpperCase() }),
        h('div', { class: 'pf2-rep-tx' }, h('strong', { text: title }), h('span', { class: 'pf2-rep-u', text: r.u ? r.u.replace(/^https?:\/\//, '') : 'No address was kept' }))),
      h('p', { class: 'pf2-rep-said' }, h('span', { text: 'You said ' }), h('b', { text: r.t === 'n' ? 'Not sensitive' : 'Sensitive' }),
        h('span', { text: [r.c === 'other' && r.o ? r.o : WHY[r.c] || '', r.ts ? relativeTime(r.ts) : ''].filter(Boolean).map((x) => ` · ${x}`).join('') })),
      r.m ? h('p', { class: 'pf2-rep-msg', text: r.m }) : null,
      h('div', { class: ['pf2-rep-st', kind && `is-${kind}`] }, icon(mark, { size: 18 }), h('div', null, h('b', { text }), h('span', { text: why }))),
      acts.length ? h('div', { class: 'pf2-rep-a' }, ...acts) : null);
  }
  function paint() {
    if (!box) return;
    box.replaceChildren(list.length ? h('ul', { class: 'pf2-reps' }, ...list.map(item)) : h('p', { class: 'pf2-empty', text: 'You have not reported anything. A link is reported from its preview.' }));
  }
  function open() {
    box = h('div', { class: 'pf2-reps-box' }); paint();
    sheet = openSheet({ title: 'My reports', body: box, onClose: () => { box = null; sheet = null; } });
    refresh();
  }
  paintCount();
  return { el, refresh };
}
