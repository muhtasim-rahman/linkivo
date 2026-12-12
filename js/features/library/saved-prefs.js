/**
 * Linkivo — js/features/library/saved-prefs.js  (v2.6.12)
 * Purpose: the three settings of Save for later in one tiny module (no imports besides the prefs store), so menus, the preview bar, the Library, Profile and Stats can ask "is it on?" without circular imports.
 *          saved.on         (default on)   master switch. Off: Save for later is shown nowhere (menus, preview bar, Library folder, Profile section, link flags, Stats). The saved links are kept as they are.
 *          saved.autoRemove (default OFF)  a saved link leaves Saved for later by itself after it was opened or shown once (its saved points are taken back). Off: it stays, marked as viewed.
 *          saved.profile    (default on)   the "Saved for later" slider on the Profile page.
 * API: savedOn() autoRemoveOn() savedOnProfile() -> boolean
 */
import { prefs } from '../../core/local-prefs.js';
export const savedOn = () => prefs.get('saved.on', true) !== false;
export const autoRemoveOn = () => savedOn() && prefs.get('saved.autoRemove', false) === true;
export const savedOnProfile = () => savedOn() && prefs.get('saved.profile', true) !== false;
