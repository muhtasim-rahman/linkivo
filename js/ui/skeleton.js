/**
 * Linkivo — js/ui/skeleton.js  (v2.1.0)
 * Purpose: loading placeholders. Skeleton rows for lists, three loading dots for short waits.
 * v2.6.9 (owner: skeleton loading wherever a list loads, minimal but exact): skeletonRows(kind, n) draws placeholders with the SAME size as the real rows, so nothing jumps when the data arrives.
 *   kinds: 'link' (68px row, picture + two lines), 'card' (grid card), 'folder' (folder tile), 'bin' (56px row), 'group' (a heading and rows, e.g. History or duplicate groups).
 * v2.6.10 (owner: "data that loads must not blink in; give it a minimum transition"): createSkelGate({ min }) keeps a placeholder on screen for at least `min` ms (so a fast load does not flash a
 *   skeleton) and tells the page when the real content replaces it, so the page can fade it in. One gate per list page.
 * API: skeletonList(rows=5) -> Element    skeletonRows(kind='link', n=6) -> Element    loadingDots() -> Element
 *      createSkelGate({ min = 260 }) -> { shown(), wait() -> ms still to wait (0 = paint now), reveal() -> true when a skeleton was on screen (the page fades the content in) }
 */
import { h } from '../core/dom.js';

export function skeletonList(rows = 5) {
  const widths = [62, 48, 72, 55, 66, 44, 58];
  return h('div', { class: 'skel-list', 'aria-busy': 'true', 'aria-label': 'Loading' },
    Array.from({ length: rows }, (_, i) => h('div', { class: 'skel-row' },
      h('div', { class: 'skel', style: { width: '28px', height: '28px', borderRadius: '8px' } }),
      h('div', { class: 'skel', style: { width: widths[i % widths.length] + '%' } }))));
}

export const loadingDots = () => h('span', { class: 'dots', role: 'status', 'aria-label': 'Loading' }, h('i'), h('i'), h('i'));

const bar = (w, height = 12) => h('div', { class: 'skel', style: { width: `${w}%`, height: `${height}px` } });
/** v2.6.9: exact-size placeholders. Decorative: hidden from screen readers except one "Loading" label on the wrapper. */
export function skeletonRows(kind = 'link', n = 6) {
  const W = [74, 58, 82, 66, 70, 52, 78];
  const wrap = (cls, kids) => h('div', { class: `sk ${cls}`, 'aria-busy': 'true', 'aria-label': 'Loading', role: 'status' }, kids);
  const each = (fn) => Array.from({ length: n }, (_, i) => fn(i));
  if (kind === 'card') return wrap('sk-grid', each((i) => h('div', { class: 'sk-card' }, h('div', { class: 'skel sk-cover' }), bar(W[i % 7], 13), bar(46, 11))));
  if (kind === 'folder') return wrap('sk-grid is-folder', each(() => h('div', { class: 'sk-folder' }, h('div', { class: 'skel sk-fback' }), h('div', { class: 'sk-ftext' }, bar(60, 13), bar(34, 10)))));
  if (kind === 'bin') return wrap('sk-rows', each((i) => h('div', { class: 'sk-row is-bin' }, h('div', { class: 'skel sk-tile' }), h('div', { class: 'sk-lines' }, bar(W[i % 7], 13), bar(40, 10)))));
  if (kind === 'group') return wrap('sk-rows', [bar(22, 12), ...each((i) => h('div', { class: 'sk-row' }, h('div', { class: 'skel sk-thumb' }), h('div', { class: 'sk-lines' }, bar(W[i % 7], 13), bar(38, 10))))]);
  return wrap('sk-rows', each((i) => h('div', { class: 'sk-row' }, h('div', { class: 'skel sk-thumb' }), h('div', { class: 'sk-lines' }, bar(W[i % 7], 13), bar(38, 10)))));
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
 * or the sync failed (then waiting would never end). A guest/local engine has nothing to wait for. Pure over the engine's status(), tested.
 */
export function dataWaiting(engine) {
  const st = engine && engine.status ? engine.status() : null;
  if (!st) return false;
  if (st.state === 'syncing') return true;
  if (st.state === 'offline' || st.state === 'error') return false;
  return st.kind === 'cloud' && !st.lastSync;
}
