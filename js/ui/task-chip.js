/**
 * Linkivo — js/ui/task-chip.js  (v2.1.0)
 * Purpose: the small ring-progress chip for minimized background jobs (import, bulk delete, sync). It shows the most recent
 *          running or paused job that has `chip: true`; tapping it calls onOpen(job) (the owning feature reopens its details).
 * v2.6.3 (owner): the chip has a small close icon (top right): it hides the chip while the job keeps running (the Background jobs panel shows the live progress); a NEW job shows it again.
 *          The Preview page hides the chip altogether (css/components/feedback.css). A job that reports a phase ("Second try") shows it, and a job at 100% that is still running says "Finishing".
 * API: initTaskChip({ queue, onOpen }) -> destroy()      chipLabel(job) -> string (pure)
 */
import { h } from '../core/dom.js';
import { icon } from './icons.js';
import { prefs } from '../core/local-prefs.js';

// ---- v2.6.11 (owner): the chip can be DRAGGED (hand or cursor). Where it was dropped is remembered on this device (prefs 'ui.chipPos', px from the top-left corner) and from then on the chip stays
// exactly there: it no longer follows the bottom bar, the keyboard or anything else. Settings > Behavior > "Progress chip position" puts it back. Alt + arrow keys move it for keyboard users.
export const CHIP_POS_KEY = 'ui.chipPos';
const CHIP_MARGIN = 8, DRAG_AT = 6;
/** Keep a chip of size w x h fully inside the viewport (pure; used only for DISPLAY, the stored position is never rewritten by a resize). */
export function clampChipPos(pos, { vw, vh, w, h: ht }, m = CHIP_MARGIN) {
  const x = Math.max(m, Math.min(Number(pos.x) || 0, vw - w - m)), y = Math.max(m, Math.min(Number(pos.y) || 0, vh - ht - m));
  return { x: Math.round(x), y: Math.round(y) };
}
/** The stored position, or null (= the usual place). */
export function readChipPos() { const p = prefs.get(CHIP_POS_KEY, null); return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null; }
export const saveChipPos = (pos) => prefs.set(CHIP_POS_KEY, { x: Math.round(pos.x), y: Math.round(pos.y) });
/** Settings: forget the dragged position, the chip returns to its usual place. */
export const resetChipPos = () => prefs.remove(CHIP_POS_KEY);

/** The text of the chip. A running job at 100% is not done yet: it says so instead of sitting on "100%". */
export function chipLabel(job) {
  const pct = job.total ? Math.round((job.done / job.total) * 100) : 0, base = job.title || 'Working';
  if (job.status === 'paused') return `${base} (paused)`;
  if (job.phase) return `${base}: ${job.phase}${job.total ? ` ${pct}%` : ''}`;
  if (job.total && pct >= 100 && job.status === 'running') return `${base}: finishing`;
  return `${base}${job.total ? ` ${pct}%` : ''}`;
}

