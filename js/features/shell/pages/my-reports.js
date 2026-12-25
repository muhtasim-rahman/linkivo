/**
 * Linkivo — js/features/shell/pages/my-reports.js  (v2.7.5)
 * Purpose: the Profile row "My reports" and its popup (owner): every report this person sent, what became of it, and small icon actions: preview (when the link is in
 *          the library), open in a new tab, cancel (while it still waits). The account's list comes from the Worker (/reports/mine); a guest sees this device's.
 * API: mergeReports(server | null, local, account) -> [{ key, state, t, c, o, m, u, ts }]   (pure, tested)
 *      stateLabel(report) -> [text, kind]      myReportsRow({ engine, router, guest }) -> { el, refresh() }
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
export function stateLabel(r) {
  if (r.state === 'waiting') return ['Waiting', 'wait'];
  if (r.state === 'safe') return [r.t === 'n' ? 'Accepted' : 'Kept visible', r.t === 'n' ? 'good' : ''];
  if (r.state === 'blur') return ['Accepted', 'good'];
  if (r.state === 'dismiss') return ['Closed', ''];
  return ['On this device', ''];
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
  const act = (name, label, onClick, href = null) => h(href ? 'a' : 'button', { class: 'pf2-rep-b', 'aria-label': label, 'data-tip': label, ...(href ? { href, target: '_blank', rel: 'noopener noreferrer nofollow' } : { type: 'button', on: { click: onClick } }) }, icon(name, { size: 18 }));
  function item(r) {
    const link = linkOf(r), [text, kind] = stateLabel(r);
    let host = ''; try { host = new URL(r.u).hostname.replace(/^www\./, ''); } catch { /* an old report without an address */ }
    return h('li', { class: 'pf2-rep' },
      h('div', { class: 'pf2-rep-tx' }, h('strong', { text: (link && link.title) || host || 'A link' }), r.u ? h('span', { class: 'pf2-rep-u', text: r.u.replace(/^https?:\/\//, '') }) : null,
        h('span', { class: 'pf2-rep-m' }, h('em', { class: ['pf2-rep-s', kind && `is-${kind}`], text }), h('span', { text: [r.t === 'n' ? 'Not sensitive' : 'Sensitive', r.c === 'other' && r.o ? r.o : WHY[r.c] || '', r.ts ? relativeTime(r.ts) : ''].filter(Boolean).join(' · ') }))),
      h('div', { class: 'pf2-rep-a' },
        link ? act('eye', 'Preview', () => { sheet?.close(); router.navigate(`/link/${encodeURIComponent(link.id)}`); }) : null,
        /^https?:\/\//i.test(r.u) ? act('external', 'Open in a new tab', null, r.u) : null,
        r.state === 'waiting' || r.state === 'local' ? act('undo', 'Cancel report', async (e) => {
          const b = e.currentTarget; b.disabled = true;
          await undoReport({ link: link || { url: r.u }, adapter: engine?.adapter || null, uid: engine?.uid || '' });
          list = list.filter((x) => x.key !== r.key); paintCount(); paint(); toast('Report cancelled.');
        }) : null));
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
