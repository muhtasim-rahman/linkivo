# Privacy rules and repository clean-up record

Read this before writing ANY text, code, test fixture, document or commit message for Linkivo. It combines the owner's private clean-up notes and the `linkivo` clean-up log into one public-safe guide.
It deliberately contains **no personal value**: only the kinds of information that must never appear and the placeholder to use instead.

## 1. Rules for the AI agent (hard rules)

| Never write | Write this instead |
| :--- | :--- |
| A real phone number, in any format | `+8801000000000` (or `01000000000` / `8801000000000` to match the original format) |
| A personal WhatsApp link (a `wa.link` short link, a `wa.me` link that ends in a number, or an `api.whatsapp.com` send link with a phone parameter) | nothing: leave the link out |
| A street address, house name, post code, plus code, map pin or coordinates of the owner's home | `Nilphamari, Bangladesh` (no street, no post code) |
| The college with a street line | `Saidpur Govt. Science College, Nilphamari` |
| A Google Maps "home" embed or a new map pin | the existing Nilphamari city embed that the site already uses; never create a pin |
| A personal e-mail address in code, tests, docs or comments | fixtures: `sampleuser9@gmail.com`, masked `sa*****9@gmail.com`, `demo.user99@gmail.com`, masked `de******99@gmail.com` and `de*****9@gmail.com`. Real contact addresses that may appear: the project mailbox (`linkivo.web@gmail.com`) and the public developer address used as the git author (`mdturzo.dev@gmail.com`). |
| A local file path, a PC or user name, a Windows `.lnk` shortcut | a neutral path such as `D:\project` or no path at all |
| A key, token, password, service-account JSON, PIN pepper or any secret | never in chat, files or commits: they go only into the Cloudflare / Firebase consoles (see `docs/SETUP-GUIDE.md`) |
| Picture metadata (EXIF, XMP, IPTC, comments) | strip it losslessly before a picture is added to `assets/` |
| The old website address of the portfolio | `https://mdturzo.web.app` |

If you meet an old private value anywhere (a file, an attachment, the owner's message), do **not** repeat it, not even to say it is wrong: replace it with the placeholder, and tell the owner only the category ("a phone number was found in X").

## 2. Public identity that may appear

Names `Muhtasim Rahman` and `Turzo`; the GitHub account `muhtasim-rahman` (`https://github.com/muhtasim-rahman`; an older `programs-turzo` account name must always become `muhtasim-rahman`);
the portfolio `https://mdturzo.web.app`; the public profile handles `mdturzo999` (Facebook, Instagram, Threads, X, LinkedIn, YouTube `@mdturzo999`), YouTube personal `@mdturzo`, TikTok `@mdturzo16`; the Facebook page `https://facebook.com/mdturzo.fb` when a "FB Page" is meant.
Nothing else about the owner is public.

## 3. What the repository clean-up did (2026-12-03, Bangladesh time)

The owner rewrote the history of every GitHub repository with `git-filter-repo` (all branches and tags; every original author and committer date kept).

- **Phase 1, commit metadata:** old author / committer e-mail addresses were replaced by the developer address; the GitHub `noreply` address was left alone.
- **Phase 2, file contents:** phone numbers, WhatsApp links, home address, map embeds, e-mails, keys and other personal values were replaced with the placeholders above; image metadata was removed losslessly; Windows `.lnk` files were deleted from the whole history.
- **This repository (`linkivo`):** 46 commits on `main`, no tags. The test fixtures got the safe e-mails of section 1 (65 files changed), the old portfolio address became `mdturzo.web.app`. Two large local-only folders were removed from the history to shrink it:
  `@ Versions/` (31 old ZIP archives) and `@ Creator/reference/Linkivo images/` (artwork). The pack size fell from 33.63 MiB to 5.36 MiB (about 84 percent). `@ Creator/tests/v254.test.mjs` now checks two production assets (`assets/icons/icon-512.png`, `assets/social/og-overview.jpg`) instead of the removed artwork.
  The "Sensitive content blur" lists (`js/core/sensitive-seed.js`) and their tests (`v261`, `v262`) are part of the app and were kept.

### Commit footer symbols (added to the rewritten history by the owner's script; the build agent does not add them to its commit text)

| Symbol | Meaning |
| :---: | :--- |
| `*` | Phase 1: the `programs.*` address in commit metadata cleaned (date only) |
| `~` | Phase 1: other Gmail addresses in commit metadata cleaned (date only) |
| `+` | Phase 2: phone number or WhatsApp link cleaned in files |
| `!` | Phase 2: home address or map pin cleaned in files |
| `@` | Phase 2: e-mail or other personal information cleaned in files |
| `$` | Phase 2: key, token or other secret cleaned in files |
| `#` | Phase 2: other change (for example picture metadata) |
| `-` | a large unused folder removed from history (the commit also carries a `NOTE:` line) |

Format: `[symbol] YYYY-MM-DD` for Phase 1, `[symbol] YYYY-MM-DD_HH:MM` for Phase 2 (Bangladesh time, 24 hours).

## 4. Folders that are local only

`@ Versions/`, `@ Extra files/` and `@ Test/` live on the owner's computer only. They are never pushed, never shipped, never scanned by `check.mjs` and never packed by `pack.sh`. The original artwork also stays local (see `STRUCTURE.md`).

## 5. Checks

- `node "@ Creator/tools/check.mjs"` has a privacy scan (section 12 of the tool): it fails on a phone number with a country or trunk prefix (except the placeholder), a personal WhatsApp link and a Gmail address that is not on the allowed list. It scans this file too. A failure is never "fixed" by editing the scan: remove or replace the value.
- Before delivery, read the diff of every file you wrote for the kinds of information in section 1.
