/**
 * Linkivo — js/core/analytics.js  (v2.7.4)
 * Purpose: optional visit statistics, OFF until the owner saves the IDs in the admin panel (Control > Statistics; app_config row `analytics`).
 *            Cloudflare Web Analytics (no cookies): loaded only when the first address of the visit has no id, query or fragment in it, and it does not follow page changes.
 *            Google Analytics 4: no cookies (client_storage none), no ads signals, and only a CLEANED path is sent: never a link, folder or search word, never the page title.
 *          Nothing is loaded when the person switched it off (Settings > Privacy & Security), the browser asks not to be tracked, or this is not the real site.
 * API: cleanPath(pathname) -> string    mayMeasure({ on, gpc, dnt, host, path }) -> boolean    (both pure, tested)
 *      trackPage(pathname)    (called on every page change; does nothing until there is something to do)
 */
import { prefs } from './local-prefs.js';

export const STATS_KEY = 'privacy.stats', CONFIG_CACHE = 'cfg.analytics';
const HOSTS = ['linkivo.web.app', 'linkivo.firebaseapp.com'];
const PLAIN = /^\/(?:|login|library|import|duplicates|search|random|menu|terms|privacy|docs(?:\/[a-z-]+)?|settings(?:\/[a-z]+)?|profile(?:\/(?:history|activity|stats))?)$/;

export function cleanPath(pathname) {
  const p = String(pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (p.startsWith('/folder/')) return '/folder';
  if (p.startsWith('/link/')) return '/link';
  return p === '/' || PLAIN.test(p) ? p : '/other';
}
export const mayMeasure = ({ on = true, gpc = false, dnt = false, host = '', path = '/' } = {}) => !!on && !gpc && !dnt && HOSTS.includes(host) && !String(path).startsWith('/admin');

let gaId = '', cfDone = false;
const script = (src, attrs = {}) => { const s = document.createElement('script'); s.src = src; s.async = true; for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v); document.head.appendChild(s); };
function gtag() { window.dataLayer.push(arguments); }   // eslint-disable-line prefer-rest-params

export function trackPage(pathname) {
  try {
    const cfg = prefs.get(CONFIG_CACHE, null); if (!cfg || (!cfg.gaId && !cfg.cfToken)) return;
    const nav = navigator;
    if (!mayMeasure({ on: prefs.get(STATS_KEY, true) !== false, gpc: nav.globalPrivacyControl === true, dnt: nav.doNotTrack === '1', host: location.hostname, path: pathname })) { if (gaId) window[`ga-disable-${gaId}`] = true; return; }
    const path = cleanPath(pathname), page = `${location.origin}${path}`;
    if (/^[a-f0-9]{32}$/i.test(cfg.cfToken || '') && !cfDone) {
      cfDone = true;   // decided once per visit: the beacon reports the address it was loaded on
      if (location.pathname.replace(/\/+$/, '') === path.replace(/\/+$/, '') && !location.search && !location.hash) script('https://static.cloudflareinsights.com/beacon.min.js', { type: 'module', 'data-cf-beacon': JSON.stringify({ token: cfg.cfToken, spa: false }) });
    }
    if (!/^G-[A-Z0-9]{4,16}$/.test(cfg.gaId || '')) return;
    if (!gaId) {
      gaId = cfg.gaId; window.dataLayer = window.dataLayer || [];
      gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
      gtag('js', new Date());
      gtag('config', gaId, { send_page_view: false, client_storage: 'none', allow_google_signals: false, allow_ad_personalization_signals: false, page_location: page, page_referrer: '', page_title: path });
      script(`https://www.googletagmanager.com/gtag/js?id=${gaId}`);
    }
    window[`ga-disable-${gaId}`] = false;
    gtag('set', { page_location: page, page_referrer: '', page_title: path });
    gtag('event', 'page_view', { page_location: page, page_title: path });
  } catch { /* statistics must never break a page */ }
}
