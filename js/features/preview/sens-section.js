/**
 * Linkivo — js/features/preview/sens-section.js  (v2.6.3, owner request)
 * Purpose: the "Sensitive content" block of the Preview Details tab: what Linkivo thinks of this link, the person's own choice for it (Automatic / Blur / Do not blur, kept in the account),
 *          and the two reports ("Report as sensitive", "Report not sensitive", the same steps, see report-flow.js) with "Undo report" once a report exists.
 * API: sensitiveSection({ link, engine, onChange }) -> Element
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { flagsOf } from '../../core/sensitive-lists.js';
import { getOverride, setOverride, getMyReport, undoReport, reasonLabel } from '../../core/sensitive-reports.js';
import { openReportFlow } from './report-flow.js';
import { toast } from '../../ui/toast.js';

const CHOICES = [['', 'Automatic'], ['b', 'Blur'], ['s', 'Do not blur']];

export function sensitiveSection({ link, engine, onChange = () => {} }) {
  const adapter = (engine && engine.adapter) || null, uid = (engine && engine.uid) || '';
  const root = h('section', { class: 'pv-sens', 'aria-label': 'Sensitive content' });
  const changed = () => { onChange(); paint(); };
  function paint() {
    const ov = getOverride(link), flagged = flagsOf(link) !== '', mine = getMyReport(link);
    const state = ov === 'b' ? 'You chose to blur this link.' : ov === 's' ? 'You chose not to blur this link.' : flagged ? 'Linkivo treats this link as sensitive.' : 'Linkivo does not treat this link as sensitive.';
    const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Blur this link for me' }, CHOICES.map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(ov === v), on: { click: async () => { if (ov === v) return; await setOverride({ link, value: v, adapter, uid }); changed(); } } }, label)));
    root.replaceChildren(
      h('h3', { class: 'pv-h3', text: 'Sensitive content' }),
      h('p', { class: 'pv-hint', text: state }),
      seg,
      h('p', { class: 'pv-hint', text: uid ? 'Your choice is saved in your account and only you see it.' : 'Your choice is saved on this device.' }),
      h('div', { class: 'pv-det-actions' },
        h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => openReportFlow({ link, t: 's', engine, onChange: changed }) } }, icon('flag', { size: 16 }), 'Report as sensitive'),
        h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => openReportFlow({ link, t: 'n', engine, onChange: changed }) } }, icon('flag', { size: 16 }), 'Report not sensitive')),
      mine ? h('p', { class: 'pv-hint pv-reported' }, `You reported this link as ${mine.t === 's' ? 'sensitive' : 'not sensitive'} (${reasonLabel(mine.t, mine.c, mine.o)}). `,
        h('button', { type: 'button', class: 'link-btn', on: { click: async () => { const r = await undoReport({ link, adapter, uid }); if (r.undone) { toast('Report withdrawn.'); changed(); } } } }, 'Undo report')) : null
    );
  }
  paint();
  return root;
}
