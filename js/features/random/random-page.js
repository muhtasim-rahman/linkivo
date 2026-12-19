/**
 * Linkivo — js/features/random/random-page.js  (v2.4.1, v2.4.2)
 * Purpose: Random Discover, route /random. Two states on one page:
 *          HUB     before the first link: a "Surprise me" card (how many links are in play, the active filters as chips, the pick mode) next to the merged
 *                  folder and filter panel (random-filters.js). On phones the card comes first, on wide screens the panel sits beside it.
 *          PLAYING the normal link Preview embedded (preview-page.js with `embedded`), plus two extra buttons in its action bar: "New random link" and
 *                  "Filters" (the same panel in a popup). A slim strip shows the session count and, when the setting is on, a countdown to the next link.
 *          Picking: engine/picker.js (filters, then points and the other weights; no repeats until the pool is used up). Every random open applies the
 *          owner's point rule (-10, like steps restart: engine/points.js onRandomOpen) and goes into History with src "random".
 *          `/random?folder=<id>` (the folder page's "Random from this folder") presets that folder and opens a link at once.
 *          v2.4.2 (owner): HUB is two columns on wide screens (left: the Surprise card, the quick options and the links picked this time, sticky; right: the
 *          rebuilt compact filter panel); phones get one compact column. The options people change often (pick mode, automatic next link, avoid repeats, point
 *          influence, skip dead, drift) live HERE; Settings keeps only defaults. PLAYING: the "Random" button (primary colour) with Filters and Random options
 *          floats at the bottom right of the preview area (embedded.float), so the action bar stays on one line; the "x seen, n left" strip is at the bottom on phones;
 *          the automatic next link starts at 15 seconds by default and can be paused, resumed and stopped.
 * Page module: mount(container, ctx) -> unmount
 */
import { lockButton } from '../../ui/lock-button.js';
import { h } from '../../core/dom.js';
import { motionOk } from '../../ui/motion.js';   // v2.6.3
import { icon } from '../../ui/icons.js';
import { prefs } from '../../core/local-prefs.js';
import { loadCss } from '../../core/css-loader.js';
import { getEngine } from '../../core/app-data.js';
import { openSheet } from '../../ui/sheet.js';
import { pushLayer } from '../../core/nav-stack.js';
import { toast } from '../../ui/toast.js';
import { emptyState } from '../../ui/empty-state.js';
import { pickNext, PICKER, describeFilterChips, clearFilter } from '../../engine/picker.js';   // v2.6.11: chips with a cross (describeFilters stays exported for tests)
import { onRandomOpen } from '../../engine/points.js';
import { buildFilterPanel, loadFilters, saveFilters, poolCount, liveFilters, resetFilters } from './random-filters.js';
import { createSelect } from '../../ui/select.js';
import { settingsShortcut } from '../../ui/settings-shortcut.js';
import { createThumb } from '../../ui/thumb.js';   // v2.7.2
import { flagsOf } from '../../core/sensitive-lists.js';
import { createMiniCard } from './mini-card.js';   // v2.5.6: the thin Surprise bar on phones

const MODE_LABEL = { balanced: 'Balanced', points: 'Points only', equal: 'Equal chance', underdog: 'Low points first', fresh: 'Never opened first' };

// v2.6.7: the Random session kept while the person looks at the folder of the open link (module state: it lives as long as the app page does)
let resume = null;
const takeResume = () => { const r = resume; resume = null; return r && Date.now() - r.at < 30 * 60 * 1000 ? r : null; };

let activeRefresh = null;   // v2.6.12 (owner): pull-to-refresh works on Random. It never changes the link on screen or the session: only the filter counts and the cards are read again
export async function refresh() { if (activeRefresh) await activeRefresh(); return true; }

