# Linkivo v2: Setup guide for the owner

Step-by-step actions only the owner can do. Console menus change over time: if a name below does not match what you see, look for the closest one and tell the AI.
**Golden rule:** never paste secrets (service-account JSON, `PIN_PEPPER`, tokens) into a chat, a file in this repo or a commit. They go only into the Cloudflare or Firebase consoles.

## A. Every version: extract, test, deploy

1. Extract the AI's zip into the project root (next to `.git`, `@ Versions`, `@ Extra files`). It contains the `@ Creator` folder too. Delete the files listed under "Removed files".
2. Test locally if you can (any static server on the project root, for example `npx serve .`), or deploy and test on the live URL.
3. Deploy hosting: `firebase deploy --only hosting`. If the version changed rules: `firebase deploy --only database`.
4. Commit with the text from `@ Creator/commits/v2.<minor>/vX.Y.Z-commit.txt`. Save the version zip into `@ Versions` (that folder is git-ignored and is not committed).
5. After deploying, hard-reload the site once; the new service worker then keeps the app current on its own.

## B. Firebase (first needed in v2.1.0)

1. **Reset the database.** Console > Build > Realtime Database > Data: delete the root node's data (no user data exists, v1 data is not used). Keep the same database instance (`linkivo-default-rtdb`).
2. **Rules.** (The rules file path contains a space and `@`: if `firebase deploy --only database` rejects it, tell the AI, there is a documented fallback in ARCHITECTURE section 12.) Deploy `@ Creator/rules/database.rules.json` with `firebase deploy --only database` (the path is set in `firebase.json`). You can also paste the file into Realtime Database > Rules. Use the Rules Playground to run the cases in `@ Creator/tests/rules-matrix.md`.
3. **Authentication.** Build > Authentication > Sign-in method: Google and Email/Password enabled. Settings > Authorized domains: add `linkivo.web.app`, `linkivo.firebaseapp.com`, and `localhost` for local testing (plus any custom domain).
4. **Google redirect URI.** If the AI tells you to switch `authDomain` to the hosting domain (for reliable sign-in on mobile), add `https://linkivo.web.app/__/auth/handler` to the authorized redirect URIs of the OAuth web client in Google Cloud Console > APIs and Services > Credentials.
5. **Restrict the API key.** Google Cloud Console > APIs and Services > Credentials > the browser API key: Application restrictions = Websites; add `https://linkivo.web.app/*`, `https://linkivo.firebaseapp.com/*`, `http://localhost/*`. The key is public by design; this limits abuse.
6. Optional later: App Check (reCAPTCHA v3) for extra abuse protection.

## C. Cloudflare Worker (first needed in v2.1.0)

1. Cloudflare dashboard > Workers & Pages > `linkivo` > Edit code. Replace everything with the content of `@ Creator/worker/worker.js`, then Deploy.
2. Open `https://linkivo.programs-turzo.workers.dev/health`: it must return the Worker version (2.2.2 from v2.2.2; it adds `/whoami`, which gives the approximate place of a device in Account > Logged-in devices. Older Workers still work, the place is just empty).
3. Redeploy the same way whenever a version changes `worker.js` (the AI tells you). Check it: Settings > Testing > Metadata service > Check must say "Online, version X, updated Y" with the same version and date as the top of `worker.js`; "Outdated" means the new file was not pasted (or Deploy was not pressed).
4. Cron triggers (v2.5.0): Worker > Settings > Triggers > Cron Triggers: add what the AI specifies (for example `* * * * *` for background jobs and `0 3 * * *` for the daily purge).
5. Free plan limits (CPU time, subrequests, requests per day) can return errors under heavy use. If you see Worker errors, tell the AI the message and the time.

## D. Secrets (first needed in v2.5.0)

Where: Cloudflare > Workers & Pages > `linkivo` > Settings > Variables and Secrets > Add > type **Secret**.

