/**
 * Linkivo — js/core/sensitive-reports.js  (v2.6.3, owner request)
 * Purpose: everything a person can say about ONE address in the Preview Details tab:
 *   1. a personal choice "blur this link for me" / "do not blur it for me" (override). It belongs to the ACCOUNT (users/<uid>/sens/<key>, 'b' or 's'), nobody else sees it, and it is the
 *      first thing flagsOf() asks (core/sensitive-lists.js). Guests keep it on the device.
 *   2. a report: "Report as sensitive" (t 's') or "Report not sensitive" (t 'n'), the same steps for both: a reason (or "other" with a short text), an optional message, then a
 *      "Submitted" step. An account's report is stored as ONE record per person and address (sensitiveFeedback/<key>/<uid>: t, c, o, m, u, ts), ready for an admin panel. A "not sensitive" report
 *      also counts as a vote for the shared whitelist (sensitiveReports, see sensitive-lists.js). "Undo report" removes the record and takes the vote back.
 *      Guests have no account: their choice stays on the device and the dialog says so; nothing is sent.
 * Privacy: the person confirms before anything is sent, and the dialog says what is sent (the cleaned address, the reason and the message, nothing else).
 * API: REASONS  reasonLabel(t, c)  getOverride(link) -> 'b'|'s'|''   setOverride({ link, value, adapter?, uid? }) -> Promise<boolean>   loadOverrides({ adapter, uid }) -> Promise<number>
 *      noteReportChoice(link, value) (v2.7.5)      getMyReport(link) -> { t, c, o, m, ts, prev, u } | null      submitReport({ link, t, c, o, m, adapter?, uid? }) -> Promise<{ local, sent }>      undoReport({ link, key?, adapter?, uid? }) -> Promise<{ undone, sent }>
 *      reportAddress(url) (v2.7.5, pure)      localReports() -> [{ key, ...record }] (v2.7.5, this device's reports, newest first)
 *      cleanReportInput({ c, o, m }, t) -> { ok, c, o, m }  (pure)
 */
import { prefs } from './local-prefs.js';
import { dedupeKey } from './url-tools.js';
import { sensKey, REPORT_NODE } from './sensitive-lists.js';
import { metaKey } from './meta-key.js';
import { log } from './logger.js';

export const FEEDBACK_NODE = 'sensitiveFeedback';
const K_OVER = 'sensitive.over', K_REPORTS = 'sensitive.reports', MAX_LOCAL = 500;

/** The reasons a person can pick. Same shape for both report kinds; "other" opens a short text (40 characters). */
export const REASONS = {
  s: [['adult', 'Adult content'], ['violence', 'Violence or gore'], ['hate', 'Hate or abuse'], ['other', 'Other']],
  n: [['mistake', 'Flagged by mistake'], ['news', 'News or education'], ['safe', 'A safe site'], ['other', 'Other']]
};
export const reasonLabel = (t, c, o = '') => { const hit = (REASONS[t] || []).find(([k]) => k === c); return c === 'other' && o ? o : hit ? hit[1] : c; };

/** Pure: check and trim what the form collected. `c` must be one of the reasons of this kind; "other" needs its short text. */
export function cleanReportInput({ c, o = '', m = '' } = {}, t = 's') {
  const known = (REASONS[t] || []).some(([k]) => k === c);
  const other = String(o || '').replace(/\s+/g, ' ').trim().slice(0, 40), msg = String(m || '').trim().slice(0, 300);
  if (!known || (c === 'other' && !other)) return { ok: false, c, o: other, m: msg };
  return { ok: true, c, o: c === 'other' ? other : '', m: msg };
}

const readMap = (k) => { const v = prefs.get(k, {}); return v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {}; };
const writeMap = (k, map) => { const keys = Object.keys(map); if (keys.length > MAX_LOCAL) for (const x of keys.slice(0, keys.length - MAX_LOCAL)) delete map[x]; prefs.set(k, map); };

// ---- 1. personal choice -------------------------------------------------------------------------------------------------------------------
export function getOverride(link) {
  const k = link && sensKey(link.url); if (!k) return '';
  const v = readMap(K_OVER)[k]; return v === 'b' || v === 's' ? v : '';
}
/** value: 'b' blur, 's' do not blur, '' back to automatic. Applied on this device at once; an account also keeps it in users/<uid>/sens/<key>. Never throws. */
export async function setOverride({ link, value, adapter = null, uid = '' } = {}) {
  const k = link && sensKey(link.url); if (!k) return false;
  const map = readMap(K_OVER); if (value === 'b' || value === 's') map[k] = value; else delete map[k]; writeMap(K_OVER, map);
  if (adapter && uid) { try { await adapter.update({ [`users/${uid}/sens/${k}`]: value === 'b' || value === 's' ? value : null }); } catch (e) { log.debug?.('sensitive', 'choice not saved to the account', { message: e && e.message }); return false; } }
  return true;
}
/** After login: the account's choices replace the device's copy (the account is the source of truth). Returns how many there are. */
export async function loadOverrides({ adapter, uid } = {}) {
  if (!adapter || !uid) return 0;
  try {
    const raw = await adapter.get(`users/${uid}/sens`); const map = {};
    if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) if (/^[a-z0-9]{6,16}$/.test(k) && (v === 'b' || v === 's')) map[k] = v;
    writeMap(K_OVER, map); return Object.keys(map).length;
  } catch (e) { log.debug?.('sensitive', 'choices not read from the account', { message: e && e.message }); return 0; }
}

