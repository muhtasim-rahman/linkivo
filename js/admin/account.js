/**
 * Linkivo — js/admin/account.js  (v2.7.5)
 * Purpose: one account in the details column (People > Accounts and Team): photo, the profile as the person wrote it, how they sign in, their devices, counts, and what an
 *          admin may do (password reset e-mail, sign out everywhere, disable / enable). Never a link, a folder name or anything locked.
 * API: accountCard(ctx) -> (row { uid, email, disabled?, deleteAt?, created?, seen? }, tableApi, { kicker, first, actions, row, self }) -> panel.js spec
 */
import { h } from '../core/dom.js';
import { call, say, myUid, sendReset } from './api.js';
import { when, fmt, flash, run, askConfirm } from './kit.js';

const FRESH = 60000;
const day = (v) => (v ? new Date(v).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const WAY = { 'google.com': 'Google', password: 'E-mail and password', 'github.com': 'GitHub' };
const region = typeof Intl !== 'undefined' && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const country = (cc) => { try { return cc && cc.length === 2 && region ? region.of(cc.toUpperCase()) : cc || ''; } catch { return cc; } };

function badge(photo, name) {
  const letter = () => h('span', { class: 'adm-badge is-photo', 'aria-hidden': 'true', text: (name || '?').charAt(0).toUpperCase() });
  if (!/^(https:\/\/|data:image\/)/i.test(photo || '')) return letter();
  const img = h('img', { class: 'adm-badge is-photo', src: photo, alt: '', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(letter()), { once: true });
  return img;
}
const devicesNode = (list) => (list.length ? h('ul', { class: 'adm-devs' }, ...list.map((d) => h('li', null,
  h('b', { text: d.name || [d.br, d.os].filter(Boolean).join(' on ') || 'Device' }),
  h('span', { text: [d.name ? [d.br, d.os].filter(Boolean).join(' on ') : '', d.via === 'pwa' ? 'Installed app' : 'Browser', country(d.cc)].filter(Boolean).join(' · ') }),
  h('time', { text: when(d.seen) })))) : h('p', { class: 'adm-fine', text: 'No device is listed.' }));

export function accountCard(ctx) {
  const cache = new Map();
  const read = (uid, done) => {
    const c = cache.get(uid) || {};
    if (c.loading || (c.at && Date.now() - c.at < FRESH)) return c;
    const next = { ...c, loading: true }; cache.set(uid, next);
    call('/admin/account', { uid }).then((data) => { cache.set(uid, { data, at: Date.now() }); done(); }, (e) => { cache.set(uid, { error: say(e.code), at: Date.now() }); done(); });
    return next;
  };
  return function spec(u, api, { kicker = 'Account', first = null, actions = [], row = u, self = false } = {}) {
    const c = read(u.uid, () => api.redraw(row)), d = c.data || {}, a = d.auth || {}, p = (d.user && d.user.profile) || {}, user = d.user || {}, n = d.counts || {};
    const name = p.name || a.name || '', email = a.email || user.email || u.email || '', disabled = d.user ? user.disabled || a.disabled : u.disabled;
    const ways = a.providers || [], mine = self || u.uid === myUid(), mayAct = !mine && ctx.me.level !== 'moderator' && (!d.level || (ctx.me.level === 'owner' && d.level !== 'owner'));
    const after = async (text) => { cache.delete(u.uid); flash(text); await api.reload(); api.redraw(row); };
    const act = (op, extra = {}) => call('/admin/account', { uid: u.uid, op, ...extra });
    const acts = [...actions];
    if (mayAct && c.data) {
      if (ways.includes('password') && email) acts.push({ label: 'Send password reset', icon: 'key', run: (b) => run(b, async () => { const ok = await askConfirm({ title: 'Send a password reset e-mail?', text: email, action: 'Send' }); if (ok) { await sendReset(email); flash('E-mail sent'); } }) });
      acts.push({ label: 'Sign out everywhere', icon: 'lock', run: (b) => run(b, async () => { const ok = await askConfirm({ title: 'Sign this account out everywhere?', text: 'Every device has to sign in again within an hour.', action: 'Sign out' }); if (ok) { await act('signout'); await after('Signed out'); } }) });
      acts.push(disabled ? { label: 'Enable', icon: 'check', run: (b) => run(b, async () => { await act('enable'); await after('Account enabled'); }) }
        : { label: 'Disable', icon: 'x', kind: 'danger', run: (b) => run(b, async () => { const ok = await askConfirm({ title: 'Disable this account?', text: `${email} cannot sign in until you enable it. Nothing is deleted.`, pin: true, action: 'Disable', danger: true }); if (ok) { await act('disable', { confirm: ok.pin }); await after('Account disabled'); } }) });
    }
    const about = [['Name', name], ['Headline', p.headline], ['Bio', p.bio, { wide: true }], ['Country', p.country], ['City', p.city], ['Website', p.site, { link: true, copy: true, wide: true }], ['Birthday', p.birthday], ['Pronouns', p.pronouns], ['Languages', p.languages], ['Interests', p.interests, { wide: true }]];
    return { kicker, big: true, badge: badge(p.photo || a.photo, name || email), title: name || email || u.uid, sub: name ? email : '',
      chips: [disabled ? ['Disabled', 'bad'] : u.deleteAt || user.deletion ? ['Being deleted', 'warn'] : ['Active', 'good'], d.level ? [d.level, 'good'] : null, ...ways.map((w) => [WAY[w] || w]), c.data && d.auth ? [a.verified ? 'E-mail verified' : 'E-mail not verified', a.verified ? 'good' : 'warn'] : null],
      stats: [['Links', n.links == null ? '…' : fmt(n.links)], ['Folders', n.folders == null ? '…' : fmt(n.folders)], ['Open reports', n.reports == null ? '…' : fmt(n.reports)]],
      sections: [first,
        { title: 'Account', rows: [['E-mail', email, { copy: true, wide: true }], ['Account id', u.uid, { copy: true, wide: true }], ['Joined', day(user.created_at || u.created || a.created)], ['Last sign-in', day(a.login)], ['Last seen', day(user.last_seen_at || u.seen)]] },
        c.loading && !c.data ? { note: 'Reading the profile…' } : c.error ? { note: c.error } : { title: 'Profile', rows: about, note: about.some((x) => x[1]) ? '' : 'The profile is empty.' },
        c.data ? { title: 'Devices', node: devicesNode(d.devices || []) } : null,
        { note: 'Profile details and counts only. Nobody’s links or folders, by design.' }].filter(Boolean),
      actions: acts };
  };
}
