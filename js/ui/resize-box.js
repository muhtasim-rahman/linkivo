/**
 * Linkivo — js/ui/resize-box.js  (v2.6.9)
 * Purpose: owner item 42: the Testing results sit in a box whose height the person can change: at least 200 px, no upper limit, 700 px at first. A bar under the box is the handle:
 *          drag it (mouse, finger or pen), or focus it and use the arrow keys (40 px a step, Home = 200, End = 700 again); a double press resets it to 700. The size is remembered
 *          on this device. The box only has a MAXIMUM height, so a short result is never padded with empty space.
 * API: resizableBox(content, { key = 'tester.boxH', min = 200, def = 700, label }) -> { el, setHeight(px), height() }      clampBox(px, min = 200, max = 100000) -> number (pure)
 */
import { h } from '../core/dom.js';
import { icon } from './icons.js';
import { prefs } from '../core/local-prefs.js';

export const clampBox = (px, min = 200, max = 100000) => { const n = Math.round(Number(px)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min; };

export function resizableBox(content, { key = 'tester.boxH', min = 200, def = 700, label = 'Resize the results box' } = {}) {
  let height = clampBox(prefs.get(key, def), min);
  const body = h('div', { class: 'rz-body', tabindex: '-1' }, content);
  const grip = h('div', { class: 'rz-grip', role: 'slider', tabindex: '0', 'aria-label': label, 'aria-orientation': 'vertical', 'aria-valuemin': String(min), 'aria-valuetext': '' }, h('span', { class: 'rz-bars', 'aria-hidden': 'true' }, icon('sort', { size: 16 })));
  const el = h('div', { class: 'rz' }, body, grip);
  const apply = (save = true) => { body.style.maxHeight = `${height}px`; grip.setAttribute('aria-valuenow', String(height)); grip.setAttribute('aria-valuetext', `${height} pixels`); if (save) prefs.set(key, height); };
  const setHeight = (px, save = true) => { height = clampBox(px, min); apply(save); };
  let startY = 0, startH = 0, drag = false;
  grip.addEventListener('pointerdown', (e) => { if (e.button !== undefined && e.button !== 0) return; drag = true; startY = e.clientY; startH = height; try { grip.setPointerCapture(e.pointerId); } catch { /* gone */ } el.classList.add('is-dragging'); e.preventDefault(); });
  grip.addEventListener('pointermove', (e) => { if (drag) setHeight(startH + (e.clientY - startY), false); });
  const end = () => { if (!drag) return; drag = false; el.classList.remove('is-dragging'); apply(true); };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
  grip.addEventListener('dblclick', () => setHeight(def));
  grip.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 160 : 40;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { setHeight(height + step); e.preventDefault(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { setHeight(height - step); e.preventDefault(); }
    else if (e.key === 'Home') { setHeight(min); e.preventDefault(); } else if (e.key === 'End') { setHeight(def); e.preventDefault(); }
  });
  apply(false);
  return { el, setHeight, height: () => height };
}
