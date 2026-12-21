"""Download Bungie's Destiny 2 manifest and trim it to what the site needs.

Run daily by the GitHub Pages workflow (no API key or secrets needed; the
manifest is public). Writes site/data/manifest.json, a few MB instead of ~200 MB.

    python scripts/build_manifest.py [output_path]
"""
import json
import os
import sys
import urllib.request

ROOT = "https://www.bungie.net"
ARMOR_STATS = {2996146975, 392767087, 1943323491, 1735777505, 144602215, 4244567218}
COSMETIC_TYPES = ("Shader", "Ornament")  # matched against itemTypeDisplayName


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "destiny-armor-tool manifest builder"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return r.read()


def table(paths, name):
    return dict(stream_table(paths, name))


def stream_table(paths, name, cache_dir=os.path.join("build", "cache")):
    """Yield (hash, definition) pairs without holding the whole table in memory.
    The download goes to disk first; the item table alone is ~200 MB."""
    os.makedirs(cache_dir, exist_ok=True)
    version = os.path.splitext(paths[name])[0][-8:]  # short name: Windows caps paths at 260 chars
    local = os.path.join(cache_dir, f"{name.replace('Destiny', '').replace('Definition', '')}-{version}.json")
    if not os.path.exists(local):
        print("downloading", name, flush=True)
        req = urllib.request.Request(ROOT + paths[name], headers={"User-Agent": "destiny-armor-tool manifest builder"})
        with urllib.request.urlopen(req, timeout=600) as r, open(local + ".part", "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
        os.replace(local + ".part", local)
    dec = json.JSONDecoder()
    with open(local, encoding="utf-8") as f:
        buf, pos, eof = "", 0, False

        def more():
            nonlocal buf, pos, eof
            chunk = f.read(4 << 20)
            if not chunk:
                eof = True
            buf = buf[pos:] + chunk
            pos = 0

        def skip_ws():
            nonlocal pos
            while True:
                while pos < len(buf) and buf[pos] in " \t\r\n,{":
                    pos += 1
                if pos < len(buf) or eof:
                    return
                more()

        more()
        while True:
            skip_ws()
            if pos >= len(buf) or buf[pos] == "}":
                return
            while True:
                try:
                    key, end = dec.raw_decode(buf, pos)
                    colon = buf.index(":", end)
                    j = colon + 1
                    while j < len(buf) and buf[j] in " \t\r\n":
                        j += 1
                    val, end = dec.raw_decode(buf, j)
                    break
                except (json.JSONDecodeError, ValueError):
                    if eof:
                        raise
                    more()
            pos = end
            yield key, val


def main():
    out_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join("site", "data", "manifest.json")
    man = json.loads(get(ROOT + "/Platform/Destiny2/Manifest/"))["Response"]
    paths = man["jsonWorldComponentContentPaths"]["en"]

    perks = table(paths, "DestinySandboxPerkDefinition")
    sets_raw = table(paths, "DestinyEquipableItemSetDefinition")
    sets = {}
    for h, d in sets_raw.items():
        name = d.get("displayProperties", {}).get("name")
        if not name:
            continue
        ps = []
        for sp in d.get("setPerks", []):
            p = perks.get(str(sp["sandboxPerkHash"]), {}).get("displayProperties", {})
            ps.append([sp["requiredSetCount"], p.get("name", ""), p.get("description", "")])
        sets[h] = {"n": name, "p": ps}
    del perks, sets_raw
    # Where each item drops ("Source: ..."), for the Build planner's To Get list.
    sources = {h: d["sourceString"] for h, d in stream_table(paths, "DestinyCollectibleDefinition")
               if d.get("sourceString") and not d["sourceString"].startswith("Random Perks")}

    items, plugs, statless, unnamed = {}, {}, {}, {}
    for h, d in stream_table(paths, "DestinyInventoryItemDefinition"):
        dp = d.get("displayProperties", {})
        name = dp.get("name")
        t = d.get("itemType")
        tn = d.get("itemTypeDisplayName", "")
        plug = d.get("plug")
        # Socket references can point at definitions omitted from the named plug index.
        # Record known inert entries separately. Never assume a missing definition is inert.
        if not plug and not any(s.get("statTypeHash") in ARMOR_STATS
                                for s in d.get("investmentStats", [])):
            statless[h] = True
        if plug:
            p = {"n": name or "", "c": plug.get("plugCategoryIdentifier", "")}
            if "Archetype" in tn or "Intrinsic" in tn:
                p["tn"] = tn
            stats = [[s["statTypeHash"], s["value"]] for s in d.get("investmentStats", [])
                     if s["statTypeHash"] in ARMOR_STATS and s.get("value") and not s.get("isConditionallyActive")]
            if stats:
                p["s"] = stats
            if dp.get("description") and (p["c"] in ("frames", "intrinsics") or "aspects" in p["c"] or "fragments" in p["c"]):
                p["d"] = dp["description"][:300]
            if name:
                plugs[h] = p
            else:
                unnamed[h] = p
        if not name:
            continue
        cosmetic = any(k in tn for k in COSMETIC_TYPES) and d.get("collectibleHash")
        if t in (2, 3, 16) or cosmetic:
            inv = d.get("inventory", {})
            it = {"n": name, "t": t, "tn": tn, "r": inv.get("tierType"), "b": inv.get("bucketTypeHash")}
            if dp.get("icon"):
                it["i"] = dp["icon"]
            if t == 2 or t == 16:
                it["c"] = d.get("classType")
                it["st"] = d.get("itemSubType")
            if t == 2 and it["r"] == 6:
                it["intrinsicSockets"] = [e["singleInitialItemHash"] for e in
                                          d.get("sockets", {}).get("socketEntries", [])
                                          if e.get("singleInitialItemHash")]
            if t == 2:
                s = d.get("equippingBlock", {}).get("equipableItemSetHash")
                if s:
                    it["set"] = s
            if t == 3:
                it["e"] = d.get("defaultDamageType")
                it["a"] = d.get("equippingBlock", {}).get("ammoType")
            if t == 16:  # subclass: the starting plug of each socket tells what goes where (aspect, fragment...)
                it["sk"] = [e.get("singleInitialItemHash", 0) for e in d.get("sockets", {}).get("socketEntries", [])]
            if d.get("collectibleHash"):
                it["col"] = d["collectibleHash"]
                src = sources.get(str(d["collectibleHash"]))
                if src and t in (2, 3):
                    it["src"] = src[:160]
            items[h] = it
    out = {"version": man.get("version"), "items": items, "plugs": plugs, "unnamedPlugs": unnamed, "statlessPlugs": statless, "sets": sets}
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"), ensure_ascii=False)
    print(f"wrote {out_path}: {len(items)} items, {len(plugs)} plugs, {len(sets)} sets, "
          f"{os.path.getsize(out_path) / 1e6:.1f} MB", flush=True)


if __name__ == "__main__":
    main()
