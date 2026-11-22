/**
 * Linkivo Worker  (v2.6.0)  -  one Cloudflare Worker, free plan, paste this whole file into Workers & Pages > linkivo > Edit code.
 *
 * Routes in this version
 *   GET  /health   status and version
 *   GET  /whoami   (v2.2.2) where this request comes from, for the "Logged-in devices" list: approximate city, region and country from Cloudflare's own
 *                  request data (no outside service), the time zone and the IP address with its last part hidden. Nothing is stored by the Worker.
 *   POST /check    v2.3.0: is a link alive? Body: { "urls": [ up to 10 ] } -> results [{ url, state: ok|dead|unsure|invalid, status, ms, finalUrl?, note? }]. HEAD then GET; a made-up domain is found with a DNS lookup.
 *   POST /meta     batch metadata. Body: { "urls": ["https://..."], "shot": false }. The app sends 3 URLs per call since 2.6.0 (accounts may send 25, guests 10).
 *
 * What /meta does for each URL. Every attempt is logged; the first engine that returns a REAL title wins, weaker answers are kept and
 * completed from later engines (image from one, description from another):
 *   1. site handler (oEmbed) for YouTube, Vimeo, X, Reddit, TikTok, Spotify, SoundCloud
 *   2. direct fetch with a browser User-Agent; when the site blocks it (401, 403, a captcha or login page, no usable tags) the same fetch is
 *      repeated as the link-preview crawlers, one after the other: Facebook, WhatsApp, X, Slack, Telegram, Discord (the "ladder", 2.6.0). Sites
 *      answer these with full Open Graph tags because that is how a link preview in a chat app works. After a 429 or a 5xx only ONE crawler is tried.
 *   3. the Wayback Machine snapshot. (2.6.0: Jina, Dub, JSONLink, Microlink and AllOrigins are no longer called from here, see the note at FALLBACKS.
 *      The real test of 2026-11-21 showed them answering 429, HTML or 403 for every link, because the Worker's address is shared. The app asks
 *      Jina and the others from the user's own browser instead, which worked.)
 *   4. nothing worked but the site is alive: a PARTIAL result built from the URL itself (title from the path, site name, favicon), so every
 *      link can be stored with a decent name. Only dead pages (404, 410) and unknown domains come back ok:false.
 * Third-party services that fail 3 times in a row are skipped for 5 minutes (circuit breaker) so they stop eating the subrequest budget.
 * The answer also carries `frameable` (can the page be shown in an iframe?) and, on request, a screenshot URL.
 *
 * Free-plan limits (verified 2026-10-22 on developers.cloudflare.com/workers/platform/limits): 100,000 requests/day, 10 ms CPU per
 * request, 50 subrequests per request. Budget: 36 per call, split fairly between the URLs of the call (a URL never uses more than 10, never fewer than 4).
 *
 *   POST /pin/set /pin/verify /pin/change /pin/reset, /lock/config /lock /lock/extend   v2.5.0: PIN, unlock sessions, auto-lock (token required, never in guests)
 *   POST /account/summary /account/delete /account/reactivate                           v2.5.0: account lifecycle (delete = marked, purged after 15 days by the cron)
 *   POST /jobs/enqueue /jobs/cancel   v2.5.0: hand a title fetch to the cron so it continues while the app is closed
 *   cron  every minute (Settings > Triggers > Cron Triggers: * * * * *): background jobs, and every half hour the purge of expired accounts
 *
 * Secrets (Cloudflare > Settings > Variables and Secrets, type Secret; never in this file): PIN_PEPPER (long random string), FIREBASE_SERVICE_ACCOUNT (the service-account JSON), IMGBB_KEY (v2.4.3).
 * Nothing in this file is secret; the Firebase project id below is public.
 */
// 2.6.0: metadata chain rebuilt from the owner's real test (25 URLs): crawler ladder (Facebook, WhatsApp, X, Slack, Telegram, Discord), the dead services left out of the chain,
//        login-wall titles ("Login • Instagram") count as weak, a partial answer is no longer cached, the cron no longer marks a link as looked up when nothing real was read,
//        a title is taken from the description when the page has none. /check, the PIN routes and the account routes are unchanged.
// 2.5.4: auto lock allows 120 seconds and uses it as the default; the default vault code symbol is % (owner). Nothing else changed.
// 2.5.0: PIN and unlock sessions (/pin/*, /lock*), account deletion and recovery (/account/*), background enrichment (/jobs/*) and the cron (scheduled). They need the secrets PIN_PEPPER and
//        FIREBASE_SERVICE_ACCOUNT; without them those routes answer 503 not_configured and /meta, /check, /whoami, /img work as before.
// 2.4.3: adds POST /img/upload and POST /img/delete (profile photo on imgbb, key in the secret IMGBB_KEY). /meta and /check are unchanged.
// 2.2.2: adds GET /whoami (device location for the Account page). /meta is unchanged, so the app still accepts a 2.1.3 Worker and simply shows no location.
// 2.1.3: version bump only, no behavior change. The app now compares this number with the one it expects and warns in Settings > App when the
// deployed Worker is older (the owner's test run in v2.1.2 showed the OLD engine list, so the new worker.js had not been pasted).
const VERSION = '2.6.0';

const CONFIG = {
  firebaseProject: 'linkivo',
  jwksUrl: 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  origins: ['https://linkivo.web.app', 'https://linkivo.firebaseapp.com'],
  localOrigin: /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
  maxUrlsAccount: 25,
  maxUrlsGuest: 10,
  maxBodyBytes: 65536,
  maxUrlLength: 2048,
  headCapBytes: 150000,          // stop reading a page after this many bytes, or at </head> (less to parse = less CPU, the free plan has 10 ms)
  directTimeoutMs: 6000,
  fallbackTimeoutMs: 4000,
  jinaTimeoutMs: 9000,           // Jina renders the page in a browser, so it needs longer than a plain service
  maxRedirects: 5,
  subrequestBudget: 36,          // free plan allows 50 per invocation; v2.1.0 used 45 and still hit the runtime error on 25-URL calls, so keep a wide margin (2.6.0: 36 for 3 URLs per call = 12 each)
  checkMax: 10, checkTimeoutMs: 6000,   // v2.3.0 /check: at most 10 links per call, 6 s each
  perUrlMax: 10, perUrlMin: 4,    // a URL never uses more than perUrlMax subrequests; with many URLs in one call each gets at least perUrlMin
  poolSize: 6,                   // simultaneous connections per invocation
  cacheTtlMs: 10 * 60 * 1000,
  cacheMax: 300,
  limits: { account: { capacity: 400, perMs: 60000 }, guest: { capacity: 120, perMs: 60000 }, ipAll: { capacity: 800, perMs: 60000 } }
};

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Linkivo/2.1';
// Link-preview crawlers: sites that block ordinary servers still answer these with Open Graph tags (that is what a link preview is).
const UA_FACEBOOK = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
const UA_TWITTER = 'Twitterbot/1.0';
// 2.6.0: the other chat apps' preview crawlers. Many sites decide by User-Agent only, and sites that render for people with JavaScript still send Open Graph tags to these.
const UA_WHATSAPP = 'WhatsApp/2.24.6.77 A';
const UA_SLACK = 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)';
const UA_TELEGRAM = 'TelegramBot (like TwitterBot)';
const UA_DISCORD = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);
// Sites whose browser view is a login wall: the browser-UA attempt is pointless, go straight to the preview crawlers.
const SOCIAL_HOSTS = ['linkedin.com', 'facebook.com', 'fb.com', 'instagram.com', 'x.com', 'twitter.com', 'threads.net', 'threads.com'];

/* ------------------------------------------------------------------------------------------------------------- small helpers */
const hostIs = (u, domains) => domains.some((d) => u.hostname === d || u.hostname.endsWith('.' + d));
const shortErr = (e) => (e && e.name === 'AbortError' ? 'timeout' : String((e && e.message) || e).slice(0, 90));
const err = (message, extra = {}) => Object.assign(new Error(message), extra);
const nowMs = () => Date.now();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });
}

function corsHeaders(origin) {
  const ok = origin && (CONFIG.origins.includes(origin) || CONFIG.localOrigin.test(origin));
  return ok ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : { Vary: 'Origin' };
}

const b64urlToBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const b64urlToJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

/* ------------------------------------------------------------------------------------------------------------- HTML entities */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', hellip: '...', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', copy: '(c)', middot: '.' };
function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(cp); } catch { return ''; } }
    return ENT[e.toLowerCase()] ?? m;
  });
}
const clean = (s, max) => decodeEntities(String(s ?? '')).replace(/\s+/g, ' ').trim().slice(0, max);

/* ------------------------------------------------------------------------------------------------------------- URL safety (SSRF guard) */
function normalizeTarget(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim();
  if (!s || s.length > CONFIG.maxUrlLength || /\s/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) s = 'https://' + s.replace(/^\/\//, '');
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  u.hash = '';
  return u;
}

function ipv4Blocked(a, b, c) {
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
}

function isBlockedHost(hostname) {
  const h = String(hostname).toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) return ipv4Blocked(+v4[1], +v4[2], +v4[3]);
  if (h.includes(':')) { // IPv6
    if (h === '::' || h === '::1') return true;
    const first = parseInt(h.split(':')[0] || '0', 16);
    if (first >= 0xfc00 && first <= 0xfdff) return true;     // unique local fc00::/7
    if (first >= 0xfe80 && first <= 0xfebf) return true;     // link local fe80::/10
    if (first === 0x2002) return true;                        // 6to4 can embed private IPv4
    const tail = /(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h) || /(?:::ffff:|64:ff9b::)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
    if (tail) {
      if (tail.length === 5) return ipv4Blocked(+tail[1], +tail[2], +tail[3]);
      const hi = parseInt(tail[1], 16), lo = parseInt(tail[2], 16);
      return ipv4Blocked(hi >> 8, hi & 255, lo >> 8);
    }
    return false;
  }
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || h.endsWith('.home.arpa') || h.endsWith('.corp')) return true;
  if (!h.includes('.')) return true; // single-label names only resolve inside private networks
  return false;
}

function isBlockedUrl(u) { return isBlockedHost(u.hostname) || !ALLOWED_PORTS.has(u.port); }

/* ------------------------------------------------------------------------------------------------------------- HTML head parsing */
function parseAttrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return out;
}
const absolute = (href, base) => { if (!href) return ''; try { const u = new URL(decodeEntities(href).trim(), base); return /^https?:$/.test(u.protocol) && u.href.length <= 2048 ? u.href : ''; } catch { return ''; } };

const str = (v) => (typeof v === 'string' ? v : '');
const nameOf = (v) => (Array.isArray(v) ? nameOf(v[0]) : v && typeof v === 'object' ? str(v.name) : str(v));
const imageOf = (v) => (Array.isArray(v) ? imageOf(v[0]) : v && typeof v === 'object' ? str(v.url || v.contentUrl) : str(v));

/** Second source of truth: schema.org JSON-LD (news and shop sites often have better data here than in <meta>). Bounded for CPU. */
function parseJsonLd(html) {
  const out = {};
  let n = 0;
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    if (++n > 4 || m[1].length > 100000) continue;
    let data; try { data = JSON.parse(m[1]); } catch { continue; }
    const nodes = [];
    const walk = (x, d = 0) => { if (!x || typeof x !== 'object' || d > 4) return; if (Array.isArray(x)) { x.forEach((y) => walk(y, d + 1)); return; } nodes.push(x); if (x['@graph']) walk(x['@graph'], d + 1); };
    walk(data);
    for (const x of nodes) {
      if (!/Article|Posting|Product|VideoObject|WebPage|Recipe|Movie|Book|Event|SoftwareApplication|Course|Organization|Person/i.test([].concat(x['@type'] || []).join(' '))) continue;
      out.title ||= str(x.headline || x.name); out.desc ||= str(x.description); out.image ||= imageOf(x.image || x.thumbnailUrl);
      out.author ||= nameOf(x.author); out.published ||= str(x.datePublished || x.uploadDate || x.dateCreated); out.site ||= nameOf(x.publisher);
      out.kw ||= Array.isArray(x.keywords) ? x.keywords.join(', ') : str(x.keywords);
    }
  }
  return out;
}

