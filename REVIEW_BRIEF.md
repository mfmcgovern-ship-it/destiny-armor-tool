# Review brief: Destiny Armor Tool

Please review this app's **behaviour, UI and code**. It was built quickly over several sessions by
another AI assistant; nobody else has reviewed it. Report problems ranked by severity, with file and
line, and say how you'd fix each. Don't rewrite the app wholesale.

- **Live site:** https://mfmcgovern-ship-it.github.io/destiny-armor-tool/
- **Try it without signing in:** https://mfmcgovern-ship-it.github.io/destiny-armor-tool/?demo
- **Repo:** https://github.com/mfmcgovern-ship-it/destiny-armor-tool (public, branch `main`)

## What it is

A static, server-less web page for Destiny 2 players. You sign in with Bungie (OAuth); the page reads
your vault and characters in the browser and helps you decide what gear to delete and how to build
loadouts. It **only reads**: nothing in the account is ever changed. Actions happen in DIM (Destiny
Item Manager) through search strings and loadout links the page generates.

It's used by one player with a large collection (about 780 armor pieces, hundreds of weapons), so
performance on big inventories matters more than on the 17-piece demo.

## Features (tabs)

| Tab | What it does |
|---|---|
| **Armor audit** | Marks armor that's safe to delete, for four reasons the user ticks: same-roll duplicates; Tier 1–3 legendaries; old (Tier 0) exotics when a Tier 4/5 copy is owned; and **archetype misfits** (the piece's archetype doesn't raise stats its set bonus or exotic perk uses, and a suitable copy of the same piece is kept). Per-row tick boxes to keep items, Tick all / Untick all, a summary, a "Worth farming again" list, and **Copy DIM search** (`id:` search of the ticked items). Choices persist in localStorage. |
| **Weapon audit** | Grades every weapon S/A/B/F against the community Voltron wish list (trait perks only, counting every perk a copy can switch to; better of PvE/PvP). User ticks which grades (and duplicates) to mark; same per-row ticks and DIM search. |
| **Armor / Weapons** | Searchable, sortable tables. Armor shows base stats (mods, masterwork and tuning subtracted), archetype, set, and a **Fit** column. |
| **Build planner** | The user pastes a build copied from a guide site (e.g. Mobalytics) or typed names. It recognises subclass, abilities, aspects, fragments, exotic, armor sets, weapons and perks, archetypes and stat priority; matches them against the user's gear; shows per-slot armor (archetype, six base stats, totals row) and weapons; builds a DIM loadout link including subclass socket overrides; and lists a **To get** list with Bungie's drop-source text. Archetype tick boxes make it prefer pieces with those archetypes. Clear button resets everything. **It never fetches build sites**; the user pastes text. |
| **Loadout** | Hand-pick armor/weapons with + buttons, optionally include the equipped subclass, open in DIM. |
| **Shaders & ornaments** | Owned cosmetics, searchable. |

## How it's built

```
site/                     the whole website (plain HTML, CSS, ES modules; no framework, no bundler)
  index.html              all tabs' markup
  style.css               dark theme
  config.js               public Bungie API key + OAuth client_id (public by design; Origin Header limits it)
  js/bungie.js            OAuth sign-in (state check, token in localStorage, ~1 hour expiry), API calls, profile load
  js/analysis.js          parseProfile (profile + manifest -> armor/weapons/subclasses), armor discard picks,
                          archetype-fit picks and re-farm list, weapon grading, duplicates, DIM search + loadout links, cosmetics
  js/fit.js               hand-kept tables: archetype -> [primary, secondary] stat; set name / exotic name -> stats its perks use
  js/planner.js           Build planner: name index, paste parser, class/subclass guessing, slot matching, stat totals, To get list
  js/app.js               UI: rendering, sortable tables, tick boxes, settings persistence, event wiring
  data/manifest.json      trimmed Bungie manifest (built in CI, ~3 MB)
  data/wishlist.json      trimmed Voltron roll list (built in CI)
  data/demo-profile.json  made-up account for ?demo
scripts/
  build_manifest.py       downloads Bungie's manifest (~200 MB) and trims it
  build_wishlist.py       downloads the Voltron list and trims it to trait perks per weapon
  make_demo.py            builds demo-profile.json from real item hashes
.github/workflows/pages.yml  on push, daily cron and manual: build data, stamp ?v=<run_id> on all
                             file links (cache-busting), deploy to GitHub Pages
```

