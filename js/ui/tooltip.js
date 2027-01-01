/**
 * Linkivo — js/ui/tooltip.js  (v2.1.3)
 * Purpose: one tooltip for the whole app (owner request, v2.1.3).
 *   - Mouse: hover an element for about half a second and its details appear (keyboard focus shows it at once).
 *   - Touch: LONG-PRESS an element and its name appears above the finger (this is how the mobile bottom bar shows the name of each tab).
 *     The tap that ends a long press does not open the link.
 *   Text comes from `data-tip`; icon-only buttons fall back to their `aria-label`, so every icon button gets a tooltip for free.
 *   Add `data-tip-pos="right|top|bottom"` to force a side (the collapsed sidebar uses right).
 * Safe by construction: the text is set with textContent. One element, role="tooltip", never takes pointer events.
 * API: initTooltips() -> destroy()     tipTextOf(el) -> string (pure, tested)     TIP_SELECTOR
 */
const HOVER_DELAY = 450, LONG_PRESS_MS = 420, TOUCH_SHOW_MS = 1600, MOVE_CANCEL_PX = 10;
export const TIP_SELECTOR = '[data-tip], .btn-icon[aria-label], .bar-item[aria-label], .swatch[aria-label], .switch-hit[aria-label]';

/** The text to show for an element: data-tip first, then the aria-label of icon-only controls. */
export function tipTextOf(el) {
  if (!el || !el.getAttribute) return '';
  if (el.hasAttribute('data-no-tip')) return '';   // v2.6.4: an element can opt out of the tooltip completely
  const t = el.getAttribute('data-tip');
  if (t) return t.trim();
  return (el.getAttribute('aria-label') || '').trim();
}

export function initTooltips() {
  const tip = document.createElement('div');
  tip.className = 'tip'; tip.setAttribute('role', 'tooltip'); tip.id = 'lk-tip';
  document.body.appendChild(tip);
  let target = null, hoverTimer = 0, hideTimer = 0, press = null, swallowClick = false, touchedAt = 0;

  const find = (node) => (node && node.closest ? node.closest(TIP_SELECTOR) : null);

  function place(el) {
    // v2.4.1: the profile link sits inside an outlined badge; place the tip beside the whole badge, never over the picture
    const r = (el.matches('.pf-link') && el.closest('.pf-badge') ? el.closest('.pf-badge') : el).getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight, gap = 8;
    let side = el.getAttribute('data-tip-pos') || (el.closest('.sidebar') ? 'right' : el.closest('.bar') ? 'top' : 'bottom');
    let left, top;
    if (side === 'right') { left = r.right + gap; top = r.top + (r.height - th) / 2; }
    else if (side === 'top') { left = r.left + (r.width - tw) / 2; top = r.top - th - gap; }
    else { left = r.left + (r.width - tw) / 2; top = r.bottom + gap; }
    if (side === 'bottom' && top + th > innerHeight - 4) top = r.top - th - gap;
    if (side === 'top' && top < 4) top = r.bottom + gap;
    tip.style.left = Math.round(Math.max(6, Math.min(left, innerWidth - tw - 6))) + 'px';
    tip.style.top = Math.round(Math.max(6, Math.min(top, innerHeight - th - 6))) + 'px';
  }

  function show(el) {
    const text = tipTextOf(el);
    // v2.7.9 (owner: two tooltips on Menu): a button with its own hold action never gets this one after a touch, by any path (long press, focus, emulated hover)
    if (!text || (el.hasAttribute('data-hold') && Date.now() - touchedAt < 5000)) return;
    clearTimeout(hideTimer);
    target = el;
    tip.textContent = text;
    tip.classList.add('is-on');
    place(el);
    el.setAttribute('aria-describedby', 'lk-tip');
  }
  function hide() {
    clearTimeout(hoverTimer); clearTimeout(hideTimer);
    tip.classList.remove('is-on');
    if (target) { target.removeAttribute('aria-describedby'); target = null; }
  }

  // ---- mouse and keyboard
  function onOver(e) {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    // v2.6.4 (owner): an element with a native `title` showed the browser's own box on top of ours. The title moves into data-tip the moment the
    // pointer reaches it (before the browser's delay), so only the one app tooltip exists. Frames keep their title (accessibility, no tooltip over a page).
    const named = e.target && e.target.closest ? e.target.closest('[title]') : null;
    if (named && named.tagName !== 'IFRAME' && !named.hasAttribute('data-native-title')) {
      const txt = (named.getAttribute('title') || '').trim();
      if (!txt) { /* an empty title is left alone */ } else { if (!named.hasAttribute('data-tip')) named.setAttribute('data-tip', txt); named.removeAttribute('title'); }
    }
    const el = find(e.target);
    if (!el || el === target) return;
    hide();
    hoverTimer = setTimeout(() => show(el), HOVER_DELAY);
  }
  function onOut(e) { const el = find(e.target); if (el && (!e.relatedTarget || !el.contains(e.relatedTarget))) hide(); }
  function onFocusIn(e) { const el = find(e.target); if (el && el.matches(':focus-visible')) { hide(); show(el); } }

  // ---- touch: long-press
  function onDown(e) {
    if (e.pointerType === 'mouse') return;
    touchedAt = Date.now();
    const el = find(e.target);
    if (el && el.hasAttribute('data-hold')) { hide(); return; }
    if (!el) return;
    press = { el, x: e.clientX, y: e.clientY, fired: false, timer: setTimeout(() => { if (el.hasAttribute('data-hold')) return; press.fired = true; swallowClick = true; show(el); }, LONG_PRESS_MS) };   // v2.7.8: a held button with its own action shows no tooltip
  }
  function onMove(e) { if (press && !press.fired && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_CANCEL_PX) { clearTimeout(press.timer); press = null; } }
  function onUp() {
    if (!press) return;
    clearTimeout(press.timer);
    if (press.fired) { clearTimeout(hideTimer); hideTimer = setTimeout(hide, TOUCH_SHOW_MS); setTimeout(() => { swallowClick = false; }, 350); }
    press = null;
  }
  function onClickCapture(e) { if (swallowClick) { e.preventDefault(); e.stopPropagation(); swallowClick = false; } else if (target) hide(); }

  const on = (t, ev, fn, o) => t.addEventListener(ev, fn, o);
  on(document, 'pointerover', onOver, true); on(document, 'pointerout', onOut); on(document, 'focusin', onFocusIn); on(document, 'focusout', hide);
  on(document, 'pointerdown', onDown, { passive: true }); on(document, 'pointermove', onMove, { passive: true });
  on(document, 'pointerup', onUp); on(document, 'pointercancel', () => { clearTimeout(press?.timer); press = null; });
  on(document, 'click', onClickCapture, true);
  on(document, 'keydown', (e) => { if (e.key === 'Escape') hide(); });
  on(document, 'scroll', hide, true); on(window, 'resize', hide);

  return () => { hide(); tip.remove(); document.removeEventListener('pointerover', onOver, true); document.removeEventListener('pointerout', onOut); document.removeEventListener('click', onClickCapture, true); };
}
