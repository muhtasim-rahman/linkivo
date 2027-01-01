/**
 * Linkivo — js/features/public/legal-content.js  (v2.5.4)
 * Purpose: the text of the Privacy page and the Terms page, as data, so the static pages (made by "@ Creator/tools/gen-seo.mjs") and the tests share ONE source.
 *          Written from what the code, the Worker and the database rules really do (RULES.md section 3, ARCHITECTURE.md, worker.js, engine/schema.js). Nothing here is a guess:
 *          a thing that could not be checked is not said. When a feature changes, change the sentence here in the same release (a test lists the third-party hosts the app really calls).
 * API: LEGAL_UPDATED  CONTACT  PRIVACY -> { title, lead, summary: [..], sections }   TERMS -> { title, lead, summary, sections }
 *      section = { id, h, p?: [text], items?: [text], table?: { head: [..], rows: [[..]] } }
 */
import APP from '../../core/app-info.js';
/** v2.6.3 (owner: these pages must follow the website). The date is the build date of the release (app.json), formatted, so it can not go stale; REVIEWED_FOR is the release whose changes were checked against this text:
 *  @ Creator/tools/check.mjs fails when it differs from app.json "version", so every release has to re-read Privacy and Terms (and the Documentation, docs-content.js). */
export const REVIEWED_FOR = '2.7.9';   // v2.7.9: shared page records hold the page's own address again (never for locked folders); the app and guests look records up by code; no "mark as verified"
// ! old: export const REVIEWED_FOR = '2.7.8';   // v2.7.8: decided reports 30 days; Sensitive/Safe rules for one link or a site; no address in shared page records; verification e-mail from the panel (text updated)
// ! old: export const REVIEWED_FOR = '2.7.6.1';   // v2.7.6.1: admin moderation preview update only; no change to data collection or sharing
// ! old: export const REVIEWED_FOR = '2.7.5';   // v2.7.5: reviewed reports are kept 7 days; admins see one account's profile, sign-in method, device names and counts (text updated)
// ! old: export const REVIEWED_FOR = '2.7.4';   // v2.7.4: optional visit statistics, active days per account, device-local lock choices
// ! old: export const REVIEWED_FOR = '2.7.3';   // v2.7.3: re-read; no new personal data is collected or shared (the blur lists come from the database for everyone, nothing about you is sent; sessions are per device; the admin PIN is for admins only)
// ! old: export const REVIEWED_FOR = '2.7.2.1';   // v2.7.0: the data moved to Supabase (the photo too); imgbb and the Realtime Database are gone from the text
// ! old: export const REVIEWED_FOR = '2.6.13';   // v2.6.13: the setting that switched off the browser-side metadata services was removed (text updated); links of locked folders are not sent to them; a pending screenshot address is kept on the device for up to 10 minutes
// ! old: export const REVIEWED_FOR = '2.6.12';   // v2.6.12: re-read; no new data is collected or shared (Save for later keeps the same link record plus a viewed mark `rlv`; the Linkivo backup you export now also holds the page data, History and your synced settings, which stays in YOUR file; the selection bar and the new settings are on the device / in your synced settings; nothing new goes to a third party)
// ! old: export const REVIEWED_FOR = '2.6.11';   // v2.6.11: re-read; no new data is collected or shared (the progress chip position is a local setting on the device, the screenshot tab still uses the same two screenshot services and only on a click)
// ! old: export const REVIEWED_FOR = '2.6.10';   // v2.6.10: re-read; no new data is collected or shared (a copied link or a duplicated folder copies the saved page-picture ADDRESSES of the original inside the same account or device; the screenshot layout is one fixed size; the lighter small window only skips start-up work)
// ! old: export const REVIEWED_FOR = '2.6.9';   // v2.6.9: re-read; no new data is collected or shared (ignored duplicate groups are kept on the device only as short one-way codes; a device session is only a time stamp of a sign-in; the file drop and the small preview window stay on the device)
// ! old: export const REVIEWED_FOR = '2.6.8';   // v2.6.8: re-read; no new data is collected or shared (Microlink and thum.io now only run on a button press; Recent imports auto delete is 3 days)
// ! old: export const REVIEWED_FOR = '2.6.7';   // v2.6.7: re-read; no new data is collected or shared (the new password-manager guard and tag editor are on-device only)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const fmtDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };
export const LEGAL_UPDATED = fmtDate(APP.buildDate) || '29 November 2026';
export const CONTACT = 'linkivo.web@gmail.com';