1. **`PIN_PEPPER`**: a long random string only the Worker knows. Generate one on your computer: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`, copy the output into the secret value. Never change it later unless you accept that all PINs must be reset.
2. **`FIREBASE_SERVICE_ACCOUNT`**: the service-account JSON (next section).
3. **`GAS_URL`** and **`GAS_KEY`** (optional, v2.6.1): the Apps Script reader, see section K1.
4. **`IMGBB_KEY`** (optional): profile photo upload.

The same table, with what needs each secret, stands at the top of `@ Creator/worker/worker.js`. A space or a new line around a pasted value is cut off by the Worker. After any change press **Deploy**, then run Settings > Testing > Metadata service > **Check** (as an admin): it tests every secret and says in words what is wrong.

### Getting the service account JSON
1. Firebase console > Project settings (gear icon) > **Service accounts** tab.
2. Click **Generate new private key** and confirm. A `.json` file downloads. This file is a master key to your project.
3. Open it in a text editor, select everything and copy it.
4. Paste it as the value of the Cloudflare secret `FIREBASE_SERVICE_ACCOUNT` and save/deploy.
5. Delete the downloaded file from your computer (and Downloads/trash) once the secret works. Do not email it, upload it, or put it in the project folder (`.gitignore` blocks `serviceAccount*.json` as a safety net).
6. If it ever leaks: Firebase/Google Cloud console > Service accounts > delete that key and generate a new one, then update the secret.

## E. If something fails

- Blank page after deploying: open the browser console (F12), copy the first red error and tell the AI. Check that `index.html` is the new one and hard-reload (Ctrl+Shift+R).
- "Permission denied" from the database: the rules deployed may not match the version; run `firebase deploy --only database` again and re-check.
- Worker CORS error: the page origin is not in the allow-list; tell the AI your exact URL.

## F. Deploy checklist (written for v2.1.0, valid for v2.1.2; the Worker code and the app both changed in v2.1.2)

1. **Database rules first.** Realtime Database > Data: delete the old data (nothing from v1 is used). Then `firebase deploy --only database`. If the CLI rejects the path `@ Creator/rules/database.rules.json`, tell the AI (fallback: ARCHITECTURE section 12, item 8). Then run the five Playground checks at the end of `@ Creator/tests/rules-matrix.md`.
2. **Worker.** Paste `@ Creator/worker/worker.js` (whole file) into Workers & Pages > `linkivo` > Edit code > Deploy. Open `https://linkivo.programs-turzo.workers.dev/health`: expect `{"ok":true,"version":"2.1.2",...}`. No secrets are needed yet.
3. **Authentication.** Authorized domains must include `linkivo.web.app`, `linkivo.firebaseapp.com`, `localhost`.
4. **Hosting.** `firebase deploy --only hosting`, then hard-reload (Ctrl+Shift+R). The old v1 or v2.0 service worker is replaced by the new one; the page reloads once by itself.
5. **First sign-in check.** If the app shows "Sign-in could not load", open the browser console (F12): the first red line tells whether the Firebase SDK URL (`https://www.gstatic.com/firebasejs/12.19.0/...`) failed. Send that line to the AI.
6. **Metadata check.** Settings > Advanced > Metadata tester > Load 25 sample URLs > Run test. Send the AI the summary line and any URL that failed unexpectedly (the last two sample URLs, localhost and 169.254.169.254, MUST fail with "blocked target").

## G. Email links on Linkivo's own page (optional, v2.2.2; skipped by the owner for now, the console refuses the address)
Firebase Console > Authentication > Templates > (Password reset) > edit > Customize action URL: `https://linkivo.web.app/auth/action`. Save. The app already has the page.
If the console answers "An error occurred updating action URL", check Authentication > Settings > Authorized domains (it must list `linkivo.web.app`) and type the address exactly; if it still fails, contact Firebase Support (the cause is not known). Nothing breaks without this step: Firebase's own page is used. A fully branded email arrives with v2.5.0 (Worker sends it).


## H. v2.3.0 deploy steps (owner)
1. Extract the zip into the project folder (delete nothing; no files were removed).
2. `firebase deploy --only database` (the rules gained one field, `linkMeta/<uid>/<id>/nf`) and `firebase deploy --only hosting`.
3. Cloudflare dashboard > Workers & Pages > your Worker > Edit code: replace everything with `@ Creator/worker/worker.js` (Worker 2.3.0 adds `POST /check`), then Deploy. Open `<worker-url>/health`: it must show `"version":"2.3.0"`. Without this step Preview and Search work, but "Check links" shows "The Cloudflare Worker is out of date".
4. Hard reload the app once (Ctrl+Shift+R) so the new service worker takes over. On Android, open the installed app once; the Share sheet lists Linkivo after the manifest refreshes (this can take a few minutes or a reinstall).

