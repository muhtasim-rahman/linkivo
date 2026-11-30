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
      const main = h('button', { type: 'button', class: 'chip-main', on: { click: () => current && onOpen(current) } }, h('span', { class: 'ring' }), h('span', { class: 'chip-label' }));
      const close = h('button', { type: 'button', class: 'chip-x', 'aria-label': 'Hide this progress', 'data-tip': 'Hide (the job keeps running)', on: { click: (e) => { e.stopPropagation(); hiddenFor = ids; chip?.remove(); chip = null; } } }, icon('close', { size: 14 }));
      chip = h('div', { class: 'task-chip', role: 'group' }, main, close); document.body.appendChild(chip);
    }
    const ring = chip.querySelector('.ring');
    ring.classList.toggle('is-spin', !current.total || (current.status === 'running' && pct >= 100));
    ring.style.setProperty('--p', String(pct));
    chip.querySelector('.chip-label').textContent = label;
    chip.querySelector('.chip-main').setAttribute('aria-label', `${label}. Open details`);
  }
  const off = queue.subscribe(render);
  const off2 = queue.onRemoved(render);
  render();
  return () => { off(); off2(); chip?.remove(); };
}
