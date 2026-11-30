/**
 * Linkivo — js/features/preview/report-flow.js  (v2.6.3, owner request)
 * Purpose: the popup behind "Report as sensitive" and "Report not sensitive" in the Preview Details tab. The two reports have the SAME steps:
 *            1. Confirm (what will be sent, or that nothing leaves the device for a guest)
 *            2. Reason (a list, "Other" opens a short text) and an optional message
 *            3. Submitted: a short thank you and the actions that follow a report: "Blur for me" / "Don't blur for me" (this link only, kept in the account) and "Undo report"
 *          Sending is done by core/sensitive-reports.js; this file only draws the steps.
 * API: openReportFlow({ link, t: 's'|'n', engine, onChange }) -> Promise<void>      (onChange runs after any change, so the Details tab can redraw)
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { openSheet } from '../../ui/sheet.js';
import { toast } from '../../ui/toast.js';
import { REASONS, cleanReportInput, submitReport, undoReport, getOverride, setOverride } from '../../core/sensitive-reports.js';
import { flagsOf } from '../../core/sensitive-lists.js';

const COPY = {
  s: { title: 'Report as sensitive', ask: 'This link looks sensitive to you.', why: 'What kind of content is it?', done: 'Report sent. Thank you.', blurNote: 'Blur it for me while the team looks at it.' },
  n: { title: 'Report not sensitive', ask: 'This link is not sensitive.', why: 'Why is it safe?', done: 'Report sent. Thank you.', blurNote: 'Show it normally for me.' }
};

export function openReportFlow({ link, t = 's', engine = null, onChange = () => {} } = {}) {
  const adapter = (engine && engine.adapter) || null, uid = (engine && engine.uid) || '';
  const signedIn = !!(adapter && uid), c0 = COPY[t] || COPY.s;
  const st = { step: 'confirm', reason: '', other: '', message: '', busy: false };
  const body = h('div', { class: 'rp' });
  let sheet = null;
  const done = () => sheet && sheet.close();

  const stepConfirm = () => [
    h('p', { class: 'rp-lead', text: c0.ask }),
    h('p', { class: 'rp-p', text: signedIn ? 'A report is sent to the Linkivo team with the cleaned address of this link, the reason and your message. Nothing else is sent: not your library, folders or account details.' : 'You are using Linkivo as a guest, so nothing can be sent to the team. Your choice stays on this device. Sign in to send reports.' }),
    h('div', { class: 'rp-actions' }, h('button', { type: 'button', class: 'btn btn-quiet', on: { click: done } }, 'Cancel'), h('button', { type: 'button', class: 'btn btn-primary', on: { click: () => { st.step = 'form'; paint(); } } }, 'Continue'))
  ];

  const stepForm = () => {
    const other = h('input', { class: 'input', type: 'text', maxlength: '40', placeholder: 'Say it in a few words', 'aria-label': 'Other reason', value: st.other, hidden: st.reason !== 'other', on: { input: (e) => { st.other = e.target.value; sync(); } } });
    const msg = h('textarea', { class: 'input rp-msg', rows: '3', maxlength: '300', placeholder: 'Message (optional)', 'aria-label': 'Message, optional', on: { input: (e) => { st.message = e.target.value; } } }); msg.value = st.message;
    const go = h('button', { type: 'button', class: 'btn btn-primary', on: { click: submit } }, signedIn ? 'Send report' : 'Save choice');
    const list = h('div', { class: 'rp-reasons', role: 'radiogroup', 'aria-label': c0.why }, REASONS[t].map(([k, label]) => h('button', { type: 'button', class: 'rp-reason', role: 'radio', 'aria-checked': String(st.reason === k), on: { click: () => { st.reason = k; other.hidden = k !== 'other'; list.querySelectorAll('.rp-reason').forEach((b, i) => b.setAttribute('aria-checked', String(REASONS[t][i][0] === k))); if (k === 'other') other.focus(); sync(); } } }, h('span', { class: 'rp-dot', 'aria-hidden': 'true' }), h('span', { text: label }))));
    const sync = () => { go.disabled = st.busy || !cleanReportInput({ c: st.reason, o: st.other }, t).ok; };
    sync();
    return [h('p', { class: 'rp-lead', text: c0.why }), list, other, msg,
      h('div', { class: 'rp-actions' }, h('button', { type: 'button', class: 'btn btn-quiet', on: { click: () => { st.step = 'confirm'; paint(); } } }, 'Back'), go)];
  };

  async function submit() {
    if (st.busy) return; st.busy = true;
    const r = await submitReport({ link, t, c: st.reason, o: st.other, m: st.message, adapter, uid });
    // what the person said about the link is applied for them at once: sensitive -> blurred, not sensitive -> shown normally (they can flip it on the next step)
    await setOverride({ link, value: t === 's' ? 'b' : 's', adapter, uid });
    st.busy = false; st.sent = r.sent; st.step = 'done'; onChange(); paint();
  }

  const stepDone = () => {
    const mode = getOverride(link) || (flagsOf(link) ? 'b' : 's');
    const seg = h('div', { class: 'seg rp-seg', role: 'radiogroup', 'aria-label': 'For me' }, [['b', 'Blur for me'], ['s', 'Do not blur for me']].map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(mode === v), on: { click: async () => { await setOverride({ link, value: v, adapter, uid }); onChange(); paint(); } } }, label)));
    return [
      h('div', { class: 'rp-ok' }, h('span', { class: 'rp-tick', 'aria-hidden': 'true' }, icon('check', { size: 22 })), h('div', null, h('strong', { text: 'Submitted' }), h('p', { class: 'rp-p', text: signedIn ? (st.sent ? c0.done : 'Saved on this device. It could not be sent now; it will not be sent later by itself.') : 'Saved on this device only.' }))),
      h('p', { class: 'rp-lead', text: 'For you, this link only' }), seg, h('p', { class: 'rp-p', text: c0.blurNote }),
      h('div', { class: 'rp-actions' },
        h('button', { type: 'button', class: 'btn btn-quiet', on: { click: async () => { const r = await undoReport({ link, adapter, uid }); if (r.undone) { await setOverride({ link, value: '', adapter, uid }); toast('Report withdrawn.'); onChange(); done(); } } } }, icon('undo', { size: 16 }), 'Undo report'),
        h('button', { type: 'button', class: 'btn btn-primary', on: { click: done } }, 'Done'))
    ];
  };

  function paint() { const parts = st.step === 'confirm' ? stepConfirm() : st.step === 'form' ? stepForm() : stepDone(); body.replaceChildren(...parts); body.dataset.step = st.step; }
  paint();
  return new Promise((resolve) => { sheet = openSheet({ title: c0.title, body, onClose: () => resolve() }); });
}