## I. v2.5.0 deploy steps (owner)
1. Secrets (done): `PIN_PEPPER` (a long random text; keep it, changing it later makes every existing PIN stop working and everyone must use Forgot PIN) and `FIREBASE_SERVICE_ACCOUNT` (the whole JSON). Both are type Secret in Cloudflare > Workers & Pages > linkivo > Settings > Variables and Secrets. Delete the downloaded `.json` afterwards; `.gitignore` also blocks `*firebase-adminsdk*.json`.
2. Cron (done): Worker > Settings > Triggers > Cron Triggers: `* * * * *`.
3. Paste `@ Creator/worker/worker.js` (it is one complete file) into the Worker editor, replace everything, Deploy.
4. Open `<your worker address>/health`: it must show `"version":"2.5.0"` and `"security":{"pepper":true,"serviceAccount":true}`. If a value is false, that secret name is missing or misspelled.
5. `firebase deploy --only hosting`. The database rules did not change in v2.5.0.
6. Hard reload twice (the service worker updates itself), then Settings > Security > App lock.

## J. v2.5.6 deploy steps and the default-settings node (owner)
1. `firebase deploy --only hosting,database` (the database rules CHANGED in v2.5.6: `users/<uid>/meta/purgeEpoch` may now be written by its own account, and the new node `appDefaults` is public to read and closed to every client write). If your project deploys rules another way, paste `@ Creator/rules/database.rules.json` into Firebase console > Realtime Database > Rules > Publish. The Worker did NOT change (still 2.5.4).
2. Hard reload twice (the service worker updates itself). The first start after the update does a one-time clean-up of this device's cache (needs a connection; with the app lock on it runs after the unlock).
3. Default settings from the database (optional). Firebase console > Realtime Database > Data. Add a node `appDefaults` and, under it, one child per setting: the NAME is the key from the table below, the VALUE is one of the listed values (true / false without quotes for switches; a number for the numeric options). Example: name `ui_theme`, value `dark`.
   - A person who has never changed that setting gets your value (guests too). A person who changed it keeps their own choice; a later change of your default never overrides it. Settings > Danger zone > reset settings brings back YOUR default.
   - New values reach an open app within about 30 minutes (or on the next start). Delete the child to go back to the built-in default.
   - Anything not in the table, and any value the setting does not have, is ignored by the app. Security, Account, Admin, Danger zone, App and Testing settings can not be set this way.
   - Only you can edit it (the console ignores the rules; no app user can write the node). An admin panel can write the same node later.

