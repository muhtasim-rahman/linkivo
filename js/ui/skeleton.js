/**
 * Linkivo — js/ui/skeleton.js  (v2.1.0; rebuilt from scratch in v2.7.3)
 * Purpose: loading placeholders, one system. Owner: "delete and rebuild every skeleton: minimal, the same shape and position as the real UI on a phone, a tablet and a desktop, with a shimmer".
 *          The way it is done: a skeleton is built from the REAL list's own classes (lib-grid, fcard, lrow, lmain, bin-row ...), so the container, the columns, the gaps, the heights and every breakpoint are the
 *          real ones by construction (css/components/skeleton.css only draws the grey blocks inside an item). tools/e2e/scenario-skeleton.mjs measures skeleton and real items at 360, 768 and 1280 px and compares them.
 *          Decorative: the wrapper says "Loading" once (role=status), the blocks are aria-hidden.
 * API: skeletonRows(kind, n = 6, opts) -> Element        kinds: 'folder' ({ list }), 'link', 'card' ({ height, minW, cover }), 'bin', 'group'
 *      loadingDots() -> Element                           three dots for short waits
 *      createSkelGate({ min = 260 }) -> { shown(), wait(), reveal() }   keeps a skeleton on screen at least `min` ms, so a fast load never flashes one; reveal() tells the page to fade the content in
 *      dataWaiting(engine) -> boolean                      is data for this page still on its way?
 *      locksUnverified(engine) -> boolean                  (v2.7.6) locked folders not checked yet
 */
import { h } from '../core/dom.js';

export const loadingDots = () => h('span', { class: 'dots', role: 'status', 'aria-label': 'Loading' }, h('i'), h('i'), h('i'));

const W = [74, 58, 82, 66, 70, 52, 78];
const bar = (w, height = 12) => h('div', { class: 'sk sk-bar', 'aria-hidden': 'true', style: { width: `${w}%`, height: `${height}px` } });
const block = (cls) => h('div', { class: `sk ${cls}`, 'aria-hidden': 'true' });
const each = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const host = (cls, kids, extra = {}) => h('div', { class: cls, role: 'status', 'aria-busy': 'true', 'aria-label': 'Loading', ...extra }, kids);

/** One text-and-picture row of a link list: the real .lrow > .lmain > .ltext. */
const linkRow = (i) => h('div', { class: 'lrow sk-lrow', 'aria-hidden': 'true' }, h('div', { class: 'lmain' }, block('sk-thumb'), h('div', { class: 'sk-lines' }, bar(W[i % 7], 13), bar(38, 10))));

export function skeletonRows(kind = 'link', n = 6, opts = {}) {
  if (kind === 'folder') {
    // the real grid (or list) of the Library: .lib-grid > .fcard-wrap > .fcard.fd (132 px) / .fcard.fd-row
    const list = !!opts.list;
    return host(['lib-grid sk-host', list && 'is-list'].filter(Boolean).join(' '), each(n, (i) => h('div', { class: 'fcard-wrap', 'aria-hidden': 'true' }, list
      ? h('div', { class: 'fcard fd-row sk-fdrow' }, block('sk-fd-ic'), h('div', { class: 'sk-fd-t' }, bar(W[i % 7] - 10, 14), bar(30, 10)))
      : h('div', { class: 'fcard fd sk-fd' }, block('sk-fd-tab'), h('div', { class: 'sk-fd-front' }, block('sk-fd-ic'), h('div', { class: 'sk-fd-t' }, bar(W[i % 7] - 12, 14), bar(36, 10)))))), { 'data-wide': String(list) });
  }
  if (kind === 'card') {
    const o = { height: 200, minW: 210, cover: 104, ...opts };
    return host('vlist sk-host is-cards', each(n, (i) => h('div', { class: 'sk-card', 'aria-hidden': 'true' }, block('sk-cover'), bar(W[i % 7], 13), bar(46, 11))), { style: { '--sk-h': `${o.height}px`, '--sk-minw': `${o.minW}px`, '--sk-cover': `${o.cover}px` } });
  }
  if (kind === 'bin') return host('vlist sk-host', each(n, (i) => h('div', { class: 'bin-row pk-row sk-brow', 'aria-hidden': 'true' }, block('sk-tile'), h('div', { class: 'sk-lines' }, bar(W[i % 7], 13), bar(40, 10)))));
  if (kind === 'group') return host('vlist sk-host', [block('sk-group-h'), ...each(n, linkRow)]);
  return host('vlist sk-host', each(n, linkRow));
}

export function createSkelGate({ min = 260 } = {}) {
  let at = 0;
  return {
    shown() { if (!at) at = Date.now(); },
    wait() { if (!at) return 0; const left = min - (Date.now() - at); return left > 0 ? left : 0; },
    reveal() { const was = !!at; at = 0; return was; }
  };
}

/**
 * v2.6.12 (owner: "the skeleton shows only when the list is empty AND a sync runs; show it where data is really waiting"): is data for this page still on its way?
 * True while a sync runs, AND while an account's FIRST sync of this session has not finished yet (a reload: the local copy may be empty or old, and the account is being asked), unless the device is offline
 * or the sync failed (then waiting would never end). A guest/local engine has nothing to wait for. Pure over the engine's status().
 */
/** v2.7.6: true while a cloud engine has not yet checked which folders were locked elsewhere (never when offline: the device copy is all there is). */
export const locksUnverified = (engine) => !!(engine && engine.locksChecked === false && !(typeof navigator !== 'undefined' && navigator.onLine === false));

export function dataWaiting(engine) {
  const st = engine && engine.status ? engine.status() : null;
  if (!st) return false;
  if (st.state === 'syncing') return true;
  if (st.state === 'offline' || st.state === 'error') return false;
  return st.kind === 'cloud' && !st.lastSync;
}
