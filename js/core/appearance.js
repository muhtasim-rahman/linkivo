/**
 * Linkivo — js/core/appearance.js  (v2.1.3)
 * Purpose: applies the user's look settings to <html> (theme, accent, font size, density, reduced motion; the right-click and long-press
 *          block is always on). A theme change cross-fades through the View Transitions API: the browser takes a picture of the old
 *          screen and fades to the new one, so EVERY color changes at the same moment. v2.1.2 transitioned each element's colors on its
 *          own and some areas changed before others (owner report). Browsers without the API switch instantly, which is uniform too.
 *          Stored per device through local-prefs (they also apply to guests and to the login page).
 * API: applyAppearance() -> void   resolvedTheme() -> 'light'|'dark'   ACCENTS   KEYS
 */
import { prefs } from './local-prefs.js';

// v2.1.3: the keys blockMenu (ui.blockContextMenu) and pullRefresh (ui.pullRefresh) are gone: both behaviors are fixed now, no setting.
export const KEYS = Object.freeze({ theme: 'ui.theme', accent: 'ui.accent', accentTheme: 'ui.accentTheme', fontSize: 'ui.fontSize', density: 'ui.density', motion: 'ui.reduceMotion', splash: 'ui.splash', transitions: 'ui.pageTransitions' });
export const ACCENTS = Object.freeze({ blue: '#3b82f6', emerald: '#10b981', violet: '#8b5cf6', rose: '#f43f5e', amber: '#f59e0b', slate: '#64748b' });
const BAR = { light: '#eef2f8', dark: '#060d1a' };
// v2.6.3 (owner): every accent except the primary one (blue) sits on neutral surfaces (css/core/tokens.css), so the browser bar color follows. Keep this
// pair equal to --bg of the neutral tone there. (To make the primary accent neutral too, change PRIMARY_ACCENT to '' here and drop :not([data-accent='blue']) in tokens.css.)
const PRIMARY_ACCENT = 'blue';
const BAR_NEUTRAL = { light: '#f5f5f6', dark: '#09090b' };
// v2.6.4 (owner): the neutral surfaces apply to every accent except the primary one, and ALSO to the primary one when the checkbox "Use accent-based theme" (ui.accentTheme) is OFF, and since v2.6.5 it is OFF until the person turns it on (default off, also on the very first paint).
export const isNeutral = () => prefs.get(KEYS.accent, 'blue') !== PRIMARY_ACCENT || prefs.get(KEYS.accentTheme, false) !== true;
const barFor = (theme) => (isNeutral() ? BAR_NEUTRAL : BAR)[theme];
const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

export function resolvedTheme() {
  const t = prefs.get(KEYS.theme, 'system');
  if (t === 'light' || t === 'dark') return t;
  return mq && mq.matches ? 'dark' : 'light';
}

function setThemeColor(theme, system) {
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach((m, i) => {
    if (system) { m.setAttribute('content', i === 0 ? barFor('light') : barFor('dark')); m.setAttribute('media', i === 0 ? '(prefers-color-scheme: light)' : '(prefers-color-scheme: dark)'); }
    else { m.setAttribute('content', barFor(theme)); m.removeAttribute('media'); }
  });
}

const reducedMotion = () => (mq2 && mq2.matches) || document.documentElement.dataset.motion === 'reduce';
const mq2 = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export function applyAppearance() {
  const root = document.documentElement;
  const theme = resolvedTheme();
  const before = root.dataset.theme;
  // Theme change on a screen that is already showing: let the browser cross-fade the whole page in one go.
  if (before && before !== theme && !reducedMotion() && typeof document.startViewTransition === 'function') {
    // v2.6.9: while the browser cross-fades the whole page, the small colour transitions of single controls (css/core/motion.css) are paused, or two fades would run on top of each other
    try { root.classList.add('theme-swap'); const vt = document.startViewTransition(() => paint(root, theme)); Promise.resolve(vt.finished).catch(() => {}).finally(() => root.classList.remove('theme-swap')); return; } catch { root.classList.remove('theme-swap'); /* fall through to the plain switch */ }
  }
  paint(root, theme);
}

function paint(root, theme) {
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  setThemeColor(theme, prefs.get(KEYS.theme, 'system') === 'system');
  const accent = prefs.get(KEYS.accent, 'blue');
  root.dataset.accent = accent in ACCENTS ? accent : 'blue';
  if (isNeutral()) root.dataset.neutral = ''; else delete root.dataset.neutral;   // css/core/tokens.css: :root[data-neutral] carries the neutral surfaces
  root.dataset.font = prefs.get(KEYS.fontSize, 'medium');
  root.dataset.density = prefs.get(KEYS.density, 'compact');
  root.dataset.motion = prefs.get(KEYS.motion, 'system'); // 'system' | 'reduce'
  root.dataset.ctx = 'off'; // 'off' = right-click and long-press menus are blocked (always, v2.1.3)
  root.dataset.transitions = prefs.get(KEYS.transitions, true) ? 'on' : 'off';
  root.dataset.blur = prefs.get('ui.blurSensitive', false) === true ? 'on' : 'off';   // v2.6.1 (owner): pictures of links marked adult or violent are blurred (CSS, see css/core/base.css)
}

// Re-apply when the OS theme changes (only matters in "system" mode) and when another tab changes a setting.
if (mq) mq.addEventListener('change', () => { if (prefs.get(KEYS.theme, 'system') === 'system') applyAppearance(); });
for (const k of Object.values(KEYS)) prefs.onChange(k, () => applyAppearance());

// v2.6.1: the Settings switch "Blur sensitive content" takes effect at once, on every open page.
try { prefs.onChange('ui.blurSensitive', () => applyAppearance()); } catch { /* no storage events (tests): the next paint reads the value */ }