/** "en.wikipedia.org" -> "Wikipedia", "www.bbc.co.uk" -> "Bbc": a readable site name when the page does not give one. */
function prettyHost(hostname) {
  const parts = hostname.replace(/^www\./, '').split('.');
  if (parts.length > 1) parts.pop(); // the TLD
  if (parts.length > 1 && ['co', 'com', 'org', 'net', 'gov', 'edu', 'ac'].includes(parts[parts.length - 1])) parts.pop(); // bbc.co.uk
  const label = parts[parts.length - 1] || hostname;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function parseHead(html, baseUrl) {
  const meta = {}, tags = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    const key = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (!key || a.content == null) continue;
    if (!(key in meta)) meta[key] = a.content;
    if (key === 'article:tag' && tags.length < 12) tags.push(clean(a.content, 40));
  }
  const icons = [];
  let canonical = '', rss = '';
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    const rel = (a.rel || '').toLowerCase().split(/\s+/);
    if (rel.includes('canonical') && a.href) canonical = absolute(a.href, baseUrl);
    else if (rel.includes('alternate') && /rss|atom/i.test(a.type || '') && a.href && !rss) rss = absolute(a.href, baseUrl);
    else if (rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')) icons.push({ href: a.href, rel, sizes: a.sizes || '' });
  }
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  let title = clean(t ? t[1] : '', 300) || clean(meta['og:title'] || meta['twitter:title'], 300);
  const lang = /<html\b[^>]*\blang\s*=\s*["']?([a-zA-Z-]{2,10})/i.exec(html.slice(0, 3000));

  const sized = icons.filter((i) => absolute(i.href, baseUrl)).map((i) => ({ ...i, px: Math.max(0, ...(i.sizes.match(/\d+/g) || [0]).map(Number)) }));
  const pick = sized.filter((i) => i.rel.includes('icon') && i.px >= 32).sort((a, b) => a.px - b.px)[0] || sized.find((i) => i.rel.includes('icon')) || sized[0];
  const video = ['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream'].map((k) => absolute(meta[k], baseUrl)).find(Boolean) || '';
  const ogType = (meta['og:type'] || '').toLowerCase();
  const type = ogType.startsWith('video') ? 'video' : ogType.startsWith('music') ? 'audio' : ogType === 'article' ? 'article' : ogType === 'profile' ? 'profile' : ogType.startsWith('product') ? 'product' : video ? 'video' : 'website';

  let desc = clean(meta.description || meta['og:description'] || meta['twitter:description'], 1000);
  let image = absolute(meta['og:image:secure_url'] || meta['og:image'] || meta['twitter:image'] || meta['twitter:image:src'], baseUrl);
  // article:author is often a profile URL, not a name: take the first candidate that is not a URL
  let author = [meta.author, meta['article:author'], meta['twitter:creator'], meta['twitter:site']].map((x) => clean(x, 100)).find((x) => x && !/^https?:/i.test(x)) || '';
  let published = clean(meta['article:published_time'] || meta['og:article:published_time'] || meta.date || meta.pubdate || meta['dc.date'] || meta['dcterms.created'] || meta.datepublished, 40);
  let site = clean(meta['og:site_name'] || meta['application-name'] || meta['apple-mobile-web-app-title'] || meta['twitter:app:name:iphone'], 100);
  let kw = clean(meta.keywords || meta.news_keywords || tags.join(', '), 200);
  // schema.org fills what the meta tags left empty (skipped when everything is there: saves CPU on the free plan)
  if ((!title || !desc || !image || !author || !published || !kw) && html.includes('ld+json')) {
    const ld = parseJsonLd(html);
    title ||= clean(ld.title, 300); desc ||= clean(ld.desc, 1000); image ||= absolute(ld.image, baseUrl);
    author ||= clean(ld.author, 100); published ||= clean(ld.published, 40); site ||= clean(ld.site, 100); kw ||= clean(ld.kw, 200);
  }
  const locale = (meta['og:locale'] || '').replace('_', '-').toLowerCase();
  return {
    title, desc, kw,
    lang: lang ? lang[1].toLowerCase() : (clean(meta['content-language'], 10).toLowerCase() || locale),
    author, site, published,
    canonical: canonical || absolute(meta['og:url'], baseUrl),
    favicon: pick ? absolute(pick.href, baseUrl) : absolute('/favicon.ico', baseUrl),
    image, video, type,
    themeColor: /^#[0-9a-f]{3,8}$/i.test(meta['theme-color'] || '') ? meta['theme-color'] : '', rss
  };
}

/** Can the page be shown inside an iframe on Linkivo? true / false / null (unknown, for engines that return no headers). */
function computeFrameable(headers) {
  const xfo = (headers.get('x-frame-options') || '').toLowerCase();
  if (xfo) return false; // deny, sameorigin, allow-from: none of them lets linkivo.web.app embed the page
  const csp = headers.get('content-security-policy') || '';
  const fa = /(?:^|;)\s*frame-ancestors\s+([^;]*)/i.exec(csp);
  if (fa) { const v = fa[1].toLowerCase(); return v.includes('*') && !v.includes("'none'") ? true : /linkivo\.web\.app/.test(v); }
  return true;
}

/** Streams the body and stops at </head> (or the byte cap), so a 3 MB page costs about the same as its head. */
async function readHead(res, cap = CONFIG.headCapBytes) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const cs = /charset=["']?([\w-]+)/i.exec(res.headers.get('content-type') || '');
  let dec; try { dec = new TextDecoder(cs ? cs[1] : 'utf-8'); } catch { dec = new TextDecoder('utf-8'); }
  let out = '', bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    const text = dec.decode(value, { stream: true });
    const probe = out.slice(-12) + text;
    out += text;
    if (/<\/head\s*>/i.test(probe) || bytes >= cap) break;
  }
  reader.cancel().catch(() => {});
  return out;
}

/* ------------------------------------------------------------------------------------------------------------- fetch plumbing */
/** A URL's own slice of the call's budget: it can never take more than `max`, and never more than the call has left. */
function childBudget(parent, max) {
  let used = 0;
  return { spend() { if (used >= max || !parent.spend()) return false; used++; return true; }, left: () => Math.min(max - used, parent.left()), get used() { return used; }, max };
}

function createBudget(max = CONFIG.subrequestBudget) {
  let used = 0;
  return { spend() { if (used >= max) return false; used++; return true; }, left: () => max - used, get used() { return used; }, max };
}

async function fetchTimeout(ctx, url, init, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try { return await ctx.fetch(url, { ...init, signal: ctrl.signal }); } finally { clearTimeout(timer); }
}

/** GET with manual redirects: every hop is checked by the SSRF guard and counted against the subrequest budget. */
async function guardedGet(start, ctx, { ms, accept, ua = BROWSER_UA, method = 'GET' }) {
  let url = start;
  for (let hop = 0; hop <= CONFIG.maxRedirects; hop++) {
    if (isBlockedUrl(url)) throw err('blocked target');
    if (!ctx.budget.spend()) throw err('subrequest budget used up', { budget: true });
    const res = await fetchTimeout(ctx, url.href, { method, redirect: 'manual', headers: { 'User-Agent': ua, Accept: accept, 'Accept-Language': 'en-US,en;q=0.9' } }, ms);
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (loc) { res.body && res.body.cancel().catch(() => {}); try { url = new URL(loc, url); } catch { throw err('bad redirect'); } continue; }
    return { res, url };
  }
  throw err('too many redirects');
}

const CHALLENGE = /^(just a moment|attention required|access denied|are you a robot|verify you are human|403 forbidden|checking your browser)/i;

async function engineDirect(u, ctx, ua = BROWSER_UA) {
  const { res, url } = await guardedGet(u, ctx, { ms: CONFIG.directTimeoutMs, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', ua });
  if (!res.ok) { res.body && res.body.cancel().catch(() => {}); throw err(`HTTP ${res.status}`); }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const frameable = computeFrameable(res.headers);
  if (ct && !/html|xml/.test(ct)) { // a file: image, video, pdf ...
    res.body && res.body.cancel().catch(() => {});
    const name = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || url.hostname);
    const kind = ct.startsWith('image/') ? 'image' : ct.startsWith('video/') ? 'video' : ct.startsWith('audio/') ? 'audio' : ct.includes('pdf') ? 'pdf' : 'file';
    return { title: name, image: kind === 'image' ? url.href : '', video: kind === 'video' ? url.href : '', type: kind, frameable, finalUrl: url.href };
  }
  const html = await readHead(res);
  const p = parseHead(html, url.href);
  if ((!p.title && !p.image && !p.desc) || CHALLENGE.test(p.title)) throw err('no usable metadata');
  return { ...p, frameable, finalUrl: url.href };
}

/* ------------------------------------------------------------------------------------------------------------- site handlers (oEmbed) */
function youtubeId(u) {
  if (u.hostname === 'youtu.be') return u.pathname.slice(1).split('/')[0];
  const m = /^\/(?:shorts|embed|live|v)\/([\w-]{6,})/.exec(u.pathname);
  return m ? m[1] : u.searchParams.get('v') || '';
}
const stripTags = (h) => decodeEntities(String(h || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

const OEMBED = [
  { id: 'oembed:youtube', domains: ['youtube.com', 'youtu.be'], endpoint: (u) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u.href)}`,
    map: (j, u) => { const id = youtubeId(u); return { title: j.title, desc: j.author_name ? `Video by ${j.author_name}` : '', author: j.author_name, site: 'YouTube', image: j.thumbnail_url, video: id ? `https://www.youtube.com/embed/${id}` : '', type: 'video', frameable: false }; } },
  { id: 'oembed:vimeo', domains: ['vimeo.com'], endpoint: (u) => `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(u.href)}`,
    map: (j) => ({ title: j.title, desc: j.description, author: j.author_name, site: 'Vimeo', image: j.thumbnail_url, video: j.video_id ? `https://player.vimeo.com/video/${j.video_id}` : '', type: 'video', frameable: false }) },
  { id: 'oembed:x', domains: ['twitter.com', 'x.com'], endpoint: (u) => `https://publish.twitter.com/oembed?omit_script=1&url=${encodeURIComponent(u.href.replace('//x.com/', '//twitter.com/'))}`,
    map: (j, u) => ({ title: j.author_name ? `${j.author_name} on X` : deriveFromUrl(u).title, desc: stripTags(j.html), author: j.author_name, site: 'X', type: 'website', frameable: false }) },
  { id: 'oembed:reddit', domains: ['reddit.com'], endpoint: (u) => `https://www.reddit.com/oembed?url=${encodeURIComponent(u.href)}`,
    map: (j) => ({ title: j.title, desc: j.author_name ? `Posted by ${j.author_name}` : '', author: j.author_name, site: 'Reddit', type: 'website', frameable: false }) },
  { id: 'oembed:tiktok', domains: ['tiktok.com'], endpoint: (u) => `https://www.tiktok.com/oembed?url=${encodeURIComponent(u.href)}`,
    map: (j) => ({ title: j.title, desc: j.author_name ? `By ${j.author_name}` : '', author: j.author_name, site: 'TikTok', image: j.thumbnail_url, type: 'video', frameable: false }) },
  { id: 'oembed:spotify', domains: ['open.spotify.com'], endpoint: (u) => `https://open.spotify.com/oembed?url=${encodeURIComponent(u.href)}`,
    map: (j) => ({ title: j.title, site: 'Spotify', image: j.thumbnail_url, type: 'audio', frameable: false }) },
  { id: 'oembed:soundcloud', domains: ['soundcloud.com'], endpoint: (u) => `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(u.href)}`,
    map: (j) => ({ title: j.title, desc: j.description, author: j.author_name, site: 'SoundCloud', image: j.thumbnail_url, type: 'audio', frameable: false }) }
];

function oembedStep(h) {
  return { id: h.id, async run(u, ctx) {
    if (!ctx.budget.spend()) throw err('subrequest budget used up', { budget: true });
    const res = await fetchTimeout(ctx, h.endpoint(u), { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } }, CONFIG.fallbackTimeoutMs);
    if (!res.ok) throw err(`HTTP ${res.status}`);
    const data = h.map(await res.json(), u);
    if (!data.title && !data.image) throw err('empty answer');
    return { ...data, finalUrl: u.href };
  } };
}

/* ------------------------------------------------------------------------------------------------------------- engines that fetch the page */
const DIRECT_STEPS = [
  { id: 'direct', direct: true, run: (u, ctx) => engineDirect(u, ctx, BROWSER_UA) },
  { id: 'direct:facebook', direct: true, retry: true, run: (u, ctx) => engineDirect(u, ctx, UA_FACEBOOK) },
  { id: 'direct:whatsapp', direct: true, retry: true, run: (u, ctx) => engineDirect(u, ctx, UA_WHATSAPP) },
  { id: 'direct:twitterbot', direct: true, retry: true, run: (u, ctx) => engineDirect(u, ctx, UA_TWITTER) },
  { id: 'direct:slack', direct: true, retry: true, run: (u, ctx) => engineDirect(u, ctx, UA_SLACK) },
  { id: 'direct:telegram', direct: true, retry: true, run: (u, ctx) => engineDirect(u, ctx, UA_TELEGRAM) },
  { id: 'direct:discord', direct: true, retry: true, run: (u, ctx) => engineDirect(u, ctx, UA_DISCORD) }
];

/* ------------------------------------------------------------------------------------------------------------- third-party services (ordered by usefulness; edit here) */
const jsonFallback = (id, endpoint, map) => ({ id, service: true, async run(u, ctx) {
  if (!ctx.budget.spend()) throw err('subrequest budget used up', { budget: true });
  const res = await fetchTimeout(ctx, endpoint(u), { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } }, CONFIG.fallbackTimeoutMs);
  if (!res.ok) throw err(`HTTP ${res.status}`);
  const data = map(await res.json());
  if (!data || (!data.title && !data.image)) throw err('empty answer', { soft: true });
  return { ...data, finalUrl: u.href };
} });

