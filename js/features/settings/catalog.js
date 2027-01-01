/**
 * Linkivo — js/features/settings/catalog.js  (v2.1.3, v2.2.2)
 * Purpose: the declarative settings registry (D-030). The Settings page, the reset action and (from v2.3.0) Global search all read
 *          this one list, so a setting can not exist in one place and be missing in another. Each version adds the settings of the
 *          features it ships; v2.5.2 audited it for dead settings (the old minimum of 30 was dropped).
 * Entry: { id, section, type: 'seg'|'switch'|'swatch'|'custom', key (pref key), label, desc, default, options:[{value,label}],
 *          sensitive (needs the PIN gate when the app lock exists), keywords, since, custom (name of a custom row) }
 * API: SECTIONS  CATALOG  entriesFor(sectionId)  visibleSections()  visibleCatalog()  findSection(id)  findEntry(id)  resettableKeys()
 *      v2.5.2 (owner 1 and 6): every setting was reviewed and put into the category it belongs to. The order of a section is the order of `LAYOUT` below (one place, so the table in CONTEXT
 *      and the page can not drift apart). Section ids and setting keys did NOT change, so deep links, search results and synced values keep working.
 *      `admin: true` on an entry or a section: it is not drawn, searched or counted for anyone except a listed admin (the page redraws when that changes); admins see the shield badge.
 *      `top: true` (v2.2.2): not drawn inside its section; the wide-screen Settings page shows it as a card at the very top (phones have it in the Menu).
 *      `onOn: 'clipboard'` on a switch runs a helper when the switch is turned ON by the user (needs a user gesture, e.g. the clipboard permission prompt).
 *      `tips` on an option: { value: 'text' } shown as a hover tooltip on that option (v2.1.3).
 */
import { confirmDeleteDefault } from '../library/lib-prefs.js';
import { KEYS, ACCENTS } from '../../core/appearance.js';
import { isAdminAccount } from '../../core/admin.js';

export const SECTIONS = [
  { id: 'appearance', label: 'Appearance', desc: 'Theme, accent color, text size, motion, start screen and thumbnails', icon: 'palette' },
  { id: 'behavior', label: 'Behavior', desc: 'The sidebar and bottom bar, notices and what Linkivo looks for on its own', icon: 'zap' },
  { id: 'library', label: 'Library and links', desc: 'How folders and link lists look, order and open', icon: 'library' },
  { id: 'search', label: 'Search', desc: 'What global search looks through and remembers', icon: 'search' },
  { id: 'random', label: 'Random Discover', desc: 'How the next link is picked, what is skipped and the automatic mode', icon: 'random' },
  { id: 'preview', label: 'Preview and metadata', desc: 'The link preview, and the services that fetch titles, pictures and screenshots', icon: 'globe' },
  { id: 'history', label: 'History and profile', desc: 'Where the list of opened links is kept, for how long, and what Profile shows', icon: 'history' },
  { id: 'account', label: 'Account and sync', desc: 'Sign-in, devices and where your settings live', icon: 'user' },
  { id: 'security', label: 'Privacy & Security', desc: 'App lock, PIN, auto-lock and the locked folders', icon: 'key' },
  { id: 'data', label: 'Import, export and backup', desc: 'Import options, export, backup and the Recycle Bin', icon: 'database' },
  { id: 'danger', label: 'Danger zone', desc: 'Actions that reset settings, sign you out or erase data on this device', icon: 'alert' },
  { id: 'app', label: 'App', desc: 'Version, links and the developer', icon: 'install' },
  // ! v2.7.3 (owner): the whole Testing section moved into the admin panel (Testing group). It is not in Settings any more: { id: 'advanced', label: 'Testing', desc: 'Metadata tester, service status, debug log and points display. Only admins see this.', icon: 'terminal', admin: true }
];
export const findSection = (id) => SECTIONS.find((s) => s.id === id && (!s.admin || isAdminAccount())) || null;
export const findEntry = (id) => CATALOG.find((e) => e.id === id) || null;

const opt = (...pairs) => pairs.map(([value, label]) => ({ value, label }));

