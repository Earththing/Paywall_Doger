# Paywall Dodger

Flags known paywall/ad-heavy sites with a red badge on the toolbar icon.
Click the icon on a flagged site to jump straight to its archive.ph
snapshot. On any other site, clicking the icon opens a small popup where
you can add the current site to the list or remove one.

Beyond the badge:

- **Link warnings.** Clicking a link into a flagged site pops a small
  dialog offering the archive.ph copy, the Wayback Machine copy, the
  original page, or backing out. Middle-click / Ctrl-click /
  `target="_blank"` links keep opening in a new tab, whichever option you
  pick. Links between pages of a site you're already on are left alone —
  the badge covers that.
- **Auto-archive mode.** Tick **auto** next to a site in the popup (or
  list it on the options page) and every visit or link click goes
  straight to the archive.ph copy — no badge, no dialog, no original
  page.
- **Right-click menu.** "Open archive.ph copy" and "Open Wayback Machine
  copy" on any link or page — works even for sites that aren't on the
  list, and opens in a new tab so you keep your place.
- **Options page** (popup footer link, or `chrome://extensions` →
  Details → Extension options) with bulk editing — one domain per line —
  plus JSON export and import of both lists.
- Lists live in `chrome.storage.sync`, so they follow your Chrome
  profile across machines. (Upgrading from 1.0? Your old local list is
  migrated automatically.)

## Install (unpacked, desktop Chrome)

1. Go to `chrome://extensions`
2. Toggle **Developer mode** on (top right)
3. Click **Load unpacked**
4. Select this `paywall-dodger` folder
5. Pin it to the toolbar (puzzle-piece icon → pin) so the badge is visible

## Test it

1. Visit `nytimes.com` — the icon should show a red `!` badge within a
   second or two
2. Click the icon — the tab should redirect to
   `archive.ph/<today's date>/https://www.nytimes.com`, which lands on
   the snapshot closest to today
3. Visit any non-flagged site (e.g. `wikipedia.org`) — clicking the icon
   should instead open the management popup
4. In the popup, click **Add this site to the list**, then switch back to
   that tab — the badge should turn red without a reload
5. From a Google/DuckDuckGo results page, click a link to a flagged site —
   the warning dialog should appear instead of the page loading. Note:
   tabs that were already open before you installed/reloaded the
   extension need a refresh before the link warning works there
6. Right-click any link → **Paywall Dodger** → **Open archive.ph copy** —
   an archive copy opens in a new tab next to the current one
7. In the popup, tick **auto** next to a site, then navigate to it — you
   should land on the archive copy without seeing the site at all
8. Open the options page (popup footer link), add a few domains to the
   flagged list, **Save**, then **Export…** — you get a
   `paywall-dodger-sites.json` you can **Import…** on another machine

## Known limitations

- **Desktop Chrome only.** Chrome for Android doesn't support extensions
  at all, so this won't do anything on your phone — that's what
  AdGuard Home is for on mobile.
- **archive.ph doesn't have a snapshot of every page.** If a site was
  never archived, or was just published, archive.ph will land on a
  "not found" or "submit for archiving" page instead of a working copy.
  It's a real limitation of the archive, not a bug here. The Wayback
  Machine button/menu item is the fallback for those cases.
- **archive.ph's index can be trolled.** People submit fake captures
  with forged future dates (nytimes.com has one stamped in 2030), which
  is why this extension asks for the snapshot *closest to today* rather
  than `/newest/`. If a page's only snapshot is a fake one, you'll still
  land on it — use the Wayback Machine instead for that page.
- The match is a plain hostname/subdomain check (e.g. adding
  `nytimes.com` also flags `www.nytimes.com` and `cooking.nytimes.com`).
  Good enough for this use case; not doing anything fancier than that.
- The link warning only sees ordinary `<a href>` clicks in the top-level
  page. Links inside iframes (embedded widgets), buttons that navigate
  via JavaScript, and pages opened from outside the browser aren't
  intercepted — though for auto-archive sites the background redirect
  catches those anyway.
- `chrome.storage.sync` has a ~100 KB quota — thousands of domains, so
  not a practical concern.

## Editing the starter list

The pre-loaded domains live in `background.js` as `DEFAULT_LIST`. That
array is only used to seed storage the very first time the lists are
created — after that, all edits live in `chrome.storage.sync` and persist
across reloads (an intentionally emptied list stays empty and won't be
re-seeded). The options page is the easiest place to bulk-edit or reset
things by hand.
