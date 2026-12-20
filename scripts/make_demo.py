"""Build site/data/demo-profile.json: a small made-up account in Bungie's profile format,
using real item hashes from site/data/manifest.json. Lets anyone try the site with ?demo."""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, "..", "site")
man = json.load(open(os.path.join(SITE, "data", "manifest.json"), encoding="utf-8"))
W, H, C, G, S, M = 2996146975, 392767087, 1943323491, 1735777505, 144602215, 4244567218


def item(name, t=None, cls=None):
    for h, d in man["items"].items():
        if d["n"] == name and (t is None or d["t"] == t) and (cls is None or d.get("c") == cls):
            return int(h), d
    raise SystemExit(f"not in manifest: {name}")


def plug(name, cat=None):
    for h, p in man["plugs"].items():
        if p["n"] == name and (cat is None or cat in p["c"]):
            return int(h)
    raise SystemExit(f"plug not in manifest: {name}")


vault, equipment, instances, stats, sockets = [], [], {}, {}, {}
counter = [6917530000000000000]


def add(name, where="vault", tier=5, power=550, st=None, plugs=(), locked=False, t=None, cls=0):
    h, d = item(name, t, cls if t == 2 else None)
    counter[0] += 1
    iid = str(counter[0])
    entry = {"itemHash": h, "itemInstanceId": iid, "state": 1 if locked else 0, "bucketHash": d["b"]}
    (equipment if where == "equip" else vault).append(entry)
    instances[iid] = {"gearTier": tier, "primaryStat": {"value": power}, "damageType": d.get("e", 0)}
    if st:
        stats[iid] = {"stats": {str(k): {"value": v} for k, v in st.items()}}
    sockets[iid] = {"sockets": [{"plugHash": p, "isEnabled": True} for p in plugs]}
    return iid


arch = {n: plug(n, "archetype") for n in ("Powerhouse", "Skirmisher", "Paragon", "Grenadier", "Gunner", "Brawler", "Bulwark")}
# Titan Stasis build pieces (equipped)
add("Luminopotent Helm", "equip", st={W: 30, G: 20, S: 25}, plugs=[arch["Powerhouse"]], t=2)
add("Luminopotent Gauntlets", "equip", st={W: 30, H: 20, S: 25}, plugs=[arch["Powerhouse"]], t=2)
add("Luminopotent Plate", "equip", st={W: 25, C: 20, M: 30}, plugs=[arch["Skirmisher"]], t=2)
add("Blastwave Striders", "equip", st={C: 20, G: 30, S: 25}, plugs=[arch["Grenadier"]], t=2)
add("Luminopotent Mark", "equip", st={W: 20, S: 30, M: 25}, plugs=[arch["Paragon"]], t=2)
# Vault: duplicates, low tier, old exotic
add("Luminopotent Helm", st={W: 30, G: 20, S: 25}, plugs=[arch["Powerhouse"]], t=2)
add("Luminopotent Helm", st={W: 35, G: 25, S: 30, H: 5, C: 5, M: 5}, plugs=[arch["Powerhouse"]], locked=True, t=2)
add("Luminopotent Helm", st={H: 25, S: 20, M: 30}, plugs=[arch["Brawler"]], t=2)
add("Luminopotent Greaves", tier=2, st={W: 20, G: 12, S: 30}, plugs=[arch["Gunner"]], t=2)
add("Icefall Mantle", st={W: 30, S: 25, G: 20}, plugs=[arch["Powerhouse"]], t=2)
add("Icefall Mantle", tier=0, st={W: 12, H: 10, C: 8, G: 15, S: 6, M: 10}, t=2)
add("Heart of Inmost Light", st={G: 30, S: 25, C: 20}, plugs=[arch["Grenadier"]], locked=True, t=2)
add("Stoicism", st={H: 25, M: 30, G: 20}, plugs=[arch["Brawler"]], t=2)
add("Stoicism", st={H: 25, M: 30, G: 20}, plugs=[arch["Brawler"]], t=2)
# Archetype fit: a Bulwark Ashen Wake (misfit, a Grenadier copy is kept) and a Stronghold whose only copy is a misfit
add("Ashen Wake", st={G: 30, S: 25, W: 20}, plugs=[arch["Grenadier"]], t=2)
add("Ashen Wake", st={H: 30, C: 25, M: 20}, plugs=[arch["Bulwark"]], t=2)
add("Stronghold", st={G: 30, S: 25, W: 20}, plugs=[arch["Grenadier"]], t=2)

# Weapons
add("DEADHORSE 04", "equip", plugs=[plug("Rimestealer", "frames"), plug("Crystalline Corpsebloom", "frames")])
add("Motif-41", "equip", plugs=[plug("Volatile Launch"), plug("Heal Clip", "frames"), plug("Incandescent", "frames")])
add("Gjallarhorn", "equip", tier=0, plugs=[plug("Wolfpack Rounds", "intrinsics")])
add("Chain of Command", plugs=[plug("Adrenaline Junkie", "frames"), plug("Demolitionist", "frames")])
add("Chain of Command", plugs=[plug("Killing Tally", "frames"), plug("Overflow", "frames")], locked=True)
add("Chain of Command", tier=3, plugs=[plug("Killing Tally", "frames"), plug("Subsistence", "frames")])
add("Motif-41", tier=4, plugs=[plug("Demolitionist", "frames"), plug("Vorpal Weapon", "frames")])

# Subclass: Behemoth with the Stasis Nuke setup
sub_h, sub_d = item("Behemoth", 16)
counter[0] += 1
sub_id = str(counter[0])
equipment.append({"itemHash": sub_h, "itemInstanceId": sub_id, "state": 0, "bucketHash": sub_d["b"]})
sockets[sub_id] = {"sockets": [{"plugHash": p, "isEnabled": True} for p in (
    3260056809, 469281041, None, 2028772231, 1399218, 1563930741, 2031919264, 3469412971, 2483898429, 2483898431, 2483898430)]}

# Other subclasses sit in the character's inventory, ready for the Build planner.
char_inv = []
for name in ("Sunbreaker", "Prismatic Titan"):
    h, d = item(name, 16, 0)
    counter[0] += 1
    char_inv.append({"itemHash": h, "itemInstanceId": str(counter[0]), "state": 0, "bucketHash": d["b"]})

owned = [item(n)[1].get("col") for n in ("Glacial Whisper", "First Frost", "Noble Rime")]
profile = {
    "displayName": "Demo Guardian",
    "profileInventory": {"data": {"items": vault}},
    "characters": {"data": {"2305843009000000001": {"classType": 0}}},
    "characterInventories": {"data": {"2305843009000000001": {"items": char_inv}}},
    "characterEquipment": {"data": {"2305843009000000001": {"items": equipment}}},
    "itemComponents": {"instances": {"data": instances}, "stats": {"data": stats}, "sockets": {"data": sockets},
                       "reusablePlugs": {"data": {}}},
    "profileCollectibles": {"data": {"collectibles": {str(c): {"state": 0} for c in owned if c}}},
}
json.dump(profile, open(os.path.join(SITE, "data", "demo-profile.json"), "w", encoding="utf-8"), separators=(",", ":"))
print("demo profile:", len(vault), "vault items,", len(equipment), "equipped")
