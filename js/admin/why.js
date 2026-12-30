/**
 * Linkivo — js/admin/why.js  (v2.7.4)
 * Purpose: says WHY a page is marked adult or violent, from the same rules the app and the Worker use, so an admin can judge a mark without opening the picture or the page.
 *          Listed words are shown masked (the panel is not the place to spell them out).
 * API: makeWhy({ domains, words, allow }) -> ({ host, text, fl, reviewed }) -> { flags, reasons: string[], listed: boolean }      maskWord(w)      (pure, tested)
 */
import { parseEntries, buildMatcher } from '../core/sensitive-lists.js';

// The Worker's own fallback patterns (worker.js ADULT_HOST / ADULT_TEXT / VIOLENCE_TEXT); tests/v274.test.mjs keeps the two copies equal.
export const ADULT_HOST = /(^|[.-])(porn\w*|xxx\w*|xvideos\w*|xnxx\w*|xhamster\w*|hentai\w*|onlyfans|faphouse\w*|redtube|youporn|brazzers|txnhh)(\.|-|$)/i;
export const ADULT_TEXT = /\b(porn\w*|xxx|nsfw|hentai|onlyfans|blowjob|cumshot|nympho\w*|milf|sex tape)\b/i;
export const VIOLENCE_TEXT = /\b(gore|beheading|snuff|decapitat\w*|dismember\w*|mutilat\w*)\b/i;
const NAME = { a: 'adult', v: 'violent' };

export const maskWord = (w) => (w.length <= 2 ? `${w[0]}*` : `${w[0]}${'*'.repeat(Math.min(6, w.length - 2))}${w[w.length - 1]}`);

export function makeWhy({ domains = [], words = [], allow = [] } = {}) {
  const D = parseEntries(domains), W = parseEntries(words);
  const oneWord = new Map();
  const has = (kind, word, text) => { let m = oneWord.get(kind + word); if (!m) { m = buildMatcher({ words: [kind === 'v' ? `v:${word}` : word] }); oneWord.set(kind + word, m); } return !!m.textFlags(text); };
  const all = buildMatcher({ domains, words, allow });
  return ({ host = '', text = '', fl = '', reviewed = false } = {}) => {
    const h = String(host).toLowerCase().replace(/^www\./, ''), reasons = [], flags = new Set();
    let listed = false;
    if (all.allowed(h)) return { flags: '', reasons: [], listed, allowed: true };   // v2.7.7: "Not sensitive" for the whole domain
    for (const k of ['a', 'v']) {
      const hit = D[k].map((d) => d.replace(/^www\./, '')).find((d) => h === d || h.endsWith(`.${d}`));
      if (hit) { flags.add(k); listed = true; reasons.push(`Listed ${NAME[k]} site: ${hit}`); }
    }
    if (h && ADULT_HOST.test(h)) { flags.add('a'); listed = true; reasons.push('The site name looks adult'); }
    if (reviewed && !listed) return { flags: '', reasons: [], listed };   // an admin looked at it and cleared it
    if (text && all.textFlags(text)) for (const k of ['a', 'v']) { const w = W[k].find((x) => has(k, x, text)); if (w) { flags.add(k); reasons.push(`Listed ${NAME[k]} word: ${maskWord(w)}`); } }
    if (text && !flags.has('a') && ADULT_TEXT.test(text)) { flags.add('a'); reasons.push('An adult word in the title or description'); }
    if (text && !flags.has('v') && VIOLENCE_TEXT.test(text)) { flags.add('v'); reasons.push('A violent word in the title or description'); }
    const own = String(fl).split('').filter((c) => NAME[c] && !flags.has(c));
    for (const c of own) { flags.add(c); reasons.push(`Marked ${NAME[c]} by the page's own rating label or the fetch service`); }
    return { flags: [...flags].sort().join(''), reasons, listed };
  };
}
