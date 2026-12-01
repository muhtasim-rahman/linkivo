# v2.6.5: work moved out of v2.6.4 (owner list, nothing dropped)

Owner decision (v2.6.4 chat): the v2.6.4 request list was too big for one chat. v2.6.4 got the small and important items plus everything shown in the owner's screenshots. EVERYTHING BELOW is still open and belongs to v2.6.5 (and, where noted, v2.6.6 if it does not fit). Start v2.6.5 with "Start v2.6.5", read this file, then build slice by slice. The owner wants a short progress message about every 10 percent of the work.

## Already done in v2.6.4 (do not redo; only verify on a device)
tooltip title removal; three-dot Points row height; profile slider edge fade; static page scrollbar flash + no bar in menus and the docs side column; "Use accent-based theme" checkbox (data-neutral); Enter to next field / main button (js/core/enter-next.js); collapsed sidebar: hover opens the account menu, click goes to Profile, ring alignment; Edit profile default ring/badge live preview and photo hover icon only; Profile ID hidden with eye + copy; History: one entry per link per 10 minutes, at most one write per minute; deleted links hidden from Recently opened; settings removed from the page (Motion, Sidebar collapse, Show thumbnails in profile, Random pick mode / avoid / skip dead; their code and keys stay, entries are `hidden`); Link layout above Folder order; Show points is public; gridCols default 2; toast close button with timer ring; admin-reset removed (Normal user ends at log out); developer buttons (Portfolio text, GitHub icon); Debug log writes route, Worker and job lines; reload/close warning while a job runs (js/core/leave-guard.js); /settings/<section> goes to /settings on refresh; pull-to-refresh about twice as long; double-tick Select all icon; floating Open in new tab is a switch (OFF); "Some sites do not allow..." note removed; Details rows without a value hidden; Menu settings card follows the accent; long-press (folder card = menu, link row = select, js/ui/long-press.js); ordinary text selectable on phones; keyboard focus ring only while the keyboard is used + inset ring (js/core/input-mode.js); folder picker has one hidden scroll area; popup keeps scroll at top when the keyboard opens; History hover colour on the whole row and blur judged with the live link; folder card three-dot/lock layout (--tab on the wrapper); "Advanced options" button in Import; "Add multiple links at once" button style; docs primary button contrast; ONE "Fetch details" item (runFetchDetails: refresh + dead-link check) replaces Check links / Fetch missing / Refresh in the selection menu and the folder menus; SEO: plain sitemap, sitemap/robots headers, rich home text; context split (CONTEXT-v2.x.md + CONTEXT-v2.0..2.6.md, old file frozen); commits in commits/v2.N/.

## v2.6.5 list

### A. Library and folder page
1. Phone Library grid view: a SMALL gap above and between folders (minimal, not large).
2. Folder page three-dot menu, exactly this order (delete everything else):
   Refresh / Random preview / Select multiple / --- / Rename folder (name only) / Fetch details / Add links here (opens the Import popup; the single "Add a link" popup is deleted, single links go through import) / --- / Export this folder / Delete / --- Folder settings.
   Wide screens: Add links, Random, Refresh and list/grid sit OUTSIDE the menu and are not repeated in it. Phones: only list/grid is outside; Random stays in the menu.
3. Library folder three-dot: remove "Select links". Folder page: remove list/grid from the menu (it is an outside icon).
4. Folder domain filter does not list many domains (find the cause, make the full list reachable).
5. Selection: Ctrl+C / Ctrl+X / Ctrl+V copies or moves the selected links to another folder (paste in the target folder page).
6. Mouse: hover on a link's thumbnail/favicon turns it into a checkbox; selecting one turns selection on for all rows; unselecting the last one turns it off (record: this reverses the v2.4.4 "no favicon trigger" rule; owner wants it again, mouse screens only).
7. PC: left-mouse drag rectangle selects several rows (like Windows Explorer) in folder, History, Recycle Bin.
8. Scroll-to-top floating button must NOT show in the first 700 px, then appear floating (today it only appears at the very bottom).
9. Multi-select actions show the current state: Unpin instead of Pin when all selected are pinned; same for Favourite, Read later.
10. After Move/Copy to another folder: close the selection and OPEN that target folder.
11. While selecting: header back, browser back, Esc and reload first ask a small confirmation before selection is dropped.
12. While selecting: the three-dot icon in the folder header is replaced by a "Close selection" icon (design one if none fits).
13. Duplicate scan: (a) folder three-dot option for that folder only; (b) a whole-library scan reachable from the Menu page on phones and from a visible place on PC. Same engine; the whole-library scan lets the person choose folders; keep: delete, auto-select best, keep-one rules.
14. Phone popups that focus an input and open the keyboard: when the popup is taller than the screen keep it scrolled to the top (v2.6.4 changed keyboard-safe.js: re-verify on a phone).

