/**
 * Linkivo — js/ui/selection-bar.js  (v2.6.12)
 * Purpose: owner request (v2.6.12): normal text on the website can be selected (right-click and the phone's long-press menu stay blocked, see core/input-guards.js). When some text IS selected (mouse screens only since v2.6.13; phones use their own menu), the app shows its own
 *          small bar (a right click on the selection brings it to the pointer) next to the selection: Copy, Search in Linkivo and, only when it fits, Open / Save to Linkivo (the selection is a web address) and Share (the browser can share).
 *          It never shows for text inside a text field (the field has its own behaviour), inside the bar itself, or for a one-character selection; it hides on scroll, on a click elsewhere and when the selection ends.
 *          Setting: Settings > Behavior > "Actions for selected text" (device only, on by default).
 * API: installSelectionBar({ navigate }) -> destroy()     selectionActions(text, { canShare }) -> string[] (pure, tested)     looksLikeUrl(text) -> string | '' (pure, tested)
 */
import { h } from '../core/dom.js';
import { icon } from './icons.js';
import { loadCss } from '../core/css-loader.js';
import { prefs } from '../core/local-prefs.js';
import { toast } from './toast.js';
import { flashIcon } from './flash-icon.js';
import { overlayCount, requestCloseAll } from '../core/overlay-registry.js';

const MAX_TEXT = 4000;

