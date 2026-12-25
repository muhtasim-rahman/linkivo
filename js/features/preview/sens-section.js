/**
 * Linkivo — js/features/preview/sens-section.js  (v2.6.3, owner request)
 * Purpose: the "Sensitive content" block of the Preview Details tab: what Linkivo thinks of this link, the person's own choice for it (Automatic / Blur / Do not blur, kept in the account),
 *          and the two reports ("Report as sensitive", "Report not sensitive", the same steps, see report-flow.js) with "Cancel report" once a report exists (v2.6.5: only ONE of the two report buttons is shown, by what the lists say).
 * API: sensitiveSection({ link, engine, onChange }) -> Element
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { flagsOf, listFlagsOf, announceSensChange } from '../../core/sensitive-lists.js';
import { getOverride, setOverride, getMyReport, undoReport, reasonLabel } from '../../core/sensitive-reports.js';
import { openReportFlow } from './report-flow.js';
import { toast } from '../../ui/toast.js';

const CHOICES = [['', 'Automatic'], ['b', 'Blur'], ['s', 'Do not blur']];

export function sensitiveSection({ link, engine, onChange = () => {} }) {
  const adapter = (engine && engine.adapter) || null, uid = (engine && engine.uid) || '';
  const root = h('section', { class: 'pv-sens', 'aria-label': 'Sensitive content?' });
  const changed = () => { announceSensChange(); onChange(); if (!root.isConnected) paint(); };   // (when on screen the 'lk:sens' listener below paints)   // v2.6.5: every thumbnail and the cover look again
  function paint() {
    const ov = getOverride(link), flagged = flagsOf(link) !== '', mine = getMyReport(link), listed = listFlagsOf(link) !== '';   // listed = what the database lists say, without the person's own choice
    const state = ov === 'b' ? 'You chose to blur this link.' : ov === 's' ? 'You chose not to blur this link.' : flagged ? 'Linkivo treats this link as sensitive.' : 'Linkivo does not treat this link as sensitive.';
    const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Blur this link for me' }, CHOICES.map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(ov === v), on: { click: async () => { if (ov === v) return; await setOverride({ link, value: v, adapter, uid }); changed(); } } }, label)));
    root.replaceChildren(
      h('h3', { class: 'pv-h3', text: 'Sensitive content?' }),   // v2.6.7 (owner): the heading is a question
      h('p', { class: 'pv-hint', text: state }),
      // v2.6.7 (owner): this block is ALWAYS shown. With the global switch off nothing is blurred, so say that once instead of hiding the block.
      document.documentElement.dataset.blur === 'on' ? null : h('p', { class: 'pv-hint', text: 'Blur sensitive content is off in Settings, so nothing is blurred now. Your choice below applies when it is on.' }),
      seg,
      h('p', { class: 'pv-hint', text: uid ? 'Your choice is saved in your account and only you see it.' : 'Your choice is saved on this device.' }),
      // v2.6.5 (owner): ONE report button, chosen by what the lists (the database) say about this address: listed as sensitive -> only "Report not sensitive", not listed -> only "Report as sensitive".
      //   After a report the button becomes "Cancel report"; cancelling removes the report record (and a "not sensitive" vote) from the database. The admin panel (later) will show what happened to it.
      mine
        ? h('div', { class: 'pv-det-actions' }, h('button', { type: 'button', class: 'btn btn-sm', on: { click: async () => { const r = await undoReport({ link, adapter, uid }); if (r.undone) { toast('Report cancelled.'); changed(); } } } }, icon('flag', { size: 16 }), 'Cancel report'))
        : h('div', { class: 'pv-det-actions' }, h('button', { type: 'button', class: 'btn btn-sm', on: { click: () => openReportFlow({ link, t: listed ? 'n' : 's', engine, onChange: changed }) } }, icon('flag', { size: 16 }), listed ? 'Report not sensitive' : 'Report as sensitive')),
      mine ? h('p', { class: 'pv-hint pv-reported' }, `You reported this link as ${mine.t === 's' ? 'sensitive' : 'not sensitive'} (${reasonLabel(mine.t, mine.c, mine.o)}). Your report is saved; cancel it any time.`) : null
    );
  }
  paint();
  // v2.7.5: a report sent or cancelled elsewhere (the three-dot menu) updates this block too; the listener goes away with the block
  const born = Date.now();
  const sync = () => { if (root.isConnected) paint(); else if (Date.now() - born > 1000) window.removeEventListener('lk:sens', sync); };
  window.addEventListener('lk:sens', sync);
  return root;
}
