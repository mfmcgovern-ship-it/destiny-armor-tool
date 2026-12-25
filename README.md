# Destiny Armor Tool

A static web page that signs in with Bungie and reads your Destiny 2 gear in the browser:

- **Armor audit**: same-roll duplicates, old exotics you also own at Tier 4/5, Tier 1–3
  legendaries, and pieces whose archetype doesn't suit their set bonus or exotic perk (when you keep a
  copy that does). Tick which reasons to mark for deletion and untick pieces to keep; the choice is
  remembered, and the marked pieces come with a one-click DIM search. It also lists set pieces and
  exotics where none of your copies has a suitable archetype. Which stats each set and exotic uses is
  kept by hand in `site/js/fit.js`; anything not listed there isn't checked.
- **Weapon audit** compares the current and best light.gg ranks with separate PvE and PvP
  trait matches from [Voltron](https://github.com/48klocs/dim-wish-list-sources). See setup below.
- **Optimize weapons** lists copies that can reach your minimum keep grade by switching perks and shows the changes.
- **Build planner**: paste a build (copied from Mobalytics or any guide, or typed item names). It finds
  your closest gear for each slot, fills in the subclass, makes a DIM link, and lists what to farm with
  Bungie's "where it drops" text. Tick the armor archetypes you want and it picks those pieces first;
  each piece shows its archetype and base stats, with the totals for the whole set.
  Matching runs in the browser; nothing is fetched from build sites.
- **Armor** and **Weapons**: searchable, sortable lists with base stats, archetypes, sets and perks.
- **Loadout**: pick armor and weapons, include your equipped subclass setup, and open it in DIM.
- **Shaders & ornaments**: what you own, searchable ("frost", "winter"…).

Nothing in your account is changed; the page only reads. There is no server: the page talks to
Bungie directly and your sign-in stays in your browser (it expires after an hour).
Try it without signing in at `?demo`.

## How it's built

- `site/` is the whole website (plain HTML, CSS and JavaScript modules).
- `scripts/build_manifest.py` downloads Bungie's public item database (~200 MB) and trims it to
  `site/data/manifest.json` (~3 MB). The GitHub workflow runs it on every push and daily.
- `scripts/build_wishlist.py` downloads the Voltron roll list (~30 MB) and trims it to the trait
  perks per weapon in `site/data/wishlist.json` (~0.2 MB). Also run by the workflow.
- `scripts/make_demo.py` builds the sample account used by `?demo`.

## One-time setup

1. **GitHub**: in the repository's *Settings → Pages*, *Source* is **GitHub Actions** (already set).
   The site is at <https://mfmcgovern-ship-it.github.io/destiny-armor-tool/>.
2. **Bungie**: at <https://www.bungie.net/en/Application>, create an app for the site:
   - OAuth Client Type: **Public**
   - Redirect URL: the site address, e.g. `https://mfmcgovern-ship-it.github.io/destiny-armor-tool/`
   - Origin Header: `https://mfmcgovern-ship-it.github.io`
   - Scopes: **Read your Destiny 2 information** and (to enable gear actions) **Move or equip Destiny items**
3. Put that app's **API key** and **OAuth client_id** in `site/config.js` and commit.
   Both are meant to be public in a browser app; the Origin Header limits where the key works.

## Running it locally

```sh
python scripts/build_manifest.py site/data/manifest.json
python scripts/build_wishlist.py
python -m http.server 8765 --directory site
```

Then open <http://localhost:8765/?demo>. Signing in only works on the address registered as the
Bungie app's Redirect URL.

## Importing light.gg popularity

In Weapon audit, drag **Export light.gg ranks** to a desktop browser's bookmarks bar.
Open [Roll Appraiser](https://www.light.gg/god-roll/roll-appraiser/) in that browser,
let the inventory load and dismiss tips. Use English, default weapon type grouping
and clear filters for the whole inventory. Click the bookmark once. Keep the tab active
and leave it alone until it downloads JSON. You can also filter to a few weapons for a test.
The helper visits rendered cards and reads Overall and Best Available Rank. Without
a higher option, the current grade is used. It previews Higher Rank to identify the
target perks, reverts the preview and never clicks Apply. This is an unofficial
UI integration. Browser restrictions or layout changes can block it. If interrupted,
close any preview without applying it, refresh and retry.

Import the JSON in Weapon audit. Keep the file private. It includes instance IDs,
weapon hashes, grades and perk IDs. No login credentials are collected. Each import
replaces the account's local snapshot, including partial exports. Filtered, unranked,
unmatched and expired rows do not qualify for cleanup. Refresh Bungie and re-export
after changes. The seven-day expiry is a local precaution, not a live synchronization.

Voltron's own recommendations are positive evidence. The app's S/A/B/F mapping
only describes matches to two traits for the same edition. A missing pair does not
establish poor quality. Weapon audit uses the best available light.gg grade.
The default minimum is A. Review A− and consider B+ or lower for dismantling.
Changing the minimum also moves Review to the grade immediately below it and
clears selections. The browser remembers the minimum per account. A Voltron
S/A in either mode protects the copy even when light.gg ranks it lower.
Missing Voltron grades are neutral. Missing or expired light.gg ranks never
qualify for cleanup. Locked, equipped, crafted and exotic copies remain protected.
An S or S+ best rank makes unprotected A and A+ rolls of the same weapon hash
candidates even if Voltron recommends them. The decision shows the stronger
copy and any grade change required to reach its best rank. S− does not trigger
this rule. Use the Decision menu on any unprotected row to choose Keep, Review or Discard, or select visible weapons and use the bulk decision buttons. Reset to automatic removes the override. Decisions are saved by full instance ID per account in this browser, survive new rank imports and audits, and never change gear. Discard requires a current matched rank and moves the roll to Candidates, even if an automatic perk rule would retain it. Protected gear cannot be manually discarded. Older pending manual Review/Discard items remain in the weekly view. Select the resulting candidates and review the safeguarded search in refreshed DIM. The app never dismantles gear.

Run `node tests/ranks.mjs`, `node tests/rank-ui.mjs` and `node tests/audit.mjs` with Node 24.

### Intelligent legendary armor cleanup
Start with exact duplicates, lower tiers, then Dismantle candidates. Recommendations compare the full inventory, not just the visible filters. Tier 4/5 legendary pieces may be candidates only when an owned, retained same-class, same-slot, same-set roll at equal or higher tier is a fitting alternative or preserves every base stat and tuning option of the same archetype. Named saved build priorities, unique raid-source archetypes, two main PvP stats, useful third stats/tuning and uncovered set slots remain Keep. Weekly exotic-guide stat demand is a tie-break within suitable alternatives, not evidence of legendary set usage. Unknown set fit retains the option; incomplete tuning or unavailable Bungie loadout data sends an otherwise clear candidate to Review. The algorithm protects equipped, locked, masterworked, current tool loadouts, saved wishlist and known in-game loadout pieces. DIM's own loadouts are excluded by the final DIM search, which also excludes masterworked, equipped and locked armor. Select visible candidates in bulk or individually; review exceptions manually. No gear is dismantled by the app.

### Item inspector and transfers
Click a weapon or armor name in the audit, inventories, build planner, collection or masterwork views to open its item details. The inspector shows roll and audit details, alternate copies and gear actions. Select items in an audit or the inventory Move column to transfer a batch. Choose the destination and confirm; moves between characters go via the vault. The app checks the current inventory, class, slot capacity, and equipped status. It never automatically swaps or equips a weapon to move it. Explicit equip and lock actions are separate. An interrupted transfer may leave an item in the vault; review the per-item results and refresh before retrying. No gear is deleted. Demo mode is read-only. To enable actions, open your Bungie application settings, add **Move or equip Destiny items**, save, and sign out/in to reauthorize. The app does not ask for credentials and does not need a client secret. Existing read-only tokens can continue to inspect and audit.

### Automatic inventory refresh
The signed-in tool checks inventory automatically on a visible, idle tab. Auto refresh defaults to 30 seconds; select 15, 30, 45, 60 or 120 seconds next to Refresh inventory. The selection is saved locally per Bungie account. An unchanged or older Bungie generation timestamp triggers up to two 10-second read-only retries (one shared budget), then the normal interval resumes. Older snapshots are rejected without replacing the last confirmed inventory. API failures, invalid generation timestamps and conflicting same-time snapshots back off for at least 60 seconds. Transfer preflight and journal verification keep their original freshness checks and retry behavior. Automatic refresh defers while selecting items, editing fields, managing gear or viewing an item inspector, and while the tab is hidden. Returning to the tab can trigger a refresh if enough time has elapsed. The last-checked time is separate from Bungie's snapshot timestamp. Neither a cached snapshot nor a targeted endpoint report is sufficient to clear an outstanding transfer journal.
