/**
 * Linkivo — js/admin/why.js  (v2.7.4)
 * Purpose: says WHY a page is marked adult or violent, from the same rules the app and the Worker use, so an admin can judge a mark without opening the picture or the page.
 *          Listed words are shown masked (the panel is not the place to spell them out).
 * API: makeWhy({ domains, words, allow, blur, safe }) -> ({ url, host, text, fl, reviewed }) -> { flags, sensitive, by: 'link'|'site'|'auto'|'', reasons: string[], listed: boolean }   (v2.7.8: the app's judgeLink)      maskWord(w)      (pure, tested)
 */
import { parseEntries, buildMatcher, judgeLink } from '../core/sensitive-lists.js';

// The Worker's own fallback patterns (worker.js ADULT_HOST / ADULT_TEXT / VIOLENCE_TEXT); tests/v274.test.mjs keeps the two copies equal.
export const ADULT_HOST = /(^|[.-])(porn\w*|xxx\w*|xvideos\w*|xnxx\w*|xhamster\w*|hentai\w*|onlyfans|faphouse\w*|redtube|youporn|brazzers|txnhh)(\.|-|$)/i;
export const ADULT_TEXT = /\b(porn\w*|xxx|nsfw|hentai|onlyfans|blowjob|cumshot|nympho\w*|milf|sex tape)\b/i;
export const VIOLENCE_TEXT = /\b(gore|beheading|snuff|decapitat\w*|dismember\w*|mutilat\w*)\b/i;

export const maskWord = (w) => (w.length <= 2 ? `${w[0]}*` : `${w[0]}${'*'.repeat(Math.min(6, w.length - 2))}${w[w.length - 1]}`);

export function makeWhy({ domains = [], words = [], allow = [], blur = [], safe = [] } = {}) {
  const W = parseEntries(words), oneWord = new Map();
  const has = (kind, word, text) => { let m = oneWord.get(kind + word); if (!m) { m = buildMatcher({ words: [kind === 'v' ? `v:${word}` : word] }); oneWord.set(kind + word, m); } return !!m.textFlags(text); };
  const ctx = { matcher: buildMatcher({ domains, words, allow }), blur: new Set(blur), safe: new Set(safe) };
  return ({ url = '', host = '', text = '', fl = '', reviewed = false } = {}) => {
    const h = String(host).toLowerCase().replace(/^www\./, ''), v = judgeLink({ url, host: h }, ctx);   // the same rules, in the same order, as the app
    if (v.by === 'link') return { flags: v.flags, sensitive: v.sensitive, by: 'link', listed: v.sensitive, reasons: [v.sensitive ? 'A rule says this link is sensitive' : 'A rule says this link is safe'] };
    if (v.by === 'site') return { flags: v.flags, sensitive: v.sensitive, by: 'site', rule: v.rule, listed: v.sensitive, allowed: !v.sensitive, reasons: [`A rule says ${v.rule} is ${v.sensitive ? 'sensitive' : 'safe'}`] };
    const reasons = [], flags = new Set();
    let listed = false;
    if (h && ADULT_HOST.test(h)) { flags.add('a'); listed = true; reasons.push('The site name looks adult'); }
    if (!reviewed || listed) {   // an admin who looked at the page and called it safe outweighs words and labels
      if (text && ctx.matcher.textFlags(text)) for (const k of ['a', 'v']) { const w = W[k].find((x) => has(k, x, text)); if (w) { flags.add(k); reasons.push(`Listed word: ${maskWord(w)}`); } }
      if (text && !flags.has('a') && ADULT_TEXT.test(text)) { flags.add('a'); reasons.push('An adult word in the title or description'); }
      if (text && !flags.has('v') && VIOLENCE_TEXT.test(text)) { flags.add('v'); reasons.push('A violent word in the title or description'); }
      if (/[av]/.test(String(fl))) { for (const c of String(fl)) if (c === 'a' || c === 'v') flags.add(c); if (!reasons.length) reasons.push('The page labels itself (or the fetch service marked it)'); }
    }
    const out = [...flags].sort().join('');
    return { flags: out, sensitive: !!out, by: out ? 'auto' : '', listed, reasons };
  };
}
