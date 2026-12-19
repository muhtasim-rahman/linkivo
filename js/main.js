/**
 * Linkivo — js/main.js  (v2.1.3)
 * Purpose: the entry point. Kept tiny on purpose; everything else loads in boot.js. The splash itself is started earlier by
 *          features/splash/splash-start.js (a smaller module graph); startSplash() here is only a safety net and does nothing a second time.
 */
import { installGlobalHandlers, log } from './core/logger.js';
import { applyAppearance } from './core/appearance.js';
import { applyCachedDefaults } from './core/app-defaults.js';   // v2.5.6: the owner's default settings (cached copy) BEFORE the first screen
import { startSplash } from './features/splash/splash.js';
import { initInstall } from './core/install.js';
import { installInputGuards } from './core/input-guards.js';
import { installSelectionBar } from './ui/selection-bar.js';   // v2.6.12 (owner): the app's own Copy / Search bar for selected text
import { goTo } from './core/nav-bridge.js';
import { installLeaveGuard, addLeaveGuard } from './core/leave-guard.js';   // v2.6.4: ask before a reload or tab close that would stop running work
import { getQueue } from './core/app-data.js';
import { installInputMode } from './core/input-mode.js';   // v2.6.4: the keyboard focus ring only while the keyboard is in use
import { installEnterNext } from './core/enter-next.js';   // v2.6.4: Enter goes to the next field / presses the main button
import { initTooltips } from './ui/tooltip.js';
import { initImageFade } from './ui/img-fade.js';   // v2.6.8
import { initImageMenu } from './ui/image-menu.js';
import { initKeyboardSafe } from './core/keyboard-safe.js';
import { startAutoMotion } from './ui/auto-motion.js';   // v2.6.3: no hard cuts: unhidden elements fade in, <details> animates
import { startFloatScroll } from './ui/float-scroll.js';   // v2.6.3: thin floating scrollbar on mouse screens

installGlobalHandlers();
applyCachedDefaults();   // v2.5.6: must come before applyAppearance (the default theme / accent / text size are read there)
applyAppearance();
startSplash();
// The browser fires `beforeinstallprompt` soon after load, often BEFORE boot.js has been imported. In v2.1.0 the listener was added
// inside boot() and the event was missed (the install banner and button never appeared on PC). Listen from the first line instead.
initInstall();
installInputGuards();
installSelectionBar({ navigate: goTo });   // v2.6.12: text can be selected everywhere (right-click and long-press stay blocked); a selection gets the app's own small bar
installEnterNext();
installInputMode();
installLeaveGuard();
addLeaveGuard(() => { const q = getQueue(); return !!q && q.list().some((j) => (j.status === 'running' || j.status === 'queued') && !j.volatile); });
initTooltips();
initImageFade();   // v2.6.8 (owner): pictures fade in, they no longer blink
initImageMenu();
initKeyboardSafe();
startFloatScroll();
startAutoMotion();
import('./boot.js').then((m) => m.boot()).catch((e) => {
  log.error('boot', 'the app could not start', e);
  window.dispatchEvent(new CustomEvent('linkivo:start-failed'));   // v2.7.2: js/slow-start.js shows the one popup
});