export const PRIVACY = {
  title: 'Privacy',
  lead: 'What Linkivo stores, where it goes, who can see it, how long it stays and how you take it back. Written from how the app actually works.',
  summary: [
    'Your links are yours. They are stored in your own account, or only on your own device if you use Linkivo as a guest.',
    'Linkivo has no ads and no advertising or tracking cookies. Visit statistics without cookies may be switched on by the owner, and you can switch them off. Nothing is sold or shared for marketing.',
    'Your app PIN and your locked-folder code are never stored as text. They are checked on a server, and the database refuses to open your data without a valid session.',
    'To show titles, pictures and previews, Linkivo asks other services about the address of a link. The list is below, service by service.',
    'You can export everything, delete things, and delete your whole account at any time.'
  ],
  sections: [
    { id: 'who', h: 'Who runs Linkivo', p: [
      'Linkivo is made and run by Muhtasim Rahman (Turzo), a student developer in Bangladesh. It is a free project; there is no company behind it and nothing is sold.',
      `For any privacy question or request, write to ${CONTACT}.`] },

    { id: 'modes', h: 'Guest and account: two ways to use Linkivo', table: {
      head: ['', 'Guest', 'Account'],
      rows: [
        ['Where your library lives', 'Only in this browser, on this device (IndexedDB and local storage).', 'In your account in a Supabase database, with a copy cached on each device you use.'],
        ['Sign-in', 'None. No email, no name.', 'Google sign-in or email and password, handled by Firebase Authentication.'],
        ['If the browser data is cleared', 'Everything is gone and nobody can bring it back. Make a backup now and then.', 'Your library is still in your account and comes back when you sign in.'],
        ['Other devices', 'Not possible, until you sign in and move the guest data into an account.', 'Every device shows the same library.']] },
      p: ['A guest can sign in later and move everything into the account; the guest copy on the device is then removed.'] },

    { id: 'collected', h: 'What Linkivo stores', p: ['This is the complete list of what exists, by the part of the app that creates it.'], table: {
      head: ['What', 'Details', 'Where'],
      rows: [
        ['Sign-in details', 'Email address, display name, sign-in method, account ID and the picture address from Google when you use Google sign-in.', 'Firebase Authentication (accounts only).'],
        ['Folders and links', 'Folder names, colours and icons; each link\'s address, title, tags, favourite, read-later and block flags, points and dates.', 'Your account (and cached on your devices). Guests: this device only.'],
        ['Page details', 'The description, the address of the thumbnail picture, of a screenshot and of a video that were found for a link, and which service found them. Only addresses are kept, never the pictures or videos themselves.', 'Your account (a copy is cached on the device).'],
        ['Settings', 'Your choices such as theme, accent colour, search and history options.', 'This device; for an account also in your account so every device follows.'],
        ['Profile', 'Name, headline, bio, country, city, birthday, languages, interests, website, pronouns and the colours you picked, only the fields you fill in. A profile photo, if you upload one.', 'Your account. The photo is stored in Supabase Storage at a public address that only you can change.'],
        ['History', 'Links you opened (address, title, site, folder, how you opened it, time). You choose how long it is kept (off, 1 hour, 1, 3, 7, 14 or 30 days) and whether it stays on this device (the default) or in your account.', 'This device or your account, as you choose.'],
        ['Activity log', 'A short record of notable actions such as imports, exports and deletes, and of security events such as a PIN change.', 'On this device; security events are also kept in your account.'],
        ['Recent imports', 'A small record per finished import, restore or title fetch (type, counts, time).', 'Your account (up to the newest 50), and this device. Entries older than 3 days are removed automatically unless you turn that off in Settings.'],
        ['Signed-in devices', 'For each device: its name, browser, operating system, kind, first and last time seen, and the approximate place (city, region, country) and network address (IP) that the server saw.', 'Your account. Only you can see this list.'],
        ['Reports about a link', 'If you report a link as sensitive, or as not sensitive: the cleaned address of the link, your reason (and the short text if you chose Other), your optional message, the time and your account ID. You can withdraw a report with Cancel report, which removes it. When an administrator decides a report, a copy of it (with your account ID) is kept for 30 days so the decision can be undone and you can see what became of it under Profile > My reports, then it is deleted. When an administrator makes a rule for a single link (Sensitive or Safe), the cleaned address of that link is also kept, without your account ID, for as long as the rule stands, so that administrators can see and remove it. A report nobody has decided yet stays until somebody does. Rules reach every copy of the app as site names, words and, for a single link, a short one-way code, never the link address. Administrators can download an encrypted backup of what the admin panel holds, which includes these reports.', 'Linkivo\'s database. You and the project owner (admin) can read it; other users cannot. Accounts only: a guest\'s choice stays on the device.'],
        ['Your blur choice for a link', 'Whether you chose to blur, or not to blur, one particular link: a one-way code made from the address, and your choice.', 'Your account, readable only by you. Guests: this device.'],
        ['Lock information', 'Whether the app lock and the locked folders are switched on, and the auto-lock time. Never the PIN or the code.', 'Your account; a copy on the device.'],
        ['Background jobs', 'Jobs that continue on the server when the app is closed (for example fetching titles): the list of link IDs, progress, status and time.', 'Your account; finished jobs are removed automatically two days later.'],
        ['Active days (accounts)', 'On which days an account was used: the account ID and the date, nothing else. Used to count active accounts.', 'The database, readable only by the server; removed after 120 days.'],
        ['Deleted-account record', 'If you delete your account: your account ID and email address, the deletion time, the day it will be removed for good, and a small summary of what the account held (shown to you before you confirm).', 'Firebase, until the account is purged.']] } },

    { id: 'pin', h: 'PIN, locked folders and what protects your data', items: [
      'Your data is protected by the database rules on the server, not only by the screen. A request that does not belong to your account is refused.',
      'The app PIN and the locked-folder code are sent over HTTPS to a Cloudflare Worker that Linkivo runs. They are checked there and kept only as a hash made with a secret value (a pepper) that is not in the app or in this repository. Linkivo cannot read them back.',
      'Wrong guesses are counted on the server, and the wait between tries grows. This stops guessing even if someone has your device.',
      'With the app lock on, the database only opens for your account after the PIN was verified (a short server session). While the app is locked, the library is removed from the screen and from memory.',
      'The library copy that is kept on a device is encrypted with a key made from your PIN while the app lock is on. A short PIN (4 digits) is weaker against someone who copies the stored data and guesses offline; six or more digits are much better. For extra safety, also use your device\'s own app lock.',
      'By default a reload does not ask for the PIN again while the Auto lock time has not passed. To allow that, the key of the stored copy is kept on this device in a form that can be used but never read out, together with the time you last used the app; it is deleted when the app locks, when the PIN or the lock changes, and when you log out. Turn on "Ask for the PIN on every reload" in Settings > Privacy & Security > App lock to keep the key in memory only.',
      'So that the PIN also works without internet, a signed-in device keeps a check value derived from your PIN (not the PIN). It lets someone who copies the stored data test PIN guesses offline, which the encrypted copy already allows. Without internet only the data on this device opens; locked folders do not. When the internet is back, the PIN is asked once more to open the server session.',
      'Locked folders live under their own path in the database that needs a separate server session. They lock again when the app locks; where the app lock is off on a device they lock on a reload and after 15 minutes without use. While they are locked they are not in memory, in the stored copy on the device, in search, in exports or in the history list. Opening a link from a locked folder is listed in History only while the folders stay unlocked, in memory, and is gone when they lock again.',
      'The app lock has one server session for your account. Locking on one device (the Lock now button, or its Auto lock time) ends that session, so your other devices lock at their next check. The lock screen says why it locked.',
      'A guest\'s PIN is checked on the device only, so a guest who forgets it has to erase the device data.',
      'Honest limit: Linkivo protects you against other people and other apps, not against the person who operates the database. The project owner has technical access to the project in the Supabase and Firebase consoles, as any project owner has. Linkivo has no screen where one person can read another person\'s links.',
      'Administrators: a few trusted people can open an admin panel. They are checked against a list that only the server can change, and with a separate PIN. The panel shows counts, and for one account its e-mail address and dates, the sign-in method, the profile you filled in (name, photo, headline, bio and so on), the names of the devices used and counts of links, folders, favourites, saved-for-later links and Recycle Bin items. These counts include what is in locked folders, as numbers only. An administrator can disable an account, sign it out, send a password reset or a verification e-mail, or cancel a planned account deletion. Team members are added by e-mail address on a separate page. It also shows the reports people sent (the cleaned address, the reason and the message), the shared page details and the settings of the service. E-mail addresses and account IDs stay hidden on screen until the administrator asks to see one. It never shows anyone\'s links, folders, history or locked folders. Every change an administrator makes is written to an audit log that is kept for the last 500 changes.',
      'Backup reminder: if you pick a backup reminder and allow notifications, Linkivo shows a notification on this device when a backup is due. It is made on the device; no address or token for notifications is sent to a server.'] },

    { id: 'shared-details', h: 'Sharing page details anonymously', p: [
      'To load links faster for everyone, the page details Linkivo finds for a link (title, description, tags, pictures, and a mark if the page says it is adult or violent) are kept once in a shared list. This is anonymous: a record holds no account, no folder and no device. It can hold the public address the page gives for itself, except for a link in a locked folder (some older records still have it) and except when the address carries a sign-in word such as a token or key. The app asks for a record with a one-way code made from the address, so only somebody who already has that exact link can look it up. Nobody can browse or download the list; only the few administrators see it in their panel, to remove wrong or harmful records.',
      'Links with a password, token or key in the address, and private document sites, are never shared.'],
      items: [
        'Settings > Privacy & Security > "Share page details anonymously" turns sharing off completely, from then on. Linkivo asks once more before it is turned off, because sharing helps everyone and does not expose your links.',
        '"Include locked folders" decides whether page details of links in locked folders are shared too, never the folder, its name or you. When it is off, Linkivo asks again each time folder lock is set up or its code is changed, and you can allow or refuse.',
        'Details that were already shared can not be taken back, because they are not linked to you.'] },

    { id: 'services', h: 'Other services Linkivo talks to', p: [
      'Linkivo has no server of its own besides one Cloudflare Worker. To show information about a link it uses the services below. A service receives only what is listed in the last column, and it can see the network address of whoever makes the request.'],
      table: {
        head: ['Service', 'Used for', 'What it receives'],
        rows: [
          ['Google Firebase (Authentication), Google Hosting', 'Sign-in and serving the app.', 'Your email address, how you sign in, and the network address of each request.'],
          ['Cloudflare Workers (the Linkivo Worker)', 'Fetching page details, checking links, PIN and locked-folder sessions, account deletion, background jobs, profile photo upload.', 'The link address you ask about, your PIN or code when you enter it, and your sign-in token. Cloudflare also sees the request as any host does.'],
          ['The pages you save (the sites themselves)', 'The Worker opens a link\'s page to read its title, description and pictures; the dead-link check does the same.', 'A normal page request from the Worker, not from your device.'],
          ['Jina Reader, Dub, JSONLink, Microlink, AllOrigins, the Internet Archive (Wayback Machine)', 'Fallbacks when a page cannot be read directly. The Worker, and also your own browser (Dub, Jina Reader, AllOrigins), may ask them; this is always on. Your browser never sends them a link from a locked folder. The app itself asks Microlink only when you press its button for one link in the Details tab, or once when a saved video no longer plays and our server cannot read a new video address (never for a link in a locked folder).', 'The address of the link. Nothing else about you.'],
          ['oEmbed providers such as YouTube, Vimeo, Spotify, SoundCloud, TikTok, Reddit and X', 'Titles and thumbnails of videos, music and posts.', 'The address of the link, through the Worker.'],
          ['WordPress mShots and thum.io', 'Screenshots of a page shown as a picture in lists and in the preview. WordPress mShots is used by default; thum.io only when you press its button in the Screenshot tab.', 'The address of the page, requested from your browser, so they see your network address. You can switch pictures off in Settings.'],
          ['Google favicon service', 'The small site icon next to a link.', 'The site\'s domain name, from your browser.'],
          ['Supabase (database and file storage)', 'Keeping your account data, your profile photo and the shared page list.', 'Your folders, links, history, settings, profile and photo. To look a page up in the shared list, your device (guests too) sends only the one-way code of its address.'],
          ['Google Fonts and flagcdn.com', 'Fonts and small country flags.', 'A normal file request from your browser.'],
          ['Cloudflare Web Analytics (only when the owner switched it on)', 'Counting visits without cookies. It is loaded only when the first address of a visit has no link, folder or search text in it.', 'The page address (Cloudflare does not record search words in it; it can contain a random folder or link ID), your network address and browser type.'],
          ['Google Analytics (only when the owner switched it on)', 'Counting visits without cookies and without advertising features.', 'Only the kind of page (for example Library or a folder page), your network address and browser type. Never links, folder names, search words or your email.'],
          ['YouTube (privacy-enhanced mode)', 'The introduction video, only after you press play, and videos inside a preview.', 'Loaded only when you press play. YouTube then handles that request under its own policy.']] },
      p: ['Because these services are free and can change, the list is kept up to date with each release. Pictures and videos are never copied into Linkivo; only their addresses are kept.'] },

    { id: 'storage', h: 'Cookies and storage on your device', items: [
      'Linkivo does not set advertising or tracking cookies. Its optional visit statistics run without cookies; switch them off in Settings, Privacy & Security. A browser that asks not to be tracked is not counted.',
      'It uses your browser\'s storage to work: local storage for settings, IndexedDB for the cached library and unfinished jobs, and the service worker\'s cache for the app files, so the app opens quickly and can open offline.',
      'Firebase Authentication keeps your sign-in in the browser\'s storage so you stay signed in.',
      'Clearing your browser data removes all of this. For a guest that also removes the library.'] },

    { id: 'browser-history', h: 'Your browser\'s own history', p: [
      'Linkivo can only clear what Linkivo recorded: the History list in the app, which holds the links you opened in the preview, from Random or by a click, and the things you delete or export. When you open a link in the browser or in a new tab, the browser itself remembers that page. Linkivo cannot see or clear it. To remove it, clear it in your browser (and in your Google account, if that is switched on).',
      'The menu names below are the usual ones and can differ a little between versions.'], table: {
      head: ['Browser', 'How to remove the history of pages you visited'],
      rows: [
        ['Chrome (computer)', 'Press Ctrl+H (Cmd+Y on a Mac), tick the pages and press Delete. Or press Ctrl+Shift+Delete (Cmd+Shift+Delete), choose a time range, tick Browsing history and press Delete data.'],
        ['Chrome (Android, iPhone)', 'Menu (three dots) > History > Delete browsing data (or select single pages). Choose the time range and Browsing history.'],
        ['Edge', 'Press Ctrl+H, or Ctrl+Shift+Delete, choose the time range, tick Browsing history and press Clear now.'],
        ['Firefox', 'Press Ctrl+Shift+Delete (Cmd+Shift+Delete), choose the time range, tick Browsing & Download History and press OK. On a phone: Menu > History > Clear history.'],
        ['Safari (iPhone and iPad)', 'Settings > Apps > Safari (older versions: Settings > Safari) > Clear History and Website Data. To remove single pages open the Bookmarks / History view in Safari and swipe a page left.'],
        ['Safari (Mac)', 'Menu bar: History > Clear History, then choose the time range.'],
        ['Samsung Internet', 'Menu > History > Delete (all, or select single pages).'],
        ['Private or incognito windows', 'Do not keep a history in the browser. Linkivo\'s own History still records a link opened from Linkivo; clear it in the app.']] } },

    { id: 'google-activity', h: 'Google account activity and syncing', items: [
        'Google account: if you are signed in to Chrome or Google and Web & App Activity is on, pages may also be saved at myactivity.google.com. Open that page, pick the entries or choose Delete activity, and choose the time range. Turning the setting off there stops it from saving more.',
        'If you use Chrome sync, clearing the history on one device clears it on the others; a device that is offline updates when it is online again.',
        'Deleting your Linkivo account removes your Linkivo data. It does not remove anything from your browser or your Google account.'] },

    { id: 'keep', h: 'How long things are kept', table: {
      head: ['Thing', 'How long'],
      rows: [
        ['Deleted folders and links', 'In the Recycle Bin for 15 days, then removed for good. You can restore or empty it earlier.'],
        ['A deleted account', 'Marked as deleted and kept for 15 days so you can reactivate it. After that the sign-in and all of its data are removed for good.'],
        ['History', 'For the time you chose (off to 30 days). Older entries are removed when the app starts and when you open History.'],
        ['Finished background jobs', 'Removed on the server two days after they finish; the list in the app hides them after 24 hours.'],
        ['Signed-in devices', 'Until you remove them from the list or delete the account.'],
        ['A guest\'s library', 'Until the browser data is cleared or the guest data is moved into an account.']] } },

    { id: 'rights', h: 'Your choices and your control', items: [
      'Export: every folder and link, in the Linkivo backup format (which can be protected with a passphrase) or in PDF, Excel, CSV, JSON, text, Markdown, bookmarks HTML, printable HTML and OPML. Locked folders are never written into an export.',
      'Delete: single links and folders, the Recycle Bin, the history, and the device list entries.',
      'Delete the whole account: Settings > Account. You get a summary first, and 15 days to change your mind.',
      'Keep it local: leave History on this device, switch pictures and screenshots off, switch off remembered searches.',
      `Anything else, such as a copy of your data or a deletion you cannot do yourself: write to ${CONTACT}.`] },

    { id: 'children', h: 'Younger users', p: ['Linkivo is a general tool and does not ask for a date of birth to sign in. If you are young, ask a parent or guardian before you create an account. The profile birthday is optional and only shown on your own profile.'] },

    { id: 'changes', h: 'Changes to this page', p: [`This page describes the app as of ${LEGAL_UPDATED}. When Linkivo changes in a way that affects your data, this page is changed in the same release and the date above is updated.`] }
  ]
};

