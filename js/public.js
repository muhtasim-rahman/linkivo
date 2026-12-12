/**
 * Linkivo — js/public.js  (v2.5.4)
 * Purpose: the few behaviours of the PUBLIC pages (Documentation, Privacy, Terms). These pages are static HTML and do not load the app, Firebase or the lock; this file is all the script they run.
 *          1) Back arrow: on the documentation home it closes the tab (one that the app opened) or, when the tab can not be closed, opens the app. On a step, Privacy or Terms it is a
 *             plain link to the documentation home (v2.5.5, owner), so it needs no script.
 *          2) Theme switch: same setting key as the app ("ui.theme"), so the choice is shared with the app and with the next visit.
 *          3) Introduction video: a picture until play is pressed, then the YouTube player (privacy-enhanced address) replaces it.
 *          4) The "On this page" list highlights the section being read, and the sidebar / index list scrolls by itself so the current item stays in view (v2.5.5: no scrollbar).
 * API: none (runs on load). Works without any of it too: every link in the pages is a normal link.
 */
import { prefs } from './core/local-prefs.js';
import { startAutoMotion } from './ui/auto-motion.js';   // v2.6.3: the documentation index opens with a height animation
import { installInputMode } from './core/input-mode.js';   // v2.6.4: keyboard focus ring only while the keyboard is used
import { startFloatScroll } from './ui/float-scroll.js';
import { barColor } from './core/accent-surfaces.js';   // v2.6.3: the same thin floating scrollbar as the app (mouse screens only)

const root = document.documentElement;

function setTheme(theme) {
  root.dataset.theme = theme; root.style.colorScheme = theme;
  const tinted = prefs.get('ui.accentTheme', false) === true;   // v2.6.12: the tinted look exists for every accent (core/accent-surfaces.js)   // v2.6.5: default OFF   // v2.6.3/v2.6.4: neutral surfaces for other accents, and for blue when "Use accent-based theme" is off (css/core/tokens.css)
  const bar = barColor(prefs.get('ui.accent', 'blue'), theme, tinted);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.setAttribute('content', bar); m.removeAttribute('media'); });
  prefs.set('ui.theme', theme);   // shared with the app
}

document.addEventListener('click', (e) => {
  const el = e.target.closest && e.target.closest('[data-pub]');
  if (!el) return;
  const act = el.getAttribute('data-pub');
  if (act === 'theme') { setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'); return; }
  if (act === 'back') {
    window.close();   // works for a tab that the app opened; ignored for any other tab
    setTimeout(() => { if (!window.closed) location.href = '/'; }, 150);
    return;
  }
  if (act === 'video') {
    const frame = document.createElement('iframe');
    frame.src = el.getAttribute('data-embed') || '';
    frame.title = 'Linkivo introduction video'; frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; frame.allowFullscreen = true; frame.loading = 'lazy';
    frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    const holder = document.createElement('div'); holder.className = 'pub-video-btn'; holder.appendChild(frame);
    el.replaceWith(holder);
  }
});

/** v2.5.5 (owner): the sidebar and the right-hand index have no scrollbar; when the current item would leave the visible part of its column, the column is moved (not the page). */
function keepInView(a) {
  const box = a.closest('.pub-side, .pub-right'); if (!box || box.scrollHeight <= box.clientHeight) return;
  const r = a.getBoundingClientRect(), b = box.getBoundingClientRect();
  if (r.top < b.top + 12 || r.bottom > b.bottom - 12) box.scrollTop += r.top - b.top - b.height / 2 + r.height / 2;
}
// the current step in the sidebar starts in view too
document.querySelectorAll('.pub-side a.is-now').forEach((a) => keepInView(a));

// highlight the section that is being read
const links = [...document.querySelectorAll('.pub-toc a[href^="#"]')];
if (links.length && 'IntersectionObserver' in window) {
  const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { links.forEach((a) => a.classList.remove('is-on')); const a = byId.get(en.target.id); if (a) { a.classList.add('is-on'); keepInView(a); } }
  }, { rootMargin: '-80px 0px -65% 0px' });
  byId.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
}

// the current step of the tutorial rail is brought into view on a phone
const now = document.querySelector('.pub-rail .is-now');
if (now && now.scrollIntoView) now.scrollIntoView({ inline: 'center', block: 'nearest' });
installInputMode();
startFloatScroll();
startAutoMotion();