/** First `n` bytes of a response as text (enough for the start of a JSON answer, far cheaper to handle than the whole body). */
async function readPrefix(res, n = 6000) {
  if (!res.body) return '';
  const reader = res.body.getReader(); const dec = new TextDecoder(); let out = '';
  while (out.length < n) { const { done, value } = await reader.read(); if (done) break; out += dec.decode(value, { stream: true }); }
  reader.cancel().catch(() => {});
  return out;
}
const jsonField = (text, key) => { const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(text); if (!m) return ''; try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; } };

// Jina Reader renders the page in a real browser, so it reads sites that refuse plain servers. Free without a key, 20 requests per minute per IP
// (verified 2026-10-22, jina.ai/reader). Only the start of its JSON is read: title and description come before the page text.
const JINA = { id: 'jina', service: true, async run(u, ctx) {
  if (!ctx.budget.spend()) throw err('subrequest budget used up', { budget: true });
  const res = await fetchTimeout(ctx, `https://r.jina.ai/${u.href}`, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json', 'X-Timeout': '8' } }, CONFIG.jinaTimeoutMs);
  if (!res.ok) { res.body && res.body.cancel().catch(() => {}); throw err(`HTTP ${res.status}`); }
  const head = await readPrefix(res);
  const title = clean(jsonField(head, 'title'), 300), desc = clean(jsonField(head, 'description'), 1000);
  if ((!title && !desc) || CHALLENGE.test(title)) throw err('no usable metadata', { soft: true });
  return { title, desc, frameable: null, finalUrl: u.href };
} };

// The Wayback Machine keeps copies of most popular pages. The raw copy (id_) still carries the original <head>.
const WAYBACK = { id: 'wayback', service: true, async run(u, ctx) {
  if (!ctx.budget.spend()) throw err('subrequest budget used up', { budget: true });
  const res = await fetchTimeout(ctx, `https://archive.org/wayback/available?url=${encodeURIComponent(u.href)}`, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } }, CONFIG.fallbackTimeoutMs);
  if (!res.ok) throw err(`HTTP ${res.status}`);
  const snap = (await res.json()).archived_snapshots?.closest;
  if (!snap || !snap.available || !snap.url) throw err('no snapshot', { soft: true });
  const raw = new URL(snap.url.replace(/^http:/, 'https:').replace(/\/web\/(\d+)\//, '/web/$1id_/'));
  if (raw.hostname !== 'web.archive.org') throw err('unexpected snapshot host', { soft: true });
  const { res: page } = await guardedGet(raw, ctx, { ms: CONFIG.directTimeoutMs, accept: 'text/html,*/*;q=0.5' });
  if (!page.ok) { page.body && page.body.cancel().catch(() => {}); throw err(`HTTP ${page.status}`); }
  const p = parseHead(await readHead(page), u.href);
  if ((!p.title && !p.image) || CHALLENGE.test(p.title)) throw err('no usable metadata', { soft: true });
  return { ...p, frameable: null, archived: true, finalUrl: u.href };
} };

// ! 2.6.0: SERVICES_PAUSED is NOT used any more (kept so the code is not lost; the owner's field test of 2026-11-21 showed every one of them failing from the Worker:
// ! Jina 429, Dub answered an HTML page, JSONLink 403, Microlink 429, AllOrigins timeout, because all Workers share a few addresses). The app calls Jina and the rest from the browser (core/meta-fallback.js).
const SERVICES_PAUSED = [
  JINA,
  // Dub.co public metatags endpoint (GET /metatags?url=, no key; documented at dub.co/docs). Free limit not documented [verify].
  jsonFallback('dub', (u) => `https://api.dub.co/metatags?url=${encodeURIComponent(u.href)}`, (j) => ({ title: j.title, desc: j.description, image: j.image })),
  // JSONLink. Free limit [verify].
  jsonFallback('jsonlink', (u) => `https://jsonlink.io/api/extract?url=${encodeURIComponent(u.href)}`, (j) => ({ title: j.title, desc: j.description, image: Array.isArray(j.images) ? j.images[0] : '', favicon: j.favicon, site: j.sitename, author: j.author })),
  // Microlink: the free plan is very small (about 50 requests a day [verify]).
  jsonFallback('microlink', (u) => `https://api.microlink.io?url=${encodeURIComponent(u.href)}`, (j) => (j.status === 'success' && j.data ? { title: j.data.title, desc: j.data.description, image: j.data.image && j.data.image.url, favicon: j.data.logo && j.data.logo.url, site: j.data.publisher, author: j.data.author, lang: j.data.lang } : null)),
  // (WAYBACK moved to FALLBACKS below)
  // AllOrigins returns the raw page, so it is parsed like a direct fetch. It timed out on every call in the v2.1.0 field test: last resort.
  { id: 'allorigins', service: true, async run(u, ctx) {
    if (!ctx.budget.spend()) throw err('subrequest budget used up', { budget: true });
    const res = await fetchTimeout(ctx, `https://api.allorigins.win/raw?url=${encodeURIComponent(u.href)}`, { headers: { 'User-Agent': BROWSER_UA } }, CONFIG.fallbackTimeoutMs);
    if (!res.ok) throw err(`HTTP ${res.status}`);
    const p = parseHead(await readHead(res), u.href);
    if ((!p.title && !p.image) || CHALLENGE.test(p.title)) throw err('no usable metadata', { soft: true });
    return { ...p, frameable: null, finalUrl: u.href };
  } }
];
/** The services the chain really uses after the crawler ladder: only the Wayback Machine (the one that answered in the field test, for news.ycombinator.com). */
const FALLBACKS = [WAYBACK];

/* ------------------------------------------------------------------------------------------------------------- names built from the URL itself */
function slugTitle(seg) {
  let s; try { s = decodeURIComponent(seg); } catch { s = seg; }
  s = s.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < 3 || /^[\d\s]+$/.test(s) || /^[0-9a-f]{16,}$/i.test(s)) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** What the URL alone says about the page. Used when no engine could read it, and to replace useless titles ("Reddit", "Post on X"). */
function deriveFromUrl(u) {
  const host = u.hostname.replace(/^www\./, '');
  const seg = u.pathname.split('/').filter(Boolean);
  const site = prettyHost(host);
  const out = (title, siteName = site) => ({ title, site: siteName });
  if (hostIs(u, ['x.com', 'twitter.com']) && seg[0] && !['i', 'home', 'search', 'explore'].includes(seg[0])) return out(seg[1] === 'status' ? `Post by @${seg[0]} on X` : `@${seg[0]} on X`, 'X');
  if (hostIs(u, ['instagram.com']) && seg[0]) return out(['p', 'reel', 'reels', 'tv'].includes(seg[0]) ? `Instagram ${seg[0] === 'p' ? 'post' : 'reel'}` : `@${seg[0]} on Instagram`, 'Instagram');
  if (hostIs(u, ['facebook.com', 'fb.com']) && seg[0] && !['watch', 'groups', 'events', 'marketplace', 'share', 'profile.php'].includes(seg[0])) return out(`${slugTitle(seg[0]) || seg[0]} on Facebook`, 'Facebook');
  if (hostIs(u, ['linkedin.com']) && seg[1]) return out(`${slugTitle(seg[1]) || seg[1]} | LinkedIn`, 'LinkedIn');
  if (hostIs(u, ['tiktok.com']) && seg[0] && seg[0].startsWith('@')) return out(`${seg[0]} on TikTok`, 'TikTok');
  if (hostIs(u, ['reddit.com']) && seg[0] === 'r' && seg[1]) return out(seg[2] === 'comments' && seg[4] ? `${slugTitle(seg[4]) || 'Post'} : r/${seg[1]}` : `r/${seg[1]}`, 'Reddit');
  if (hostIs(u, ['github.com']) && seg[0]) return out(seg[1] ? `${seg[0]}/${seg[1]}: GitHub` : `${seg[0]} on GitHub`, 'GitHub');
  if (hostIs(u, ['youtube.com']) && seg[0] && seg[0].startsWith('@')) return out(`${seg[0]} on YouTube`, 'YouTube');
  for (let i = seg.length - 1; i >= 0; i--) { const t = slugTitle(seg[i]); if (t) return out(`${t} - ${site}`); }
  return out(site);
}

const GENERIC_TITLE = /^(reddit|x|twitter|facebook|instagram|linkedin|log in|login|sign in|sign up|home|homepage|welcome|untitled|loading\.{0,3}|just a moment\.{0,3}|attention required.*|access denied|403 forbidden|404( not found)?|not found|page not found|error|robot check|post on x|captcha|enable javascript.*)$/i;
/** A title that says nothing about the page: too short, a login or error page, or only the site name on a deep link. */
// 2.6.0: a login wall in front of a profile or post: "Login • Instagram", "Sign in - Google Accounts". Seen in the owner's field test (Instagram).
const LOGIN_TITLE = /^(log ?in|sign ?in|sign ?up|register|create an account)(\s*[•|·:\-–—]\s*\S.*)?$/i;
function weakTitle(title, u) {
  const t = String(title || '').trim();
  if (t.length < 3 || GENERIC_TITLE.test(t) || LOGIN_TITLE.test(t)) return true;
  return t.toLowerCase() === prettyHost(u.hostname).toLowerCase() && u.pathname.length > 1;
}

/* ------------------------------------------------------------------------------------------------------------- circuit breaker for third-party services */
const breaker = new Map();
const cooling = (id) => { const b = breaker.get(id); return !!b && b.until > nowMs(); };
function noteService(id, e) {
  if (!e) { breaker.delete(id); return; }
  if (e.soft || e.budget) return; // "no data for this page" is normal; only service-level failures count
  const b = breaker.get(id) || { fails: 0, until: 0 };
  b.fails++;
  if (b.fails >= 3) { b.until = nowMs() + 5 * 60 * 1000; b.fails = 0; }
  breaker.set(id, b);
}

/* ------------------------------------------------------------------------------------------------------------- one URL, whole chain */
const resultCache = new Map();
const FILL = ['title', 'desc', 'kw', 'lang', 'author', 'site', 'canonical', 'favicon', 'image', 'video', 'published', 'themeColor', 'rss', 'archived'];
/** Keep `base`, complete its empty fields from `extra`. */
function fill(base, extra) {
  const out = { ...base };
  for (const k of FILL) if (!out[k] && extra[k]) out[k] = extra[k];
  if (out.frameable == null && extra.frameable != null) out.frameable = extra.frameable;
  if ((!out.type || out.type === 'website') && extra.type && extra.type !== 'website') out.type = extra.type;
  if (!out.finalUrl && extra.finalUrl) out.finalUrl = extra.finalUrl;
  return out;
}
/** 2.6.0: the title of a partial answer. The path words win; when there are none (the title would be only the site name) the start of the page's own description is better (cloudflare.com in the field test). */
function partialTitle(derived, data, u) {
  const host = u.hostname.replace(/^www\./, '').toLowerCase(), t = String(derived.title || '').trim();
  const bare = !t || t.toLowerCase() === host || t.toLowerCase() === String(derived.site || '').toLowerCase();
  const desc = clean(data && data.desc, 160);
  if (bare && desc.length >= 12) { const cut = desc.length > 80 ? desc.slice(0, 80).replace(/\s+\S*$/, '') + '...' : desc; return cut; }
  return t || (data && data.title) || '';
}
const FINAL_ERROR = /^HTTP (404|410|530)$/; // the page is gone or the domain does not exist: other engines can not help

async function metaForUrl(input, ctx, opts = {}) {
  const t0 = nowMs();
  const log = [];
  const base = { url: input, ok: false, log };
  const u = normalizeTarget(input);
  if (!u) return { ...base, error: 'invalid URL' };
  if (isBlockedUrl(u)) return { ...base, error: 'blocked target' };

  const hit = resultCache.get(u.href);
  if (hit && nowMs() - hit.t < CONFIG.cacheTtlMs) return { ...hit.result, url: input, cached: true, ms: 0 };

  const c = { ...ctx, budget: childBudget(ctx.budget, ctx.perUrl || CONFIG.perUrlMax) };
  const social = hostIs(u, SOCIAL_HOSTS);
  const steps = [];
  const handler = OEMBED.find((h) => hostIs(u, h.domains));
  if (handler) steps.push(oembedStep(handler));
  steps.push(...DIRECT_STEPS.filter((d) => !(social && d.id === 'direct')), ...FALLBACKS);

  let best = null, bestEngine = '', directBlocked = false, finalError = '', slow = 0;   // slow: how many direct tries ended in 429 or 5xx
  for (const step of steps) {
    if (c.budget.left() <= 0) { log.push({ engine: step.id, ok: false, error: 'subrequest budget used up' }); break; }
    if (step.retry && !directBlocked && !social) continue;  // preview-crawler retries only after a blocked browser fetch, never after a plain 404
    if (step.retry && slow >= 2) continue;                   // 2.6.0: rate-limited or down (429, 5xx): one crawler was enough, more tries only make it worse
    if (step.service && cooling(step.id)) { log.push({ engine: step.id, ok: false, ms: 0, error: 'skipped (cooling down after repeated failures)' }); continue; }
    const s = nowMs();
    try {
      const d = await step.run(u, c);
      if (step.service) noteService(step.id, null);
      log.push({ engine: step.id, ok: true, ms: nowMs() - s });
      const good = !weakTitle(d.title, u) && !!(d.title || d.image);
      if (!best) { best = d; bestEngine = step.id; } else if (good && weakTitle(best.title, u)) { best = fill(d, best); bestEngine = step.id; } else best = fill(best, d);
      if (good) break;
      if (step.direct) directBlocked = true;   // 2.6.0: the page answered but with nothing real (login wall, empty shell): the crawler ladder is worth trying too
    } catch (e) {
      if (step.service) noteService(step.id, e);
      const msg = shortErr(e);
      log.push({ engine: step.id, ok: false, ms: nowMs() - s, error: msg });
      if (msg === 'blocked target') return { ...base, error: 'blocked target', ms: nowMs() - t0 }; // a redirect led to a private address: stop everything
      if (step.direct) { directBlocked = true; if (FINAL_ERROR.test(msg)) { finalError = msg; break; } if (/^HTTP (429|5\d\d)$/.test(msg)) slow++; }
    }
  }

  const derived = deriveFromUrl(u);
  const host = u.hostname.replace(/^www\./, '');
  if (!best && finalError) {
    return { ...base, error: finalError === 'HTTP 530' ? 'site not found' : 'page not found', status: Number(finalError.slice(5)), title: derived.title, site: derived.site, favicon: `https://www.google.com/s2/favicons?domain=${host}&sz=64`, ms: nowMs() - t0 };
  }
  // Nothing readable, but the site is alive: a partial result keeps the link usable (title from the path, site name, favicon).
  const partial = !best || weakTitle(best.title, u);
  // 2.6.0: a login wall's description and picture say nothing about the page ("Welcome back to Instagram. Sign in ..."): they are dropped, the name from the URL stays.
  const wall = !!best && LOGIN_TITLE.test(String(best.title || '').trim());
  const data = best && !wall ? best : { type: 'website', frameable: null, finalUrl: best && best.finalUrl };
  const result = {
    url: input, ok: true, partial,
    title: clean(partial ? partialTitle(derived, data, u) : data.title, 300), desc: clean(data.desc, 1000), kw: clean(data.kw, 200), lang: data.lang || '',
    author: clean(data.author, 100), site: clean(data.site || derived.site, 100), published: clean(data.published, 40),
    canonical: data.canonical || '', favicon: absolute(data.favicon, u.href) || `https://www.google.com/s2/favicons?domain=${host}&sz=64`,
    image: absolute(data.image, u.href), video: absolute(data.video, u.href), type: data.type || 'website',
    themeColor: data.themeColor || '', rss: data.rss || '', archived: data.archived === true,
    frameable: data.frameable === undefined ? null : data.frameable, engine: bestEngine || 'derived', finalUrl: data.finalUrl || u.href, log, ms: nowMs() - t0
  };
  if (opts.shot) result.shot = `https://s.wordpress.com/mshots/v1/${encodeURIComponent(result.finalUrl)}?w=1200&h=800`;
  if (!partial) {   // 2.6.0: a partial answer is never cached, so the next ask (maybe with a free service or a calmer site) can do better
    resultCache.set(u.href, { t: nowMs(), result });
    if (resultCache.size > CONFIG.cacheMax) resultCache.delete(resultCache.keys().next().value);
  }
  return result;
}

async function mapPool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } }));
  return out;
}

