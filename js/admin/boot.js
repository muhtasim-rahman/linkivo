/**
 * Linkivo — js/admin/boot.js  (v2.7.4)
 * Purpose: theme, accent and surface style BEFORE the first paint of the admin panel, so the loading screen never shows another colour than the panel. A classic script in <head>.
 *          Same rule as paint() in js/core/appearance.js, which takes over when the panel's modules start.
 */
(function () {
  var d = document.documentElement;
  var get = function (k) { try { return JSON.parse(localStorage.getItem('lk:' + k)); } catch (e) { return null; } }; // prefs-ok: runs before any module
  var theme = get('ui.theme');
  if (theme !== 'light' && theme !== 'dark') theme = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  d.dataset.theme = theme; d.style.colorScheme = theme;
  d.dataset.accent = get('ui.accent') || 'blue';
  if (get('ui.accentTheme') !== true) d.dataset.neutral = '';
  d.dataset.font = get('ui.fontSize') || 'medium';
}());