| Section | Name (key) | Setting | Allowed values | Built-in default |
|---|---|---|---|---|
| appearance | ui_theme | Theme | system, light, dark | system |
| appearance | ui_accent | Accent color | blue, emerald, violet, rose, amber, slate | blue |
| appearance | ui_fontSize | Text size | small, medium, large | medium |
| appearance | ui_density | Density | compact, comfortable | compact |
| appearance | ui_reduceMotion | Motion | system, reduce | system |
| appearance | ui_splash | Start animation | auto, full, short | auto |
| appearance | ui_thumbs | Show thumbnails in lists | true / false | true |
| behavior | ui_sidebarCollapsed | Collapse the sidebar | true / false | false |
| behavior | ui_hideBar | Hide bottom bar on scroll | true / false | true |
| behavior | toast_duration | Toast time | 1000, 2000, 2500, 3000, 3500, 4000, 5000, 10000 | 2000 |
| behavior | lib_clipboard | Look in the clipboard for links | true / false | true |
| library | lib_view | Library layout | grid, list | grid |
| library | lib_sort | Folder order | manual, name, recent, links | manual |
| library | folder_view | Link layout | list, grid | list |
| library | lib_openIn | Open links in | preview, tab | preview |
| library | lib_showUrl | Show the domain on links | true / false | true |
| library | lib_confirmDelete | Type the name to delete a folder with links | true / false | true |
| search | search_recent | Remember recent searches | true / false | true |
| search | search_pages | Find app pages and settings | true / false | true |
| random | random_mode | How links are picked | balanced, points, equal, underdog, fresh | balanced |
| random | random_avoid | Avoid links opened recently | off, 6h, 24h, 72h, 7d | 24h |
| random | random_skipDead | Skip links that look dead | true / false | true |
| random | random_remember | Remember my folders and filters | true / false | true |
| random | random_microlink | Use Microlink in Random | true / false | false |
| random | random_thum | Use thum.io in Random | true / false | false |
| preview | preview_defaultTab | Tab that opens first | last, page, photo, shot, video, pdf, details | last |
| preview | preview_related | Show related links | true / false | true |
| preview | meta_microlink | Use Microlink first | true / false | true |
| preview | preview_thum | Use thum.io for screenshots | true / false | true |
| preview | meta_browserFallback | Use extra metadata services from this device | true / false | true |
| history | history_where | Where history is kept | local, account | local |
| history | profile_thumbs | Show thumbnails in Profile | true / false | true |
| data | import_speed | Import speed | gentle, normal, fast | normal |
| data | import_skipIcons | Ignore favicons and icon files | true / false | true |
| data | import_keepAwake | Keep the screen on while importing | true / false | true |
| data | import_bare | Also find domains without https | true / false | false |
| data | import_dedupe | Skip links that are already saved | true / false | true |
| data | import_clean | Remove tracking parameters | true / false | false |
| data | import_enrich | Fetch titles after importing | true / false | true |
| data | import_autoClear | Auto delete recent imports | true / false | false |
| data | backup_remind | Backup reminder | off, 7, 14, 30 | 30 |

## K. v2.6.1 deploy steps (owner): Apps Script, the shared master list, new rules

Nothing here asks you to paste a secret into a chat. Console menus change over time: if a button is named differently, tell the AI what you see.

