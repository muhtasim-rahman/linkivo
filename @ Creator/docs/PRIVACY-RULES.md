# Privacy rules for this repository (v2.6.7)

Purpose: the repository is public. This note tells every AI agent and the owner what must never appear in a file, a test, a commit message or a context entry, and how the repository was cleaned.
It lists **rules and categories only, never the real private values** (a list of them would be a leak itself).

## 1. Never write these into any file, test, doc, comment or commit text

| Category | Rule |
|---|---|
| Personal e-mail addresses | Use only the app contact `linkivo.web@gmail.com` (public, in `app.json`). Tests and fixtures use the sample addresses in section 3. |
| Phone numbers and chat links | Never. If a test needs a number, use an obviously fake one (`+8801000000000`). |
| Home address, house photos, map pins or coordinates | Never. The only place line allowed is the public one: `Nilphamari, Bangladesh`. The school line is `Saidpur Govt. Science College, Nilphamari`. |
| Keys, tokens, passwords, service-account JSON, the PIN pepper, any Supabase key | Never. They live only in the Cloudflare, Firebase or Supabase consoles. |
| Local computer paths, PC names, Windows shortcut (`.lnk`) files | Never. |
| Image metadata (EXIF, XMP, IPTC, comments) | Every image added to the repository must be stripped first. |
| Old portfolio address | Use `https://mdturzo.web.app` (not the old builder address). |

Public values that are fine to use: developer name `Muhtasim Rahman` / `Turzo`, GitHub `https://github.com/muhtasim-rahman`, portfolio `https://mdturzo.web.app`, the app `https://linkivo.web.app`, the contact above.

## 2. What was cleaned (2026-12-03, git-filter-repo, all branches and tags)

| Item | Result |
|---|---|
| Repository size | about 34 MiB down to about 5 MiB |
| Removed from history | `@ Versions/` (old release zips) and `@ Creator/reference/Linkivo images/` (old marketing images) |
| Replaced everywhere | personal e-mails in fixtures, old portfolio address, phone and address lines |
| Kept as is | author and committer dates of every commit, the public developer name, the sensitive-content word list used by the Blur feature |

Consequences for builds from now on:

- Zips never contain `@ Versions`, `@ Extra files` or `@ Test` (`@ Creator/tools/pack.sh` prunes them; `.gitignore` lists them). Do not add large image folders back; keep only the production assets under `assets/`.
- Tests that need pictures use `assets/icons/icon-512.png` and `assets/social/og-overview.jpg`.
- Version zips stay lean: no old archives, no raw artwork.

## 3. Sample values for tests and fixtures

| Use | Value |
|---|---|
| Sample account e-mail | `sampleuser9@gmail.com` (masked form `sa*****9@gmail.com`) |
| Second sample e-mail | `demo.user99@gmail.com` (masked forms `de******99@gmail.com`, `de*****9@gmail.com`) |
| Fake phone | `+8801000000000` |

## 4. Checks before every delivery

1. Search the project for e-mail addresses, phone numbers, long digit runs and `@gmail.com`: only the contact address and the samples above may appear.
2. `node "@ Creator/tools/check.mjs"` must show 0 errors.
3. Never print or ask for secrets in the chat.
