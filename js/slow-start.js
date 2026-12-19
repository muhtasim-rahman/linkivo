/**
 * Linkivo — js/slow-start.js  (v2.7.2)
 * The ONE "this is taking long" popup (owner: the old reload message on top of the loading skeleton is gone). After 15 s without a first page a small card offers
 * Reload, plus "Use offline" once the app code is running (boot.js sets data-offline-ok). A failed script or app start shows it at once.
 * A classic script on purpose: it has to work when no module loads at all. State is read from <html data-boot / data-locked>.
 */
(function () {
  'use strict';
  var DELAY = 15000, root = document.documentElement, card = null, poll = 0;
  function started() { return root.dataset.boot === 'ok' || !!root.dataset.locked; }
  function dismiss() { clearInterval(poll); window.removeEventListener('online', onOnline); if (card) { card.remove(); card = null; } }
  function onOnline() { var was = !!card; dismiss(); if (was && !started()) location.reload(); }
  function button(label, primary, run) {
    var b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.style.cssText = 'min-height:44px;padding:0 16px;border-radius:12px;cursor:pointer;font:600 14px system-ui,sans-serif;border:' + (primary ? '0' : '1px solid var(--line,#c9d1de)') +
      ';background:' + (primary ? '#2563eb' : 'transparent') + ';color:' + (primary ? '#fff' : 'inherit');
    b.addEventListener('click', run); return b;
  }
  function show(text) {
    if (card || started() || !document.body) return;
    card = document.createElement('div'); card.className = 'slow-start'; card.setAttribute('role', 'alert');
    card.style.cssText = 'position:fixed;inset:auto 16px calc(24px + env(safe-area-inset-bottom,0px));z-index:99999;max-width:440px;margin:0 auto;padding:14px 48px 14px 16px;border-radius:16px;' +
      'background:var(--surface,#fff);color:var(--text,#111);border:1px solid var(--line,#dde3ee);box-shadow:0 8px 30px rgba(0,0,0,.25);font:500 14px/1.4 system-ui,sans-serif;display:flex;flex-direction:column;gap:10px';
    var msg = document.createElement('span'); msg.textContent = navigator.onLine === false ? 'You seem to be offline, so Linkivo cannot finish starting.' : text;
    var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
    row.appendChild(button('Reload', true, function () { location.reload(); }));
    if (root.dataset.offlineOk) row.appendChild(button('Use offline', false, function () { dismiss(); window.dispatchEvent(new CustomEvent('linkivo:use-offline')); }));
    var x = button('\u00d7', false, dismiss); x.setAttribute('aria-label', 'Close this message');
    x.style.cssText = 'position:absolute;top:2px;right:2px;width:44px;height:44px;border:0;background:none;color:inherit;font:400 26px/1 system-ui,sans-serif;cursor:pointer';
    card.appendChild(msg); card.appendChild(row); card.appendChild(x); document.body.appendChild(card);
    window.addEventListener('online', onOnline);
    poll = setInterval(function () { if (started()) dismiss(); }, 400);
  }
  window.addEventListener('error', function (e) { if (e.target && e.target.tagName === 'SCRIPT') show('Linkivo could not start. Check your connection and try again.'); }, true);
  window.addEventListener('linkivo:start-failed', function () { show('Linkivo could not start. Check your connection and try again.'); });
  setTimeout(function () { show('Linkivo is taking longer than usual to start.'); }, DELAY);
})();