/* ------------------------------------------------------------------------------------------------------------- Firebase ID token (RS256, Google public keys) */
let jwksCache = { keys: null, exp: 0, at: 0 };

async function getJwks(ctx, force = false) {
  if (!force && jwksCache.keys && nowMs() < jwksCache.exp) return jwksCache.keys;
  if (ctx.budget && !ctx.budget.spend()) throw err('subrequest budget used up');
  const res = await ctx.fetch(CONFIG.jwksUrl);
  if (!res.ok) throw err('could not load token keys');
  const body = await res.json();
  const maxAge = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
  jwksCache = { keys: body.keys || [], exp: nowMs() + (maxAge ? Number(maxAge[1]) : 3600) * 1000, at: nowMs() };
  return jwksCache.keys;
}

async function verifyIdToken(token, ctx, { project = CONFIG.firebaseProject, now = nowMs() } = {}) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw err('malformed token');
  let header, payload;
  try { header = b64urlToJson(parts[0]); payload = b64urlToJson(parts[1]); } catch { throw err('malformed token'); }
  if (header.alg !== 'RS256' || !header.kid) throw err('unsupported token');
  let keys = await getJwks(ctx);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk && nowMs() - jwksCache.at > 60000) { keys = await getJwks(ctx, true); jwk = keys.find((k) => k.kid === header.kid); }
  if (!jwk) throw err('unknown key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) throw err('bad signature');
  const sec = Math.floor(now / 1000);
  if (payload.aud !== project || payload.iss !== `https://securetoken.google.com/${project}`) throw err('wrong audience');
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) throw err('no subject');
  if (!(payload.exp > sec) || !(payload.iat <= sec + 60)) throw err('token expired');
  return { uid: payload.sub, email: payload.email || '', authTime: payload.auth_time || 0 };
}

/* ------------------------------------------------------------------------------------------------------------- rate limits (per isolate: cheap, and enough to stop casual abuse) */
const buckets = new Map();
function takeTokens(key, cost, { capacity, perMs }, now = nowMs()) {
  let b = buckets.get(key);
  if (!b) { b = { tokens: capacity, last: now }; buckets.set(key, b); }
  b.tokens = Math.min(capacity, b.tokens + ((now - b.last) / perMs) * capacity);
  b.last = now;
  if (b.tokens >= cost) { b.tokens -= cost; return { ok: true }; }
  if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.last > perMs * 2) buckets.delete(k);
  return { ok: false, retryAfter: Math.max(1, Math.ceil(((cost - b.tokens) / capacity) * (perMs / 1000))) };
}

/* ------------------------------------------------------------------------------------------------------------- v2.5.0: security and account (PIN, unlock sessions, account lifecycle, cron) */
// Everything below needs the two Cloudflare secrets (see SETUP-GUIDE section D): PIN_PEPPER and FIREBASE_SERVICE_ACCOUNT. Without them these routes answer
// 503 "not_configured" and nothing else in the Worker changes. The secrets never leave Cloudflare, never appear in a response and are never logged.
const SEC = {
  dbUrl: 'https://linkivo-default-rtdb.firebaseio.com',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  scopes: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/cloud-platform',   // verified 2026-11-01: the first two are Google's scopes for the database REST API, cloud-platform for Identity Toolkit
  authApi: `https://identitytoolkit.googleapis.com/v1/projects/${CONFIG.firebaseProject}`,
  sessionDefaultMs: 12 * 3600000,      // "never auto-lock" still ends after 12 hours; the app extends a session while it is in use
  freshAuthSec: 300,                   // forgot PIN and account deletion need a sign-in made in the last 5 minutes
  deleteAfterMs: 15 * 86400000,
  purgePerRun: 3, jobUidsPerRun: 3, jobLinksPerRun: 3, maxJobIds: 500, maxActiveJobs: 4, jobKeepMs: 2 * 86400000,
  limit: { capacity: 40, perMs: 60000 }, pinLimit: { capacity: 12, perMs: 60000 },
  awayChoices: [0, 30, 60, 120, 300, 600, 900, 1800, -1],   // v2.5.1: the one Auto lock setting, in seconds the app may be away (0 = right after leaving, -1 = never)
  defaultAway: 120,   // v2.5.4 (owner): 2 minutes
  vaultTtlMs: 15 * 60000,             // v2.5.2: a vault session lasts 15 minutes and is extended while the vault is open on screen
  redeleteBlockMs: 0 * 86400000   // v2.5.1: after an account was reactivated it cannot be deleted again for this long. 0 days while the owner tests; set 7 * 86400000 for production
};
const PIN_RE = /^\d{4,8}$/;
const VAULT_RE = /^\d{6}$/;                       // v2.5.2: the vault code is exactly six digits (the app shows it after a prefix symbol in the search box)
const VAULT_PREFIXES = ['%', '@', '#', '$', '!'];   // 2.5.4: % is the default symbol
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const LID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const enc = (s) => new TextEncoder().encode(s);
const bytesToB64u = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const b64ToBytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const randomB64u = (n = 16) => bytesToB64u(crypto.getRandomValues(new Uint8Array(n)));
/** Compares two strings without stopping at the first difference (a timing difference must not tell how many characters were right). */
function safeEqual(a, b) { a = String(a || ''); b = String(b || ''); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; }