/** A selected text that is one web address (with or without the scheme) -> the address with a scheme; anything else -> ''. */
export function looksLikeUrl(text) {
  const t = String(text || '').trim();
  if (!t || /\s/.test(t) || t.length > 2000) return '';
  if (/^https?:\/\/[^\s/$.?#][^\s]*$/i.test(t)) return t;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/[^\s]*)?$/i.test(t)) return `https://${t}`;
  return '';
}

/** Which actions the bar offers for a selected text (ids, in order). */
export function selectionActions(text, { canShare = false } = {}) {
  const t = String(text || '').trim(); if (t.length < 2) return [];
  const acts = ['copy'];
  if (looksLikeUrl(t)) acts.push('open', 'save'); else acts.push('search');
  if (canShare) acts.push('share');
  return acts;
}

const META = {
  copy: { icon: 'copy', label: 'Copy' }, search: { icon: 'search', label: 'Search in Linkivo' }, open: { icon: 'external', label: 'Open link' },
  save: { icon: 'plus', label: 'Save to Linkivo' }, share: { icon: 'share', label: 'Share' }
};

async function copyPlain(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back to the old way below */ }
  try { const ta = h('textarea', { style: { position: 'fixed', top: '-100px', opacity: '0' }, readonly: '' }); ta.value = text; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return !!ok; } catch { return false; }
}

export function installSelectionBar({ navigate = () => {} } = {}) {
  let bar = null, timer = 0, shownFor = '';
  // v2.6.13 (owner): on a phone only the device's own menu is used (two menus came up together, and a web page cannot switch the device's one off without blocking selection)
  if (typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches) return () => {};

  function hide() { clearTimeout(timer); if (!bar) return; const b = bar; bar = null; shownFor = ''; b.classList.remove('is-on'); setTimeout(() => b.remove(), 160); }

  function selectedText() {
    const sel = typeof getSelection === 'function' ? getSelection() : null;
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const a = document.activeElement;
    if (a && /^(input|textarea)$/i.test(a.tagName)) return null;   // a text field keeps its own behaviour
    const node = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    if (node && node.closest && node.closest('.selbar, input, textarea, [contenteditable="true"], [data-no-selbar]')) return null;
    const text = sel.toString().replace(/\u00a0/g, ' ').trim();
    if (text.length < 2 || text.length > MAX_TEXT) return null;
    return { sel, text };
  }

  async function run(id, text, button = null) {
    if (id === 'copy') { if (await copyPlain(text)) flashIcon(button); else toast('Copy is blocked by the browser.', { type: 'info', duration: 1400 }); }
    else if (id === 'search' || id === 'save') {
      const had = overlayCount();
      if (!(await requestCloseAll())) { hide(); return; }   // a popup with unsaved work said no
      if (had) await new Promise((res) => setTimeout(res, 220));   // its Back entry is gone before the page changes
      navigate(id === 'search' ? `/search?q=${encodeURIComponent(text.slice(0, 200))}` : `/share?url=${encodeURIComponent(looksLikeUrl(text))}`);
    }
    else if (id === 'open') window.open(looksLikeUrl(text), '_blank', 'noopener,noreferrer');
    else if (id === 'share') { try { await navigator.share({ text }); } catch { /* cancelled */ } }
    try { getSelection().removeAllRanges(); } catch { /* ignore */ }
    hide();
  }

  function place(el, rect) {
    const vw = window.innerWidth, vh = window.innerHeight, w = el.offsetWidth || 160, hgt = el.offsetHeight || 44, gap = 10, pad = 8;
    const above = rect.top - hgt - gap;
    let top = above >= pad ? above : rect.bottom + gap;
    if (top + hgt > vh - pad) top = Math.max(pad, above >= pad ? above : vh - hgt - pad);
    const left = Math.min(Math.max(pad, rect.left + rect.width / 2 - w / 2), vw - w - pad);
    el.style.top = `${Math.round(top)}px`; el.style.left = `${Math.round(left)}px`;
  }

  async function show(at = null) {
    if (prefs.get('ui.selBar', true) === false) return hide();
    const got = selectedText();
    if (!got) return hide();
    const acts = selectionActions(got.text, { canShare: false });
    if (!acts.length) return hide();
    await loadCss('/css/components/selection-bar.css');
    const r = at ? { left: at.x, width: 0, height: 1, top: at.y, bottom: at.y } : got.sel.getRangeAt(0).getBoundingClientRect();   // `at` = the right-click position
    if (!r || (!r.width && !r.height)) return hide();
    if (bar && shownFor === got.text) { place(bar, r); return; }   // the same selection moved a little: just follow it
    if (bar) { bar.remove(); bar = null; }
    shownFor = got.text;
    const el = h('div', { class: 'selbar', role: 'toolbar', 'aria-label': 'Actions for the selected text' },
      ...acts.map((id) => h('button', { type: 'button', class: 'selbar-b', 'aria-label': META[id].label, 'data-tip': META[id].label, on: { pointerdown: (e) => e.preventDefault(), click: (e) => run(id, got.text, e.currentTarget) } }, icon(META[id].icon, { size: 18 }), id === 'copy' || id === 'search' ? h('span', { class: 'selbar-t', text: id === 'copy' ? 'Copy' : 'Search' }) : null)));
    document.body.appendChild(el); bar = el; place(el, r);
    requestAnimationFrame(() => el.classList.add('is-on'));
  }

  // v2.7.0 (owner: "on PC the menu must not come by itself, only on right click"): a new selection shows nothing; input-guards asks for the bar on right click (lk:selmenu).
  const onChange = () => { const g = typeof getSelection === 'function' ? getSelection() : null; if (!g || g.isCollapsed) hide(); else if (bar && g.toString().trim() !== shownFor) hide(); };
  /** v2.7.0 (owner): doing anything else (a click, a button, a new tab or popup, another page) drops the selection. A text field keeps its own; Shift / Ctrl clicks may still extend. */
  const drop = () => { const a = document.activeElement; if (a && /^(input|textarea)$/i.test(a.tagName)) return hide(); try { const g = getSelection(); if (g && !g.isCollapsed) g.removeAllRanges(); } catch { /* ignore */ } hide(); };
  const onDown = (e) => { if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return; if (e.target.closest && e.target.closest('.selbar, input, textarea, [contenteditable="true"]')) return; drop(); };
  const onScroll = () => { if (bar) hide(); };
  const onKey = (e) => { if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || /^(Shift|Control|Meta|Alt|ContextMenu)$/.test(e.key)) return; if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') drop(); };
  const onMenu = (e) => { clearTimeout(timer); show(e.detail); };
  window.addEventListener('lk:selmenu', onMenu);
  document.addEventListener('selectionchange', onChange);
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  document.addEventListener('keydown', onKey);
  window.addEventListener('blur', drop); window.addEventListener('popstate', drop);
  return () => { window.removeEventListener('lk:selmenu', onMenu); document.removeEventListener('selectionchange', onChange); document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('scroll', onScroll, true); document.removeEventListener('keydown', onKey); window.removeEventListener('blur', drop); window.removeEventListener('popstate', drop); hide(); };
}
