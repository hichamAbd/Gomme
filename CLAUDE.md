# Gomme: notes for future sessions

## What it is

A personal Chrome extension (Manifest V3) that hides chosen parts of websites. YouTube has ready-made switches; every other site is point and click. The owner is not a developer: write to him in short, plain messages. The interface is in English.

## Decisions already made (do not ask again)

- **Look: "Eraser".** Squared paper, ink blue, a pink and blue eraser as the switch (a pencil line that the eraser takes away). Bitter for titles, Fira Sans for the rest. Light and dark follow the computer. Tokens are in `extension/ui.css`.
- **Bringing things back:** one click, for 10 minutes, one thing or everything; then it hides again by itself. Switching a rule off brings it back for good.
- **YouTube, on from the first day:** shorts, games, menu, sponsored, side, end, comments, extras, scroll. **Off from the first day:** home (he did not ask for it) and autoplay.
- **Endless scroll:** real pages, Previous and Next, one YouTube batch per page. A page replaces the one before.
- **A Short's link** opens in the normal player.
- **Only YouTube has ready-made switches for now.** He said he would think about other sites later.
- **Saving:** on the PC, plus a copy on his home server. Not on GitHub, not through his Google account. **No password on the backup**: he asked for that, so the copy is readable on his home network. Version 1 had one; `backup.js` still opens those old copies where the key exists.
- **Leave no history:** a switch per site (`forget`, the time it was switched on). Only pages visited since then go by themselves; older ones go when he clicks "Delete them for good". Covers everything under the site (auth.example.org for example.org). Pausing a site pauses hiding only, never this. Cookies are never touched.
- **Ads inside videos** are not touched.

## How it is made

No build step, classic scripts (content scripts cannot be modules).

| File | Job |
|---|---|
| `extension/common.js` | What is stored, the YouTube switches, what is hidden right now. Loaded everywhere. |
| `extension/content/apply.js` | On each site: hides the picks, passes the switches to YouTube's part. |
| `extension/content/youtube.css` | What each YouTube switch hides. **Fix a broken switch here first.** |
| `extension/content/youtube.js` | Shorts redirect, wide video, autoplay, pages (`LISTS`, `Pager`). |
| `extension/content/youtube-main.js` | Runs in YouTube's page to recognise extra buttons by their icon name. |
| `extension/content/picker.js` | Point and click, and the choice of a selector that lasts. |
| `extension/background.js` | Permissions, registering sites, backup timing. |
| `extension/backup.js` | The server's protocol. |
| `extension/trace.js` | The "Leave no history" line, in the panel and in My sites. |
| `extension/update.js` | Check for updates: rewrites the folder Chrome loaded Gomme from. |
| `server/` | The backup program for his home server, with its own README. |
| `index.html`, `page.*` | The install page. |

- YouTube rules must not depend on words on the page: his YouTube is in French. Use addresses, element names, icon names.
- Chrome gives permission site by site (`optional_host_permissions`). Keep it that way.
- `key` in the manifest fixes the extension's identity, so his list survives a move of the folder. Never change it.
- `history`, `sessions` and `tabs` are optional permissions, asked the first time "Leave no history" is used and given back when no site uses it.
- "Recently closed" only forgets a page when that page leaves the history, so `cleanClosed` in `background.js` puts it back for an instant and removes it again.
- A list from the backup is not trusted: it goes through `cleanSites`, and a selector must pass `isSelector`.
- He may use Brave. There, "Update" needs the flag "File System Access API". A session linked to his PC can also copy `extension/` into the folder he loaded it from.
- After a change of what is stored, old lists and old backups must still open (`v: 1` in a backup).

## House rules

- No tracking, no accounts, no outside server. Fonts and icons stay in the repo.
- The repo is public: nothing personal in the code, the examples or the commit messages, including his server's address.
- Version: a whole number in `extension/manifest.json`, up by one with every change.

## To change it

1. Make the change. To see YouTube's real page, use the browser in the Claude app: the workspace cannot reach YouTube. Copy new page shapes into `tests/fake.mjs`. The browser's own permission question cannot be answered in `tests/run.mjs`: after a change to permissions, run the unmodified extension in a visible window (Xvfb) and click it.
2. Raise `version` in `extension/manifest.json`.
3. `node tests/run.mjs` (a real Chromium, stand-in sites, a real copy of the server program). `node tests/icons.mjs` if an icon changed.
4. `node tools/release.mjs "One plain line on what's new."` writes `version.json` and `Gomme.zip`. Without it, Check for updates sees nothing, or refuses the files.
5. Commit and push to `gh-pages`.

If only `server/` changed, he has to run the install message again: see `server/README.md`, last line.

## How it is published

Single branch `gh-pages`. Push straight to it: the owner has given standing permission. Live at https://hichamabd.github.io/Gomme/. Before saying it is live, check the latest "pages build and deployment" run (`gh api repos/hichamAbd/Gomme/actions/runs`). It is on his Shelf (repo `hichamAbd/Shelf`), kind "Chrome".