/** Escalating lockout after wrong PINs (ARCHITECTURE section 10): 5 failures 30 s, 10 failures 5 min, 15 failures 1 h, 20 or more 6 h. Every failure from the fifth on locks again. */
function lockoutMs(att) { return att >= 20 ? 6 * 3600000 : att >= 15 ? 3600000 : att >= 10 ? 300000 : att >= 5 ? 30000 : 0; }

/* ---- service account: a short-lived Google access token, signed here with the key in the secret (cached for about an hour per isolate) */
let saCache = { raw: '', token: '', exp: 0 };
async function accessToken(sec) {
  const raw = sec.env && sec.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw err('not_configured', { status: 503 });
  if (saCache.token && saCache.raw === raw && nowMs() < saCache.exp - 60000) return saCache.token;
  let sa; try { sa = JSON.parse(raw); } catch { throw err('not_configured', { status: 503 }); }
  if (!sa || !sa.client_email || !sa.private_key) throw err('not_configured', { status: 503 });
  const iat = Math.floor(nowMs() / 1000);
  const head = bytesToB64u(enc(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = bytesToB64u(enc(JSON.stringify({ iss: sa.client_email, scope: SEC.scopes, aud: SEC.tokenUrl, iat, exp: iat + 3600 })));
  const key = await crypto.subtle.importKey('pkcs8', b64ToBytes(String(sa.private_key).replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '')), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc(`${head}.${claim}`)));
  if (!sec.budget.spend()) throw err('budget', { status: 503 });
  const res = await sec.fetch(SEC.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${bytesToB64u(sig)}` }).toString() });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || !body.access_token) throw err('token_failed', { status: 502 });
  saCache = { raw, token: body.access_token, exp: nowMs() + (Number(body.expires_in) || 3600) * 1000 };
  return saCache.token;
}

/* ---- Realtime Database over REST with that token (it bypasses the rules, so every path below is built from a validated uid) */
async function db(sec, method, path, body, query = '') {
  const token = await accessToken(sec);
  if (!sec.budget.spend()) throw err('budget', { status: 503 });
  const res = await sec.fetch(`${SEC.dbUrl}/${path}.json${query}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) throw err('db_failed', { status: 502 });
  return method === 'GET' ? res.json() : null;
}
const dbGet = (sec, path, query) => db(sec, 'GET', path, undefined, query);
const dbMulti = (sec, updates) => db(sec, 'PATCH', '', updates);        // one multi-path update at the root (null removes a path)

/* ---- the PIN: HMAC-SHA256(PIN_PEPPER, uid | salt | kind | pin). A copy of the database alone can not be brute forced because the pepper lives only in Cloudflare. */
async function hashPin(env, uid, salt, pin, kind) {
  if (!env || !env.PIN_PEPPER) throw err('not_configured', { status: 503 });
  const key = await crypto.subtle.importKey('raw', enc(String(env.PIN_PEPPER)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return bytesToB64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc(`${uid}|${salt}|${kind}|${pin}`))));
}
const checkFormat = (pin) => { if (typeof pin !== 'string' || !PIN_RE.test(pin)) throw err('bad_pin', { status: 400 }); };

/** Checks a PIN for scope "app" (the main PIN, 4 to 8 digits) or "vault" (the separate six-digit vault code; there is no fallback to the main PIN since v2.5.2). Both share ONE failure counter. Counts failures, answers 429 while locked out. */
async function checkPin(sec, uid, pin, scope, now = nowMs()) {
  if (scope === 'vault') { if (typeof pin !== 'string' || !VAULT_RE.test(pin)) throw err('bad_pin', { status: 400 }); } else checkFormat(pin);
  const s = (await dbGet(sec, `secure/${uid}`)) || {};
  if (s.lockUntil > now) throw err('locked_out', { status: 429, retryAfter: Math.ceil((s.lockUntil - now) / 1000) });
  const own = scope === 'vault';   // v2.5.2: the vault never falls back to the main PIN
  const hash = own ? s.vaultHash : s.pinHash, salt = own ? s.vaultSalt : s.pinSalt;
  if (!hash) throw err(own ? 'no_vault' : 'no_pin', { status: 409 });
  if (safeEqual(await hashPin(sec.env, uid, salt, pin, own ? 'vault' : 'main'), hash)) { if (s.att || s.lockUntil) await dbMulti(sec, { [`secure/${uid}/att`]: 0, [`secure/${uid}/lockUntil`]: 0 }); return s; }
  const att = (s.att || 0) + 1, wait = lockoutMs(att);
  await dbMulti(sec, { [`secure/${uid}/att`]: att, [`secure/${uid}/lockUntil`]: wait ? now + wait : 0 });   // absolute values, never an increment
  throw err('wrong_pin', { status: 403, attemptsLeft: att < 5 ? 5 - att : 0, retryAfter: Math.ceil(wait / 1000) });
}

async function readLock(sec, uid) {
  const v = (await dbGet(sec, `users/${uid}/lockState`)) || {};
  return { pin: v.pin === true, app: v.app === true, vaultSep: v.vaultSep === true, hideVault: v.hideVault === true, vaultPrefix: VAULT_PREFIXES.includes(v.vaultPrefix) ? v.vaultPrefix : '%', away: SEC.awayChoices.includes(Number(v.away)) && v.away !== undefined && v.away !== null ? Number(v.away) : SEC.defaultAway };
}
// v2.5.1: the server session must outlive the time the app may be away (the app extends it every minute while it is on screen)
const ttlOf = (lock) => (lock.away < 0 ? SEC.sessionDefaultMs : Math.max(15 * 60000, lock.away * 1000 + 5 * 60000));
const lockUpdates = (uid, patch) => Object.fromEntries(Object.entries(patch).map(([k, v]) => [`users/${uid}/lockState/${k}`, v]));
const activityEntry = (uid, type, info, now) => ({ [`activity/${uid}/${randomB64u(9)}`]: { type, ts: now, info } });

/** Every secure route starts here: a valid ID token, a per-account rate limit and a JSON object body. Guests have no token and get 401. */
async function secureCall(request, ctx, env, cfg = SEC.limit) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '');
  if (!m) throw err('unauthorized', { status: 401 });
  let user; try { user = await verifyIdToken(m[1], ctx); } catch { throw err('unauthorized', { status: 401 }); }
  if (!UID_RE.test(user.uid)) throw err('unauthorized', { status: 401 });
  const a = takeTokens('s:' + user.uid, 1, cfg);
  if (!a.ok) throw err('rate_limited', { status: 429, retryAfter: a.retryAfter });
  const body = await readJsonBody(request);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw err('bad_request', { status: 400 });
  return { user, body, sec: { fetch: ctx.fetch, budget: ctx.budget, env }, now: nowMs() };
}
const fresh = (user, now) => user.authTime > 0 && now / 1000 - user.authTime <= SEC.freshAuthSec;
const ok = (data, cors) => json({ ok: true, ...data }, 200, cors);

