/**
 * Linkivo — js/admin/table.js  (v2.7.4; grew out of the browser() of kit.js)
 * Purpose: the ONE list of the admin panel: skeleton rows on the first load, a placeholder when empty, sortable headers, pages ("Rows 25, 1-25 of 80"), quiet refresh that patches rows in place
 *          (nothing is thrown away and built again, RULES.md section 11) and a selected row that opens the details column; a second click on it closes the column.
 * API: browser({ ctx, columns, load, detail, rowKey, client, match, search, filters, tools, empty, sort }) -> { el, refresh(), reopen(), select(i) }
 *      columns: [{ key, label, value(row) (sort key, text), render(row) -> Node|string, sort: true, num, mono, phone: 'title'|'sub'|'end' }]
 *      load({ page, size, q, filter, sort, dir }) -> { rows, total }  (server table) or { rows }  (client: true: searched, sorted and paged here with match / value)
 *      detail(row, api) -> spec for panel.js        pageList(page, pages), sortRows(rows, value, dir)  (pure, tested)
 *      v2.7.6: api.advance() reloads and opens the next row (the column stays); closing the column from outside (dark area, Back, drag) unmarks the row.
 *      v2.7.7: api.update(row) swaps ONE row in place (an action must not re-sort the table under the open column); previous / next and the Up / Down keys cross pages;
 *      browser({ ..., cls, warm(row), signal }): an extra class on the table, a hook that may read a row's details early (pointer over it, or next to the open one), and the panel's abort signal.
 *      Every cell also carries col-<column key>; columns may set mid: true (centred); the wrapper carries data-filter (columns that only matter for one filter are hidden by CSS).
 */
import { h } from '../core/dom.js';
import { prefs } from '../core/local-prefs.js';
import { say } from './api.js';
import { iconBtn, emptyState, fmt, dropdown } from './kit.js';
import { panel, clearShown } from './panel.js';
import { ic } from './icons.js';

export const PAGE_SIZES = [10, 25, 50, 100];
const SIZE_KEY = 'admin.pageSize';

/** Page numbers to offer: [1, '…', 4, 5, 6, '…', 20]. */
export function pageList(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const want = new Set([1, pages, page - 1, page, page + 1]);
  if (page <= 3) for (const n of [2, 3, 4]) want.add(n);
  if (page >= pages - 2) for (const n of [pages - 3, pages - 2, pages - 1]) want.add(n);
  const out = []; let last = 0;
  for (const n of [...want].filter((x) => x >= 1 && x <= pages).sort((a, b) => a - b)) { if (n - last > 1) out.push('…'); out.push(n); last = n; }
  return out;
}

/** A sorted copy: numbers as numbers, the rest as words; empty values always last. */
export function sortRows(rows, value, dir = 'asc') {
  const s = dir === 'desc' ? -1 : 1, empty = (v) => v === undefined || v === null || v === '';
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (empty(x) || empty(y)) return empty(x) - empty(y);
    return s * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true, sensitivity: 'base' }));
  });
}

