/**
 * Linkivo — js/admin/account.js  (v2.7.5)
 * Purpose: one account in the details column (People > Accounts): photo, the profile as the person wrote it, how they sign in, their devices, counts, and what an
 *          admin may do. Never a link, a folder name or anything locked: the counts are numbers only (v2.7.6, owner: they include the locked folders' items).
 *          v2.7.6 (owner): the photo shows a shimmer while it loads (never a letter first), the e-mail is masked until "Show", and more actions: write an e-mail, mark it
 *          verified, make moderator, clear the profile, keep an account that was about to be deleted.
 * API: accountCard(ctx) -> (row { uid, email, name?, photo?, disabled?, deleteAt?, created?, seen? }, tableApi, { kicker, row }) -> panel.js spec
 */
import { h } from '../core/dom.js';
import { call, say, myUid, sendReset } from './api.js';
import { when, fmt, flash, run, askConfirm } from './kit.js';
import { avatar, waitingAvatar, emailNode, masked } from './people.js';

const FRESH = 60000;
const day = (v) => (v ? new Date(v).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const WAY = { 'google.com': 'Google', password: 'E-mail and password', 'github.com': 'GitHub' };
const region = typeof Intl !== 'undefined' && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const country = (cc) => { try { return cc && cc.length === 2 && region ? region.of(cc.toUpperCase()) : cc || ''; } catch { return cc; } };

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
  return function spec(u, api, { kicker = 'Account', row = u } = {}) {
    const c = read(u.uid, () => api.redraw(row)), d = c.data || {}, a = d.auth || {}, p = (d.user && d.user.profile) || {}, user = d.user || {}, n = d.counts || {};
    const name = p.name || a.name || u.name || '', email = a.email || user.email || u.email || '', photo = p.photo || a.photo || u.photo || '';
    const disabled = d.user ? user.disabled || a.disabled : u.disabled, leaving = d.user ? !!user.deletion : !!u.deleteAt;
    const who = name || masked(email) || u.uid;
    const ways = a.providers || [], mine = u.uid === myUid(), isAdmin = ctx.me.level !== 'moderator', mayAct = !mine && isAdmin && (!d.level || (ctx.me.level === 'owner' && d.level !== 'owner'));
    const after = async (text) => { cache.delete(u.uid); flash(text); await api.reload(); api.redraw(row); };
    const act = (op, extra = {}) => call('/admin/account', { uid: u.uid, op, ...extra });
    /** One question beside the button, then the work. `pin` asks the admin PIN again. */
    const ask = (question, work) => (b) => run(b, async () => { const ok = await askConfirm(question); if (ok) await work(ok); });
    const acts = [];
    if (email) acts.push({ label: 'Write e-mail', icon: 'mega', run: () => location.assign(`mailto:${email}`) });
    if (mayAct && c.data) {
      if (ways.includes('password') && email) {
        acts.push({ label: 'Reset password', icon: 'key', run: ask({ title: 'Send a password reset e-mail?', text: `It goes to ${masked(email)}.`, action: 'Send' }, async () => { await sendReset(email); flash('E-mail sent'); }) });
        if (d.auth && !a.verified) acts.push({ label: 'Mark verified', icon: 'check', run: ask({ title: 'Mark the e-mail as verified?', text: `Only do this when you know ${masked(email)} really belongs to ${who}.`, action: 'Mark verified' }, async () => { await act('verify'); await after('E-mail marked as verified'); }) });
      }
      acts.push({ label: 'Sign out all', icon: 'lock', run: ask({ title: `Sign ${who} out everywhere?`, text: 'Every device has to sign in again within an hour.', action: 'Sign out' }, async () => { await act('signout'); await after('Signed out'); }) });
      if (leaving) acts.push({ label: 'Keep account', icon: 'back', run: ask({ title: `Keep ${who}?`, text: 'The planned deletion is cancelled and the account works as before.', action: 'Keep account' }, async () => { await act('keep'); await after('Deletion cancelled'); }) });
      if (!d.level && !leaving) acts.push({ label: 'Make moderator', icon: 'users', run: ask({ title: `${who} becomes a moderator?`, text: 'They can handle reports, the sensitive lists and shared pages. They need their own admin PIN.', pin: true, action: 'Make moderator' }, async (ok) => { await call('/admin/team', { op: 'add', email, level: 'moderator', confirm: ok.pin }); await after('Added as moderator'); }) });
      if (p.name || p.photo || p.bio || p.headline || p.site || p.interests) acts.push({ label: 'Clear profile', icon: 'eyeoff', run: ask({ title: `Clear the profile of ${who}?`, text: 'Name, photo, headline, bio, website and interests are removed (for a profile that breaks the rules). Links and folders are not touched. This cannot be undone.', pin: true, action: 'Clear', danger: true }, async (ok) => { await act('clearprofile', { confirm: ok.pin }); await after('Profile cleared'); }) });
      acts.push(disabled ? { label: 'Enable', icon: 'check', run: (b) => run(b, async () => { await act('enable'); await after('Account enabled'); }) }
        : { label: 'Disable', icon: 'x', kind: 'danger', run: ask({ title: `Disable ${who}?`, text: 'They cannot sign in until you enable the account. Nothing is deleted.', pin: true, action: 'Disable', danger: true }, async (ok) => { await act('disable', { confirm: ok.pin }); await after('Account disabled'); }) });
    }
    const counted = [['Favourites', n.favourites], ['Saved for later', n.later], ['In Recycle Bin', n.binned]].filter((x) => x[1] !== undefined && x[1] !== null).map(([k, v]) => [k, fmt(v)]);
    const about = [['Name', name, { wide: true }], ['Headline', p.headline], ['Bio', p.bio, { wide: true }], ['Country', p.country], ['City', p.city], ['Website', p.site, { link: true, copy: true, wide: true }], ['Birthday', p.birthday], ['Pronouns', p.pronouns], ['Languages', p.languages], ['Interests', p.interests, { wide: true }]];
    return { kicker: mine ? 'You' : kicker, big: true, badge: !c.data && c.loading && !photo ? waitingAvatar({ big: true }) : avatar(photo, name || email, { big: true }), title: who, sub: email ? emailNode(email) : '',
      chips: [disabled ? ['Disabled', 'bad'] : leaving ? ['Being deleted', 'warn'] : ['Active', 'good'], d.level ? [d.level, 'good'] : null, ...ways.map((w) => [WAY[w] || w]), c.data && d.auth ? [a.verified ? 'E-mail verified' : 'E-mail not verified', a.verified ? 'good' : 'warn'] : null],
      stats: [['Links', n.links == null ? '…' : fmt(n.links)], ['Folders', n.folders == null ? '…' : fmt(n.folders)], ['Open reports', n.reports == null ? '…' : fmt(n.reports)]],
      sections: [
        { title: 'Account', rows: [['E-mail', email ? emailNode(email) : '', { wide: true }], ['Account id', u.uid, { copy: true, wide: true }], ['Joined', day(user.created_at || u.created || a.created)], ['Last sign-in', day(a.login)], ['Last seen', day(user.last_seen_at || u.seen)]] },
        counted.length ? { title: 'Library, counts only', rows: counted } : null,
        c.loading && !c.data ? { note: 'Reading the profile…' } : c.error ? { note: c.error } : { title: 'Profile', rows: about, note: about.some((x) => x[1]) ? '' : 'The profile is empty.' },
        c.data ? { title: 'Devices', node: devicesNode(d.devices || []) } : null,
        { note: 'Profile details and counts only. Nobody’s links or folders, by design.' }].filter(Boolean),
      actions: acts };
  };
}
