/**
 * Linkivo — js/features/settings/controls.js  (v2.1.3, v2.2.2)
 * Purpose: renders one registry entry (seg, switch, swatch) as a row and stores the value through local-prefs.
 *          v2.2.1: a choice with more than 3 options is the shared dropdown (ui/select.js); 2 or 3 short options stay a segmented control that fills the row
 *          on phones.
 *          v2.2.2 (owner): from 600px up EVERY choice is the dropdown on the right (like Folder order); on phones 2 or 3 options stay a full-width segmented
 *          control under the label, more options are the dropdown. Both exist in the row and CSS shows the right one, so rotating a tablet needs no rebuild.
 *          v2.3.0 (owner): a row with a switch toggles when ANY part of the row is tapped (the small switch button is still the keyboard and screen reader
 *          target); captions get a tighter line height and the few long ones are set a little smaller (`descEl`).
 * API: renderControl(entry) -> Element     descEl(text) -> Element     LONG_DESC (characters from which a caption counts as long)
 */
import { adminChip } from '../../ui/admin-badge.js';
import { h } from '../../core/dom.js';
import { prefs } from '../../core/local-prefs.js';
import { createSelect } from '../../ui/select.js';
import { askClipboard } from '../../core/clipboard-watch.js';
import { icon } from '../../ui/icons.js';
import { shotQuota, subscribeAdmin, isAdminAccount } from '../../core/admin.js';

export const LONG_DESC = 100;
/** A row caption. Over LONG_DESC characters it gets `.is-long` (one step smaller text), so only the few big captions shrink. */
export const descEl = (text) => h('span', { class: ['row-desc', String(text).length > LONG_DESC && 'is-long'], text });

/** v2.3.2: live text after a label, e.g. "(Left: 5/25)" (entry.suffix) followed by a small info button that expands a short note (entry.info) on click, tap and keyboard (no hover tooltip, v2.4.1). */
const SUFFIX = {
  thumLeft: () => { const q = shotQuota(); return q.limit === null ? '(No limit)' : `(Left: ${q.left}/${q.limit})`; }
};
const EXTRA = {};   // v2.6.12: the Microlink reset-time note went with the counter
function labelEl(entry) {
  if ((!entry.suffix || !SUFFIX[entry.suffix]) && !entry.info) return h('span', { class: 'row-label' }, entry.label, entry.admin ? adminChip() : null);   // v2.6.7 (owner): a row with only `info` (no live suffix, e.g. Blur sensitive content) shows its (i) button too   // v2.4.2: `admin: true` entries carry the Admin chip
  const suf = h('span', { class: 'row-suffix' }), inner = h('span', { class: 'row-info-in' }), note = h('span', { class: 'row-info', 'aria-hidden': 'true' }, inner);   // v2.4.1: opens by click only (no hover tip), with a small height transition
  const hasSuf = !!(entry.suffix && SUFFIX[entry.suffix]);
  const paint = () => { suf.textContent = hasSuf ? SUFFIX[entry.suffix]() : ''; const x = hasSuf && EXTRA[entry.suffix] && EXTRA[entry.suffix](); inner.textContent = (entry.info || '') + (x ? ' ' + x : ''); };
  paint();
  const live = () => { if (suf.isConnected) paint(); };
  if (hasSuf) subscribeAdmin(live);
  const info = entry.info ? h('button', { type: 'button', class: 'row-i', 'aria-label': 'More about ' + entry.label, 'aria-expanded': 'false', on: { click: (e) => { e.stopPropagation(); const open = !note.classList.contains('is-open'); note.classList.toggle('is-open', open); note.setAttribute('aria-hidden', String(!open)); info.classList.toggle('is-on', open); info.setAttribute('aria-expanded', String(open)); } } }, icon('info', { size: 14 })) : null;
  return h('span', { class: 'row-label has-suffix' }, h('span', { text: entry.label }), entry.admin ? adminChip() : null, ' ', suf, info, note);
}

function shell(entry, control, stack = false) {
  return h('div', { class: ['row', stack && 'is-stack'], 'data-setting': entry.id },
    h('span', { class: 'row-main' }, labelEl(entry), entry.desc && descEl(entry.desc)),
    h('span', { class: 'row-end' }, control));
}