export function browser({ ctx, columns, load, detail, rowKey, client = false, match = null, search = 'Search', filters = null, tools = [], empty = ['list', 'Nothing here'], sort = null, cls = '', warm = null, signal = null }) {
  const st = { all: [], rows: [], total: 0, page: 1, size: PAGE_SIZES.includes(prefs.get(SIZE_KEY, 25)) ? prefs.get(SIZE_KEY, 25) : 25, q: '', filter: filters ? filters[0][0] : '', sort: sort ? sort.key : '', dir: sort ? sort.dir : 'asc', sel: '', loaded: false, run: 0 };
  const tbody = h('tbody'), note = h('div', { class: 'adm-note-bar', role: 'alert', hidden: true }), foot = h('div', { class: 'adm-pg' });
  const keyOf = (r) => String(rowKey(r));
  /* v2.7.5: `redraw` paints the open details again (their data arrived after the panel opened); `page` size changes go back to the top of the list. */
  /* v2.7.5 (owner: "pagination does not work well"): a press answers at once (the numbers move before the rows arrive, so a second press goes one further), and the
     list is brought back to its top, or the new rows were above the screen and nothing seemed to happen. */
  const toTop = () => { const sc = wrap.closest('#adm-main'); if (sc && wrap.getBoundingClientRect().top < sc.getBoundingClientRect().top) sc.scrollTop = Math.max(0, sc.scrollTop + wrap.getBoundingClientRect().top - sc.getBoundingClientRect().top - 72); };
  const api = { reload: () => fetchRows(true), close: () => close(), redraw: (row) => { const i = st.rows.findIndex((r) => keyOf(r) === keyOf(row)); if (i >= 0 && st.sel === keyOf(row) && ctx.detailOpen()) show(i, true); }, advance: () => advance(),
    update: (row) => { const i = st.rows.findIndex((r) => keyOf(r) === keyOf(row)); if (i < 0) return; st.rows[i] = row; const j = st.all.findIndex((r) => keyOf(r) === keyOf(row)); if (j >= 0) st.all[j] = row; paint(); } };
  const unmark = () => { st.sel = ''; mark(); };
  const show = (i, quiet = false) => ctx.openDetail(panel(detail(st.rows[i], api), nav(i)), { quiet, onClose: unmark });
  /** v2.7.6 (owner): after a decision the column moves to the next row instead of closing. */
  async function advance() {
    const i = st.rows.findIndex((r) => keyOf(r) === st.sel), after = i >= 0 ? [...st.rows.slice(i + 1), ...st.rows.slice(0, i).reverse()].map(keyOf) : [];
    st.sel = ''; await fetchRows(true);
    const next = after.find((k) => st.rows.some((r) => keyOf(r) === k)) || (st.rows[0] && keyOf(st.rows[0]));
    if (next) select(st.rows.findIndex((r) => keyOf(r) === next)); else close();
  }

  /* ---- selection and the details column */
  const mark = () => { for (const tr of tbody.children) tr.classList.toggle('is-sel', !!st.sel && tr.dataset.k === st.sel); };
  function close() { clearShown(); st.sel = ''; mark(); ctx.closeDetail(); }
  const nav = (i) => ({ pos: client || st.total ? (st.page - 1) * st.size + i + 1 : i + 1, total: st.total, close, prev: () => step(i - 1), next: () => step(i + 1) });
  function select(i, focus = false) {
    const row = st.rows[i]; if (!row) return;
    st.sel = keyOf(row); mark();
    show(i);
    const tr = tbody.children[i]; if (tr) { tr.scrollIntoView({ block: 'nearest' }); if (focus) tr.focus({ preventScroll: true }); }
    if (warm) for (const n of [st.rows[i + 1], st.rows[i - 1]]) if (n) warm(n);   // v2.7.7: the next and previous record are ready before they are asked for
  }
  /** Previous / next from the column or the arrow keys, across pages (v2.7.7: the column stays open while the next page arrives). */
  let turning = false;
  async function step(i, focus = false) {
    if (turning) return;
    if (i >= 0 && i < st.rows.length) { select(i, focus); return; }
    const pages = Math.max(1, Math.ceil(st.total / st.size)), to = st.page + (i < 0 ? -1 : 1);
    if (to < 1 || to > pages) return;
    turning = true;
    const was = st.sel; st.sel = '';   // or paint() would close the column: the open record is not on the new page
    try { await goPage(to); if (st.rows.length && ctx.detailOpen()) select(i < 0 ? st.rows.length - 1 : 0, focus); else if (!st.rows.length) close(); }
    catch { st.sel = was; mark(); }
    finally { turning = false; }
  }
  const selAt = () => st.rows.findIndex((r) => keyOf(r) === st.sel);

  /* ---- rows */
  const colClass = (c) => [c.mono && 'is-mono', c.num && 'is-num', c.mid && 'is-mid', c.phone && `ph-${c.phone}`, `col-${c.key}`];
  const cellNode = (c, r) => { const v = c.render ? c.render(r) : c.value ? c.value(r) : r[c.key]; return h('td', { class: colClass(c) }, v instanceof Node ? v : String(v ?? '')); };
  const sigOf = (cells) => cells.map((c) => c.innerHTML).join('|').replace(/ is-wait/g, '');   // a picture that finished loading is not a changed row
  function makeRow(k) {
    const tr = h('tr', { tabindex: '0', 'data-k': k });
    const at = () => [...tbody.children].indexOf(tr);
    tr.addEventListener('click', (e) => { if (e.target.closest('button, a')) return; if (st.sel === k) close(); else select(at()); });   // v2.7.6: a button inside a row is its own action
    if (warm) { let wait = 0; const go = () => { const r = st.rows[at()]; if (r) warm(r); }; tr.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') wait = setTimeout(go, 90); }); tr.addEventListener('pointerleave', () => clearTimeout(wait)); tr.addEventListener('pointerdown', go); }
    tr.addEventListener('keydown', (e) => {
      if (e.target !== tr) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (st.sel === k) close(); else select(at()); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); const to = at() + (e.key === 'ArrowDown' ? 1 : -1), other = tbody.children[to];
        if (st.sel) step(to, true); else if (other) other.focus();   // with the column open the arrows go on to the next page
      }
    });
    return tr;
  }
  /** Patches the body: known rows stay, only changed cells are swapped, new rows fade in. */
  function paint() {
    const old = new Map([...tbody.children].filter((tr) => tr.dataset.k).map((tr) => [tr.dataset.k, tr]));
    tbody.replaceChildren(...st.rows.map((r) => {
      const k = keyOf(r), cells = columns.map((c) => cellNode(c, r)), sig = sigOf(cells);
      let tr = old.get(k);
      if (!tr) { tr = makeRow(k); tr.classList.add('is-new'); tr.append(...cells); }
      else if (tr.dataset.sig !== sig) { tr.replaceChildren(...cells); tr.classList.remove('is-changed'); void tr.offsetWidth; tr.classList.add('is-changed'); }
      tr.dataset.sig = sig; return tr;
    }));
    wrap.classList.toggle('is-empty', !st.rows.length); mark(); pager();
    if (st.sel) { const i = st.rows.findIndex((r) => keyOf(r) === st.sel); if (i < 0) close(); else if (ctx.detailOpen()) show(i, true); }
  }
  const skeleton = () => tbody.replaceChildren(...Array.from({ length: 6 }, (_, n) => h('tr', { class: 'adm-skel', 'aria-hidden': 'true' }, ...columns.map((c, i) => h('td', { class: colClass(c) }, h('i', { style: `width:${[72, 46, 38, 58][(n + i) % 4]}%` }))))));

  /* ---- data */
  function apply() {
    const col = columns.find((c) => c.key === st.sort);
    let rows = match ? st.all.filter((r) => match(r, st.q.toLowerCase(), st.filter)) : st.all;
    if (col) rows = sortRows(rows, col.value || ((r) => r[col.key]), st.dir);
    st.total = rows.length; st.page = Math.min(st.page, Math.max(1, Math.ceil(st.total / st.size)));
    st.rows = rows.slice((st.page - 1) * st.size, st.page * st.size); paint();
  }
  async function fetchRows(quiet = false) {
    const mine = ++st.run;
    if (!st.loaded) skeleton(); else if (!quiet) wrap.classList.add('is-loading');
    try {
      const r = await load({ page: st.page - 1, size: st.size, q: st.q, filter: st.filter, sort: st.sort, dir: st.dir });
      if (mine !== st.run) return;
      st.loaded = true; note.hidden = true;
      if (client) { st.all = r.rows; apply(); return; }
      st.rows = r.rows; st.total = r.total ?? r.rows.length;
      const pages = Math.max(1, Math.ceil(st.total / st.size));
      if (st.page > pages) { st.page = pages; await fetchRows(quiet); return; }
      paint();
    } catch (e) {
      if (mine !== st.run) return;
      if (!st.loaded) { tbody.replaceChildren(); wrap.classList.add('is-empty'); }
      note.hidden = false; note.replaceChildren(ic('alert', 16), h('span', { text: say(e && e.code) }));
      ctx.fail(e);
    } finally { if (mine === st.run) wrap.classList.remove('is-loading'); }
  }
  const goPage = (n) => {
    st.page = Math.min(Math.max(1, n), Math.max(1, Math.ceil(st.total / st.size)));
    if (client) { apply(); toTop(); return Promise.resolve(); }
    pager(); return fetchRows().then(toTop);
  };
  const restart = () => { st.page = 1; return client && st.loaded ? apply() : fetchRows(); };

  /* ---- headers, search, filter, pages */
  const heads = columns.map((c) => {
    const th = h('th', { class: colClass(c).filter((x) => x !== 'is-mono'), scope: 'col' });
    if (!c.sort) { if (c.sr) th.append(h('span', { class: 'sr-only', text: c.sr })); else th.textContent = c.label || ''; return th; }
    th.append(h('button', { type: 'button', class: 'adm-sort', on: { click: () => { st.dir = st.sort === c.key && st.dir === 'asc' ? 'desc' : 'asc'; st.sort = c.key; arrows(); restart(); } } }, h('span', { text: c.label }), ic('chev', 12)));
    th.dataset.key = c.key; return th;
  });
  const arrows = () => heads.forEach((th) => { if (!th.dataset.key) return; if (th.dataset.key === st.sort) th.setAttribute('aria-sort', st.dir === 'asc' ? 'ascending' : 'descending'); else th.removeAttribute('aria-sort'); });
  const sizeBtn = dropdown(PAGE_SIZES.map((n) => [n, n]), st.size, (v) => { st.size = Number(v); prefs.set(SIZE_KEY, st.size); restart(); }, 'Rows per page');   // kept across repaints, so its open list survives
  function pager() {
    const pages = Math.max(1, Math.ceil(st.total / st.size)), from = st.total ? (st.page - 1) * st.size + 1 : 0;
    sizeBtn.setValue(String(st.size));
    const num = (n, label, text, off) => h('button', { type: 'button', class: 'adm-pg-b', 'aria-label': label, 'aria-current': n === st.page && !text ? 'page' : null, disabled: off || null, on: { click: () => goPage(text ? st.page + (text === '‹' ? -1 : 1) : n) } }, text || String(n));
    const goto = h('input', { class: 'adm-in adm-pg-go', type: 'number', min: '1', max: String(pages), value: String(st.page), inputmode: 'numeric', 'aria-label': 'Go to page' });
    goto.addEventListener('change', () => { const n = Math.min(pages, Math.max(1, Math.round(Number(goto.value)) || 1)); goto.value = String(n); goto.blur(); if (n !== st.page) goPage(n); });
    // v2.7.5: a background refresh must not take the box away while a page number is being typed, or drop keyboard focus from the pressed button
    const at = foot.contains(document.activeElement) ? document.activeElement : null;
    if (at && at.classList.contains('adm-pg-go') && at.value !== String(st.page)) return;
    const focused = at ? at.getAttribute('aria-label') : '';
    queueMicrotask(() => { if (focused) foot.querySelector(`[aria-label="${focused}"]:not(:disabled)`)?.focus({ preventScroll: true }); });
    foot.replaceChildren(h('span', { class: 'adm-pg-rows' }, h('span', { text: 'Rows' }), sizeBtn), h('span', { class: 'adm-pg-n', text: `${fmt(from)}–${fmt(Math.min(st.total, st.page * st.size))} of ${fmt(st.total)}` }), h('span', { class: 'adm-sp' }),
      ...(pages > 1 ? [h('nav', { class: 'adm-pg-nav', 'aria-label': 'Pages' }, num(st.page - 1, 'Previous page', '‹', st.page <= 1), ...pageList(st.page, pages).map((n) => (n === '…' ? h('span', { class: 'adm-pg-gap', text: n }) : num(n, `Page ${n}`))), num(st.page + 1, 'Next page', '›', st.page >= pages)), h('label', { class: 'adm-pg-rows' }, h('span', { text: 'Go to' }), goto)] : []));
  }

  let t = 0; const q = search ? h('input', { class: 'adm-search', type: 'search', placeholder: search, 'aria-label': search, autocomplete: 'off', spellcheck: 'false' }) : null;
  if (q) q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = q.value.trim(); restart(); }, 260); });
  const seg = filters ? h('div', { class: 'adm-seg', role: 'radiogroup', 'aria-label': 'Show' }, ...filters.map(([id, text]) => h('button', { type: 'button', role: 'radio', class: 'adm-seg-b', 'aria-checked': String(id === st.filter), text, on: { click: (e) => { st.filter = id; wrap.dataset.filter = id; for (const b of seg.children) b.setAttribute('aria-checked', String(b === e.currentTarget)); restart(); } } }))) : null;
  const wrap = h('div', { class: ['adm-br', cls], 'data-filter': st.filter || null },
    h('div', { class: 'adm-tools' }, q ? h('label', { class: 'adm-searchbox' }, ic('search', 16), q, h('kbd', { class: 'adm-kbd', 'aria-hidden': 'true', title: 'Press / to search', text: '/' })) : null, seg, h('span', { class: 'adm-sp' }), ...tools), note,
    h('div', { class: 'adm-tablewrap' }, h('table', { class: 'adm-table' }, h('thead', null, h('tr', null, ...heads)), tbody), emptyState(empty[0], empty[1])),
    foot);
  arrows(); pager(); fetchRows();
  // v2.7.7 (owner): with the column open, Up / Down move through the records wherever the focus is (not inside a form, list or menu), and go on to the next page
  document.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !st.sel || !ctx.detailOpen() || !wrap.offsetParent) return;
    if (document.querySelector('dialog[open], .pop') || (e.target.closest && e.target.closest('input, textarea, select, video, audio, [role="listbox"], [role="menu"], [role="radiogroup"], tr'))) return;
    const i = selAt(); if (i < 0) return;
    e.preventDefault(); step(i + (e.key === 'ArrowDown' ? 1 : -1));
  }, signal ? { signal } : undefined);
  const paintRows = () => {
    const old = new Map([...tbody.children].filter((tr) => tr.dataset.k).map((tr) => [tr.dataset.k, tr]));
    for (const r of st.rows) {
      const k = keyOf(r), tr = old.get(k); if (!tr) continue;
      const cells = columns.map((c) => cellNode(c, r)), sig = sigOf(cells);
      if (tr.dataset.sig !== sig) { tr.replaceChildren(...cells); tr.dataset.sig = sig; }
    }
  };
  return { el: wrap, refresh: () => fetchRows(true), update: (row) => api.update(row), repaint: () => { if (st.loaded) paintRows(); }, reopen: () => { const i = st.rows.findIndex((r) => keyOf(r) === st.sel); if (i >= 0) select(i); }, select };
}
