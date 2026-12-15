/**
 * Linkivo — js/features/library/lib-prefs.js  (v2.2.0)
 * Purpose: names and defaults of the Library, folder and import preferences, shared by the pages and the settings catalog.
 * API: LIB (pref keys)   DEFAULTS   pref(key)  setPref(key, value)
 */
import { prefs } from '../../core/local-prefs.js';
import { getLock } from '../../core/lock.js';

export const LIB = {
  view: 'lib.view', gridCols: 'lib.gridCols', sort: 'lib.sort', fview: 'folder.view', fsort: 'folder.sort', showUrl: 'lib.showUrl', showPoints: 'lib.showPoints', showAdded: 'lib.showAdded',
  confirmDelete: 'lib.confirmDelete', clipboard: 'lib.clipboard', goTarget: 'lib.goTarget',
  impBare: 'import.bare', impDedupe: 'import.dedupe', impClean: 'import.clean', impEnrich: 'import.enrich', impSpeed: 'import.speed', impReview: 'import.review', impIcons: 'import.skipIcons', keepAwake: 'import.keepAwake',
  exportFormat: 'export.format', exportOpts: 'export.opts'
};
export const DEFAULTS = {
  [LIB.view]: 'grid', [LIB.gridCols]: '2', [LIB.sort]: 'manual', [LIB.fview]: 'list', [LIB.fsort]: 'new', [LIB.showUrl]: true, [LIB.showPoints]: false, [LIB.showAdded]: true,
  [LIB.confirmDelete]: true, [LIB.clipboard]: true, [LIB.goTarget]: true,   /* v2.6.7: open the target folder after Move or Copy */
  [LIB.impBare]: false, [LIB.impDedupe]: false, /* v2.6.2: always off (the setting was removed) */ [LIB.impClean]: false, [LIB.impEnrich]: true, [LIB.impSpeed]: 'normal', [LIB.impReview]: true, [LIB.impIcons]: true, [LIB.keepAwake]: true,
  [LIB.exportFormat]: 'linkivo', [LIB.exportOpts]: {}
};
export const pref = (key) => prefs.get(key, DEFAULTS[key]);
export const setPref = (key, value) => prefs.set(key, value);
/** v2.7.0 (owner): typing the folder name before a delete is ON by default only while the account has NO PIN (a PIN already guards the delete). A choice the person made wins. */
export const confirmDeleteDefault = () => !getLock().hasPin;
export const confirmDeleteOn = () => prefs.get(LIB.confirmDelete, confirmDeleteDefault()) === true;