/** v2.7.2: a setting an admin fixed for everyone stays visible but can not be changed. */
export function renderControl(entry) {
  const row = renderControlOwn(entry);
  if (prefs.isLocked && prefs.isLocked(entry.key) && row && row.classList) {
    row.classList.add('is-locked'); row.setAttribute('aria-disabled', 'true');
    const main = row.querySelector('.row-main'); if (main) main.appendChild(h('span', { class: 'set-locknote', text: 'Set by Linkivo for everyone' }));
  }
  return row;
}
function renderControlOwn(entry) {
  const get = () => prefs.get(entry.key, entry.defaultFn ? entry.defaultFn() : entry.default);   // v2.7.0: a default may depend on the account
  // v2.5.7 (owner): a setting that changes while the page is open (it arrived from another device through settings sync, or from another tab) shows the new value at once, no reload.
  // The watcher removes itself when its row has left the page.
  const follow = (el, sync) => { const off = prefs.onChange(entry.key, () => { if (!el.isConnected) { off(); return; } sync(); }); return el; };
  if (entry.type === 'switch') {
    // v2.6.2 (owner): `needs: { key, default }` = this switch depends on a parent switch. While the parent is OFF this one shows OFF and can not be pressed, but its own stored value
    // is left alone, so turning the parent back on brings it back exactly as it was.
    const locked = () => !!entry.needs && !prefs.get(entry.needs.key, entry.needs.default);
    const flip = () => { if (locked()) return; const next = !get(); prefs.set(entry.key, next); sync(); if (next && entry.onOn === 'clipboard') askClipboard(); if (!next && entry.onOff === 'share') import('../vault/share-notice.js').then((m) => m.askKeepSharing()).then(() => sync()).catch(() => {}); };   // v2.6.3: turning sharing off asks once more, recommending to keep it on
    // the switch button stops its click here: the row below handles every other tap, so one tap never flips twice
    const sw = h('button', { type: 'button', class: 'switch-hit', role: 'switch', 'aria-label': entry.label, on: { click: (e) => { e.stopPropagation(); flip(); } } }, h('span', { class: 'switch' }));
    const shownOn = () => (locked() ? false : !!get());
    const sync = () => { sw.setAttribute('aria-checked', String(shownOn())); sw.firstChild.setAttribute('aria-checked', String(shownOn())); sw.disabled = locked(); sw.closest('.row')?.classList.toggle('is-disabled', locked()); };
    sync();
    const row = shell(entry, sw);
    row.classList.add('is-toggle'); row.classList.toggle('is-disabled', locked());
    if (entry.needs) { const offNeeds = prefs.onChange(entry.needs.key, () => { if (!row.isConnected) { offNeeds(); return; } sync(); }); }   // v2.3.0 (owner): the whole row is the switch
    row.addEventListener('click', (e) => { if (!e.target.closest('a, input, select')) flip(); });
    return follow(row, sync);
  }
  if (entry.type === 'seg' && entry.options.length > 3) {
    const sel = createSelect({ options: entry.options.filter((o) => !o.admin || isAdminAccount()), value: get(), label: entry.label, align: 'end', onChange: (v) => prefs.set(entry.key, v) });
    return follow(shell(entry, sel), () => sel.setValue(get()));
  }
  if (entry.type === 'seg') {
    // v2.2.2: one dropdown for tablets and PCs, the segmented control for phones. Same pref, both kept in step.
    const sel = createSelect({ options: entry.options, value: get(), label: entry.label, align: 'end', onChange: (v) => { prefs.set(entry.key, v); sync(); } });
    sel.classList.add('set-sel');
    const seg = h('div', { class: 'seg set-seg', role: 'radiogroup', 'aria-label': entry.label }, entry.options.map((o) => h('button', { type: 'button', role: 'radio', text: o.label, 'data-v': o.value, 'data-tip': entry.tips && entry.tips[o.value], on: { click: () => { prefs.set(entry.key, o.value); sync(); } } })));
    const sync = () => { seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === get()))); sel.setValue(get()); };
    sync();
    const row = shell(entry, sel);
    row.classList.add('is-dual'); row.appendChild(seg);
    return follow(row, sync);
  }
  if (entry.type === 'swatch') {
    const wrap = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': entry.label }, entry.options.map((o) => h('button', { type: 'button', role: 'radio', class: 'swatch', 'aria-label': o.label, 'data-tip': o.label + ' accent', 'data-v': o.value, style: { '--c': o.color }, on: { click: () => { prefs.set(entry.key, o.value); sync(); } } }, h('i'))));
    const sync = () => wrap.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === get())));
    // v2.6.12 (owner): under the swatches for EVERY accent (it used to show only for blue; v2.6.4 owner text:) "Use accent-based theme" (v2.6.5: default OFF = the same neutral black-gray as the other accents; ON gives the primary accent the tinted surfaces).
    const cb = h('input', { type: 'checkbox', id: 'set-accent-tint', class: 'set-tint-cb', on: { change: () => prefs.set('ui.accentTheme', cb.checked) } });
    const tint = h('label', { class: 'set-tint', for: 'set-accent-tint' }, cb, h('span', { class: 'set-tint-t' }, h('b', { text: 'Use accent-based theme' }), h('small', { text: 'Tints the background, cards and lines with the chosen accent. Off by default: neutral black-gray surfaces.' })));
    const syncTint = () => { tint.hidden = false; cb.checked = prefs.get('ui.accentTheme', false) === true; };   // v2.6.5 (owner): default OFF
    sync(); syncTint();
    const row = shell(entry, wrap, true); row.appendChild(tint);
    prefs.onChange('ui.accentTheme', () => { if (row.isConnected) syncTint(); });
    return follow(row, () => { sync(); syncTint(); });
  }
  return h('div');
}
