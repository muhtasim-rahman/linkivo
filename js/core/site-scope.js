/**
 * Linkivo — js/core/site-scope.js  (v2.7.8, owner: "a subdomain and the whole domain are two different things")
 * Purpose: the choices an admin gets when marking a link: only that link, its host (a subdomain such as cdn.example.com) or the whole domain (example.com). Pure, tested.
 * API: hostName(urlOrHost) -> 'cdn.example.com' | ''      baseDomain(host) -> 'example.com'      scopeChoices(url) -> [{ scope: 'link'|'site', site, label, hint }]
 */
// Endings under which each name belongs to a different owner: the "whole domain" of me.github.io is me.github.io, never github.io.
const SHARED = new Set(['github.io', 'gitlab.io', 'web.app', 'firebaseapp.com', 'pages.dev', 'workers.dev', 'netlify.app', 'vercel.app', 'herokuapp.com', 'onrender.com', 'blogspot.com', 'wordpress.com', 'tumblr.com', 'weebly.com', 'wixsite.com', 'odoo.com', 'appspot.com', 'cloudfront.net', 'amazonaws.com', 'azurewebsites.net', 'supabase.co']);

export function hostName(v) {
  let h = String(v || '').trim().toLowerCase();
  if (!h) return '';
  try { h = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(h) ? h : `https://${h}`).hostname; } catch { return ''; }
  h = h.replace(/^www\./, '').replace(/\.$/, '');
  return h.includes('.') ? h : '';
}

/** The registrable domain: the last two names, or three under a country second level (com.bd, co.uk ...) or a shared host. An IP address stays whole. */
export function baseDomain(host) {
  const p = String(host || '').split('.');
  if (p.length <= 2 || /^\d+(\.\d+){3}$/.test(host)) return String(host || '');
  const two = p.slice(-2).join('.');
  const country = p[p.length - 1].length === 2 && /^(co|com|net|org|edu|gov|ac|or|ne|mil)$/.test(p[p.length - 2]);
  return p.slice(country || SHARED.has(two) ? -3 : -2).join('.');
}

export function scopeChoices(url) {
  const host = hostName(url), base = host ? baseDomain(host) : '';
  const out = [{ scope: 'link', site: '', label: 'Only this link', hint: 'Other pages of the site are not touched' }];
  if (host && host !== base) out.push({ scope: 'site', site: host, label: host, hint: `This subdomain only, not the rest of ${base}` });
  if (base) out.push({ scope: 'site', site: base, label: host !== base ? `All of ${base}` : base, hint: 'The whole domain and every subdomain' });
  return out;
}