**K1. Apps Script (a second reader that uses Google's address)**
1. Open https://script.google.com signed in with the Google account that should own the reader. Click **New project**. Name it `Linkivo page reader`.
2. Delete the sample code. Paste the whole of `@ Creator/apps-script/Code.gs`. Press **Save**.
3. Create the key: on your computer run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and keep the line it prints (64 characters).
4. In the Apps Script editor open **Project Settings** (gear icon, left) > **Script properties** > **Add script property**. Name `GAS_KEY`, value = the key from step 3. **Save script properties**.
5. **Deploy** (top right) > **New deployment** > gear icon > **Web app**. Description `v2.6.1`. **Execute as: Me**. **Who has access: Anyone**. Press **Deploy**. Google asks you to **Authorize access**: choose your account; if it shows "Google hasn't verified this app", open **Advanced** > **Go to Linkivo page reader (unsafe)** > **Allow** (it is your own script; it only fetches web pages).
6. Copy the **Web app URL** (it ends with `/exec`).
7. Cloudflare > Workers & Pages > `linkivo` > **Settings** > **Variables and Secrets** > **Add**, type **Secret**: `GAS_URL` = the Web app URL (it must start with `https://script.google.com` and end with `/exec`; the `/dev` address does not work), then `GAS_KEY` = the same key as step 3. Press **Deploy**.
   Then check it: in the app, signed in as an admin, **Settings** > **Testing** > **Metadata service** > **Check**. The line **Apps Script** must say `Ready, script version 2.6.1`. Other answers name the fault (wrong key, old script, not public, wrong address).
8. Later, after any change of `Code.gs`: paste the new file, **Save**, then **Deploy** > **Manage deployments** > pencil > **Version: New version** > **Deploy**. The address stays the same. Saving alone does not change what the Web app runs; the Check shows the version that is really deployed.
- Limits (Google, checked 22 Nov 2026): URL Fetch calls 20,000 per day for a normal Google account, 6 minutes per run, 30 runs at the same time. Whether every address counts as one call is not confirmed **[verify]**.

**K2. Worker**: Cloudflare > `linkivo` > **Edit code**: replace everything with `@ Creator/worker/worker.js` (version 2.6.1) > **Deploy**. Open `https://<your worker>/health`: it must show `"version":"2.6.1"`, `"updated":"2026-11-26"` and `"engines":{"appsScript":true,"masterList":true}`. If `version` or `updated` is different, the old code is still live (paste again and press **Deploy**). (`FIREBASE_SERVICE_ACCOUNT` from section D must exist: the master list is written with it.) The page shows yes/no only. For the full test (does Google accept the keys, does the Apps Script answer) use **Settings** > **Testing** > **Metadata service** > **Check** as an admin; it never shows a secret value.

**K3. Database rules**: `firebase deploy --only database`. It adds the node `metaMaster` (readable one record at a time by a signed-in account, never listable, no client can write). Then in the console **Realtime Database > Rules > Rules Playground** repeat the cases in `@ Creator/tests/rules-matrix.md` section v2.6.1.

**K4. App**: `firebase deploy --only hosting`. Reload twice (the new service worker takes over on the second load).

**K5. First check**: Settings > Testing > Metadata tester > **Variety 50** > leave **Skip every cache** on > **Run test**. Then switch **Engines** to **Apps Script only** and run a few of your own addresses that Cloudflare could not read: they must come back with a title and a picture. Download the report and keep it for comparison.

**K6. Admin account**: the tester options are refused for everyone but admins (`admins/<uid>` = true in the database, set in the Firebase console).

## L. v2.6.2: sensitive-content lists in the Realtime Database (owner steps)
The app works with its built-in lists even if you do nothing. To add or change words and sites WITHOUT a new release, put them in the database:
1. Deploy the new rules first (`firebase deploy --only database`): they add `sensitiveLists`, `sensitiveSafe` and `sensitiveReports`.
2. Firebase console > Realtime Database > Data. Hover the root and choose the plus to add a child named `sensitiveLists` with any value, then save (this only creates the node).
3. Click the three-dot menu of THE `sensitiveLists` NODE (not the root: importing into the root would replace the whole database) > Import JSON > choose `@ Creator/data/sensitive-lists.json`. If the console shows a different menu name, look for "Import JSON" on that node. **[verify]**
4. To add more later: under `sensitiveLists/domains` or `sensitiveLists/words` add a child (key = the next number, value = the text). A leading `v:` marks violence, no prefix means adult. Apps refresh the lists at most every 12 hours.
5. Reports ("Not a sensitive URL") appear under `sensitiveReports/<key>`; the key is a one-way hash, so you see counts, not addresses. Only admins can read them. When 5 different people reported the same address it is added to `sensitiveSafe` by the app itself; you can add or delete a key there by hand any time.
The Worker was NOT changed in v2.6.2: nothing to paste into Cloudflare.

## M. v2.6.3: deploy steps and the report records (owner)

1. Extract the zip into the project folder, delete the files listed under "Removed files" in the commit file (none this time), then run `firebase deploy` (hosting and database rules). The Worker did not change (still 2.6.1), so nothing to paste into Cloudflare.
2. The new rules add three things (see `@ Creator/tests/rules-matrix.md`, rows H1 to H11): `sensitiveFeedback/<key>/<uid>` (one record per person and address: reason, message, cleaned address, time), `users/<uid>/sens/<key>` (a person's own blur choice for one link) and the right to withdraw a "not sensitive" vote (Undo report). If you use the Rules Playground, try H1, H4, H9 and H11.
3. Reading the reports (until an admin panel exists): Firebase console > Realtime Database > `sensitiveFeedback`. Each child is a short code made from the address (the same code as in `sensitiveReports`); under it, one child per account id with `t` (`s` = reported as sensitive, `n` = reported as not sensitive), `c` (reason: adult, violence, hate, mistake, news, safe, other), `o` (the person's own words for "other"), `m` (message), `u` (the cleaned address) and `ts` (time in ms). An admin account (a child under `admins/<uid>` = true) can read the whole list from the app's own code later; the console always can.
4. To add a link to the shared whitelist yourself after reviewing reports: set `sensitiveSafe/<key>` to `true` in the console (see section L). A report never changes what other people see by itself, except the existing five-votes rule for "not sensitive".
5. Hard reload once after deploying (the service worker takes the new version by itself, the page may need one reload).
