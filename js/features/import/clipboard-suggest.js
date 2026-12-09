/**
 * Linkivo — js/features/import/clipboard-suggest.js  (v2.2.2)
 * Purpose: the small suggestion card that offers to import links found in the clipboard (core/clipboard-watch.js). It sits at one side of the screen
 *          (bottom right on wide screens, above the bottom bar on phones), never blocks the page, hides itself after 15 seconds and remembers
 *          what it showed so the same clipboard is not offered again. "Import" opens the Import page with the text already pasted.
 * v2.6.3 (owner: the same clipboard was offered again after it had been imported): links that are ALREADY SAVED are left out first. When nothing new is left the card does
 *          not show at all (and the clipboard is remembered as seen); when some are new, only those are offered and only those go to the Import page.
 * API: initClipboardSuggest({ router }) -> stop()
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { prefs } from '../../core/local-prefs.js';
import { extractLinks } from '../../core/extract.js';
import { startClipboardWatch } from '../../core/clipboard-watch.js';
import { stashText } from './import-form.js';
import { plural } from '../../core/format.js';
import { getSession, subscribeSession } from '../../core/session.js';
import { getEngine } from '../../core/app-data.js';

const SHOW_MS = 15000;

export function initClipboardSuggest({ router }) {
  let card = null, timer = 0;
  const hide = () => { clearTimeout(timer); card?.classList.remove('is-in'); const c = card; card = null; if (c) setTimeout(() => c.remove(), 220); };
  function show({ text, links, markSeen }) {   // `text` and `links` are reassigned below to the new ones only
    if (card) return;
    const path = location.pathname;
    const ses = getSession();
    // v2.5.1 (owner): never offer links while logged out, while the account is deleted (Reactivate page) or while the app lock screen is up
    const signedIn = (ses.mode === 'account' || ses.mode === 'guest') && (ses.status === undefined || ses.status === 'active');
    // v2.6.10 (owner): never while a Preview is open (the page, the Random preview or the small popup window): `data-pv` / `data-popup-win` are set by the Preview page. Not marked as seen, so a later check offers it.
    if (document.documentElement.dataset.pv || document.documentElement.dataset.popupWin) return;
    if (path === '/import' || path.startsWith('/login') || path.startsWith('/reactivate') || !signedIn || document.documentElement.dataset.locked) return;
    const engine = getEngine();
    if (!engine) return;   // the library is not loaded yet: not marked as seen, so the next check (focus, visibility) looks again
    const fresh = links.filter((l) => !engine.findByUrl(l.url));
    if (!fresh.length) { markSeen(); return; }
    markSeen();
    text = fresh.map((l) => l.url).join('\n'); links = fresh;   // only what is new
    card = h('div', { class: 'clip-card', role: 'region', 'aria-label': 'Links found in your clipboard', 'aria-live': 'polite' },
      h('span', { class: 'clip-ic' }, icon('link', { size: 20 })),
      h('span', { class: 'clip-text' }, h('strong', { text: `${plural(links.length, 'link')} in your clipboard` }), h('span', { text: 'Import them into your library?' })),
      h('span', { class: 'clip-actions' },
        h('button', { type: 'button', class: 'btn btn-sm btn-primary', on: { click: () => { stashText(text); hide(); router.navigate('/import'); } } }, 'Import'),
        h('button', { type: 'button', class: 'btn-icon is-sm', 'aria-label': 'Dismiss', on: { click: hide } }, icon('close', { size: 16 }))));
    document.body.appendChild(card);
    requestAnimationFrame(() => card?.classList.add('is-in'));
    timer = setTimeout(hide, SHOW_MS);
  }
  const offSession = subscribeSession((s) => { if (!(s.mode === 'account' || s.mode === 'guest') || (s.status && s.status !== 'active')) hide(); });   // v2.5.1: a card already on screen goes away when the person logs out
  const pvObserver = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (document.documentElement.dataset.pv || document.documentElement.dataset.popupWin) hide(); }) : null;   // a card already on screen goes away when a preview opens
  pvObserver && pvObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-pv', 'data-popup-win'] });
  const stop = startClipboardWatch({ onFound: show, enabled: () => prefs.get('lib.clipboard', true) !== false, extract: (t) => extractLinks(t, { bare: false }) });
  return () => { stop(); offSession(); pvObserver && pvObserver.disconnect(); hide(); };
}
