/**
 * Linkivo — js/features/preview/preview-page.js  (v2.3.0)
 * Purpose: the link Preview, route /link/:lid. Phones: full screen, no bottom bar, compact. Wide screens: a rounded panel on the right (like a watch page)
 *          with the other links of the same folder beside it. Header (favicon, title, address, fullscreen, open), tabs in the fixed order Page, Video, Photo,
 *          Screenshot, Details (only the ones that can work), a compact action bar at the bottom and a three-dot menu with everything else.
 *          It opens from the cached data at once. A link that was never looked up is fetched ONCE through the Worker (title, description, image, frameable,
 *          engine log) and the page updates in place. The tab used last (or most) opens first. A site that refuses framing never gets a Page tab.
 *          v2.3.1 (owner): phones get a bottom bar of Favourite (heart), Point up, Point down, Copy link, Open in new tab and a three-dot menu with the rest;
 *          "Open in new tab" also sits in the tab row as a bold primary strip. Wide screens: two columns, the preview on the left (minimum height 520px) and 20
 *          related links with favicons on the right; the whole page is centred.
 *          v2.3.2 (owner): the bar is icons only on every screen size; from 600px wide it also has Read later and Refresh data (Microlink first); the three-dot
 *          menu gets Microlink and thum.io on/off lines; a slim "Data Fetching (SERVICE)" strip shows while details are being loaded; opening a link starts
 *          the fetch by itself; the Details tab updates live (points); the card has a fixed, sensible height and its two columns scroll on their own.
 *          v2.6.0 (owner): from a folder the header gets Previous and Next link (the folder's own order, preview-queue.js; Left and Right arrow keys too); Open in new tab is the
 *          first button of the action bar; a floating Open in new tab icon sits at the bottom right of the preview area.
 * Page module: mount(container, ctx)
 * v2.4.2: `embedded.float()` returns one element placed at the bottom right corner of the preview area, above the action bar (Random's Random / Filters /
 *         Settings group). `embedded.bar()` should return nothing now: more buttons made the action bar wrap to two lines.
 * v2.4.1: also the preview INSIDE Random Discover. The Random page calls mount(el, { params: { lid }, query: {}, router, embedded: { src: 'random', onClose(), bar() -> Element[] } }):
 *          the related-links column is left out, Back calls onClose, `bar()` adds the Random page's own buttons (new random link, filters) to the action bar,
 *          and the open is recorded in History with the given src (the normal page records src "preview").      Pure logic: preview-model.js     Tabs: preview-tabs.js
 */
import { savedOn } from '../library/saved-prefs.js';
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { loadCss } from '../../core/css-loader.js';
import { prefs } from '../../core/local-prefs.js';
import { getEngine, recordOpen } from '../../core/app-data.js';
import { openMenu } from '../../ui/popover.js';
import { emptyState } from '../../ui/empty-state.js';
import { attachScrollRow } from '../../ui/scroll-row.js';
import { toast } from '../../ui/toast.js';
import { faviconUrl, linkTitle, safeHref } from '../library/folder-style.js';
import { clipTitle } from '../../core/page-meta.js';
import { bulk, linkMenuItems, copyText, pointsStepper, SAVE_ON, SAVE_OFF } from '../library/link-actions.js';
import { viewOnOpen, endPreviewVisit } from '../library/saved-later.js';
import { relatedBlock, noteOpened, noteClosed } from './preview-related.js';   // v2.6.2; v2.6.12: noteOpened / noteClosed keep the links of this visit out of Suggested (mostly)
import { flagsOf, listFlagsOf, announceSensChange } from '../../core/sensitive-lists.js';
import { getMyReport, undoReport } from '../../core/sensitive-reports.js';
import { motionOk } from '../../ui/motion.js';   // v2.7.2   // v2.6.2
import { TABS, TAB_LABELS, TAB_ICONS, availableTabs, pickTab, needsFetch, relatedLinks, tabLabel } from './preview-model.js';
import { buildPanel } from './preview-tabs.js';
import { ensureMeta, fetchStatus } from './preview-meta.js';   // v2.5.7: wantsMicrolink is no longer used here (no automatic refetch)
import { setInRandom } from './preview-ctx.js';
import { fullscreenPlan, canFullscreen, requestFull, exitFull } from './preview-fullscreen.js';   // v2.6.3
import { installState } from '../../core/install.js';
import { neighbours } from './preview-queue.js';   // v2.6.0
import { lastAttempt, failureNote } from '../../core/microlink.js';
import { shotQuota, isAdminView } from '../../core/admin.js';


const K_LAST = 'preview.tab', K_USE = 'preview.tabUse', K_DEF = 'preview.defaultTab', K_SIDE = 'preview.sideOpen';
const revealedUrls = new Set();   // v2.6.2: links the person chose "See anyway" for. v2.6.5: cleared when the preview closes, so "See anyway" is for ONE visit; one choice opens every tab of that link
const mq = (q) => (typeof matchMedia === 'function' ? matchMedia(q) : { matches: false, addEventListener() {}, removeEventListener() {} });
/** v2.3.1: the tab that opens first: the setting "Tab that opens first" when it is not "Last used" and exists for this link, else the old rule (last used, most used, first). */
const firstTab = (a) => { const d = prefs.get(K_DEF, 'last'); return d !== 'last' && a.includes(d) ? d : pickTab(a, prefs.get(K_LAST, null), prefs.get(K_USE, {})); };