/* ---- PIN and sessions */
async function handlePinSet(request, ctx, env, cors) {           // the first PIN. enable:true also turns the app lock on.
  const { user, body, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  checkFormat(body.pin);
  if ((await dbGet(sec, `secure/${user.uid}`) || {}).pinHash) throw err('pin_exists', { status: 409 });
  const salt = randomB64u(), hash = await hashPin(env, user.uid, salt, body.pin, 'main');
  const lock = await readLock(sec, user.uid), enable = body.enable === true;
  const up = { [`secure/${user.uid}`]: { pinHash: hash, pinSalt: salt, att: 0, lockUntil: 0 }, ...lockUpdates(user.uid, { pin: true, app: enable || lock.app, hideVault: lock.hideVault, away: lock.away }) };
  const exp = now + ttlOf(lock);
  if (enable) { up[`session/${user.uid}/app`] = exp; Object.assign(up, activityEntry(user.uid, 'lock-on', 'App lock turned on', now)); }
  await dbMulti(sec, up);
  return ok({ appExp: enable ? exp : 0, lock: { ...lock, pin: true, app: enable || lock.app } }, cors);
}

async function handlePinVerify(request, ctx, env, cors) {        // a correct PIN opens a session; the database rules check it on every read and write
  const { user, body, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  if (body.scope === 'vault') throw err('bad_request', { status: 400 });   // v2.5.2: the vault opens through /vault/open only
  await checkPin(sec, user.uid, body.pin, 'app', now);
  const lock = await readLock(sec, user.uid), exp = now + ttlOf(lock);
  await dbMulti(sec, { [`session/${user.uid}/app`]: exp });
  return ok({ appExp: exp, vaultExp: 0, lock }, cors);
}

async function handlePinChange(request, ctx, env, cors) {        // the main PIN only (v2.5.2: the vault code has its own routes, /vault/*)
  const { user, body, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  if (body.kind === 'vault') throw err('bad_request', { status: 400 });
  const lock = await readLock(sec, user.uid);
  checkFormat(body.pin);
  await checkPin(sec, user.uid, body.current, 'app', now);
  const salt = randomB64u(), hash = await hashPin(env, user.uid, salt, body.pin, 'main');
  await dbMulti(sec, { [`secure/${user.uid}/pinHash`]: hash, [`secure/${user.uid}/pinSalt`]: salt });
  return ok({ lock }, cors);
}

async function handlePinReset(request, ctx, env, cors) {         // forgot PIN: a fresh sign-in is the proof, the data is untouched (it is gated, not encrypted by the PIN)
  const { user, body, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  if (!fresh(user, now)) throw err('reauth_required', { status: 403 });
  checkFormat(body.pin);
  const lock = await readLock(sec, user.uid), salt = randomB64u(), hash = await hashPin(env, user.uid, salt, body.pin, 'main');
  await dbMulti(sec, { [`secure/${user.uid}/pinHash`]: hash, [`secure/${user.uid}/pinSalt`]: salt, [`secure/${user.uid}/att`]: 0, [`secure/${user.uid}/lockUntil`]: 0, [`session/${user.uid}/app`]: now + ttlOf(lock),
    ...lockUpdates(user.uid, { pin: true }), ...activityEntry(user.uid, 'pin-reset', 'PIN reset after signing in again', now) });
  return ok({ appExp: now + ttlOf(lock), lock: { ...lock, pin: true } }, cors);
}

async function handleLockConfig(request, ctx, env, cors) {       // turn the lock on or off, hide the vault entry, change the auto-lock time
  const { user, body, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  const lock = await readLock(sec, user.uid), patch = {}, up = {};
  if (body.away !== undefined) { if (!SEC.awayChoices.includes(body.away)) throw err('bad_request', { status: 400 }); patch.away = body.away; }
  if (body.hideVault !== undefined) patch.hideVault = body.hideVault === true;
  if (body.vaultPrefix !== undefined) { if (!VAULT_PREFIXES.includes(body.vaultPrefix)) throw err('bad_request', { status: 400 }); patch.vaultPrefix = body.vaultPrefix; }
  if (body.app === false && lock.app) await checkPin(sec, user.uid, body.pin, 'app', now);               // turning the lock OFF needs the PIN itself
  else if (lock.app && Object.keys(patch).length && !((await dbGet(sec, `session/${user.uid}/app`)) > now)) throw err('locked', { status: 403 });
  if (body.app === true) { if (!lock.pin) throw err('no_pin', { status: 409 }); patch.app = true; up[`session/${user.uid}/app`] = now + ttlOf({ ...lock, ...patch }); }
  if (body.app === false) { patch.app = false; Object.assign(up, activityEntry(user.uid, 'lock-off', 'App lock turned off', now)); }
  if (!Object.keys(patch).length) throw err('bad_request', { status: 400 });
  await dbMulti(sec, { ...up, ...lockUpdates(user.uid, patch) });
  return ok({ lock: { ...lock, ...patch }, appExp: up[`session/${user.uid}/app`] || 0 }, cors);
}

async function handleLock(request, ctx, env, cors) {             // manual lock, auto-lock and lock-on-background: end the session(s). Needs no PIN.
  const { user, body, sec } = await secureCall(request, ctx, env);
  const scope = ['app', 'vault', 'all'].includes(body.scope) ? body.scope : 'all';
  await dbMulti(sec, scope === 'vault' ? { [`session/${user.uid}/vault`]: null } : { [`session/${user.uid}/app`]: null, [`session/${user.uid}/vault`]: null });
  return ok({}, cors);
}

async function handleLockExtend(request, ctx, env, cors) {       // keeps a session alive while the app is in use; an already ended session stays ended
  const { user, sec, now } = await secureCall(request, ctx, env);
  const [sess, lock] = [(await dbGet(sec, `session/${user.uid}`)) || {}, await readLock(sec, user.uid)];
  if (!(sess.app > now)) throw err('locked', { status: 403 });
  const exp = now + ttlOf(lock), up = { [`session/${user.uid}/app`]: exp }; if (sess.vault > now) up[`session/${user.uid}/vault`] = exp;
  await dbMulti(sec, up);
  return ok({ appExp: exp, vaultExp: sess.vault > now ? exp : 0 }, cors);
}

/* ---- v2.5.2: the vault (locked folders). A separate six-digit code, checked here, never stored in the clear; the SAME failure counter as the main PIN. A correct code opens `session/<uid>/vault`,
   which the database rules require for every read and write under vault/<uid>. Accounts only (a guest has no token). */
const weakVault = (c) => /^(\d)\1+$/.test(c) || '0123456789876543210'.includes(c);
const vaultView = (lock) => ({ vaultSep: lock.vaultSep, hideVault: lock.hideVault, vaultPrefix: lock.vaultPrefix });

async function handleVaultSet(request, ctx, env, cors) {          // create the code (needs the main PIN when there is one) or change it (needs the current vault code)
  const { user, body, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  if (typeof body.code !== 'string' || !VAULT_RE.test(body.code) || weakVault(body.code)) throw err('bad_pin', { status: 400 });
  const lock = await readLock(sec, user.uid), up = {};
  if (lock.vaultSep) await checkPin(sec, user.uid, body.current, 'vault', now);
  else if (lock.pin) await checkPin(sec, user.uid, body.current, 'app', now);
  if (body.prefix !== undefined) { if (!VAULT_PREFIXES.includes(body.prefix)) throw err('bad_request', { status: 400 }); up.vaultPrefix = body.prefix; }
  const salt = randomB64u(), hash = await hashPin(env, user.uid, salt, body.code, 'vault');
  await dbMulti(sec, { [`secure/${user.uid}/vaultHash`]: hash, [`secure/${user.uid}/vaultSalt`]: salt, ...lockUpdates(user.uid, { vaultSep: true, ...up }), [`session/${user.uid}/vault`]: null,
    ...activityEntry(user.uid, lock.vaultSep ? 'vault-code' : 'vault-on', lock.vaultSep ? 'Locked folders code changed' : 'Locked folders turned on', now) });
  return ok({ lock: { ...lock, ...vaultView(lock), vaultSep: true, ...up } }, cors);
}

async function handleVaultOpen(request, ctx, env, cors) {         // a right code opens the vault session; a wrong one counts like any wrong PIN
  const { user, body, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  const lock = await readLock(sec, user.uid);
  if (!lock.vaultSep) throw err('no_vault', { status: 409 });
  if (lock.app && !((await dbGet(sec, `session/${user.uid}/app`)) > now)) throw err('locked', { status: 403 });   // the app lock comes first
  await checkPin(sec, user.uid, body.code, 'vault', now);
  const exp = now + SEC.vaultTtlMs;
  await dbMulti(sec, { [`session/${user.uid}/vault`]: exp });
  return ok({ vaultExp: exp }, cors);
}

async function handleVaultExtend(request, ctx, env, cors) {       // keeps an open vault session alive while it is on screen
  const { user, sec, now } = await secureCall(request, ctx, env);
  if (!((await dbGet(sec, `session/${user.uid}/vault`)) > now)) throw err('locked', { status: 403 });
  const exp = now + SEC.vaultTtlMs;
  await dbMulti(sec, { [`session/${user.uid}/vault`]: exp });
  return ok({ vaultExp: exp }, cors);
}

async function handleVaultReset(request, ctx, env, cors) {        // forgot the code: a fresh sign-in is the proof, every locked folder and link is kept
  const { user, body, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  if (!fresh(user, now)) throw err('reauth_required', { status: 403 });
  if (typeof body.code !== 'string' || !VAULT_RE.test(body.code) || weakVault(body.code)) throw err('bad_pin', { status: 400 });
  const lock = await readLock(sec, user.uid);
  if (!lock.vaultSep) throw err('no_vault', { status: 409 });
  const salt = randomB64u(), hash = await hashPin(env, user.uid, salt, body.code, 'vault');
  await dbMulti(sec, { [`secure/${user.uid}/vaultHash`]: hash, [`secure/${user.uid}/vaultSalt`]: salt, [`secure/${user.uid}/att`]: 0, [`secure/${user.uid}/lockUntil`]: 0, [`session/${user.uid}/vault`]: null,
    ...activityEntry(user.uid, 'vault-reset', 'Locked folders code reset after signing in again', now) });
  return ok({ lock: { ...lock, ...vaultView(lock) } }, cors);
}

async function handleVaultRemove(request, ctx, env, cors) {       // turn the vault off: the code is needed and the vault must be empty (nothing can be left behind a code nobody has)
  const { user, body, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  const lock = await readLock(sec, user.uid);
  if (!lock.vaultSep) throw err('no_vault', { status: 409 });
  await checkPin(sec, user.uid, body.code, 'vault', now);
  const [f, l] = await Promise.all([dbGet(sec, `vault/${user.uid}/folders`, '?shallow=true'), dbGet(sec, `vault/${user.uid}/links`, '?shallow=true')]);
  if ((f && Object.keys(f).length) || (l && Object.keys(l).length)) throw err('vault_not_empty', { status: 409 });
  await dbMulti(sec, { [`secure/${user.uid}/vaultHash`]: null, [`secure/${user.uid}/vaultSalt`]: null, [`session/${user.uid}/vault`]: null, [`vault/${user.uid}`]: null,
    ...lockUpdates(user.uid, { vaultSep: false, hideVault: false }), ...activityEntry(user.uid, 'vault-off', 'Locked folders turned off', now) });
  return ok({ lock: { ...lock, vaultSep: false, hideVault: false } }, cors);
}


/* ---- account lifecycle */
async function accountSummary(sec, uid) {
  const [f, l, v, p] = await Promise.all([dbGet(sec, `folders/${uid}`, '?shallow=true'), dbGet(sec, `links/${uid}`, '?shallow=true'), dbGet(sec, `vault/${uid}/folders`, '?shallow=true'), dbGet(sec, `users/${uid}/profile`)]);
  const n = (o) => (o && typeof o === 'object' ? Object.keys(o).length : 0);
  return { folders: n(f), links: n(l), vaultFolders: n(v), joined: Number(p && p.createdAt) || 0, lastLogin: Number(p && p.lastLogin) || 0 };   // counts include the Recycle Bin: "shallow" returns keys only
}
/** v2.5.1: when this account was reactivated lately it cannot be deleted again until this time (0 = no block). */
async function deleteBlockedUntil(sec, uid) {
  const at = Number(await dbGet(sec, `users/${uid}/profile/reactivatedAt`)) || 0;
  const until = at + SEC.redeleteBlockMs;
  return at && SEC.redeleteBlockMs > 0 ? until : 0;
}
async function handleAccountSummary(request, ctx, env, cors) { const { user, sec } = await secureCall(request, ctx, env); return ok({ summary: await accountSummary(sec, user.uid), blockedUntil: await deleteBlockedUntil(sec, user.uid) }, cors); }

async function handleAccountDelete(request, ctx, env, cors) {    // marks the account deleted; everything is removed for good after 15 days by the daily purge
  const { user, body, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  if (!fresh(user, now)) throw err('reauth_required', { status: 403 });
  const blockedUntil = await deleteBlockedUntil(sec, user.uid);
  if (blockedUntil > now) throw err('delete_blocked', { status: 409, until: blockedUntil });   // v2.5.1: a recovered account cannot be deleted again right away
  const lock = await readLock(sec, user.uid);
  if (lock.app) await checkPin(sec, user.uid, body.pin, 'app', now);
  const summary = await accountSummary(sec, user.uid), deleteAt = now + SEC.deleteAfterMs;
  await dbMulti(sec, { [`deletedAccounts/${user.uid}`]: { deleteAt, at: now, email: String(user.email || '').slice(0, 200), summary }, [`users/${user.uid}/profile/status`]: 'deleted', [`users/${user.uid}/profile/deletedAt`]: now, [`session/${user.uid}`]: null });
  try {   // other devices must sign in again; failing here changes nothing else
    if (sec.budget.spend()) await sec.fetch(`${SEC.authApi}/accounts:update`, { method: 'POST', headers: { Authorization: `Bearer ${await accessToken(sec)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ localId: user.uid, validSince: String(Math.floor(now / 1000)) }) });
  } catch { /* best effort */ }
  return ok({ deleteAt, summary }, cors);
}

async function handleAccountReactivate(request, ctx, env, cors) {
  const { user, sec, now } = await secureCall(request, ctx, env, SEC.pinLimit);
  const rec = await dbGet(sec, `deletedAccounts/${user.uid}`);
  if (!rec) throw err('not_deleted', { status: 404 });
  if (!(rec.deleteAt > now)) throw err('expired', { status: 410 });
  await dbMulti(sec, { [`deletedAccounts/${user.uid}`]: null, [`users/${user.uid}/profile/status`]: 'active', [`users/${user.uid}/profile/deletedAt`]: null, [`users/${user.uid}/profile/reactivatedAt`]: now, ...activityEntry(user.uid, 'reactivated', 'Account reactivated', now) });
  return ok({ summary: rec.summary || null }, cors);
}

async function deleteAuthUser(sec, uid) {                         // Identity Toolkit accounts:delete (verified 2026-11-01); an account that is already gone counts as done
  if (!sec.budget.spend()) throw err('budget', { status: 503 });
  const res = await sec.fetch(`${SEC.authApi}/accounts:delete`, { method: 'POST', headers: { Authorization: `Bearer ${await accessToken(sec)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ localId: uid }) });
  if (res.ok) return true;
  const t = await res.json().catch(() => null);
  if (/USER_NOT_FOUND/.test(JSON.stringify(t || {}))) return true;
  throw err('auth_delete_failed', { status: 502 });
}

/** Daily purge: accounts whose 15 days are over. The sign-in is deleted FIRST, then the data and the record in one update, so a failure half way is retried next run. Nobody else is touched. */
async function purgeExpired(sec, now = nowMs()) {
  const due = (await dbGet(sec, 'deletedAccounts', `?orderBy=%22deleteAt%22&endAt=${Math.floor(now)}&limitToFirst=${SEC.purgePerRun}`)) || {};
  const done = [];
  for (const uid of Object.keys(due)) {
    if (!UID_RE.test(uid) || !(Number(due[uid] && due[uid].deleteAt) <= now)) continue;
    try {
      await deleteAuthUser(sec, uid);
      const up = {}; for (const t of ['users', 'folders', 'links', 'linkMeta', 'vault', 'history', 'activity', 'jobs', 'secure', 'session', 'deletedAccounts']) up[`${t}/${uid}`] = null;
      await dbMulti(sec, up); done.push(uid);
    } catch { /* the record stays; the next run tries again */ }
  }
  return done;
}

/* ---- background enrichment (v2.5.0): the app hands the rest of a title fetch to the Worker; the cron continues it while the app is closed */
const joinIds = (ids) => ids.join(',');
function jobPatch(link, r) {                                      // same rules as the app (features/import/import-job.js metaPatch)
  if (!r || !r.ok) return null;
  const patch = {}, title = typeof r.title === 'string' ? r.title.trim() : '';
  if (title && !link.tEdit && (!r.partial || !link.title)) patch.title = title.slice(0, 300);
  if (r.desc && !link.desc) patch.desc = String(r.desc).slice(0, 300);
  if (r.kw && !link.kw) patch.kw = String(Array.isArray(r.kw) ? r.kw.join(', ') : r.kw).slice(0, 200);
  for (const k of Object.keys(patch)) if (patch[k] === link[k]) delete patch[k];
  return Object.keys(patch).length ? patch : null;
}
function jobExtras(r) {
  const cut = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : undefined);
  const o = { image: cut(r.image, 2048), video: cut(r.video, 2048), audio: cut(r.audio, 2048), long: cut(r.desc, 2000), site: cut(r.site, 120), author: cut(r.author, 120), lang: cut(r.lang, 16), pub: cut(r.published, 40), canon: cut(r.canonical, 2048), icon: cut(r.favicon, 2048), type: cut(r.type, 16), theme: cut(r.themeColor || r.theme, 9), frameable: r.frameable === true ? true : undefined, nf: r.frameable === false ? true : undefined };
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

async function handleJobsEnqueue(request, ctx, env, cors) {
  const { user, body, sec, now } = await secureCall(request, ctx, env);
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids)] : null;
  if (body.type !== 'enrich' || !ids || !ids.length || ids.length > SEC.maxJobIds || ids.some((i) => typeof i !== 'string' || !LID_RE.test(i))) throw err('bad_request', { status: 400 });
  const lock = await readLock(sec, user.uid);
  if (lock.app && !((await dbGet(sec, `session/${user.uid}/app`)) > now)) throw err('locked', { status: 403 });
  const jobs = (await dbGet(sec, `jobs/${user.uid}`)) || {};
  if (Object.values(jobs).filter((j) => j && (j.status === 'queued' || j.status === 'running')).length >= SEC.maxActiveJobs) throw err('too_many_jobs', { status: 429 });
  const id = randomB64u(9);
  await dbMulti(sec, { [`jobs/${user.uid}/${id}`]: { type: 'enrich', status: 'queued', ids: joinIds(ids), cursor: 0, total: ids.length, done: 0, failed: 0, createdAt: now, up: now } });
  return ok({ id, total: ids.length }, cors);
}
async function handleJobsCancel(request, ctx, env, cors) {
  const { user, body, sec } = await secureCall(request, ctx, env);
  if (typeof body.id !== 'string' || !LID_RE.test(body.id)) throw err('bad_request', { status: 400 });
  await dbMulti(sec, { [`jobs/${user.uid}/${body.id}`]: null });
  return ok({}, cors);
}

/** One cron run: continue the next waiting job of a few accounts, a few links each (the free plan allows 50 subrequests per run). Old finished jobs are removed. */
async function runJobs(sec, ctx, now = nowMs()) {
  const all = (await dbGet(sec, 'jobs', '?shallow=true')) || {};
  const uids = Object.keys(all).filter((u) => UID_RE.test(u)).sort(() => Math.random() - 0.5).slice(0, SEC.jobUidsPerRun);
  const report = [];
  for (const uid of uids) {
    if (sec.budget.left() < 14) break;
    const jobs = (await dbGet(sec, `jobs/${uid}`)) || {};
    const up = {};
    for (const [jid, j] of Object.entries(jobs)) if (j && (j.status === 'done' || j.status === 'failed') && now - (j.up || 0) > SEC.jobKeepMs) up[`jobs/${uid}/${jid}`] = null;
    const next = Object.entries(jobs).filter(([, j]) => j && j.type === 'enrich' && (j.status === 'queued' || j.status === 'running')).sort((a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0))[0];
    if (next) {
      const [jid, job] = next, ids = String(job.ids || '').split(',').filter((i) => LID_RE.test(i)), at = Number(job.cursor) || 0;
      const group = ids.slice(at, at + SEC.jobLinksPerRun); let failed = 0;
      for (const lid of group) {
        const link = await dbGet(sec, `links/${uid}/${lid}`);
        if (!link || link.del || !link.url) { failed++; continue; }
        const r = await metaForUrl(link.url, { fetch: sec.fetch, budget: childBudget(sec.budget, 4), perUrl: 4 }).catch(() => null);
        if (!r || !r.ok) { failed++; continue; }
        if (r.partial && !r.image && !r.desc && !r.video) { failed++; continue; }   // 2.6.0: nothing real was read: the link is NOT marked as looked up, so the app tries again when it is opened
        const patch = jobPatch(link, r);
        if (patch) { for (const [k, v] of Object.entries(patch)) up[`links/${uid}/${lid}/${k}`] = v; up[`links/${uid}/${lid}/up`] = now; }   // `up` makes every device's delta sync pick the change up
        for (const [k, v] of Object.entries({ ...jobExtras(r), checkedAt: now })) up[`linkMeta/${uid}/${lid}/${k}`] = v;
      }
      const cursor = Math.min(ids.length, at + group.length), fin = cursor >= ids.length || !group.length;
      Object.assign(up, { [`jobs/${uid}/${jid}/cursor`]: cursor, [`jobs/${uid}/${jid}/done`]: cursor, [`jobs/${uid}/${jid}/failed`]: (Number(job.failed) || 0) + failed, [`jobs/${uid}/${jid}/status`]: fin ? 'done' : 'running', [`jobs/${uid}/${jid}/up`]: now });
      report.push({ uid, jid, cursor, fin });
    }
    if (Object.keys(up).length) await dbMulti(sec, up);
  }
  return report;
}

/** Cron entry (one trigger every minute is enough): background jobs on every run, the purge of expired accounts every half hour. Errors are swallowed here; Cloudflare keeps the run log. */
async function scheduled(event, env, deps = {}) {
  const fetchFn = deps.fetch || ((...a) => fetch(...a));
  const ctx = { fetch: fetchFn, budget: createBudget(), perUrl: 4 }, sec = { fetch: fetchFn, budget: ctx.budget, env };
  const t = new Date(event && event.scheduledTime ? event.scheduledTime : nowMs());
  try { await runJobs(sec, ctx); } catch { /* next run */ }
  if (t.getUTCMinutes() % 30 === 0 || (event && event.cron === '0 3 * * *')) { try { await purgeExpired(sec); } catch { /* next run */ } }
}

const SECURE_ROUTES = { '/pin/set': handlePinSet, '/pin/verify': handlePinVerify, '/pin/change': handlePinChange, '/pin/reset': handlePinReset, '/lock/config': handleLockConfig, '/lock': handleLock, '/lock/extend': handleLockExtend,
  '/vault/set': handleVaultSet, '/vault/open': handleVaultOpen, '/vault/extend': handleVaultExtend, '/vault/reset': handleVaultReset, '/vault/remove': handleVaultRemove,
  '/account/summary': handleAccountSummary, '/account/delete': handleAccountDelete, '/account/reactivate': handleAccountReactivate, '/jobs/enqueue': handleJobsEnqueue, '/jobs/cancel': handleJobsCancel };

/* ------------------------------------------------------------------------------------------------------------- routes */
async function readJsonBody(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > CONFIG.maxBodyBytes) throw err('too_large', { status: 413 });
  const text = await request.text();
  if (text.length > CONFIG.maxBodyBytes) throw err('too_large', { status: 413 });
  try { return JSON.parse(text); } catch { throw err('bad_request', { status: 400, detail: 'Body must be JSON' }); }
}

async function handleMeta(request, ctx, cors) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  let user = null;
  const auth = request.headers.get('authorization') || '';
  if (auth) {
    if (!/^Bearer\s+\S+$/i.test(auth)) return json({ ok: false, error: 'unauthorized' }, 401, cors);
    try { user = await verifyIdToken(auth.replace(/^Bearer\s+/i, ''), ctx); } catch { return json({ ok: false, error: 'unauthorized', message: 'Sign in again' }, 401, cors); }
  }
  let body;
  try { body = await readJsonBody(request); } catch (e) { return json({ ok: false, error: e.message, message: e.detail }, e.status || 400, cors); }
  const urls = body && body.urls;
  const max = user ? CONFIG.maxUrlsAccount : CONFIG.maxUrlsGuest;
  if (!Array.isArray(urls) || urls.length === 0 || urls.some((s) => typeof s !== 'string' || s.length > CONFIG.maxUrlLength)) return json({ ok: false, error: 'bad_request', message: 'Send { "urls": [ ... ] }' }, 400, cors);
  if (urls.length > max) return json({ ok: false, error: 'too_many_urls', message: `At most ${max} URLs per request`, max }, 413, cors);

  const who = user ? { key: 'u:' + user.uid, cfg: CONFIG.limits.account } : { key: 'g:' + ip, cfg: CONFIG.limits.guest };
  const a = takeTokens(who.key, urls.length, who.cfg), b = takeTokens('ip:' + ip, urls.length, CONFIG.limits.ipAll);
  if (!a.ok || !b.ok) { const retryAfter = Math.max(a.retryAfter || 0, b.retryAfter || 0); return json({ ok: false, error: 'rate_limited', retryAfter }, 429, { ...cors, 'Retry-After': String(retryAfter) }); }

  // every URL gets its own slice of the call's subrequest budget (fair share, between perUrlMin and perUrlMax)
  ctx.perUrl = Math.max(CONFIG.perUrlMin, Math.min(CONFIG.perUrlMax, Math.floor(ctx.budget.max / urls.length)));
  const results = await mapPool(urls, CONFIG.poolSize, (u) => metaForUrl(u, ctx, { shot: body.shot === true }).catch((e) => ({ url: u, ok: false, error: shortErr(e), log: [] })));
  return json({ ok: true, version: VERSION, results, budget: { used: ctx.budget.used, max: ctx.budget.max } }, 200, cors);
}

/** v2.2.2: hides the end of an address: 103.45.67.89 -> 103.45.*.*   2001:db8:85a3:1::7 -> 2001:db8:85a3:*:*. The owner can ask for the full address later. */
function maskIp(ip) {
  const s = String(ip || '').trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return s.split('.').slice(0, 2).join('.') + '.*.*';
  if (s.includes(':')) return s.split(':').slice(0, 3).join(':') + ':*:*';
  return '';
}
/** v2.2.2: GET /whoami. Reads request.cf (city, region, country, timezone: present on every plan; absent in the dashboard editor, then the fields are empty). */
function handleWhoami(request, cors) {
  const ip = request.headers.get('cf-connecting-ip') || '';
  const a = takeTokens('ip:' + (ip || 'unknown'), 1, { capacity: 30, perMs: 60000 });
  if (!a.ok) return json({ ok: false, error: 'rate_limited' }, 429, { ...cors, 'Retry-After': String(a.retryAfter || 1) });
  const cf = request.cf || {};
  const t = (v, n) => String(v || '').slice(0, n);
  return json({ ok: true, ip: maskIp(ip), city: t(cf.city, 60), region: t(cf.region, 60), cc: t(cf.country, 2).toUpperCase(), tz: t(cf.timezone, 60) }, 200, cors);
}

/* ------------------------------------------------------------------------------------------------------------- /check (v2.3.0): is a link still alive? */
const DEAD_STATUS = new Set([404, 410, 530]);
const statusState = (s) => (s >= 200 && s < 400 ? 'ok' : DEAD_STATUS.has(s) ? 'dead' : 'unsure');   // 401, 403, 429 and 5xx are "unsure": the site may only be refusing a robot or be down for a moment

/** NXDOMAIN (status 3) means the domain does not exist any more. Any other answer, or no answer, says nothing. */
async function domainGone(host, ctx) {
  if (!ctx.budget.spend()) return false;
  try {
    const res = await fetchTimeout(ctx, `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`, { headers: { Accept: 'application/dns-json' } }, 3000);
    if (!res.ok) return false;
    const j = await res.json(); return j && j.Status === 3;
  } catch { return false; }
}

/** One link: HEAD first (cheap), GET when the server dislikes HEAD. Returns { url, state: ok|dead|unsure|invalid, status, ms, finalUrl?, note? }. */
async function checkOne(input, ctx, cap) {
  const t0 = nowMs(), target = normalizeTarget(input);
  const out = (state, status, extra = {}) => ({ url: input, state, status, ms: nowMs() - t0, ...extra });
  if (!target) return out('invalid', 0, { note: 'not a web address' });
  const sub = { ...ctx, budget: createBudget(cap) };
  try {
    let hit = await guardedGet(target, sub, { ms: CONFIG.checkTimeoutMs, accept: '*/*', method: 'HEAD' });
    hit.res.body && hit.res.body.cancel().catch(() => {});
    if (statusState(hit.res.status) !== 'ok' && sub.budget.left() > 0) {   // many servers answer HEAD with 403, 404 or 405: ask again with GET
      hit = await guardedGet(target, sub, { ms: CONFIG.checkTimeoutMs, accept: '*/*', method: 'GET' });
      hit.res.body && hit.res.body.cancel().catch(() => {});
    }
    const status = hit.res.status, finalUrl = hit.url.href !== target.href ? hit.url.href : undefined;
    return out(statusState(status), status, finalUrl ? { finalUrl } : {});
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/blocked target/.test(msg)) return out('invalid', 0, { note: 'not allowed' });
    if (e && e.name === 'AbortError') return out('unsure', 0, { note: 'timed out' });
    if (/budget/.test(msg)) return out('unsure', 0, { note: 'too many links in one call' });
    if (await domainGone(target.hostname, { ...ctx, budget: createBudget(1) })) return out('dead', 0, { note: 'the domain does not exist' });
    return out('unsure', 0, { note: 'could not connect' });
  }
}

async function handleCheck(request, ctx, cors) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  let user = null;
  const auth = request.headers.get('authorization') || '';
  if (auth) {
    if (!/^Bearer\s+\S+$/i.test(auth)) return json({ ok: false, error: 'unauthorized' }, 401, cors);
    try { user = await verifyIdToken(auth.replace(/^Bearer\s+/i, ''), ctx); } catch { return json({ ok: false, error: 'unauthorized', message: 'Sign in again' }, 401, cors); }
  }
  let body;
  try { body = await readJsonBody(request); } catch (e) { return json({ ok: false, error: e.message, message: e.detail }, e.status || 400, cors); }
  const urls = body && body.urls;
  if (!Array.isArray(urls) || !urls.length || urls.some((s) => typeof s !== 'string' || s.length > CONFIG.maxUrlLength)) return json({ ok: false, error: 'bad_request', message: 'Send { \"urls\": [ ... ] }' }, 400, cors);
  if (urls.length > CONFIG.checkMax) return json({ ok: false, error: 'too_many_urls', message: `At most ${CONFIG.checkMax} URLs per request`, max: CONFIG.checkMax }, 413, cors);
  const who = user ? { key: 'u:' + user.uid, cfg: CONFIG.limits.account } : { key: 'g:' + ip, cfg: CONFIG.limits.guest };
  const a = takeTokens(who.key, urls.length, who.cfg), b = takeTokens('ip:' + ip, urls.length, CONFIG.limits.ipAll);
  if (!a.ok || !b.ok) { const retryAfter = Math.max(a.retryAfter || 0, b.retryAfter || 0); return json({ ok: false, error: 'rate_limited', retryAfter }, 429, { ...cors, 'Retry-After': String(retryAfter) }); }
  const cap = Math.max(2, Math.floor((ctx.budget.max - 2) / urls.length));   // each link gets its own slice, so the whole call stays under the subrequest limit
  const results = await mapPool(urls, CONFIG.poolSize, (u) => checkOne(u, ctx, Math.min(cap, 6)).catch(() => ({ url: u, state: 'unsure', status: 0, ms: 0, note: 'failed' })));
  return json({ ok: true, version: VERSION, results }, 200, cors);
}

/* ------------------------------------------------------------------------------------------------------------- /img (v2.4.3): profile photo on imgbb */
// The imgbb key is a Worker SECRET (IMGBB_KEY), so it never ships in the app. Only signed-in accounts may upload; 6 uploads an hour per account.
const IMG_MAX_BODY = 400000;   // base64 text of an already compressed 512 px photo is about 100 to 200 KB
async function imgAuth(request, ctx, cors) {
  const auth = request.headers.get('authorization') || '';
  if (!/^Bearer\s+\S+$/i.test(auth)) return { res: json({ ok: false, error: 'unauthorized' }, 401, cors) };
  try { return { user: await verifyIdToken(auth.replace(/^Bearer\s+/i, ''), ctx) }; } catch { return { res: json({ ok: false, error: 'unauthorized', message: 'Sign in again' }, 401, cors) }; }
}
async function readImgBody(request) {
  const text = await request.text();
  if (text.length > IMG_MAX_BODY) throw err('too_large', { status: 413 });
  try { return JSON.parse(text); } catch { throw err('bad_request', { status: 400, detail: 'Body must be JSON' }); }
}
async function handleImgUpload(request, env, ctx, cors) {
  const a = await imgAuth(request, ctx, cors); if (a.res) return a.res;
  if (!env || !env.IMGBB_KEY) return json({ ok: false, error: 'not_configured', message: 'Photo upload is not set up yet' }, 503, cors);
  const lim = takeTokens('img:' + a.user.uid, 1, { capacity: 6, perMs: 3600000 });
  if (!lim.ok) return json({ ok: false, error: 'rate_limited', retryAfter: lim.retryAfter }, 429, { ...cors, 'Retry-After': String(lim.retryAfter || 60) });
  let body; try { body = await readImgBody(request); } catch (e) { return json({ ok: false, error: e.message }, e.status || 400, cors); }
  const image = body && typeof body.image === 'string' ? body.image.replace(/^data:image\/[a-z+]+;base64,/i, '') : '';
  if (!/^[A-Za-z0-9+/=]{100,}$/.test(image)) return json({ ok: false, error: 'bad_request', message: 'Send { "image": base64 }' }, 400, cors);
  const name = String(body.name || 'linkivo-photo').replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120);
  const form = new FormData(); form.set('image', image); form.set('name', name);
  let res; try { res = await ctx.fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(env.IMGBB_KEY)}`, { method: 'POST', body: form }); } catch { return json({ ok: false, error: 'upstream_failed' }, 502, cors); }
  let j = null; try { j = await res.json(); } catch { /* not JSON */ }
  const d = j && j.success && j.data;
  if (!d || !/^https:\/\//.test(d.url || '')) return json({ ok: false, error: 'upstream_failed' }, 502, cors);
  return json({ ok: true, url: d.url, deleteUrl: /^https:\/\/ibb\.co(\.com)?\//.test(d.delete_url || '') ? d.delete_url : '' }, 200, cors);
}
/** Best effort ([verify]): imgbb has no documented delete API; its `delete_url` is a web page that holds a token. The page is read, the token is sent back as the page's own button does. */
async function handleImgDelete(request, env, ctx, cors) {
  const a = await imgAuth(request, ctx, cors); if (a.res) return a.res;
  let body; try { body = await readImgBody(request); } catch (e) { return json({ ok: false, error: e.message }, e.status || 400, cors); }
  const du = body && typeof body.deleteUrl === 'string' ? body.deleteUrl : '';
  const m = /^https:\/\/(ibb\.co(?:\.com)?)\/([A-Za-z0-9]+)\/([a-f0-9]+)$/.exec(du);
  if (!m) return json({ ok: false, error: 'bad_request' }, 400, cors);
  try {
    const page = await ctx.fetch(du, { headers: { 'User-Agent': 'Mozilla/5.0 Linkivo' } });
    const html = await page.text(); const t = /auth_token\s*=\s*["']([a-f0-9]+)["']/.exec(html);
    if (!t) return json({ ok: true, deleted: false }, 200, cors);
    const form = new URLSearchParams({ action: 'delete', delete: 'image', from: 'resource', pathname: `/${m[2]}/${m[3]}`, auth_token: t[1] });
    const r = await ctx.fetch(`https://${m[1]}/json`, { method: 'POST', body: form, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0 Linkivo' } });
    return json({ ok: true, deleted: r.ok }, 200, cors);
  } catch { return json({ ok: true, deleted: false }, 200, cors); }
}

async function route(request, env, deps = {}) {
  const origin = request.headers.get('origin');
  const cors = corsHeaders(origin);
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null, { status: cors['Access-Control-Allow-Origin'] ? 204 : 403, headers: cors });
  if (origin && !cors['Access-Control-Allow-Origin']) return json({ ok: false, error: 'forbidden_origin' }, 403, cors);
  const ctx = { fetch: deps.fetch || ((...a) => fetch(...a)), budget: createBudget() };
  try {
    if (url.pathname === '/health' && request.method === 'GET') return json({ ok: true, version: VERSION, time: nowMs(), project: CONFIG.firebaseProject, security: { pepper: !!(env && env.PIN_PEPPER), serviceAccount: !!(env && env.FIREBASE_SERVICE_ACCOUNT) } }, 200, cors);
    if (url.pathname === '/meta' && request.method === 'POST') return await handleMeta(request, ctx, cors);
    if (url.pathname === '/check' && request.method === 'POST') return await handleCheck(request, ctx, cors);
    if (url.pathname === '/whoami' && request.method === 'GET') return handleWhoami(request, cors);
    if (url.pathname === '/img/upload' && request.method === 'POST') return await handleImgUpload(request, env, ctx, cors);
    if (url.pathname === '/img/delete' && request.method === 'POST') return await handleImgDelete(request, env, ctx, cors);
    if (url.pathname === '/health' || url.pathname === '/meta' || url.pathname === '/whoami' || url.pathname === '/check' || url.pathname === '/img/upload' || url.pathname === '/img/delete') return json({ ok: false, error: 'method_not_allowed' }, 405, cors);
    const secure = SECURE_ROUTES[url.pathname];
    if (secure) return request.method === 'POST' ? await secure(request, ctx, env, cors) : json({ ok: false, error: 'method_not_allowed' }, 405, cors);
    return json({ ok: false, error: 'not_found' }, 404, cors);
  } catch (e) {
    // v2.5.0: the secure routes throw errors that carry an HTTP status (wrong_pin 403, locked_out 429 ...). Messages are short codes, never secrets.
    if (e && e.status && e.message) return json({ ok: false, error: e.message, retryAfter: e.retryAfter, attemptsLeft: e.attemptsLeft, until: e.until }, e.status, e.retryAfter ? { ...cors, 'Retry-After': String(e.retryAfter) } : cors);
    return json({ ok: false, error: 'internal' }, 500, cors);
  }
}

export default {
  fetch: (request, env) => route(request, env),
  scheduled: (event, env, c) => { const job = scheduled(event, env); if (c && c.waitUntil) c.waitUntil(job); return job; },
  // Pure functions exposed for the unit tests in @ Creator/tests/worker.test.mjs. Harmless in production.
  __test: { SEC, lockoutMs, hashPin, checkPin, accessToken, purgeExpired, runJobs, scheduled, accountSummary, jobPatch, jobExtras, safeEqual, bytesToB64u, resetSa() { saCache = { raw: '', token: '', exp: 0 }; }, handleImgUpload, handleImgDelete, checkOne, handleCheck, statusState, maskIp, handleWhoami, CONFIG, FALLBACKS, OEMBED, jsonFallback, guardedGet, normalizeTarget, isBlockedHost, isBlockedUrl, parseHead, computeFrameable, readHead, decodeEntities, metaForUrl, verifyIdToken, takeTokens, route, createBudget, childBudget, youtubeId, deriveFromUrl, weakTitle, prettyHost, parseJsonLd, DIRECT_STEPS, breaker, resetCaches() { resultCache.clear(); buckets.clear(); breaker.clear(); jwksCache = { keys: null, exp: 0, at: 0 }; } }
};