// ---- 2. reports -----------------------------------------------------------------------------------------------------------------------------
export function getMyReport(link) {
  const k = link && sensKey(link.url); if (!k) return null;
  const r = readMap(K_REPORTS)[k]; return r && (r.t === 's' || r.t === 'n') ? r : null;
}
export const localReports = () => Object.entries(readMap(K_REPORTS)).map(([key, r]) => ({ key, ...r })).filter((r) => r.t === 's' || r.t === 'n').sort((a, b) => (b.ts || 0) - (a.ts || 0));
/** The blur choice made inside the report popup belongs to the report: cancelling the report takes it back too. */
export function noteReportChoice(link, value) { const key = sensKey(link.url), map = readMap(K_REPORTS); if (map[key]) { map[key].set = value; writeMap(K_REPORTS, map); } }
export async function submitReport({ link, t, c, o = '', m = '', adapter = null, uid = '' } = {}) {
  const key = link && sensKey(link.url), clean = cleanReportInput({ c, o, m }, t);
  if (!key || !clean.ok || (t !== 's' && t !== 'n')) return { local: false, sent: false };
  // v2.7.5 (owner: cancelling a report must undo the automatic blur / unblur too): remember what the person's own choice was BEFORE this report
  const ts = Date.now(), map = readMap(K_REPORTS), prev = map[key] && 'prev' in map[key] ? map[key].prev : getOverride(link);
  map[key] = { t, c: clean.c, ...(clean.o ? { o: clean.o } : {}), ...(clean.m ? { m: clean.m } : {}), ts, prev, u: reportAddress(link.url) }; writeMap(K_REPORTS, map);
  const res = { local: true, sent: false };
  if (!adapter || !uid) return res;
  try {
    const mk = await metaKey(link.url).catch(() => null);   // v2.7.5: lets the admin see the page's shared details (picture, screenshot, text)
    const upd = { [`${FEEDBACK_NODE}/${key}/${uid}`]: { t, c: clean.c, ...(clean.o ? { o: clean.o } : {}), ...(clean.m ? { m: clean.m } : {}), u: reportAddress(link.url), ...(mk ? { mk } : {}), ts } };
    if (t === 'n') {   // a "not sensitive" report is also one vote for the shared whitelist (one per person; the rules check it)
      const mine = await adapter.get(`${REPORT_NODE}/${key}/by/${uid}`);
      if (mine !== true) { const n = Number(await adapter.get(`${REPORT_NODE}/${key}/n`)) || 0; upd[`${REPORT_NODE}/${key}/by/${uid}`] = true; upd[`${REPORT_NODE}/${key}/n`] = n + 1; }
    }
    await adapter.update(upd); res.sent = true;
  } catch (e) { log.debug?.('sensitive', 'report not sent (offline, or already reported)', { message: e && e.message }); }
  return res;
}
/** v2.7.5: the cleaned address WITH its scheme (it was stored without one, so the admin panel could not read it). Pure. */
export function reportAddress(url) {
  const clean = dedupeKey(url);
  return (clean ? `${/^http:\/\//i.test(url) ? 'http' : 'https'}://${clean}` : String(url || '')).slice(0, 300);
}
/** Withdraw this person's report: the record goes, and so does their vote (the counter goes down by one in the same write). v2.7.5: the blur / unblur that the report set for this person goes back to what it was. */
export async function undoReport({ link, key: given = '', adapter = null, uid = '' } = {}) {
  const key = (link && link.url && sensKey(link.url)) || given; if (!key) return { undone: false, sent: false };   // v2.7.7: an old report without an address is cancelled by its key
  const map = readMap(K_REPORTS), mine = map[key] && (map[key].t === 's' || map[key].t === 'n') ? map[key] : null; delete map[key]; writeMap(K_REPORTS, map);
  const res = { undone: true, sent: false };
  // only when the choice is still the one the report made: a later choice by the person stays
  const setByReport = mine ? mine.set || (mine.t === 's' ? 'b' : 's') : '';   // `set`: flipped in the report popup
  if (link && link.url && setByReport && getOverride(link) === setByReport) await setOverride({ link, value: mine.prev || '', adapter, uid });
  else if (link && link.url && !mine) await setOverride({ link, value: '', adapter, uid });   // a report made on another device: back to automatic
  if (!adapter || !uid) return res;
  try {
    const upd = { [`${FEEDBACK_NODE}/${key}/${uid}`]: null };
    if (!mine || mine.t === 'n') {
      const voted = await adapter.get(`${REPORT_NODE}/${key}/by/${uid}`);
      if (voted === true) { const n = Number(await adapter.get(`${REPORT_NODE}/${key}/n`)) || 0; upd[`${REPORT_NODE}/${key}/by/${uid}`] = null; upd[`${REPORT_NODE}/${key}/n`] = Math.max(0, n - 1); }
    }
    await adapter.update(upd); res.sent = true;
  } catch (e) { log.debug?.('sensitive', 'report not withdrawn remotely', { message: e && e.message }); }
  return res;
}