export const TERMS = {
  title: 'Terms of use',
  lead: 'The simple rules for using Linkivo. They are written in plain language and are not a lawyer\'s document.',
  summary: [
    'Linkivo is free and provided as it is, by one developer, on free hosting plans.',
    'Your links belong to you. You are responsible for what you save and for keeping a backup.',
    'Do not misuse the service or try to break it.',
    'You can stop at any time: export your data and delete your account.'
  ],
  sections: [
    { id: 'accept', h: 'Using Linkivo means you accept these terms', p: ['By opening or using Linkivo, as a guest or with an account, you agree to these terms and to the Privacy page. If you do not agree, please do not use it.'] },

    { id: 'service', h: 'What Linkivo is', p: ['Linkivo is a link manager that runs in the browser and can be installed as an app. It lets you save links in folders, import and export them, search, preview, rediscover and protect them. Linkivo stores addresses and details about pages. It does not host, copy or own the pages, pictures or videos that your links point to.'] },

    { id: 'free', h: 'Free, as it is, and not always available', items: [
      'Linkivo is free. There is no paid plan and no ads.',
      'It runs on the free plans of Firebase, Supabase and Cloudflare, which have limits and can change. The service can be slow, limited or unavailable, and some features (for example fetching titles for very many links) can stop when a free limit is reached.',
      'Linkivo is provided "as it is", without a promise that it will always work, be free of mistakes, or keep running. Features can change or be removed.'] },

    { id: 'account', h: 'Your account', items: [
      'Keep your sign-in, your PIN and your locked-folder code to yourself. What happens in your account with them is your responsibility.',
      'A forgotten app PIN can be reset after you sign in again; a guest who forgets the PIN has to erase the device data, because nobody else holds it. Linkivo cannot recover a lost backup passphrase.',
      'You can delete your account in Settings. It is kept for 15 days so that you can reactivate it, then removed for good.'] },

    { id: 'content', h: 'Your links and your data', items: [
      'You keep all rights to what you save. Linkivo only stores it to give you the service.',
      'You are responsible for the links you save and for how you use them. Do not use Linkivo to store or share anything illegal or that harms other people.',
      'Pages that a link opens belong to their owners. Their content, availability and rules are not controlled by Linkivo; some sites refuse to be shown inside another page.',
      'Titles, descriptions and pictures come from other services and the pages themselves and can be missing or wrong.'] },

    { id: 'backup', h: 'Backups are your responsibility', p: ['A guest\'s library lives only on one device. Even with an account, a mistake, a bug or a free-plan limit can lose data. Make a Linkivo backup now and then (the export popup has a reminder option). Linkivo is not responsible for data that is lost.'] },

    { id: 'use', h: 'Fair use', p: ['Please do not:'], items: [
      'try to reach other people\'s data, bypass the PIN, the locked folders or the database rules, or look for ways to break the service;',
      'send automated or very large numbers of requests, or use the Worker as a general-purpose proxy (it has limits per account and per network address on purpose);',
      'use Linkivo to send spam, to attack other sites, or to read pages you are not allowed to read;',
      'upload a profile photo that you have no right to use or that is harmful.'],
      },

    { id: 'ending', h: 'Ending access', p: ['You can stop using Linkivo at any time. Access can be limited or ended for someone who breaks these terms or puts the service or other people at risk. Because it is a small free project, the service itself can also be changed or closed; if that happens, export your data first, which you can do at any time.'] },

    { id: 'liability', h: 'Limits of responsibility', p: ['To the extent the law allows, the developer is not responsible for losses that come from using Linkivo or from not being able to use it, including lost data, lost links, or what other sites show. Nothing in these terms limits rights that the law gives you and that cannot be limited.'] },

    { id: 'privacy', h: 'Privacy', p: ['How data is handled is described on the Privacy page, which is part of these terms.'] },

    { id: 'changes', h: 'Changes to these terms', p: [`These terms are valid as of ${LEGAL_UPDATED}. If they change in a way that matters, the new text appears here with a new date; continuing to use Linkivo after that means you accept the new terms.`] },

    { id: 'contact', h: 'Contact', p: [`Questions about these terms: ${CONTACT}. Linkivo is made by Muhtasim Rahman (Turzo).`] }
  ]
};
