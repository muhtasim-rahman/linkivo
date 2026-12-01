/**
 * Linkivo — js/core/enter-next.js  (v2.6.4)
 * Purpose: owner request (v2.6.4): in every popup and page, Enter inside a text field must act like a form: go to the NEXT field when there is
 *          one, and press the main button (Save, Import, Sign in ...) from the LAST field. Fields that handle Enter themselves (they call
 *          preventDefault) are left alone, so older per-field handlers keep working. Search boxes, text areas, checkboxes and anything
 *          marked data-enter="off" are never touched. The button is only pressed inside a dialog or a form, never on a plain page.
 * API: installEnterNext() -> remove()     nextFieldOf(field, scope) -> Element|null (pure enough to test)     primaryOf(scope) -> HTMLElement|null
 */
const TEXTY = new Set(['text', 'url', 'email', 'password', 'number', 'tel', '']);
const SCOPE = 'form, [role="dialog"], [role="alertdialog"], .sheet';

const visible = (el) => { if (!el || el.hidden || el.closest('[hidden]')) return false; const cs = el.ownerDocument.defaultView.getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden'; };

/** All text-like fields of a scope that a person could type in, in document order. */
export function fieldsOf(scope) {
  return [...scope.querySelectorAll('input')].filter((i) => TEXTY.has((i.getAttribute('type') || 'text').toLowerCase()) && !i.disabled && !i.readOnly && i.getAttribute('data-enter') !== 'off' && visible(i));
}
export function nextFieldOf(field, scope) {
  const all = fieldsOf(scope), at = all.indexOf(field);
  return at >= 0 && at < all.length - 1 ? all[at + 1] : null;
}
/** The button that "submits" a scope: marked data-enter, a submit button, or the primary button. */
export function primaryOf(scope) {
  const pick = (sel) => [...scope.querySelectorAll(sel)].find((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true' && visible(b));
  return pick('[data-enter]') || pick('button[type="submit"]') || pick('.btn-primary') || null;
}

export function installEnterNext() {
  const onKey = (e) => {
    if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const f = e.target;
    if (!f || f.tagName !== 'INPUT') return;
    const type = (f.getAttribute('type') || 'text').toLowerCase();
    if (!TEXTY.has(type) || f.getAttribute('data-enter') === 'off' || f.closest('[role="search"], [role="combobox"], [data-enter="off"]') || f.getAttribute('role') === 'combobox') return;
    const scope = f.closest(SCOPE);
    const area = scope || f.closest('.card, section, main, #page-root');
    if (!area) return;
    const next = nextFieldOf(f, area);
    if (next) { e.preventDefault(); next.focus(); if (typeof next.select === 'function' && next.value) { try { next.select(); } catch { /* some types cannot select */ } } return; }
    if (!scope) return;                       // a plain page: Enter on the last field never presses a far-away button
    const btn = primaryOf(scope);
    if (btn) { e.preventDefault(); btn.click(); }
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}