export async function mount(container, ctx) {
  const engine = getEngine(), router = ctx.router;
  await loadCss('/css/pages/random.css');
  if (!engine) { container.appendChild(h('div', { class: 'page' }, emptyState({ art: 'lost', title: 'Your data is not ready', text: 'Wait a moment and try again, or reload the app.', actions: [{ label: 'Open library', href: '/library', primary: true }] }))); return () => {}; }

  const presetFolder = ctx.query && ctx.query.folder && engine.getFolder(ctx.query.folder) ? ctx.query.folder : null;
  const filters = loadFilters(prefs, { folder: presetFolder });
  const seen = new Set();                         // this session: nothing repeats until the pool is used up
  // v2.6.7 (owner): "Show in its folder" from the Random preview, then Back, returns to the SAME link in the same session (seen list, previous links) instead of a fresh hub
  let current = null, stopPreview = null, disposed = false, timer = 0, auto = 0, picking = false, filterSheet = null, optSheet = null;
  let sessionAuto = null, paused = false;     // sessionAuto: null = follow the setting, 'off' = the person pressed Stop, or a number of seconds
  const picked = [];                          // this time's links, newest first (shown under the quick options)
  const trail = [];                           // v2.6.2 (owner): the links shown before the current one, so "Previous random link" can go back; cleared when the preview closes

  // the phone bottom bar steps aside while a link is open (the preview is full screen there, like the normal Preview page)
  const setBar = (on) => { const app = document.getElementById('app'); if (app) app.dataset.nobar = on ? '' : '1'; };
  const skipDead = () => prefs.get('random.skipDead', true) !== false;
  const opts = () => ({ mode: prefs.get('random.mode', 'balanced'), gamma: PICKER.GAMMA[prefs.get('random.gamma', 'normal')] || 1, avoid: prefs.get('random.avoid', '24h'), drift: prefs.get('random.drift', false) === true });
  const pool = () => poolCount(engine.listLinks(), liveFilters(filters, folderAlive), skipDead());
  const nameOf = (fid) => (engine.getFolder(fid) ? engine.getFolder(fid).name : 'Folder');
  // v2.6.11 (owner: one folder selected but "3 folders" shown): a saved filter can still hold ids of folders that were deleted, merged away or are hidden in the locked vault. Only folders that are really there count.
  const folderAlive = (fid) => { const f = engine.getFolder(fid); return !!f && !f.del; };

  // ---- hub ----------------------------------------------------------------------------------------------------------------------------------
  const hubCard = h('section', { class: 'rnd-card', 'aria-labelledby': 'rnd-h' });
  const quick = h('section', { class: 'rnd-quick', 'aria-label': 'Random options' });
  const recent = h('section', { class: 'rnd-recent', 'aria-label': 'Picked this time' });
  const panel = buildFilterPanel({ engine, filters, onChange: () => { saveFilters(prefs, filters); paintCard(); } });
  const hub = h('div', { class: 'rnd-hub' }, h('div', { class: 'rnd-left' }, hubCard, quick, recent),
    h('div', { class: 'rnd-side' }, panel.el));   // v2.4.3: no 'Folders and filters' title (PC alignment); the card on the left already shows how many links are in play
  const stage = h('div', { class: 'rnd-stage', hidden: true });
  const strip = h('div', { class: 'rnd-strip', hidden: true, role: 'status' });
  // v2.4.4 (owner): wherever text or buttons change, the new content eases in (a short fade and rise) instead of cutting. The three boxes restart the animation on each repaint.
  const restart = (box) => { box.classList.remove('rnd-swap'); void box.offsetWidth; box.classList.add('rnd-swap'); };
  // v2.6.3: the bottom strip is NOT in this list any more: it used to fade and rise again at every new link (and every automatic next), which is the glitch the owner saw
  for (const box of [hubCard, recent]) { const orig = box.replaceChildren.bind(box); box.replaceChildren = (...n) => { orig(...n); restart(box); }; }
  let autoSig = '';
  // v2.5.6 (owner): on phones a thin version of the card sticks to the top once the big card has scrolled away (it leaves again when you scroll back up)
  const mini = createMiniCard({ scroller: container, card: hubCard, hub, onGo: () => next(true), trigger: () => hubCard.querySelector('.rnd-go') });   // v2.5.7: shows once the big Surprise button is above the top edge
  const page = h('div', { class: 'page rnd is-wide page-enter' },
    h('header', { class: 'page-head rnd-head' }, h('h1', { class: 'page-title', text: 'Random Discover' }), h('div', { class: 'page-actions' }, lockButton(), settingsShortcut('random', 'Random settings'))),
    mini.el, hub, stage, strip);   // the strip comes after the stage: at the bottom on phones (css puts it on top on wide screens)
  container.appendChild(page);

  // ---- quick options (also shown in a popup while a link is open) -----------------------------------------------------------------------------
  /** v2.4.3 (owner): every option can explain itself in one short line behind a small (i) button; the line opens and closes with a fade. */
  const withInfo = (row, text, mainEl) => {
    const note = h('p', { class: 'rnd-info', hidden: true, text });
    const btn = h('button', { type: 'button', class: 'rnd-i', 'aria-label': 'What does this do?', 'aria-expanded': 'false', 'data-tip': 'What is this?' }, icon('info', { size: 16 }));
    btn.addEventListener('click', () => { const open = note.hidden; note.hidden = !open; btn.setAttribute('aria-expanded', String(open)); note.classList.toggle('is-open', open); });
    return h('div', { class: 'rnd-row' }, h('div', { class: 'rnd-rowline' }, mainEl || row, btn), note);
  };
  const sel = (label, key, options, def, after, info) => {
    let cur = String(prefs.get(key, def)); if (!options.some((o) => o.value === cur)) cur = def;
    const c = createSelect({ options, value: cur, label, align: 'end', small: true, onChange: (v) => { prefs.set(key, v); if (after) after(v); paintCard(); } });
    return withInfo(h('div', { class: 'rnd-opt' }, h('span', { class: 'rnd-opt-l', text: label }), c), info);
  };
  const flip = (label, key, def, info) => {
    const on = () => prefs.get(key, def) === true || (def === true && prefs.get(key, def) !== false);
    const btn = h('button', { type: 'button', class: 'rnd-opt rnd-opt-sw', role: 'switch', 'aria-checked': String(on()), 'aria-label': label }, h('span', { class: 'rnd-opt-l', text: label }), h('span', { class: 'switch', 'aria-checked': String(on()) }));
    btn.addEventListener('click', () => { prefs.set(key, !on()); btn.setAttribute('aria-checked', String(on())); btn.lastChild.setAttribute('aria-checked', String(on())); paintCard(); paintStrip(); });
    return withInfo(btn, info);
  };
  function optionsEl() {
    return h('div', { class: 'rnd-opts' },
      sel('Pick mode', 'random.mode', Object.entries(MODE_LABEL).map(([value, label]) => ({ value, label })), 'balanced', null, 'How the next link is chosen: by points, with an equal chance for all, low points first, or never-opened links first.'),
      sel('Next link by itself', 'random.auto', [['off', 'Off'], ['10', '10 seconds'], ['15', '15 seconds'], ['30', '30 seconds'], ['60', '1 minute'], ['120', '2 minutes']].map(([value, label]) => ({ value, label })), '15', () => { sessionAuto = null; if (!stage.hidden) startAuto(); }, 'Opens a new random link after this many seconds. Pause, resume or stop it from the bar at any time.'),
      sel('Avoid recent links', 'random.avoid', [['off', 'Off'], ['6h', '6 hours'], ['24h', '1 day'], ['72h', '3 days'], ['7d', '7 days']].map(([value, label]) => ({ value, label })), '24h', null, 'Links you opened lately are much less likely to come up again for this long.'),
      sel('Point influence', 'random.gamma', [['soft', 'Soft'], ['normal', 'Normal'], ['sharp', 'Sharp']].map(([value, label]) => ({ value, label })), 'normal', null, 'How strongly points matter. Soft is close to an equal chance; sharp strongly favours high points.'),
      flip('Skip dead links', 'random.skipDead', true, 'Leaves out links the dead-link checker found to be gone.'), flip('Let points drift to 100', 'random.drift', false, 'A link you have not touched for a long time slowly counts as 100 points again (1 point per 14 days). Stored points never change.'));
  }
  // v2.6.11 (owner): on a PHONE the Options card is collapsed (a header row with a chevron; it opens smoothly and is collapsed again after a reload: the open state is NOT saved).
  // Wide screens are unchanged: the plain heading and the options. ! old (v2.6.10): replaceChildren(h2 'Options', optionsEl()) on every screen.
  function paintQuick() {
    const open = quick.classList.contains('is-open');   // the class lives on `quick` itself, so a live settings repaint does not collapse an open card
    const toggle = h('button', { type: 'button', class: 'rnd-qtoggle', 'aria-expanded': String(open), 'aria-controls': 'rnd-qbody', on: { click: () => { const on = quick.classList.toggle('is-open'); toggle.setAttribute('aria-expanded', String(on)); } } }, h('span', { text: 'Options' }), icon('chevron-down', { size: 18 }));
    quick.replaceChildren(h('h2', { class: 'rnd-panel-h rnd-qh', text: 'Options' }), toggle, h('div', { class: 'rnd-qbody', id: 'rnd-qbody' }, h('div', { class: 'rnd-qbody-in' }, optionsEl())));
  }
  // v2.5.7 (owner): Random's options that arrive from another device (settings sync) show at once, no reload
  const liveKeys = ['random.mode', 'random.avoid', 'random.auto', 'random.gamma', 'random.skipDead', 'random.drift'];
  let liveT = 0; const offLive = liveKeys.map((k) => prefs.onChange(k, () => { clearTimeout(liveT); liveT = setTimeout(() => { paintQuick(); paintCard(); }, 60); }));
  function paintRecent() {
    // v2.7.2 (owner: a better, collapsible list): a header that opens and closes the list (remembered), a picture, the title on up to two lines, the site, and the newest pick marked.
    recent.hidden = !picked.length;
    const open = prefs.get('random.recentOpen', true) !== false, eng = getEngine();
    const head = h('button', { type: 'button', class: 'rnd-rec-head', 'aria-expanded': String(open), 'aria-controls': 'rnd-rec-list', on: { click: () => { prefs.set('random.recentOpen', !(prefs.get('random.recentOpen', true) !== false)); paintRecent(); } } },
      h('span', { class: 'rnd-rec-ht', text: 'Picked this time' }), h('span', { class: 'rnd-rec-n', text: String(picked.length) }), icon('chevron-down', { size: 18 }));
    const rows = picked.slice(0, 10).map((p, i) => { const l = eng && eng.getLink ? eng.getLink(p.id) : null;
      return h('li', null, h('button', { type: 'button', class: 'rnd-rec-b', title: p.title, on: { click: () => openPreview(p.id) } },
        createThumb({ engine: eng, id: p.id, host: p.host, url: l ? l.url : '', favicon: l ? l.favicon : undefined, variant: 'row', fl: l ? flagsOf(l) : '' }),
        h('span', { class: 'rnd-rec-tx' }, h('span', { class: 'rnd-rec-t', text: p.title }), h('span', { class: 'rnd-rec-h', text: i === 0 ? `${p.host} · latest` : p.host })))); });
    recent.classList.toggle('is-closed', !open);
    recent.replaceChildren(head, h('ol', { class: 'rnd-rec', id: 'rnd-rec-list', hidden: !open }, rows));
  }
  function openOptions() {
    if (optSheet) return;
    optSheet = openSheet({ title: 'Random options', body: optionsEl(), actions: [{ label: 'Done', variant: 'primary' }], onClose: () => { optSheet = null; paintStrip(); } });
  }

  // v2.6.8 (owner): a filter change updates ONLY what changed (the count, the chips, the button state). The card (rings, die, title) is built once and never rebuilt, so nothing flashes.
  let hubUi = null;
  function paintCard() {
    const n = pool(), chips = describeFilterChips(filters, nameOf, folderAlive);
    mini.paint(n, seen.size);
    if (!hubUi || !hubCard.contains(hubUi.go)) {
      const go = h('button', { type: 'button', class: 'btn btn-primary rnd-go', on: { click: () => next(true) } }, icon('random', { size: 22 }), h('span'));
      const die = h('button', { type: 'button', class: 'rnd-die', 'aria-label': 'Surprise me', 'data-tip': 'Surprise me', on: { click: () => next(true) } }, icon('random', { size: 34 }));   // v2.4.3: the dice starts it too
      const title = h('h2', { id: 'rnd-h', class: 'rnd-title' }), countN = h('strong'), countT = h('span'), seenEl = h('span', { class: 'rnd-seen' });
      const chipBox = h('div', { class: 'rnd-chips', role: 'list', 'aria-label': 'Active filters' }), warn = h('p', { class: 'rnd-warn' });
      hubCard.replaceChildren(h('div', { class: 'rnd-art' }, h('span', { class: 'rnd-ring r1', 'aria-hidden': 'true' }), h('span', { class: 'rnd-ring r2', 'aria-hidden': 'true' }), die), title, h('p', { class: 'rnd-pool' }, countN, countT, seenEl), chipBox, go, warn);
      hubUi = { go, die, title, countN, countT, seenEl, chipBox, warn, chipKey: null };
    }
    const u = hubUi;
    u.go.disabled = u.die.disabled = n === 0;
    const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
    setText(u.go.lastChild, seen.size ? 'Surprise me again' : 'Surprise me');
    setText(u.title, n ? 'Open something you saved' : 'Nothing to pick from');
    setText(u.countN, n.toLocaleString()); setText(u.countT, n === 1 ? ' link in play' : ' links in play');
    setText(u.seenEl, seen.size ? ` \u00b7 ${seen.size} seen this time` : ''); u.seenEl.hidden = !seen.size;
    const key = chips.map((c) => c.key + ':' + c.label).join('\u0001');
    // v2.6.11 (owner): each filter chip has a small cross that switches THAT filter off (the panel on the right, or below on a phone, follows). ! old: plain text chips
    if (key !== u.chipKey) {
      u.chipKey = key;
      u.chipBox.replaceChildren(...(chips.length ? chips.map((c) => h('span', { class: 'rnd-chip', role: 'listitem' }, h('span', { class: 'rnd-chip-t', text: c.label }),
        h('button', { type: 'button', class: 'rnd-chip-x', 'aria-label': `Remove filter: ${c.label}`, 'data-tip': 'Remove this filter', on: { click: () => { clearFilter(filters, c.key); saveFilters(prefs, filters); panel.refresh(); paintCard(); } } }, icon('close', { size: 12 }))))
        : [h('span', { class: 'rnd-chip is-quiet', role: 'listitem', text: 'No filters' })]));
    }
    u.warn.hidden = n !== 0;
    // v2.6.12 (owner): "The filters leave no links. Loosen the filters or <clear all filters>": the last words are a button that resets every filter.
    if (n === 0) {
      if (engine.listLinks().length) {
        if (u.warn.dataset.kind !== 'filters') { u.warn.dataset.kind = 'filters'; u.warn.replaceChildren('The filters leave no links. Loosen them, or ', h('button', { type: 'button', class: 'rnd-warn-clear', on: { click: () => { resetFilters(filters); saveFilters(prefs, filters); panel.refresh(); paintCard(); } } }, 'clear all filters'), '.'); }
      } else { u.warn.dataset.kind = 'empty'; setText(u.warn, 'Add links to a folder first. Random Discover picks from your own library.'); }
    } else { u.warn.dataset.kind = ''; setText(u.warn, ''); }
  }

  // ---- picking and opening --------------------------------------------------------------------------------------------------------------------
  async function next(fromHub = false) {
    if (picking || disposed) return;
    picking = true;
    try {
      const r = pickNext({ links: engine.listLinks(), filters: { ...liveFilters(filters, folderAlive), skipDead: skipDead() }, opts: opts(), seen, now: engine.now(), rng: Math.random, lastId: current });
      if (!r) { toast('No link matches the filters.'); showHub(); return; }
      if (r.reset) { seen.clear(); toast('You have seen every link in this pool. Starting over.'); }
      if (current && current !== r.link.id) { trail.push(current); if (trail.length > 50) trail.shift(); }
      seen.add(r.link.id); current = r.link.id;
      picked.unshift({ id: r.link.id, title: r.link.title || r.link.host || r.link.url, host: r.link.host || '' }); picked.length = Math.min(picked.length, 20);
      const patch = onRandomOpen(r.link, engine.now());
      if (patch) engine.updateLinks([r.link.id], patch).catch(() => {});   // the owner's rule: -10 points, like steps start again
      await openPreview(r.link.id);
    } finally { picking = false; }
    if (fromHub) page.scrollTop = 0;
  }

  /** v2.6.2 (owner): back to the random link shown before this one (no points change: it was already opened). Links deleted meanwhile are skipped. */
  async function previous() {
    if (picking || disposed) return;
    let id = null;
    while (trail.length && !id) { const t = trail.pop(); const l = engine.getLink(t); if (l && !l.del) id = t; }
    if (!id) return;
    picking = true;
    try { current = id; await openPreview(id); } finally { picking = false; }
  }

  function saveResume() { if (current) resume = { current, seen: [...seen], trail: [...trail], picked: [...picked], at: Date.now() }; }

  async function openPreview(lid) {
    stopAuto();
    try { stopPreview && stopPreview(); } catch { /* ignore */ }
    stage.replaceChildren(); hub.hidden = true; stage.hidden = false; strip.hidden = false; mini.sync();
    document.documentElement.dataset.rnd = '1'; setBar(false);
    // v2.5.1 (owner): Back from the playing preview returns to the Random hub, not to the page before Random. The playing view is a back layer, like a popup.
    if (!playLayer) playLayer = pushLayer(() => { playLayer = null; if (cameFrom) leaveToFolder(); else showHub(); });   // v2.6.0: started from a folder = Back returns to that folder
    const m = await import('../preview/preview-page.js');
    if (disposed) return;
    const fab = h('div', { class: 'rnd-fab', role: 'group', 'aria-label': 'Random controls' },
      h('button', { type: 'button', class: 'rnd-fab-b rnd-fab-prev', 'aria-label': 'Previous random link', 'data-tip': 'Previous random link', disabled: trail.length ? null : '', on: { click: () => previous() } }, icon('chevron-left', { size: 20 })),
      h('button', { type: 'button', class: 'rnd-fab-go', 'aria-label': 'Open a new random link', 'data-tip': 'New random link (N)', on: { click: () => next() } }, icon('random', { size: 20 }), h('span', { class: 'rnd-fab-l', text: 'Random' })),
      h('span', { class: 'rnd-fab-sep', 'aria-hidden': 'true' }),
      // ! Removed in v2.6.3 (owner): the floating Random group has no "Open in new tab" any more (the Preview action bar still has it).
      h('button', { type: 'button', class: 'rnd-fab-b', 'aria-label': 'Filters', 'data-tip': 'Filters', on: { click: openFilters } }, icon('filter', { size: 20 })),
      h('button', { type: 'button', class: 'rnd-fab-b', 'aria-label': 'Random options', 'data-tip': 'Random options', on: { click: openOptions } }, icon('settings', { size: 20 })));
    // v2.5.0 (owner): deleting the link that is open in Random does not close the preview: the next random link opens (onGone). Only when nothing is left does it return to the hub.
    const embedded = { src: 'random', beforeFolder: saveResume, onClose: cameFrom ? leaveToFolder : showHub, onGone: () => { next(); }, onBlocked: () => next(), bar: () => [], float: () => fab };   // v2.6.2: no toast (the next link opening is the answer); a link blocked from Random also moves on   // v2.4.2: the action bar keeps its normal single line
    stopPreview = await m.mount(stage, { params: { lid }, query: {}, router, embedded });
    fabEl = fab; paintStrip(); placeStrip(); paintRecent(); startAuto();
  }

  let playLayer = null;
  // v2.6.0 (owner): Random started from a folder ("Random from this folder") returns to THAT folder on Back (the preview's arrow, the phone's Back, the Back key),
  // not to the Random hub. A Random started from the menu keeps the v2.5.1 behaviour: Back from the playing view shows the hub.
  const cameFrom = presetFolder && ctx.from && /^\/folder\//.test(String(ctx.from).split('?')[0]) ? String(ctx.from) : null;
  function leaveToFolder() {
    if (playLayer) { const l = playLayer; playLayer = null; l.remove(); }   // a button close: drop the playing view's own history entry first
    setTimeout(() => {
      history.back();                                                      // one step: the folder page opened Random with a normal navigation
      setTimeout(() => { if (!disposed && location.pathname.startsWith('/random')) router.navigate(cameFrom, { replace: true }); }, 600);   // no usable entry (a reload): go there directly
    }, 30);
  }
  function showHub() {
    if (playLayer) { const l = playLayer; playLayer = null; l.remove(); }   // v2.5.1: leaving the playing view by a button also drops its history entry
    stopAuto(); fabEl = null; placeStrip(); trail.length = 0;   // v2.6.2: closing the preview forgets the previous links
    try { stopPreview && stopPreview(); } catch { /* ignore */ } stopPreview = null;
    stage.replaceChildren(); stage.hidden = true; strip.hidden = true; hub.hidden = false; mini.sync();
    delete document.documentElement.dataset.rnd; setBar(true);
    panel.refresh(); paintCard(); paintRecent(); document.title = 'Random Discover | Linkivo';
  }

  // v2.4.3 (owner): on a wide screen the "x seen / next in" strip floats INSIDE the preview (bottom left, opposite the Random group) instead of sitting above it,
  // so the page no longer grows a second scrollbar; on a phone it stays in the strip at the bottom.
  let fabEl = null;
  const wideMq = window.matchMedia ? window.matchMedia('(min-width: 900px)') : { matches: false, addEventListener() {}, removeEventListener() {} };
  function placeStrip() {
    const inside = wideMq.matches && fabEl && fabEl.parentNode;
    strip.classList.toggle('is-float', !!inside);
    if (inside) { if (strip.parentNode !== fabEl.parentNode) fabEl.parentNode.appendChild(strip); }
    else if (strip.parentNode !== page) page.appendChild(strip);
  }
  wideMq.addEventListener && wideMq.addEventListener('change', placeStrip);

  function openFilters() {
    if (filterSheet) return;
    const p = buildFilterPanel({ engine, filters, onChange: () => saveFilters(prefs, filters) });
    filterSheet = openSheet({ title: 'Random filters', wide: true, body: p.el, actions: [{ label: 'Done', variant: 'primary' }], onClose: () => { filterSheet = null; paintStrip(); } });
  }

  // ---- strip: session count and the countdown ---------------------------------------------------------------------------------------------
  const seenText = h('span'), seenWrap = h('span', { class: 'rnd-s-n' }, icon('random', { size: 16 }), seenText);
  function paintStrip() {
    const n = pool();
    const left = Math.max(0, n - [...seen].filter((id) => engine.getLink(id)).length);
    seenText.textContent = `${seen.size} seen \u00b7 ${left.toLocaleString()} left`;
    if (strip.firstChild !== seenWrap) strip.replaceChildren(seenWrap, autoUi.root);   // v2.6.3: built once; only the count changes
    paintAuto();
  }
  /** Seconds for the automatic next link: the person's Stop wins, then a number chosen this time, then the option (default 15). */
  function autoSeconds() {
    if (sessionAuto === 'off') return 0;
    if (typeof sessionAuto === 'number') return sessionAuto;
    const v = Number(prefs.get('random.auto', '15')); return Number.isFinite(v) && v > 0 ? v : 0;
  }
  function startAuto() {
    clearInterval(timer); timer = 0; paused = false;
    const s0 = autoSeconds(); if (!s0) { auto = 0; paintAuto(); return; }
    // v2.6.9 (owner: after Stop, Start showed the stopped look first and the count began at n-1): paintAuto() reads `timer`, so the timer must exist BEFORE the first paint. Now Start paints
    // "Next in 15s" (the full time) at once and the first tick, one second later, shows 14.
    auto = s0;
    timer = setInterval(() => { if (disposed || document.hidden || paused) return; auto -= 1; if (auto <= 0) { next(); return; } paintAuto(); }, 1000);
    if (timer && typeof timer.unref === 'function') timer.unref();   // (tests in Node: a pending countdown must not keep the process alive; a browser returns a number)
    paintAuto();
  }
  function stopAuto() { clearInterval(timer); timer = 0; auto = 0; paused = false; paintAuto(); }   // leaving the preview: no state change for the person's choice
  function pauseAuto() { if (!timer || paused) return; paused = true; paintAuto(); }
  function resumeAuto() { if (!timer || !paused) return; paused = false; paintAuto(); }
  function userStop() { sessionAuto = 'off'; stopAuto(); }       // Stop: no more automatic links this time (Start brings it back)
  function userStart() { sessionAuto = Number(prefs.get('random.auto', '15')) > 0 ? null : 15; startAuto(); }
  /** v2.6.3 (owner: the countdown and its buttons glitched while the bar animated). The countdown part is built ONCE and only its text changes each second; the buttons are the same
   *  elements all the time (they were rebuilt every second, so a press could land on a button that was just replaced). A change of state (off, running, paused) swaps the icon and fades once. */
  const autoUi = (() => {
    const time = h('span', { class: 'rnd-s-time' }), off = h('span', { class: 'rnd-s-off', text: 'Auto next off' });
    const main = h('button', { type: 'button', class: 'rnd-ab', on: { click: () => { if (!timer) userStart(); else if (paused) resumeAuto(); else pauseAuto(); } } });
    const stopB = h('button', { type: 'button', class: 'rnd-ab rnd-ab-stop', 'aria-label': 'Stop automatic next link', 'data-tip': 'Stop automatic next link', on: { click: () => userStop() } }, icon('stop', { size: 18 }));
    // v2.6.8 (owner): the badge shows its timer at once (state and text are set before the first countdown tick; it used to show \"Auto next off\" and an empty timer for a moment)
    const s0 = (() => { try { return autoSeconds(); } catch { return 0; } })();
    if (s0) time.textContent = `Next in ${s0}s`;
    const root = h('span', { class: 'rnd-s-auto', id: 'rnd-auto' }, off, time, main, stopB); root.dataset.state = s0 ? 'run' : 'off';
    return { root, time, main, state: '' };
  })();
  function paintAuto() {
    const u = autoUi, sig = !timer ? 'off' : paused ? 'paused' : 'run', changed = sig !== u.state;
    u.root.dataset.state = sig;
    if (sig !== 'off') u.time.textContent = sig === 'paused' ? `Paused at ${auto}s` : `Next in ${auto}s`;
    if (!changed) return;
    u.state = sig; autoSig = sig;
    const [ic, label] = sig === 'off' ? ['play', 'Start automatic next link'] : sig === 'paused' ? ['play', 'Resume'] : ['pause', 'Pause'];
    u.main.replaceChildren(icon(ic, { size: 18 })); u.main.setAttribute('aria-label', label); u.main.setAttribute('data-tip', label);
    if (u.root.animate && motionOk()) u.root.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 170, easing: 'ease-out' });
  }
  // a touch inside the preview means the person is reading: the countdown pauses (Resume continues it, Stop ends it)
  stage.addEventListener('pointerdown', () => { if (timer && !paused) pauseAuto(); });

  const onKey = (e) => { if (disposed || stage.hidden || e.target.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return; if (e.key === 'n' || e.key === 'N') { e.preventDefault(); next(); } };
  document.addEventListener('keydown', onKey);
  const off = engine.subscribe((ev) => { if (ev.type === 'change' && !hub.hidden) { panel.refresh(); paintCard(); } });

  paintCard(); paintQuick(); paintRecent();
  const back = ctx.pop && !presetFolder ? takeResume() : (takeResume(), null);   // a resume only counts when the person comes BACK (browser/phone Back), never on a fresh visit
  if (back && engine.getLink(back.current) && !engine.getLink(back.current).del) {
    for (const id of back.seen) seen.add(id); trail.push(...back.trail); picked.push(...back.picked); current = back.current;
    paintCard(); paintQuick(); paintRecent(); openPreview(back.current);
  } else if (presetFolder) next(true);   // "Random from this folder": no panel stop, a link opens straight away
  document.title = 'Random Discover | Linkivo';
  activeRefresh = async () => { if (disposed) return; panel.refresh(); if (!hub.hidden) { paintCard(); paintRecent(); } paintStrip(); };
  return () => { activeRefresh = null; disposed = true; trail.length = 0; clearTimeout(liveT); offLive.forEach((o) => o()); mini.destroy(); if (playLayer) { const l = playLayer; playLayer = null; l.remove(); } stopAuto(); off(); document.removeEventListener('keydown', onKey); wideMq.removeEventListener && wideMq.removeEventListener('change', placeStrip); try { stopPreview && stopPreview(); } catch { /* ignore */ } try { filterSheet && filterSheet.close(); } catch { /* ignore */ } try { optSheet && optSheet.close(); } catch { /* ignore */ } delete document.documentElement.dataset.rnd; setBar(true); };
}