### B. Preview, Random and Details
15. Random page: changing a filter must only update the count, not re-render or glitch the whole random card.
16. Random preview: it scrolls even after zooming out; scrolling should only be needed when the device height is really small (normal preview is fine; add a sensible max-height).
17. Preview: where the site iframe is shown, zoom OUT inside the same area (bigger iframe width/height scaled down) when possible.
18. Random autoplay: one second after turning it on, the badge changes to show the timer started; make it show the timer from the first moment.
19. PC: the Hide/Show suggested links button is one row lower than the others; put it in the same row, left of the fullscreen button.
20. Suggested links: thumbnails when the setting is on; a button under the first 20 loads 20 more each time.
21. Phone Random page: when the bar appears while scrolling, add a 5 to 8 px gap above it.
22. PC: a button in normal and Random preview opens the preview in a NEW small browser window (window.open popup, no tabs/address bar like the Google sign-in window) showing only the preview full size; the main page shows a placeholder "Preview is open in another window" with Focus / Close / Bring back actions.
23. A photo or video URL with a file extension: the preview shows ONLY the Photo / Video tab (plus Details and Suggestions), not Site/Thumbnail, when the type is sure; Folder filters: photo only, video only, PDF (video via Microlink results, photo direct).
24. If a thumbnail image was extracted, never show the screenshot as the thumbnail.
25. Blur/unblur: put the toggle in the link three-dot menu; the Details tab blur buttons do nothing (fix); after "See anyway" in the preview the link blurs again on the next open until the person adds it to their whitelist (keep that rule, make the whitelist button work).
26. Microlink: remove the on/off option from preview and Random preview three-dot menus. Settings has the switch: ON = Microlink runs by itself when a preview opens and it was not used for that link before; OFF = the Details tab has a button "Extract URL with Microlink (n/25)". Same idea for the thumb.io button, which lives in the Screenshot tab.
27. ONE "Fetch details" button everywhere (preview, Random preview, single link three-dot, folder three-dot, selection menu); for a single URL / preview there is an option to use Microlink. The Details tab "Refresh details" button does not work: replace it.
28. Favourites folder: link three-dot shows "Show in folder"; from Random the open-folder jump scrolls to exactly that link and highlights it for 3 seconds.

### C. Jobs and import
29. Background jobs: Stop must act at once and show a loading state on the Stop button; a stopped job gets the note "Stopped by user"; show more details in a job's detail view where available.
30. Job progress bar rides with the bottom bar: when the bottom bar hides on scroll the progress bar moves down, when the bar returns it moves up (exact timing).
31. Import wording: "3125 links found. The import runs in the background: you can minimize it..." is misleading. Truth: nothing runs when the app is closed (the Worker hand-off code exists but no button uses it). Say "keep Linkivo open" wherever it matters (import saving, title fetching), explain it resumes next open, and say so only where the server really continues.
32. /import "Recent imports": 10 items, "Show more" adds 15; entries older than 3 days are removed automatically; only imports (with details), the rest is in Background jobs.
33. Import popup "Import into": folders use their own accent colour (check other pickers too).

### D. Lock, vault and account
34. One device ending its lock session locks another device: needs a per-device session (Worker: per-device entries with `exp` = max; rules still read `session/$uid/app/exp`). Design first, then build.
35. Unlock glitch (a short load after unlocking).
36. Phone app-lock keypad: keys much smaller, minimal.
37. Vault-unlock animation plays INSIDE a toast.
38. Account switch popup: the logged-in user's ring colour shows on every user; give the others one fixed neutral gray ring.
39. Delete account (phone): the buttons are icons only; use text buttons; step 2 and step 4: the four cross icons red.
40. Delete account and every forgot-password link: ask for confirmation after the click; after sending, a cooldown that grows with spam (maximum 3 days for extreme spam).
41. History "Local history" toggled to My account: merge the local entries into the account in the background.

### E. Settings, export, general
42. Settings Testing section: parts overflow on small screens; test results inside a 700 px tall box that can be resized from 200 px to unlimited.
43. Settings text audit: check every caption/description for stale facts from older versions.
44. Export popup: nicer overall design; the preview as exact as possible with a line/limit then "..."; Webpage and Print exports do not look right (fix styles); expanding one section collapses the others.
45. Recycle Bin: while selecting, the header "Empty recycle bin" is disabled; Restore selected and Restore all ask for confirmation; hold to select (like folder rows); trash and restore icons side by side WITHOUT confirmation but with an Undo toast; toast time: one item = the user's toast time, several = 5 s or the user's time, whichever is longer.
46. Toast timer: with the setting at 1 second the toast stays much longer; find why (the ring timer was added in v2.6.4).
47. Other accent-colour buttons that are hard to see (the docs primary button was fixed): audit all.
48. Navigation audit of popups and pages (the owner said back/close behaviour is sometimes not what is expected, no specifics: test every popup and page for back, Esc, header back).
49. Selection-time reload warning (v2.6.4 only warns while a job runs).
50. Docs/Privacy/Terms: update at v2.7.0 (owner), but keep docs-content.js true for every v2.6.5 feature.

### F. SEO (review result for the owner)
The Gemini text in the owner message is mostly wrong for this app: static HTML pages for /, /docs, /docs/*, /privacy, /terms already exist (gen-seo.mjs from index.html), noindex for private routes exists, JSON-LD is on the home page, icons are declared. v2.6.4 changed: plain sitemap without the image extension, headers for sitemap.xml and robots.txt, a long home page text with every guide linked. The real cause of "Sitemap could not be read" cannot be tested from the sandbox (no access to linkivo.web.app). After deploy the owner checks: open https://linkivo.web.app/sitemap.xml in a private window, then Search Console > Sitemaps > resubmit "sitemap.xml" (property must be https://linkivo.web.app/ URL prefix); a "could not be read" status often clears after a day or two; use URL Inspection on /docs to test live fetch.

## For v2.7.0 (owner plan, not part of v2.6.x)
Admin panel; move user data that does not need Realtime Database to Supabase (Realtime Database keeps only a small part); docs, privacy and terms updated then. The owner has linkivo-rtdb-schema.json (36 KB schema of the current RTDB) for that chat.

## Notes carried over
- The owner's question about the background: answered in the v2.6.4 chat (see item 31).
- v2.6.4 kept `runFetchMissing`, `runRefreshDetails`, `runCheck` in the code (Details tab and tests use them).
- Tests: install jsdom OUTSIDE the project (`npm install jsdom` in /home/claude/testdeps) and run with `JSDOM_PATH=/home/claude/testdeps/node_modules`.