Trimmed manifest shape (single-letter keys to save space):
- `items[hash]`: n name, t itemType, tn type name, r tier (5 legendary, 6 exotic), b bucket, i icon,
  c class (0 Titan, 1 Hunter, 2 Warlock, 3 any), st subtype (26–30 armor slots), set, e element,
  a ammo, col collectible, src drop source text, sk subclass socket default plugs
- `plugs[hash]`: n, c plug category, tn, s stats, d description. Armor archetypes have `c = "armor_archetypes"`.
- `sets[hash]`: n name, p [[pieces needed, perk name, description], ...]

## Things worth a hard look

**Correctness**
- `analysis.js` base stats: mods/masterwork/tuning are subtracted by plug category name matching. Is that robust?
- `discardPicks`: each item gets **one** reason (first one wins), so a piece that is both a duplicate and a
  misfit only shows under one reason, and disappears if that reason is unticked. Is that acceptable?
- Archetype fit (`fit.js`): set and exotic perks are mapped to stats **by hand**, matched by display name. Check
  the logic, and whether name matching is fragile (renames, localisation). A missing entry means "not checked".
- Weapon grading (`gradeFor`, `markDuplicates`): S/A/B/F rules and the dupe "keep best" ordering.
- `planner.js` paste parser: substring matching over every known name, longest-first with overlap removal, lines
  over 60 chars ignored except exact matches, `"Demolitionist"` is both an archetype and a weapon perk (treated as a
  perk when it follows a weapon). Look for false matches and missed names on real Mobalytics pastes.
- Planner slot matching: two-set split is brute-forced; scoring = wanted archetype (+500) > stat priority (3/2/1)
  > tier > total. Exotic slot and set placement interplay.
- DIM loadout link format and subclass `socketOverrides` indices.

**Security / privacy**
- OAuth flow in `bungie.js` (public client, `state` in sessionStorage, token in localStorage).
- `innerHTML` everywhere in `app.js`: values go through `esc()`; check nothing unescaped reaches the DOM
  (item names, pasted text, perk text, `title` attributes).
- No user data should leave the browser except to bungie.net.

**UI / UX**
- Clarity of the audit pages for someone deciding what to delete (wording, defaults, what "locked" means).
- Table usability with ~800 rows (rendering caps at 1500; full re-render on every filter keystroke).
- The planner's result layout and the Fit column's meaning. Mobile layout. Accessibility (labels, contrast,
  keyboard use of the sortable headers).

**Code quality**
- `app.js` is large and mixes all tabs; `renderAll` re-renders every tab on any input.
- Saved settings and migration (`armor_audit_settings` keeps a `seen` list so new reason boxes keep their default).
- CI: the `sed` cache-busting stamp, daily rebuild, and what happens if Bungie's manifest download fails.

## Known limits (by design)

- Read-only; deletion is done by the user in DIM.
- Base stats shown are before mods and masterwork, so they read lower than in game.
- Armor mods and artifact perks are not part of planned loadouts.
- Exotic class items are never auto-marked (their random perks aren't visible in stats).

## How to run locally

```sh
python scripts/build_manifest.py site/data/manifest.json
python scripts/build_wishlist.py site/data/manifest.json site/data/wishlist.json
python -m http.server 8765 --directory site
```
Open http://localhost:8765/?demo. Real sign-in only works on the Bungie app's registered Redirect URL (the
live site), so test signed-in behaviour there. There are no automated tests.