const PV_MIN_H = 420, PV_MAX_H = 860;   // v2.6.13 (owner): the preview card on wide screens

export async function mount(container, ctx) {
  const engine = getEngine(), router = ctx.router;
  await loadCss('/css/pages/preview.css');
  const lid = ctx.params.lid;
  const emb = ctx.embedded || null;   // embedded.onGone (v2.5.0): Random picks the next link when this one is deleted, instead of closing
  setInRandom(!!(emb && emb.src === 'random'));   // v2.4.2: Microlink and thum.io follow the Random switches while Random shows this preview
  // v2.4.1 (owner): Back always lands in the folder the link lives in: the browser's own Back when we came from a page of this app (related links replace the entry,
  // so one step is enough), otherwise (a pasted address, a reload) straight into the link's folder, and only then the Library.
  const back = () => {
    if (emb) { endPreviewVisit(); emb.onClose(); return; }
    if (ctx.from) {
      // v2.5.4 (owner): closing a preview returns to the page it was opened from (History, Profile, Favourites, a folder, Random, Search...). Back does that when the browser's entry before this one
      // is that page; if it did not (a replaced entry, a reload, a different page), go there directly.
      const want = ctx.from; history.back();
      setTimeout(() => { try { const cur = location.pathname + location.search; if (cur.startsWith('/link/') || cur.split('?')[0] !== want.split('?')[0]) router.navigate(want, { replace: true }); } catch { /* the page is already gone */ } }, 500);
    }
    else { const l0 = engine && engine.getLink(lid); router.navigate(l0 && l0.fid && engine.getFolder(l0.fid) ? `/folder/${encodeURIComponent(l0.fid)}` : '/library', { replace: true }); }
  };
  const link = () => engine && engine.getLink(lid);
  if (!engine || !link() || link().del) {
    container.appendChild(h('div', { class: 'page' }, emptyState({ art: 'lost', title: 'This link is not available', text: 'It may have been deleted or moved to the Recycle Bin.', actions: [{ label: 'Back to library', primary: true, onClick: () => router.navigate('/library', { replace: true }) }] })));
    return;
  }

  let meta = await engine.getLinkMeta(lid), tab = null, panelNode = null, full = false, disposed = false;
  const stage = h('section', { class: 'pv-stage' }), tabsEl = h('div', { class: 'pv-tabs fade-x', role: 'tablist', 'aria-label': 'Preview views' }), panel = h('div', { class: 'pv-panel', role: 'tabpanel' });
  const head = h('header', { class: 'pv-head' }), bar = h('footer', { class: 'pv-bar', role: 'toolbar', 'aria-label': 'Link actions' });
  const side = h('aside', { class: 'pv-side', 'aria-label': 'Related links' });
  const fetching = h('div', { class: 'pv-fetch', role: 'status', 'aria-live': 'polite', hidden: true });
  const root = h('div', { class: 'pv page-enter' }, h('div', { class: 'pv-wrap' }, head, h('div', { class: 'pv-main' }, h('div', { class: 'pv-col' }, fetching, stage, bar), side)));
  container.appendChild(root);
  // v2.6.9 (owner item 22): this page is either the normal Preview, the Preview shown in the small popup window (?popup=1: only the preview, no app bars, no back / steps / fullscreen),
  // or the normal Preview whose content is parked while its popup window is open (a placeholder with Focus, Close and Bring back).
  const asPopup = !emb && new URLSearchParams(location.search).get('popup') === '1';
  // v2.6.12 (owner): the popup window used to get the class `is-full`, and `.pv.is-full .pv-side { display: none }` beat the popup rules, so the suggested column never worked there. It now has its own class `is-popup` (same full-window box, the column stays).
  if (asPopup) { document.documentElement.dataset.popupWin = '1'; document.documentElement.setAttribute('data-pv-full', ''); root.classList.add('is-popup'); }   // ! old: root.classList.add('is-full')
  const canPop = !asPopup && mq('(min-width: 900px) and (hover: hover) and (pointer: fine)').matches && typeof window.open === 'function';
  let popWin = null, popTimer = 0, parked = null;
  document.documentElement.dataset.pv = emb && emb.src === 'random' ? 'random' : '1';   // toast.css: on a phone toasts sit just above the action bar (above Random's floating group in Random)
  // v2.6.2 (owner): the toast sits at the bottom edge of the preview body: just above the action bar, and above the floating Random buttons in Random. The heights are measured.
  const measure = () => { const s = document.documentElement.style, fl = stage.querySelector('.rnd-fab'); s.setProperty('--pv-bar-h', `${bar.offsetHeight || 60}px`); s.setProperty('--pv-float-h', `${fl ? fl.offsetHeight : 0}px`); };
  // v2.6.12 (owner: "on PC the Random preview still scrolls a little although its height follows the browser height"): the CSS height (100dvh minus a fixed amount) did not know what really sits above the card
  // (page padding, the app header, a banner), so a few pixels always overflowed. On wide screens the card now takes EXACTLY the room left in the scroller: its height = scroller height - the card's top - the page's
  // bottom padding. Narrow screens and very short windows (under 420 px) keep the CSS rules. ! old: only the CSS clamp()/max() in css/pages/preview.css.
  const wrapEl = root.querySelector('.pv-wrap');
  // v2.6.13 (owner: "the Random preview gets shorter step by step, jumps back and shrinks again"): inside Random the `container` is as tall as this card, so measuring it fed the card's
  // height back into itself. Only a box that really SCROLLS has a height of its own; without one the window is the limit. The card is also never taller than PV_MAX_H.
  const scroller = () => { for (let n = wrapEl.parentElement; n && n !== document.body; n = n.parentElement) if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n; return null; };
  const fit = () => {
    if (!wrapEl || !wrapEl.isConnected || typeof getComputedStyle !== 'function') return;
    if (root.classList.contains('is-full') || root.classList.contains('is-popup') || typeof matchMedia !== 'function' || !matchMedia('(min-width: 900px)').matches) { wrapEl.style.removeProperty('height'); return; }   // the same width where css/pages/preview.css turns the card into a fixed-height box
    const sc = scroller(), wb = wrapEl.getBoundingClientRect();
    const top = sc ? wb.top - sc.getBoundingClientRect().top + sc.scrollTop : wb.top + window.scrollY;
    const padB = (parseFloat(getComputedStyle(root).paddingBottom) || 0) + (sc ? parseFloat(getComputedStyle(sc).paddingBottom) || 0 : 0);
    const room = Math.min(PV_MAX_H, Math.floor((sc ? sc.clientHeight : window.innerHeight) - top - padB - 1));
    if (room < PV_MIN_H) { wrapEl.style.removeProperty('height'); return; }
    wrapEl.style.height = `${room}px`;
    // v2.7.0 (owner: "the preview is a bit taller than needed, so a small scrollbar shows"): boxes BETWEEN the card and the scroller (Random's wrapper has its own bottom padding) are not in the sum above.
    // Ask the scroller itself what still overflows and give exactly that back (one pass: the card is not observed, so this can not loop).
    const box = sc || document.documentElement, over = box.scrollHeight - box.clientHeight;
    if (over > 0 && over <= 120) wrapEl.style.height = `${Math.max(PV_MIN_H, room - over)}px`;
  };
  const measureAll = () => { measure(); fit(); };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measureAll) : null; ro && ro.observe(bar); { const sc = wrapEl && typeof getComputedStyle === 'function' ? scroller() : null; ro && ro.observe(sc || document.documentElement); }
  addEventListener('resize', measureAll); requestAnimationFrame(fit);
  const paintFetch = () => { const st = fetchStatus.get(), on = st.lid === lid && !!st.engine; fetching.hidden = !on; fetching.replaceChildren(...(on ? [h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { text: isAdminView() ? `Data Fetching (${st.engine})` : 'Loading details' })] : [])); };
  const offFetch = fetchStatus.subscribe(paintFetch);
  stage.append(tabsEl, panel);
  if (emb && emb.float) { try { stage.appendChild(emb.float()); stage.classList.add('has-float'); } catch { /* optional */ } }   // v2.6.2: has-float adds room under the tab body so the last lines scroll clear of the floating buttons   // v2.4.2: Random's floating group, bottom right of the preview area
  // v2.6.0 (owner): the normal Preview also gets one floating icon in the bottom right corner of the preview area: Open in new tab, always in reach on top of any page
  let fab = null;
  function paintFab() {
    const l = link(); if (!l || emb) return;
    const href = safeHref(l.url);
    if (prefs.get('preview.fab', false) !== true) { if (fab) { fab.remove(); fab = null; } return; }   // v2.6.4 (owner): the floating button is OFF by default; Settings > Preview and metadata has a switch
    if (!fab) { fab = h('a', { class: 'pv-fab', target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Open in a new tab', 'data-tip': 'Open in new tab' }, icon('external', { size: 22 })); stage.appendChild(fab); }
    fab.setAttribute('href', href);
  }
  const detachTabs = attachScrollRow(tabsEl, { arrows: false });
  const stepper = pointsStepper(engine, lid, { compact: true });   // v2.6.2 (owner): [-] points [+] replaces the two thumb buttons; one element, so its number never blinks

  // ---- header ------------------------------------------------------------------------------------------------------
  // v2.6.0 (owner): opened from a folder, the Preview can step to the folder's previous and next link, in the order the folder showed them.
  // The entry is REPLACED (not pushed), so Back still leaves for the folder in one step, whatever number of links were stepped through.
  const around = () => (emb ? null : neighbours(lid, ctx.from, (id) => { const x = engine.getLink(id); return !!x && !x.del; }));
  const stepTo = (id) => { if (id) router.navigate(`/link/${encodeURIComponent(id)}`, { replace: true, from: ctx.from }); };
  function stepButtons() {
    const n = around(); if (!n) return [];
    const b = (ic, label, id) => h('button', { type: 'button', class: 'btn-icon pv-step', 'aria-label': label, 'data-tip': label, disabled: id ? null : '', on: { click: () => stepTo(id) } }, icon(ic, { size: 22 }));
    return [b('chevron-left', 'Previous link', n.prev), h('span', { class: 'pv-step-n', 'aria-label': `Link ${n.index} of ${n.total}`, text: `${n.index}/${n.total}` }), b('chevron-right', 'Next link', n.next)];
  }
  const onKey = (e) => {   // Left / Right step, F = fullscreen, Esc = zoom out (not while typing, not with a modifier key)
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const t = e.target; if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName || ''))) return;
    if (e.key === 'Escape') { const z = panel.querySelector('.pv-imgwrap.is-zoomed'); if (z) { e.preventDefault(); z.dispatchEvent(new CustomEvent('lk:unzoom')); } return; }
    if (parked || document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
    if ((e.key === 'f' || e.key === 'F') && !fsBtn.hidden) { e.preventDefault(); toggleFull(); return; }
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || asPopup) return;   // v2.6.9: no stepping while the preview is in its own window
    const n = around(); if (n) stepTo(e.key === 'ArrowLeft' ? n.prev : n.next);
  };
  document.addEventListener('keydown', onKey);
  const fsBtn = h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Fullscreen', 'data-tip': 'Fullscreen', on: { click: toggleFull } }, icon('expand', { size: 20 }));
  // v2.6.3 (owner): no Fullscreen button in the installed phone app; a phone's browser gets REAL fullscreen (not CSS); a browser without element fullscreen (iPhone Safari) has no button
  const fsPlan = fullscreenPlan({ touch: mq('(pointer: coarse)').matches, standalone: !!(installState.get() || {}).standalone, supported: canFullscreen() });
  fsBtn.hidden = !fsPlan.show;
  const popBtn = h('button', { type: 'button', class: 'btn-icon pv-popout', 'aria-label': 'Open in a small window', 'data-tip': 'Open in a small window', on: { click: () => openPopup() } }, icon('popout', { size: 20 }));
  /** v2.6.9 (owner item 22): a small window with the preview only (no tabs, no address bar: the browser's popup style); this page shows a placeholder until it is closed or brought back. */
  function openPopup() {
    if (popWin && !popWin.closed) { popWin.focus(); return; }
    const w = 1040, hgt = 720, left = Math.max(0, Math.round((screen.availWidth - w) / 2)), top = Math.max(0, Math.round((screen.availHeight - hgt) / 2));
    const win = window.open(`/link/${encodeURIComponent(lid)}?popup=1`, `lk-pv-${lid}`, `popup=yes,width=${w},height=${hgt},left=${left},top=${top},resizable=yes,scrollbars=yes`);
    if (!win) { toast('The browser blocked the small window. Allow pop-ups for this site and try again.', { type: 'error' }); return; }
    popWin = win; park();
    popTimer = setInterval(() => { if (!popWin || popWin.closed) bringBack(); }, 600);   // closed by hand: the preview returns here
  }
  /** Parks the preview (its nodes are kept, not rebuilt) and shows the placeholder in the same card. */
  function park() {
    if (parked) return;
    parked = [...root.childNodes];
    const l = link();
    const card = h('div', { class: 'pv-wrap pv-parked', role: 'status' },
      h('div', { class: 'pv-parked-in' },
        h('span', { class: 'pv-parked-ic', 'aria-hidden': 'true' }, icon('popout', { size: 30 })),
        h('h2', { class: 'pv-parked-t', text: 'This preview is open in a small window' }),
        h('p', { class: 'pv-parked-s', text: l ? linkTitle(l) : '' }),
        h('div', { class: 'pv-parked-acts' },
          h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => { try { popWin && popWin.focus(); } catch { /* ignore */ } } } }, icon('popout', { size: 18 }), 'Focus window'),
          // ! removed (v2.6.11, owner): the "Bring back" button did the same as "Close window" (closing the window brings the preview back), so only Focus and Close are left
          h('button', { type: 'button', class: 'btn', on: { click: () => { try { popWin && popWin.close(); } catch { /* ignore */ } bringBack(); } } }, icon('close', { size: 18 }), 'Close window'))));
    root.replaceChildren(card);
  }
  /** The window is closed (or the person asked): the preview content comes back exactly as it was. */
  function bringBack() {
    clearInterval(popTimer); popTimer = 0;
    try { if (popWin && !popWin.closed) popWin.close(); } catch { /* ignore */ }
    popWin = null;
    if (!parked) return;
    root.replaceChildren(...parked); parked = null; measure();
  }
  function paintHead() {
    const l = link(); if (!l) return;
    const fav = h('span', { class: 'pv-fav', 'aria-hidden': 'true' }, h('span', { class: 'lfav-l', text: (l.host || '?').replace(/^www\./, '').charAt(0).toUpperCase() }));
    const img = h('img', { src: faviconUrl(l.host), alt: '', width: '24', height: '24', referrerpolicy: 'no-referrer' }); img.addEventListener('error', () => img.remove(), { once: true }); fav.appendChild(img);
    head.replaceChildren(
      h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Back', 'data-tip': 'Back', on: { click: back } }, icon('arrow-left', { size: 22 })),
      fav,
      h('div', { class: 'pv-id' }, h('h1', { class: 'pv-title', text: linkTitle(l) }), h('p', { class: 'pv-url', text: l.url })),
      h('div', { class: 'pv-head-actions' }, ...stepButtons(), canPop && popBtn, sideBtn, fsBtn));   // v2.3.1: Open in new tab moved to the bottom bar and the tab row; v2.6.0: Previous / Next link when opened from a folder
    document.title = `${clipTitle(linkTitle(l))} - Preview | Linkivo`;   // v2.6.12 (owner): the same pattern as folders ("<title>... - Preview | Linkivo"); a long title is cut
  }

  // ---- action bar ----------------------------------------------------------------------------------------------------
  function paintBar() {
    const l = link(); if (!l) return;
    // v2.6.12 (owner): the bar is THREE zones so the points stepper is always exactly in the middle, in every format: [left group] [points] [right group], both groups with the same number of buttons.
    //   phone:        open in new tab, favourite       | points |  copy, three-dot
    //   wide (600px+): open in new tab, save for later, favourite | points |  copy, edit link, three-dot
    // What the bar shows directly is NOT repeated in the three-dot menu (the menu below drops exactly these). ! old: one 6 / 8 column grid with the stepper spanning columns 3-4 (not centred) and Fetch details in the bar.
    const b = (ic, label, fn, on = false, wide = false) => h('button', { type: 'button', class: ['pv-act', on && 'is-on', wide && 'pv-act-wide'], 'aria-label': label, 'aria-pressed': on ? 'true' : null, 'data-tip': label, on: { click: fn } }, icon(ic, { size: 22 }));
    const more = h('button', { type: 'button', class: 'pv-act', 'aria-label': 'More actions', 'aria-haspopup': 'menu', 'data-tip': 'More' }, icon('more-h', { size: 22 }));
    more.addEventListener('click', () => {
      const wide = typeof matchMedia === 'function' && matchMedia('(min-width: 600px)').matches;   // save for later and edit link are in the bar from this width
      const SHOWN = new Set(['Add to favourites', 'Remove from favourites', 'Points', 'Copy URL', 'Fetch details', 'Blur', 'Unblur', 'Move to folder', 'Copy to folder',   /* v2.7.2 (owner): Blur / Unblur left the three-dot (the cover has "See anyway" and "Blur again"); copy / move to a folder belong to the Library */ ...(wide ? [...(savedOn() ? [SAVE_ON, SAVE_OFF] : []), 'Edit link'] : [])]);   // 'Fetch details' of the shared menu is replaced by this page's own (below)
      // ! Removed in v2.6.8 (owner): the Microlink and thum.io lines left this menu. thum.io is a button in the Screenshot tab, Microlink a button in the Details tab.
      let items = linkMenuItems({ engine, link: link() }).filter((it) => !SHOWN.has(it.label));
      // v2.5.0 (owner review): the Random preview keeps what helps while you browse (block from Random, tags, save for later, check, delete, and a way to the folder) and drops the
      // organising actions (pin, move, copy to a folder), which belong to the Library. The normal Preview keeps the full list.
      if (emb && emb.src === 'random') {
        const DROP = new Set(['Pin to top', 'Unpin']), block = items.find((it) => /Random$/.test(it.label));
        // v2.6.2 (owner): blocking the link that is open in Random moves on to the next random link
        if (block && emb.onBlocked && block.label === 'Block from Random') { const orig = block.onSelect; block.onSelect = async () => { await orig(); const x = link(); if (x && x.bl) emb.onBlocked(); }; }
        const l1 = link(), where = l1 && l1.fid && engine.getFolder(l1.fid) ? { label: 'Show in its folder', icon: 'folder-open', onSelect: () => { if (emb.beforeFolder) emb.beforeFolder(); router.navigate(`/folder/${encodeURIComponent(l1.fid)}?show=${encodeURIComponent(l1.id)}`); } } : null;   // v2.6.3 (owner): the folder scrolls to this link and marks it for 5 seconds; v2.6.7: Back returns to this Random link
        items = [...(block ? [block, { separator: true }] : []), ...items.filter((it) => it !== block && !DROP.has(it.label)), ...(where ? [{ separator: true }, where] : [])];
      } else {
        // v2.6.3 (owner): the normal Preview has \"Show in its folder\" too (it matters when the link was opened from Search, History or a shared address)
        const l1 = link();
        if (l1 && l1.fid && engine.getFolder(l1.fid)) {
          const at = items.findIndex((it) => it.label === 'Move to folder');
          items.splice(at < 0 ? items.length : at, 0, { label: 'Show in its folder', icon: 'folder-open', onSelect: () => router.navigate(`/folder/${encodeURIComponent(l1.fid)}?show=${encodeURIComponent(l1.id)}`) });
        }
      }
      items.unshift({ label: 'Fetch details', icon: 'cloud-down', onSelect: () => load(true) }, { separator: true });   // v2.6.8 (owner): ONE name for this action everywhere; v2.6.12: always here (it left the wide bar), exactly once
      items.push({ separator: true }, reportItem());   // v2.7.5 (owner): report from the three-dot menu, in the normal and the Random preview alike
      more._m = openMenu(more, tidy([...items]));
    });
    const open = h('a', { class: ['pv-act', 'pv-act-open'], href: safeHref(l.url), target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Open in a new tab', 'data-tip': 'Open in new tab' }, icon('external', { size: 22 }));
    const save = savedOn() ? b('clock', l.rl ? SAVE_OFF : SAVE_ON, () => bulk.readLater(engine, [lid]), !!l.rl, true) : null;   // v2.6.12: gone while Save for later is off
    const edit = b('edit', 'Edit link', () => bulk.editLink(engine, [lid]), false, true);
    bar.replaceChildren(
      h('div', { class: 'pv-bar-g is-left' }, open, ...(save ? [save] : []), b('heart', l.fv ? 'Remove from favourites' : 'Add to favourites', () => bulk.favourite(engine, [lid]), !!l.fv)),
      h('div', { class: 'pv-bar-c' }, stepper),
      h('div', { class: 'pv-bar-g is-right' }, b('copy', 'Copy link', (e) => copyText(l.url, e.currentTarget)), edit, more, ...(emb && emb.bar ? emb.bar() : [])));   // v2.6.3: the copy icon turns into a tick, no toast
  }
  /** v2.7.5: the same two-way report as the Details tab (sens-section.js): a link the lists cover is reported "not sensitive", any other "sensitive"; a sent report can be cancelled. */
  function reportItem() {
    const l = link(), after = () => announceSensChange();   // the cover and the Details block both listen for it
    const adapter = engine.adapter || null, uid = engine.uid || '';
    if (getMyReport(l)) return { label: 'Cancel report', icon: 'flag', onSelect: async () => { const r = await undoReport({ link: l, adapter, uid }); if (r.undone) { toast('Report cancelled.'); after(); } } };
    const t = listFlagsOf(l) ? 'n' : 's';   // v2.7.6 (owner): the item names the report it sends
    return { label: t === 'n' ? 'Report not sensitive' : 'Report sensitive', icon: 'flag', onSelect: () => import('./report-flow.js').then((m) => m.openReportFlow({ link: l, t, engine, onChange: after })) };
  }
  /** Removing items can leave two separators in a row, or one at the start or end of the menu. */
  const tidy = (items) => items.filter((it, i, a) => !(it.separator && (i === 0 || i === a.length - 1 || a[i - 1].separator)));

  // ---- tabs ---------------------------------------------------------------------------------------------------------
  const avail = () => availableTabs(link(), meta);
  // v2.6.2 (owner): the suggested list is a column on a wide screen (1100px and up) and the LAST tab (after Details) everywhere else
  // v2.6.10 (owner: the suggested bar collapse / expand did nothing in the small window): the window is 1040px wide, under the 1100px this query needs, so the column and its toggle never existed there.
  // The popup counts as "wide" from 900px. ! old: const sideWide = mq('(min-width: 1100px)');
  const sideWide = mq(asPopup ? '(min-width: 900px)' : '(min-width: 1100px)');
  const relWanted = () => !emb && prefs.get('preview.related', true) !== false;
  const relTab = () => relWanted() && !sideWide.matches;
  // v2.6.8 (owner): the hide / show button of the suggested column lives in the HEADER, next to Fullscreen (PC only). A hidden column is gone completely: no rail, nothing left behind.
  const sideBtn = h('button', { type: 'button', class: 'btn-icon pv-side-toggle', on: { click: () => { prefs.set(K_SIDE, !(prefs.get(K_SIDE, true) !== false)); paintSide(); } } }, icon('panel', { size: 20 }));
  const paintSideBtn = () => {
    const open = prefs.get(K_SIDE, true) !== false, on = relWanted() && sideWide.matches;
    sideBtn.hidden = !on; sideBtn.setAttribute('aria-pressed', String(open));
    const t = open ? 'Hide suggested links' : 'Show suggested links'; sideBtn.setAttribute('aria-label', t); sideBtn.setAttribute('data-tip', t);
  };
  const hasTab = (t) => (t === 'related' ? relTab() : avail().includes(t));
  function paintTabs() {
    const a = avail();
    const l = link();
    const ids = [...TABS.filter((t) => a.includes(t)), ...(relTab() ? ['related'] : [])];
    // v2.6.2 (owner): Open in new tab is the FIRST button of the tab row (css moves it to the far end on a wide screen)
    tabsEl.replaceChildren(h('a', { class: 'pv-tab pv-tab-open', href: safeHref(l.url), target: '_blank', rel: 'noopener noreferrer' }, icon('external', { size: 16 }), h('span', { text: 'Open in new tab' })),
      ...ids.map((t) => h('button', { type: 'button', role: 'tab', class: 'pv-tab', 'aria-selected': String(t === tab), 'data-tab': t, on: { click: () => choose(t, true) } }, icon(TAB_ICONS[t], { size: 18 }), h('span', { text: tabLabel(t, link()) }))));
  }
  const onSideMq = () => { paintTabs(); if (tab === 'related' && !relTab()) choose(firstTab(avail()), false); };
  sideWide.addEventListener && sideWide.addEventListener('change', onSideMq);
  function choose(t, user) {
    if (user) { prefs.set(K_LAST, t); const use = { ...(prefs.get(K_USE, {}) || {}) }; use[t] = (use[t] || 0) + 1; prefs.set(K_USE, use); }
    tab = t; paintTabs();
    panelNode?.dispose?.();
    const built = t === 'related' ? { el: h('div', { class: 'pv-tabbody pv-relbody' }, relatedBlock(engine, link())) } : buildPanel(t, { link: link(), meta, engine, refetch: (o = {}) => load(!o.microlink, o), fullscreen: () => full, onSafe: () => paintVeil() });
    panelNode = built; panel.replaceChildren(built.el);
    panel.setAttribute('aria-label', tabLabel(t, link()));
    root.dataset.tab = t;
    edgeStrips(); paintVeil();
  }
  /** v2.6.2 (owner): "Blur sensitive content" in the preview = a cover over the main body of the tab (icon, text, See anyway). The page underneath loads exactly as always; nothing is zoomed.
   *  One "See anyway" removes the cover from every tab of that link. Details and Suggested have no pictures, so they are never covered (Details holds "Not a sensitive URL"). */
  // ---- v2.7.2 (owner): on a touch screen a sideways swipe on the tab body (or the tab row) moves to the next / previous tab and the new tab slides in from that side.
  //      A zoomed picture, a slider, a field or a scrolling row keeps its own swipe. The live page (an iframe) gets two slim edge strips, since its touches never reach this page.
  function swipeTabs(dir, fromX) {
    const ids = [...TABS.filter((x) => avail().includes(x)), ...(relTab() ? ['related'] : [])], i = ids.indexOf(tab), to = ids[i + dir];
    if (!to) return false;
    choose(to, true);
    if (motionOk() && panel.animate) panel.animate([{ transform: `translateX(${dir * 36}px)`, opacity: 0.2 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    tabsEl.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: motionOk() ? 'smooth' : 'auto' });
    void fromX; return true;
  }
  function attachSwipe(el) {
    if (typeof matchMedia !== 'function' || !matchMedia('(pointer: coarse)').matches) return () => {};
    let s = null;
    const stop = (t) => !!t.closest && !!t.closest('input, textarea, select, video, audio, [data-noswipe], .pv-imgwrap.is-pinched, .pv-reblur');
    const scrollsSideways = (t) => { for (let n = t; n && n !== el; n = n.parentElement) { if (n.scrollWidth > n.clientWidth + 4 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true; } return false; };
    const down = (e) => { if (e.touches.length !== 1 || stop(e.target) || scrollsSideways(e.target)) { s = null; return; } const t = e.touches[0]; s = { x: t.clientX, y: t.clientY, at: Date.now(), on: false }; };
    const move = (e) => { if (!s) return; if (e.touches.length !== 1) { s = null; return; } const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y; if (!s.on && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.6) s.on = true; };
    const up = (e) => { if (!s) return; const t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y, fast = Date.now() - s.at < 600; const go = s.on && Math.abs(dx) > (fast ? 48 : 90) && Math.abs(dx) > Math.abs(dy) * 1.6; s = null; if (go) swipeTabs(dx < 0 ? 1 : -1); };
    el.addEventListener('touchstart', down, { passive: true }); el.addEventListener('touchmove', move, { passive: true }); el.addEventListener('touchend', up, { passive: true }); el.addEventListener('touchcancel', () => { s = null; }, { passive: true });
    return () => { el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', up); };
  }
  // v2.7.3 (owner): sliding the TAB ROW sideways only scrolls the row; it must not switch the tab (it also glitched against the row's own scrolling). Only a swipe in the content below switches tabs.
  // ! const detailsSwipe = [attachSwipe(panel), attachSwipe(tabsEl)];   (the tab row listener was removed)
  const detachSwipe = [attachSwipe(panel)];
  const edgeStrips = () => {
    panel.querySelectorAll('.pv-edge').forEach((n) => n.remove());
    if (!panel.querySelector('iframe') || !matchMedia('(pointer: coarse)').matches) return;
    for (const side of ['l', 'r']) { const strip = h('div', { class: `pv-edge is-${side}`, 'aria-hidden': 'true' }); panel.appendChild(strip); detachSwipe.push(attachSwipe(strip)); }
  };

  function paintVeil() {
    panel.querySelector('.pv-veil')?.remove(); panel.querySelector('.pv-reblur')?.remove();
    const l = link();
    if (!l || tab === 'details' || tab === 'related' || document.documentElement.dataset.blur !== 'on' || !flagsOf(l)) return;
    // v2.7.2 (owner): after "See anyway" a small "Blur again" button covers the picture again; the choice only lasts for this visit
    if (revealedUrls.has(l.url)) { panel.appendChild(h('button', { type: 'button', class: 'pv-reblur', 'aria-label': 'Blur this page again', on: { click: () => { revealedUrls.delete(l.url); paintVeil(); } } }, icon('eye-off', { size: 16 }), h('span', { text: 'Blur again' }))); return; }
    panel.appendChild(h('div', { class: 'pv-veil', role: 'group', 'aria-label': 'Sensitive content' },
      h('div', { class: 'pv-veil-in' }, icon('eye-off', { size: 34 }), h('strong', { text: 'Sensitive content' }), h('p', { text: 'This link may show adult or violent material. Nothing is blocked.' }),
        h('button', { type: 'button', class: 'btn btn-primary', text: 'See anyway', on: { click: () => { revealedUrls.add(l.url); paintVeil(); } } }))));
  }
  /** v2.6.2 (owner): fullscreen keeps the WHOLE preview (header with a close button at the top right, tabs, floating buttons, action bar); only the app's own bars step aside.
   *  A mouse screen uses the browser's real fullscreen on the whole page (so toasts and popups still show). A touch screen uses a CSS-only fullscreen: the phone's browser
   *  fullscreen shows a system notice that stays on screen and covers the action bar. */
  function toggleFull() {
    full = !full;
    if (!asPopup) { root.classList.toggle('is-full', full); document.documentElement.toggleAttribute('data-pv-full', full); }   // v2.6.12: in the popup window the app bars are always away and the layout never changes; only the browser's real fullscreen toggles
    // v2.6.3: always the browser's real fullscreen where it exists (a phone's browser too); the CSS `is-full` above only steps the app's own bars aside
    if (full && fsPlan.real) requestFull(); else if (!full) exitFull();
    fsBtn.replaceChildren(icon(full ? 'close' : 'expand', { size: 20 })); fsBtn.setAttribute('aria-label', full ? 'Exit fullscreen' : 'Fullscreen'); fsBtn.setAttribute('data-tip', full ? 'Exit fullscreen' : 'Fullscreen');
    if (!asPopup) fsBtn.classList.toggle('pv-fs-close', full);
  }
  const onFsChange = () => { if (!document.fullscreenElement && full) toggleFull(); };
  document.addEventListener('fullscreenchange', onFsChange);
  window.addEventListener('lk:sens', paintVeil);   // v2.6.5: a Blur / Do not blur choice, a report or a whitelist change shows or removes the cover at once

  // ---- the other links of the folder (wide screens) ----------------------------------------------------------------------------------------
  function paintSide() {
    const l = link(); if (!l) return;
    const showRel = relWanted();   // setting "Show related links"
    side.hidden = !showRel; root.classList.toggle('no-side', !showRel); paintSideBtn(); if (!showRel) return;
    // v2.6.2 (owner): the column can be hidden (a slim rail with the show button stays) and shown again; the choice is remembered on this device
    const open = prefs.get(K_SIDE, true) !== false;
    root.classList.toggle('side-collapsed', !open);
    side.replaceChildren(relatedBlock(engine, l, { limit: 20 }));   // v2.6.8: the toggle moved to the header (sideBtn)
  }

  // ---- metadata: opened from the cache, fetched once when the link was never looked up ------------------------------------------------------
  async function load(force = false, { microlink = false } = {}) {
    if (!force && !microlink && !needsFetch(link(), meta)) return;   // v2.5.7 (owner): a link that was looked up before is never fetched again on open; Details > Refresh details does it on request
    const res = await ensureMeta(engine, lid, { force, microlink });
    if (disposed) return;
    if (res.error) { toast(res.error, { type: 'error' }); panelNode?.update?.({ link: link(), meta, error: res.error }); return; }
    // v2.6.12 (owner): a Microlink lookup that gave nothing says so in ONE clear note (Details tab); no counter, no disabled button
    if (microlink && !lastAttempt().ok) panelNode?.update?.({ link: link(), meta, error: failureNote(lastAttempt()) });
    if (res.cached && !force && !microlink) return;               // nothing new arrived
    meta = await engine.getLinkMeta(lid);
    /* v2.6.1: the refreshed details show on the page, no toast */
    paintHead(); paintTabs();
    if (!hasTab(tab)) choose(firstTab(avail()), false);
    else if (tab === 'details' || tab === 'photo' || tab === 'video' || tab === 'page') choose(tab, false);   // new data for the open tab
    paintVeil();                                    // v2.6.2: the new title or address may make the link sensitive
  }

  // ---- first paint ------------------------------------------------------------------------------------------------------------------------------
  paintHead(); paintBar(); paintSide(); paintFab();
  choose(firstTab(avail()), false);
  (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : setTimeout)(measure);
  noteOpened(lid);
  recordOpen(link(), emb ? emb.src : 'preview');
  viewOnOpen(engine, link());   // v2.6.13: a link saved while it is on screen is not "viewed" until the preview was closed and opened again
  // v2.6.12 (owner): a saved-for-later link that is shown (Random) or opened gets the "viewed after saving" mark; it is NOT removed from Saved for later   // v2.4.1: every preview is one History entry (repeats within seconds count once)
  const off = engine.subscribe((e) => { if (e.type === 'change' && (e.links || []).includes(lid)) { if (!link() || link().del) { if (emb && emb.onGone) emb.onGone(); else back(); return; } paintHead(); paintBar(); if (tab === 'details') panelNode?.update?.({ link: link(), meta }); } });   // v2.3.2: points and flags update live in Details
  load();

  return () => { setTimeout(() => { if (!/^\/(link\/|random)/.test(location.pathname)) endPreviewVisit(); }, 0); noteClosed(); disposed = true; clearInterval(popTimer); delete document.documentElement.dataset.popupWin; window.removeEventListener('lk:sens', paintVeil); revealedUrls.clear(); document.removeEventListener('keydown', onKey);   // v2.6.5 (owner): "See anyway" lasts for this visit only; opening the link again covers it again until it is marked "Do not blur"
    setInRandom(false); off(); offFetch(); delete document.documentElement.dataset.pv; document.documentElement.removeAttribute('data-pv-full'); ro && ro.disconnect(); removeEventListener('resize', measureAll); sideWide.removeEventListener && sideWide.removeEventListener('change', onSideMq); for (const v of ['--pv-bar-h', '--pv-float-h']) document.documentElement.style.removeProperty(v); detachTabs(); detachSwipe.forEach((f) => f()); document.removeEventListener('fullscreenchange', onFsChange); panelNode?.dispose?.(); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); };
}