export function initTaskChip({ queue, onOpen = () => {} }) {
  let chip = null, current = null, hiddenFor = '';   // hiddenFor: the ids of the jobs that were active when the person hid the chip
  let dragged = false;   // true right after a drag, so the click that ends the drag does not open the details

  /** Show the chip at the stored position (clamped to the screen for display) or, with none stored, at its usual place. */
  function place() {
    if (!chip) return;
    const pos = readChipPos();
    chip.classList.toggle('is-moved', !!pos);
    if (!pos) { chip.style.removeProperty('left'); chip.style.removeProperty('top'); return; }
    const r = chip.getBoundingClientRect();
    const c = clampChipPos(pos, { vw: window.innerWidth, vh: window.innerHeight, w: r.width || 120, h: r.height || 44 });
    chip.style.left = c.x + 'px'; chip.style.top = c.y + 'px';
  }
  function attachDrag(el, main) {
    let start = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.chip-x')) return;
      const r = el.getBoundingClientRect(); start = { id: e.pointerId, px: e.clientX, py: e.clientY, x: r.left, y: r.top, moved: false };
    });
    el.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.px, dy = e.clientY - start.py;
      if (!start.moved) {
        if (Math.hypot(dx, dy) < DRAG_AT) return;
        start.moved = true; el.classList.add('is-moved', 'is-dragging'); try { el.setPointerCapture(e.pointerId); } catch { /* the move events still arrive */ }
      }
      const r = el.getBoundingClientRect();
      const c = clampChipPos({ x: start.x + dx, y: start.y + dy }, { vw: window.innerWidth, vh: window.innerHeight, w: r.width, h: r.height });
      el.style.left = c.x + 'px'; el.style.top = c.y + 'px'; start.last = c;
    });
    const end = (e) => {
      if (!start || e.pointerId !== start.id) return;
      const s = start; start = null; el.classList.remove('is-dragging');
      if (s.moved) { dragged = true; setTimeout(() => { dragged = false; }, 80); if (s.last) saveChipPos(s.last); try { el.releasePointerCapture(e.pointerId); } catch { /* already released */ } }
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    // keyboard: Alt + arrow keys move the focused chip by 16 px (Shift: 64 px); the position is saved like a drag
    main.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d || !e.altKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect(), step = e.shiftKey ? 64 : 16;
      const c = clampChipPos({ x: r.left + d[0] * step, y: r.top + d[1] * step }, { vw: window.innerWidth, vh: window.innerHeight, w: r.width, h: r.height });
      saveChipPos(c);
    });
  }

  function render() {
    const active = queue.list().filter((j) => j.chip && (j.status === 'running' || j.status === 'paused' || j.status === 'queued')).sort((a, b) => b.updatedAt - a.updatedAt);
    current = active[0] || null;
    if (!current) { chip?.remove(); chip = null; hiddenFor = ''; return; }
    const ids = active.map((j) => j.id).join(',');
    if (hiddenFor && ids !== hiddenFor && !hiddenFor.split(',').every((id) => ids.split(',').includes(id))) hiddenFor = '';   // a job the person did not hide has started: show the chip again
    if (hiddenFor) { chip?.remove(); chip = null; return; }
    const pct = current.total ? Math.round((current.done / current.total) * 100) : 0;
    const label = chipLabel(current);
    if (!chip) {
      // the chip is a wrapper (a button inside a button is not allowed): the main button opens the details, the small close button hides the chip
      const main = h('button', { type: 'button', class: 'chip-main', on: { click: () => { if (dragged) return; if (current) onOpen(current); } } }, h('span', { class: 'ring' }), h('span', { class: 'chip-label' }));
      const close = h('button', { type: 'button', class: 'chip-x', 'aria-label': 'Hide this progress', 'data-tip': 'Hide (the job keeps running)', on: { click: (e) => { e.stopPropagation(); hiddenFor = ids; chip?.remove(); chip = null; } } }, icon('close', { size: 14 }));
      // v2.6.12 (owner): the middle of the ring is a pause / resume button for THIS job. It is a sibling of .chip-main (a button inside a button is not allowed) laid over the ring's centre.
      const ctl = h('button', { type: 'button', class: 'chip-ctl', on: { click: (e) => { e.stopPropagation(); if (!current) return; if (current.status === 'paused') queue.resume(current.id); else queue.pause(current.id); } } });
      chip = h('div', { class: 'task-chip', role: 'group' }, main, ctl, close); document.body.appendChild(chip); attachDrag(chip, main); place();
    }
    const ring = chip.querySelector('.ring');
    ring.classList.toggle('is-spin', !current.total || (current.status === 'running' && pct >= 100));
    ring.style.setProperty('--p', String(pct));
    chip.querySelector('.chip-label').textContent = label;
    chip.querySelector('.chip-main').setAttribute('aria-label', `${label}. Open details`);
    // the centre button: pause while it runs or waits, resume while it is paused; changed in place only when the state changed (RULES.md section 11)
    const ctl = chip.querySelector('.chip-ctl'), state = current.status === 'paused' ? 'paused' : 'running';
    if (ctl.dataset.state !== state) { ctl.dataset.state = state; ctl.replaceChildren(icon(state === 'paused' ? 'play' : 'pause', { size: 12 })); const t = state === 'paused' ? 'Resume' : 'Pause'; ctl.setAttribute('aria-label', t); ctl.setAttribute('data-tip', t); }
    const busy = !!(current.stopping || current.pausing || current.resuming);   // v2.6.13 (owner): a press shows at once
    ctl.disabled = busy; ctl.classList.toggle('is-busy', busy);
  }
  const off = queue.subscribe(render);
  const off2 = queue.onRemoved(render);
  const off3 = prefs.onChange(CHIP_POS_KEY, place);   // v2.6.11: "Reset position" in Settings (or another tab) moves the chip at once
  const onResize = () => place(); if (typeof window !== 'undefined') window.addEventListener('resize', onResize);
  render();
  return () => { off(); off2(); off3(); if (typeof window !== 'undefined') window.removeEventListener('resize', onResize); chip?.remove(); };
}
