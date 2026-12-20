# Destiny Armor Tool

A static web page that signs in with Bungie and reads your Destiny 2 gear in the browser:

- **Armor audit**: same-roll duplicates, old exotics you also own at Tier 4/5, Tier 1–3
  legendaries, and pieces whose archetype doesn't suit their set bonus or exotic perk (when you keep a
  copy that does). Tick which reasons to mark for deletion and untick pieces to keep; the choice is
  remembered, and the marked pieces come with a one-click DIM search. It also lists set pieces and
  exotics where none of your copies has a suitable archetype. Which stats each set and exotic uses is
  kept by hand in `site/js/fit.js`; anything not listed there isn't checked.
- **Weapon audit**: grades every weapon S/A/B/F from the community roll list DIM uses
  ([Voltron](https://github.com/48klocs/dim-wish-list-sources)), on its trait perks: S god roll,
  A recommended roll, B part of one, F none. Tick which grades (and whether duplicates) to mark for
  deletion; the choice is remembered, and the marked weapons come with a DIM search.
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
   - Scope: **Read your Destiny 2 information**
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