export const CATALOG = [
  // ---- Appearance
  { id: 'theme', local: true, section: 'appearance', type: 'seg', key: KEYS.theme, label: 'Theme', desc: 'System follows your device.', default: 'system', options: opt(['system', 'System'], ['light', 'Light'], ['dark', 'Dark']), tips: { system: 'Follow the theme of your device', light: 'Always use the light theme', dark: 'Always use the dark theme' }, keywords: ['dark mode', 'light mode', 'night'], since: '2.1.0' },
  { id: 'accent', local: true, section: 'appearance', type: 'swatch', key: KEYS.accent, label: 'Accent color', desc: 'Colors the active marker, buttons, focus rings and the Linkivo logo and name.', default: 'blue', options: Object.entries(ACCENTS).map(([value, color]) => ({ value, label: value[0].toUpperCase() + value.slice(1), color })), keywords: ['color', 'colour', 'highlight', 'logo'], since: '2.1.0' },
  { id: 'fontSize', section: 'appearance', type: 'seg', key: KEYS.fontSize, label: 'Text size', default: 'medium', options: opt(['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']), tips: { small: '13 px text', medium: '14 px text', large: '16 px text' }, keywords: ['font', 'bigger', 'smaller', 'zoom'], since: '2.1.0' },
  { id: 'density', section: 'appearance', type: 'seg', key: KEYS.density, label: 'Density', desc: 'Comfortable adds space around rows.', default: 'compact', options: opt(['compact', 'Compact'], ['comfortable', 'Comfortable']), keywords: ['spacing', 'padding', 'rows'], since: '2.1.0' },
  { id: 'reduceMotion', local: true, section: 'appearance', type: 'seg', key: KEYS.motion, label: 'Motion', desc: 'Reduce turns animations off, including the start screen.', default: 'system', options: opt(['system', 'System'], ['reduce', 'Reduce']), keywords: ['animation', 'accessibility'], since: '2.1.0' },
  { id: 'splash', section: 'appearance', type: 'seg', key: KEYS.splash, label: 'Start animation', desc: 'Full plays the whole logo animation at most once every 6 hours. Short fades the logo in at most once every 3 hours and plays the full one once a day. On every other start the app opens straight away.', default: 'full', options: opt(['full', 'Full'], ['short', 'Short']), tips: { full: 'About three seconds, once in 6 hours', short: 'Half a second, once in 3 hours' }, keywords: ['splash', 'logo', 'loading', 'intro'], since: '2.1.2' },
  { id: 'blurSensitive', section: 'appearance', type: 'switch', key: 'ui.blurSensitive', label: 'Blur sensitive content (Beta)', info: 'How it works: Linkivo compares the site and the words in a link\'s title, tags, description and address with a short list of adult and violent sites and words. When one matches, its thumbnail is blurred and a See anyway cover is shown. Limits: it can not look inside pictures or videos, so a sensitive link with harmless text is not blurred, and a harmless link that uses a listed word can be blurred by mistake. This is new, and for now it is limited. You can blur or unblur one link yourself in the Details tab of its preview, or report it there.', desc: 'Blurs thumbnails of links the lists mark as adult or violent, and puts a See anyway cover over them in the preview. Nothing is blocked.', default: true, keywords: ['adult', 'nsfw', 'violence', 'blood', 'blur', 'hide', 'thumbnail', 'sensitive', 'privacy', 'domain', 'words', 'cover'], since: '2.6.1' },

  // ---- Behavior
  // v2.1.3: "Pull down to refresh" and "Block right-click and long-press menus" were removed (owner): both are fixed behavior now. The section keeps
  // one real setting; v2.2.0 onward adds the library and import behavior settings here.
  // v2.2.2 (owner): "Collapse the sidebar" moved here from Appearance, it is about behavior.
  { id: 'sidebarCollapsed', local: true, section: 'behavior', type: 'switch', key: 'ui.sidebarCollapsed', label: 'Collapse the sidebar', desc: 'Wide screens only.', default: false, keywords: ['navigation', 'sidebar'], since: '2.1.0' },
  { id: 'selBar', local: true, section: 'behavior', type: 'switch', key: 'ui.selBar', label: 'Actions for selected text', desc: 'On a computer, a small bar next to selected text (and on right click) with Copy and Search. Phones use their own menu.', default: true, keywords: ['select', 'selection', 'copy', 'text', 'highlight'], since: '2.6.12' },
  { id: 'pullReload', local: true, section: 'behavior', type: 'switch', key: 'ui.pullReload', label: 'Pull far to reload', desc: 'Phones only. A short pull refreshes the page; keep pulling a long way and let go to reload the app.', default: true, keywords: ['pull', 'refresh', 'reload', 'hold', 'gesture'], since: '2.5.7' },
  { id: 'holdMenu', local: true, section: 'behavior', type: 'seg', key: 'ui.holdMenu', label: 'Hold the Menu button', desc: 'Phones only. Press and hold Menu in the bottom bar for about a second, until the ring closes.', default: 'profile', options: [{ value: 'none', label: 'Nothing' }, { value: 'profile', label: 'Open Profile' }, { value: 'settings', label: 'Open Settings' }, { value: 'vault', label: 'Lock or unlock folders' }, { value: 'docs', label: 'Open the help pages' }, { value: 'admin', label: 'Open admin panel', admin: true }], keywords: ['long press', 'bottom bar', 'shortcut', 'gesture'], since: '2.7.8' },
  { id: 'hideBar', section: 'behavior', type: 'switch', key: 'ui.hideBar', label: 'Hide bottom bar on scroll', desc: 'Phones only. The bar returns when you scroll up.', default: true, keywords: ['navigation', 'bottom bar', 'scroll'], since: '2.1.0' },

  // ---- Library and links (v2.2.0)
  { id: 'libView', section: 'library', type: 'seg', key: 'lib.view', label: 'Library layout', desc: 'Folders as a grid of cards or as a compact list.', default: 'grid', options: opt(['grid', 'Grid'], ['list', 'List']), keywords: ['folders', 'view', 'cards'], since: '2.2.0' },
  { id: 'libSort', section: 'library', type: 'seg', key: 'lib.sort', label: 'Folder order', desc: 'Pinned folders always stay on top.', default: 'manual', options: opt(['manual', 'Default'], ['name', 'Name'], ['recent', 'Recent'], ['links', 'Size']), keywords: ['sort', 'order', 'folders'], since: '2.2.0' },
  { id: 'folderView', section: 'library', type: 'seg', key: 'folder.view', label: 'Link layout', desc: 'Links inside a folder as rows or as cards.', default: 'list', options: opt(['list', 'List'], ['grid', 'Grid']), keywords: ['links', 'view', 'cards', 'rows'], since: '2.2.0' },
  // v2.2.2 (owner): "Link order" was removed. Pinned links always stay on top; the order below them is the Sort control of the folder page.
  { id: 'openIn', section: 'library', type: 'seg', key: 'lib.openIn', label: 'Open links in', desc: 'Preview shows the page, video, photo and details inside Linkivo. New tab opens the site itself.', default: 'preview', options: opt(['preview', 'Preview'], ['tab', 'New tab']), keywords: ['preview', 'open', 'new tab', 'click'], since: '2.3.0' },
  { id: 'gridCols', section: 'library', type: 'seg', key: 'lib.gridCols', label: 'Cards per row on small screens', desc: 'Phones with a narrow screen, when links are shown as cards: two small cards side by side (default) or one wide card. Larger screens fit as many cards as they can.', default: '2', options: opt(['1', 'One'], ['2', 'Two']), keywords: ['cards', 'grid', 'columns', 'phone', 'small screen', 'per row'], since: '2.6.3' },
  { id: 'showUrl', section: 'library', type: 'switch', key: 'lib.showUrl', label: 'Show the domain on links', desc: 'The site name under each link title.', default: true, keywords: ['domain', 'host', 'url'], since: '2.2.0' },
  { id: 'showPoints', hidden: true /* v2.7.7: no switch and nothing reads it any more; kept so that saved settings keep their keys */, section: 'library', type: 'switch', key: 'lib.showPoints', label: 'Show points on links', desc: 'The weight Random Discover uses. Useful while you tune it.', default: false, keywords: ['points', 'score', 'random'], since: '2.2.0' }   // v2.6.4 (owner): public, no longer an admin setting
,
  { id: 'confirmDelete', section: 'library', type: 'switch', key: 'lib.confirmDelete', label: 'Type the name to delete a folder with links', desc: 'Off asks a simple yes or no. With a PIN it starts off (turn it on for double protection). Deleted folders stay in the Recycle Bin for 15 days either way.', default: true, defaultFn: confirmDeleteDefault, keywords: ['delete', 'confirm', 'safety'], since: '2.2.0' },
  { id: 'goTarget', section: 'library', type: 'switch', key: 'lib.goTarget', label: 'Open the folder after Move or Copy', desc: 'After you move or copy links (from a link menu or a selection), Linkivo opens the folder they went to. Off keeps you where you are.', default: true, keywords: ['move', 'copy', 'folder', 'open', 'target'], since: '2.6.7' },
  { id: 'clipboard', section: 'library', type: 'switch', key: 'lib.clipboard', onOn: 'clipboard', label: 'Look in the clipboard for links', desc: 'Once your browser allows clipboard access, links you copied are suggested for import when the app opens, and fill the Add link field. Works in Chrome and Edge; other browsers cannot read the clipboard quietly.', default: true, keywords: ['paste', 'clipboard', 'quick add', 'import', 'suggestion'], since: '2.2.0' },

  { id: 'toastTime', section: 'behavior', type: 'seg', key: 'toast.duration', label: 'Toast time', desc: 'How long a small message stays. An Undo about many items stays 5 s at least.', default: '2000', options: opt(['1000', '1 s'], ['2000', '2 s'], ['2500', '2.5 s'], ['3000', '3 s'], ['3500', '3.5 s'], ['4000', '4 s'], ['5000', '5 s'], ['10000', '10 s']), keywords: ['toast', 'message', 'time', 'duration', 'notification'], since: '2.3.2' },
  { id: 'chipPos', section: 'behavior', type: 'custom', custom: 'chipPos', label: 'Progress chip position', keywords: ['progress', 'chip', 'floating', 'background', 'jobs', 'move', 'drag', 'position', 'reset', 'bubble'], since: '2.6.11' },   // v2.6.11 (owner): the floating progress chip can be dragged; this row resets it

  // ---- Search and Preview (v2.3.1, owner: the v2.3.0 pages had no settings of their own)
  { id: 'searchRecent', section: 'search', type: 'switch', key: 'search.recent', label: 'Remember recent searches', desc: 'The last 50 searches are listed when the field is empty. Off keeps no list.', default: true, keywords: ['history', 'recent', 'privacy'], since: '2.3.1' },
  { id: 'searchPages', section: 'search', type: 'switch', key: 'search.pages', label: 'Find app pages and settings', desc: 'Search also lists pages such as Library or Recycle Bin and single settings.', default: true, keywords: ['pages', 'settings', 'menu'], since: '2.3.1' },
  { id: 'pvTab', section: 'preview', type: 'seg', key: 'preview.defaultTab', label: 'Tab that opens first', desc: 'Last used remembers your choice per device. A tab that does not exist for a link is skipped.', default: 'last', options: opt(['last', 'Last used'], ['page', 'Page'], ['photo', 'Thumbnail'], ['shot', 'Screenshot'], ['video', 'Video'], ['pdf', 'PDF'], ['details', 'Details']), keywords: ['preview', 'default', 'tab', 'page', 'screenshot'], since: '2.3.1' },
  { id: 'pvFab', section: 'preview', type: 'switch', key: 'preview.fab', label: 'Floating Open in new tab button', desc: 'A round button in the corner of the preview that opens the page in a new tab. Off by default.', default: false, keywords: ['preview', 'open', 'new tab', 'button', 'floating'], since: '2.6.4' },
  // ---- v2.6.12 (owner): Save for later (the old Read later) has its own switches. Off hides it everywhere; the two below only matter while it is on. ----
  { id: 'slOn', section: 'library', type: 'switch', key: 'saved.on', label: 'Save for later', desc: 'Keep links for later. Off hides it everywhere; your saved links are kept.', default: true, keywords: ['save', 'later', 'saved', 'read later', 'bookmark'], since: '2.6.12' },
  { id: 'slAuto', section: 'library', type: 'switch', needs: { key: 'saved.on', default: true }, key: 'saved.autoRemove', label: 'Remove saved links after viewing', desc: 'A saved link leaves Saved for later once opened or shown. Needs Save for later on.', default: false, keywords: ['save', 'later', 'remove', 'viewed', 'auto'], since: '2.6.12' },
  { id: 'slProfile', section: 'library', type: 'switch', needs: { key: 'saved.on', default: true }, key: 'saved.profile', label: 'Saved for later on Profile', desc: 'Show the Saved for later slider on Profile. Needs Save for later on.', default: true, keywords: ['save', 'later', 'profile', 'slider'], since: '2.6.12' },
  { id: 'pvRelated', section: 'preview', type: 'switch', key: 'preview.related', label: 'Show related links', desc: 'Wide screens only. Suggestions beside the preview, 20 at a time, with thumbnails when they are on.', default: true, keywords: ['preview', 'related', 'side', 'list'], since: '2.3.1' },
  // ! Removed in v2.6.8 (owner): the pvMicrolink switch (Microlink / thum.io only run on a button press now)
  // ! Removed in v2.6.8 (owner): the pvThum switch (Microlink / thum.io only run on a button press now)

  // ---- Random Discover and History (v2.4.1)
  { id: 'rndMode', section: 'random', type: 'seg', key: 'random.mode', label: 'How links are picked', desc: 'Balanced favours links with more points and ones you have not opened lately. Points only ignores everything else. Equal chance treats all links the same.', default: 'balanced', options: opt(['balanced', 'Balanced'], ['points', 'Points only'], ['equal', 'Equal chance'], ['underdog', 'Low points first'], ['fresh', 'Never opened first']), keywords: ['random', 'mode', 'weight', 'points', 'shuffle'], since: '2.4.1' },
  { id: 'rndAvoid', section: 'random', type: 'seg', key: 'random.avoid', label: 'Avoid links opened recently', desc: 'A link opened inside this time is much less likely to come up again.', default: '24h', options: opt(['off', 'Off'], ['6h', '6 hours'], ['24h', '1 day'], ['72h', '3 days'], ['7d', '7 days']), keywords: ['recent', 'repeat', 'random'], since: '2.4.1' },
  { id: 'rndSkipDead', section: 'random', type: 'switch', key: 'random.skipDead', label: 'Skip links that look dead', desc: 'Links the dead-link check marked are left out.', default: true, keywords: ['dead', 'broken', 'random'], since: '2.4.1' },
  { id: 'rndRemember', section: 'random', type: 'switch', key: 'random.remember', label: 'Remember my folders and filters', desc: 'Random Discover opens with the choices you made last time on this device.', default: true, keywords: ['filters', 'folders', 'random'], since: '2.4.1' },
  // v2.4.2 (owner): Settings keeps six defaults. Point influence, drift and the automatic next link (default 15 s) are changed from the Random page itself.
  // ! Removed in v2.6.8 (owner): the rndMicrolink switch (Microlink / thum.io only run on a button press now)
  // ! Removed in v2.6.8 (owner): the rndThum switch (Microlink / thum.io only run on a button press now)
  { id: 'histKeep', section: 'history', type: 'custom', custom: 'historyKeep', key: 'history.keep', label: 'Keep history for', default: '7d', keywords: ['history', 'time', 'delete', 'clear', 'days'], since: '2.4.1' },
  { id: 'uiThumbs', section: 'library', type: 'switch', key: 'ui.thumbs', label: 'Show thumbnails for URLs', desc: 'Folders, Favourites, History, Search, Suggested links and Profile show the page picture, else a screenshot of the page, else the site icon. Screenshots are loaded only for rows you scroll to. Off: the site icon only.', default: true, keywords: ['thumbnail', 'picture', 'image', 'favicon', 'screenshot', 'list', 'cards'], since: '2.4.4' },
  { id: 'profileThumbs', section: 'history', type: 'switch', key: 'profile.thumbs', label: 'Show thumbnails in Profile', desc: 'The Profile sliders (Top favourites, Recently opened) show a thumbnail or screenshot instead of the site icon. Needs "Show thumbnails in lists" (Library and links) to be on as well.', default: true, keywords: ['profile', 'thumbnail', 'history', 'picture', 'slider'], since: '2.4.3' },
  { id: 'histWhere', section: 'history', type: 'seg', key: 'history.where', label: 'Where history is kept', desc: 'This device keeps it private to this browser. Account shows the same list on every device you sign in on (guests always use this device). Each place has its own list.', default: 'local', options: opt(['local', 'This device'], ['account', 'My account']), keywords: ['history', 'sync', 'local', 'cloud'], since: '2.4.1' },
  // v2.4.2 (owner): the "Open History" row is gone from this section (History has its own page and entries in the Menu and Profile).

  // ---- Import, export and data (v2.2.0)
  { id: 'importData', section: 'data', type: 'custom', custom: 'importData', label: 'Import links', keywords: ['import', 'paste', 'files', 'bookmarks', 'restore'], since: '2.2.0' },
  // v2.2.1: removed (owner asked to drop unimportant options): pageTransitions (Motion covers it), showAdded (the date always shows), impReview (the found links are always listed on the Import page).
  { id: 'impIcons', section: 'data', type: 'switch', key: 'import.skipIcons', label: 'Ignore favicons and icon files', desc: 'favicon.ico, apple-touch-icon and similar files are not imported as links.', default: true, keywords: ['import', 'favicon', 'icon', 'ico'], since: '2.2.1' },
  { id: 'keepAwake', section: 'data', type: 'switch', key: 'import.keepAwake', label: 'Keep the screen on during long tasks', desc: 'Keeps imports and other long tasks running.', default: true, keywords: ['import', 'wake lock', 'sleep', 'screen'], since: '2.2.1' },
  { id: 'impBare', section: 'data', type: 'switch', key: 'import.bare', label: 'Also find domains without https', desc: 'Picks up example.com/page written without a scheme. May catch a few extra words.', default: false, keywords: ['import', 'domain', 'bare', 'https'], since: '2.2.0' },
  { id: 'impClean', section: 'data', type: 'switch', key: 'import.clean', label: 'Remove tracking parameters', desc: 'Drops utm_*, fbclid, gclid and similar from imported addresses.', default: false, keywords: ['import', 'utm', 'tracking', 'privacy'], since: '2.2.0' },
  { id: 'impEnrich', section: 'data', type: 'switch', key: 'import.enrich', label: 'Fetch titles after importing', desc: 'Reads each page title and description through the metadata service while Linkivo is open. If you close Linkivo first, it continues the next time you open it.', default: true, keywords: ['import', 'metadata', 'title'], since: '2.2.0' },
  { id: 'impAutoClear', section: 'data', type: 'switch', key: 'import.autoClear', label: 'Auto delete recent imports', desc: 'Removes entries of the Recent imports list that are older than 3 days. Your imported links are never touched.', default: true, keywords: ['import', 'history', 'recent', 'log', 'clear', 'delete', '3 days'], since: '2.2.3' },
  { id: 'backupRemind', local: true, section: 'data', type: 'seg', key: 'backup.remind', label: 'Backup reminder', desc: 'Off by default. A reminder when the app opens (and a notification, if you allow them) when you have not made a Linkivo backup for this long. Once a day at most. Guests too: your links live only on this device.', default: 'off', options: opt(['off', 'Off'], ['7', 'Weekly'], ['14', '2 weeks'], ['30', 'Monthly'], ['90', '3 months'], ['180', '6 months'], ['365', 'Yearly']), keywords: ['backup', 'remind', 'reminder', 'export', 'save', 'copy'], since: '2.5.3' },
  { id: 'impSpeed', section: 'data', type: 'seg', key: 'import.speed', label: 'Import speed', desc: 'Fast writes more groups of 100 links at once. Gentle is kinder to a weak connection.', default: 'normal', options: opt(['gentle', 'Gentle'], ['normal', 'Normal'], ['fast', 'Fast']), keywords: ['import', 'speed', 'parallel'], since: '2.2.0' },
  { id: 'exportData', section: 'data', type: 'custom', custom: 'exportData', label: 'Export library', keywords: ['export', 'backup', 'download', 'json', 'csv', 'excel'], since: '2.2.0' },
  { id: 'recycleBin', section: 'data', type: 'custom', custom: 'recycleBin', top: true, label: 'Recycle Bin', keywords: ['deleted', 'restore', 'trash', 'bin'], since: '2.2.0' },

  // ---- Security (v2.5.0)
  { id: 'appLock', section: 'security', type: 'custom', custom: 'security', label: 'App lock', keywords: ['pin', 'lock', 'passcode', 'security', 'auto-lock', 'privacy', 'password', 'unlock', 'vault', 'folder lock', 'locked folders', 'hide folders', 'code', 'secret'], since: '2.5.0' },
  { id: 'gateMode', section: 'security', type: 'seg', key: 'lock.gateMode', label: 'PIN gate', desc: 'How the PIN popup for sensitive actions confirms. Automatic checks as soon as the PIN length is reached. The lock screen is not affected.', default: 'auto', options: opt(['auto', 'Automatic'], ['submit', 'Submit button']), keywords: ['pin', 'confirm', 'submit', 'enter', 'gate', 'sensitive', 'security'], since: '2.5.2' },
  // v2.6.1 (owner): the shared master list of page details. Anonymous: no account, no folder, no device is stored with a record (see Privacy). Locked-folder links have their own switch, on by default.
  { id: 'stats', section: 'security', type: 'switch', key: 'privacy.stats', label: 'Anonymous visit statistics', desc: 'Page visits only: no cookies, links or search words.', default: true, keywords: ['privacy', 'analytics', 'tracking', 'statistics', 'cookies'], since: '2.7.4' },
  { id: 'shareMeta', section: 'security', type: 'switch', onOff: 'share', key: 'meta.share', label: 'Share page details anonymously', desc: 'Shares page titles and pictures anonymously so links load faster. Off stops it from now on.', default: true, keywords: ['privacy', 'master list', 'shared', 'anonymous', 'metadata', 'details', 'speed'], since: '2.6.1' },
  { id: 'shareVault', section: 'security', type: 'switch', needs: { key: 'meta.share', default: true }, key: 'meta.shareVault', label: 'Include locked folders', desc: 'Share page details of locked links too, never the folder or you.', default: true, keywords: ['privacy', 'vault', 'locked', 'folder lock', 'shared', 'anonymous'], since: '2.6.1' },

  // ---- Account and sync
  { id: 'accountInfo', section: 'account', type: 'custom', custom: 'account', label: 'Account', keywords: ['sign in', 'log in', 'log out', 'email', 'guest', 'password', 'verification'], since: '2.1.0' },
  { id: 'syncPick', section: 'account', type: 'custom', custom: 'syncPick', label: 'Select which settings to sync', keywords: ['sync', 'settings', 'account', 'device', 'local'], since: '2.3.1' },
  { id: 'sync', section: 'account', type: 'custom', custom: 'sync', label: 'Data and sync', keywords: ['database', 'cache', 'indexeddb', 'sync status', 'sync now', 'storage'], since: '2.1.0' },
  { id: 'pvAdmin', section: 'account', type: 'custom', custom: 'adminView', label: 'View as a normal user', admin: true, keywords: ['admin', 'normal user', 'test'], since: '2.3.1' },   // v2.4.1: moved to Account; the row draws nothing for accounts that are not admins

  // ---- App
  // v2.2.2 (owner): install, Update automatically (updates happen by themselves), Updates and the separate About and Developer rows are gone.
  // The section shows the app details only: the same card as the mobile Menu page, with the links as rows.
  { id: 'appDetails', section: 'app', type: 'custom', custom: 'appDetails', label: 'App details', keywords: ['version', 'about', 'developer', 'source code', 'privacy', 'terms', 'report', 'documentation', 'highlights', 'turzo', 'muhtasim'], since: '2.2.2' },

  // ---- Advanced
  // ! moved to the admin panel in v2.7.3 (js/admin/testing.js): { id: 'worker', section: 'advanced', type: 'custom', custom: 'worker', label: 'Metadata service', keywords: ['worker', 'cloudflare', 'status'], since: '2.1.0' },
  // ! moved to the admin panel in v2.7.3 (js/admin/testing.js): { id: 'debugLog', section: 'advanced', type: 'custom', custom: 'debug', label: 'Debug log', keywords: ['logs', 'errors'], since: '2.1.0' },
  // ---- Danger zone (v2.2.3, owner request): the important actions live here because the Advanced section will be removed later. v2.3.0 order (owner): log out, clear app cache, reset all settings, clear local storage data, delete account
  { id: 'logout', section: 'danger', type: 'custom', custom: 'logout', label: 'Log out', keywords: ['sign out', 'leave', 'guest'], since: '2.2.3' },
  { id: 'clearCache', section: 'danger', type: 'custom', custom: 'clearCache', label: 'Clear app cache', keywords: ['cache', 'reload', 'stale', 'fix'], since: '2.1.2' },
  { id: 'reset', section: 'danger', type: 'custom', custom: 'reset', label: 'Reset all settings', sensitive: true, keywords: ['defaults', 'restore'], since: '2.1.0' },
  { id: 'clearLocal', section: 'danger', type: 'custom', custom: 'clearLocal', label: 'Clear local storage data', sensitive: true, keywords: ['erase', 'wipe', 'storage', 'cache', 'cookies', 'log out', 'local data', 'reset app'], since: '2.2.3' },
  { id: 'deleteAccount', section: 'danger', type: 'custom', custom: 'deleteAccount', label: 'Delete account', sensitive: true, keywords: ['remove account', 'close account', 'erase account', 'delete data'], since: '2.2.4' }
];

