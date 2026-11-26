/**
 * Linkivo — Google Apps Script web app "page reader"  (v2.6.1, updated 2026-11-26)
 *
 * VERSION below must equal the app version. The Worker's setup check (Settings > Testing > Metadata service > Check, as an admin) calls this script with a "ping" and shows
 * the version it answers with, so an old deployment is easy to spot: after pasting a new Code.gs you MUST deploy a new version (see step "After every change").
 *
 * What it is: a tiny second reader for the Linkivo Worker. Some websites refuse Cloudflare's addresses but answer Google's. The Worker posts an address here; this script
 * fetches the page and returns ONLY the start of the HTML (up to the end of <head>, at most 60 KB). The Worker does all the parsing (title, picture, flags), so this
 * file stays small and has nothing to maintain.
 *
 * Who may call it: only the Worker. It must send the key stored in the Script property GAS_KEY. The web app address is stored as a Worker secret (GAS_URL) and the app
 * never calls it, so there is no browser access (CORS) to think about.
 *
 * What it will not do: open addresses that are not http(s), addresses with a user name or password, local or private addresses, more than 5 addresses per call.
 *
 * Setup (details in "@ Creator/docs/SETUP-GUIDE.md", section "Apps Script"):
 *   1. script.google.com > New project, paste this file as Code.gs.
 *   2. Project Settings > Script properties > add GAS_KEY = a long random text (at least 32 characters).
 *   3. Deploy > New deployment > type Web app > Execute as: Me > Who has access: Anyone > Deploy. Copy the Web app URL.
 *   4. In the Cloudflare dashboard (Worker > Settings > Variables and Secrets) add secrets GAS_URL (that URL) and GAS_KEY (the same key).
 * After every change of THIS file: Deploy > Manage deployments > pencil > Version: New version > Deploy (the address stays the same).
 */

var VERSION = '2.6.1';
var UPDATED = '2026-11-26';
var MAX_URLS = 5;           // per call (the Worker sends one at a time; the tester may send more)
var MAX_HEAD = 60000;       // characters of HTML returned per page
var TIMEOUT_NOTE = 'Apps Script limits one run to 6 minutes; one page rarely needs more than a few seconds.';

/** The Worker calls this with a POST: { key: "...", urls: ["https://..."] }. The answer is always JSON. */
function doPost(e) {
  var body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return out({ ok: false, error: 'bad_json' }); }
  var secret = PropertiesService.getScriptProperties().getProperty('GAS_KEY');
  // a missing or short key in the project means nobody is allowed (never an open door)
  if (!secret || secret.length < 32 || !safeEqual(String(body.key || ''), secret)) return out({ ok: false, error: 'unauthorized' });
  // v2.6.1: a ping proves the key is right and tells the Worker which version of this script is deployed. It fetches nothing.
  if (body.ping === true) return out({ ok: true, pong: true, version: VERSION, updated: UPDATED });
  var urls = (body.urls || []).slice(0, MAX_URLS);
  if (!urls.length) return out({ ok: false, error: 'no_urls' });
  var results = urls.map(readOne);
  return out({ ok: true, version: VERSION, results: results });
}

/** A browser opening the address gets a plain line, nothing else (no key, no data). */
function doGet() { return ContentService.createTextOutput('Linkivo page reader v' + VERSION + '. POST only.'); }

function readOne(url) {
  var u = String(url || '');
  if (!/^https?:\/\//i.test(u) || /^https?:\/\/[^\/]*@/i.test(u) || isPrivateHost(u)) return { url: u, ok: false, error: 'refused' };
  try {
    var res = UrlFetchApp.fetch(u, {
      method: 'get', muteHttpExceptions: true, followRedirects: true,
      headers: { 'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' }
    });
    var status = res.getResponseCode();
    var type = String((res.getHeaders() || {})['Content-Type'] || '');
    var text = '';
    if (status >= 200 && status < 300 && (/html|xml|text/i.test(type) || !type)) {
      text = res.getContentText();
      var end = text.search(/<\/head>/i);
      text = text.slice(0, end > -1 ? end + 7 : MAX_HEAD).slice(0, MAX_HEAD);
    } else if (status === 202) {
      text = res.getContentText().slice(0, 4000);   // a soft challenge page: the Worker decides it is not usable
    }
    return { url: u, ok: status >= 200 && status < 300, status: status, ct: type.slice(0, 80), head: text };
  } catch (err) {
    return { url: u, ok: false, error: String(err && err.message || err).slice(0, 80) };
  }
}

function isPrivateHost(u) {
  var host = (u.replace(/^https?:\/\//i, '').split(/[\/?#]/)[0] || '').replace(/:\d+$/, '').toLowerCase();
  if (!host || host === 'localhost' || /\.(local|internal|localdomain)$/.test(host)) return true;
  if (/^\[/.test(host)) return true;   // IPv6 literal
  var m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) { var a = +m[1], b = +m[2]; return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224; }
  return false;
}

/** Same time for every key length mismatch position, so the key can not be guessed letter by letter. */
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function out(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
