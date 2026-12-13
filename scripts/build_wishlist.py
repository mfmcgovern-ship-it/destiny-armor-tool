"""Trim the community "Voltron" DIM wish list to what the Weapon audit needs.

Run by the GitHub Pages workflow after build_manifest.py (it reads the perk and
weapon names from site/data/manifest.json). Writes site/data/wishlist.json:

    {"p": [perk names], "w": {weapon name (lowercase): [[flags, perk index, ...], ...]}}

flags: 1 = god roll, 2 = PvE, 4 = PvP (a roll tagged neither counts for both).
Only each roll's trait perks are kept (barrels and magazines are dropped), and by
perk *name*, so enhanced perks and reissued weapons match too.

    python scripts/build_wishlist.py [manifest.json] [output.json]
"""
import json
import os
import re
import sys
import urllib.request

SOURCE = "https://raw.githubusercontent.com/48klocs/dim-wish-list-sources/master/voltron.txt"
LINE = re.compile(r"dimwishlist:item=(-?\d+)&perks=([\d,]+)(.*)")
GOD = re.compile(r"(^|[^a-z])god([^a-z]|$)", re.I)


def classify(text):
    """Flags for a roll from its notes/tags text."""
    t = text.lower()
    flags = 1 if GOD.search(t) else 0
    pve, pvp = "pve" in t, "pvp" in t
    if not pve and not pvp:
        pve = pvp = True
    return flags | (2 if pve else 0) | (4 if pvp else 0)


def main():
    man_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join("site", "data", "manifest.json")
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join("site", "data", "wishlist.json")
    with open(man_path, encoding="utf-8") as f:
        man = json.load(f)
    weapon = {int(h): d["n"].lower() for h, d in man["items"].items() if d.get("t") == 3}
    plug = {int(h): p["n"] for h, p in man["plugs"].items() if p.get("c") == "frames"}  # trait perks
    del man

    req = urllib.request.Request(SOURCE, headers={"User-Agent": "destiny-armor-tool wishlist builder"})
    with urllib.request.urlopen(req, timeout=300) as r:
        text = r.read().decode("utf-8", errors="replace")

    perk_ix, perks = {}, []
    rolls = {}  # weapon name -> {perk tuple: flags}
    block = ""
    skipped = 0
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("title:") or s.startswith("@title"):
            block = ""  # notes apply until the next blank line or list section
            continue
        if s.startswith("//notes:"):
            block = s[8:]
            continue
        m = LINE.match(s)
        if not m:
            continue
        h = int(m.group(1))
        name = weapon.get(h)
        if h < 0 or not name:  # trash-list or unknown entries
            skipped += 1
            continue
        names = sorted({plug[p] for p in map(int, m.group(2).split(",")) if p in plug})
        if not names:
            skipped += 1
            continue
        flags = classify(m.group(3) if "#notes" in m.group(3) else block)
        ix = []
        for n in names:
            if n not in perk_ix:
                perk_ix[n] = len(perks)
                perks.append(n)
            ix.append(perk_ix[n])
        key = tuple(ix)
        w = rolls.setdefault(name, {})
        w[key] = w.get(key, 0) | flags

    out = {"source": SOURCE, "p": perks,
           "w": {n: [[f, *k] for k, f in sorted(r.items())] for n, r in sorted(rolls.items())}}
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"), ensure_ascii=False)
    total = sum(len(r) for r in rolls.values())
    print(f"wrote {out_path}: {len(rolls)} weapons, {total} distinct rolls, {len(perks)} perks, "
          f"{skipped} lines skipped, {os.path.getsize(out_path) / 1e6:.1f} MB", flush=True)


if __name__ == "__main__":
    main()