/** v2.5.2: the ONE place that says which category a setting lives in and in which order. A setting missing here (or listed twice) is caught by the tests, so none can get lost. */
export const LAYOUT = {
  appearance: ['theme', 'accent', 'fontSize', 'density', 'splash'],   // v2.6.4 (owner): Motion left the page (its entry and code stay; it follows the device setting)   // v2.6.2 (owner): Show thumbnails and Blur sensitive content moved to Library and links
  behavior: ['pullReload', 'holdMenu', 'hideBar', 'toastTime', 'clipboard', 'selBar', 'chipPos'],   // v2.6.13: selBar and chipPos were missing here, so they never showed
  library: ['libView', 'folderView', 'libSort', 'gridCols', 'openIn', 'uiThumbs', 'blurSensitive', 'showUrl', 'goTarget', 'confirmDelete', 'slOn', 'slAuto', 'slProfile'],   // v2.6.13 (owner): the Save for later settings were hidden the same way
  search: ['searchRecent', 'searchPages'],
  random: ['rndRemember'],   // v2.6.4 (owner): pick mode, avoid recent and skip dead live in the Random page itself, so they are not repeated here
  preview: ['pvTab', 'pvFab', 'pvRelated'],
  history: ['histWhere', 'histKeep'],   // v2.6.4 (owner): Show thumbnails in Profile left the page
  account: ['accountInfo', 'syncPick', 'sync', 'pvAdmin'],   // v2.7.4 (owner): the Admin section is gone; its one row lives here
  security: ['appLock', 'gateMode', 'shareMeta', 'shareVault', 'stats'],
  data: ['importData', 'impSpeed', 'impIcons', 'keepAwake', 'impBare', 'impClean', 'impEnrich', 'impAutoClear', 'exportData', 'backupRemind', 'recycleBin'],
  danger: ['logout', 'clearCache', 'reset', 'clearLocal', 'deleteAccount'],
  app: ['appDetails']
  // ! v2.7.3: advanced: ['worker', 'debugLog'] moved to the admin panel (js/admin/testing.js)
};
(function applyLayout() {
  const pos = new Map(); let n = 0;
  for (const [section, ids] of Object.entries(LAYOUT)) for (const id of ids) pos.set(id, { section, n: n++ });
  for (const e of CATALOG) { const p = pos.get(e.id); if (p) e.section = p.section; else e.hidden = true; }   // v2.6.4 (owner): an entry that is in no category of LAYOUT stays in the code (its key still works) but is not shown, searched or offered for sync
  CATALOG.sort((a, b) => (pos.has(a.id) ? pos.get(a.id).n : 1e6) - (pos.has(b.id) ? pos.get(b.id).n : 1e6));
  const admins = new Set(SECTIONS.filter((s) => s.admin).map((s) => s.id));
  for (const e of CATALOG) if (admins.has(e.section)) e.admin = true;
})();

const shown = (e) => !e.hidden && (!e.admin || isAdminAccount());
export const entriesFor = (sectionId) => CATALOG.filter((e) => e.section === sectionId && shown(e));
/** What a normal user sees: no admin section and no admin entry (owner 6: hidden completely, not just styled). */
export const visibleSections = () => SECTIONS.filter((s) => !s.admin || isAdminAccount());
export const visibleCatalog = () => CATALOG.filter(shown);
export const resettableKeys = () => CATALOG.filter((e) => e.key).map((e) => e.key);
