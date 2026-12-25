// Turns a Bungie profile + the trimmed manifest into armor, weapons, discard picks,
// cosmetics and DIM links. Same rules as the original armor_audit.py.
import { ARCH, fitOf } from "./fit.js?v=dev";

export const CLASS_NAMES = { 0: "Titan", 1: "Hunter", 2: "Warlock", 3: "Any" };
export const SLOT_BY_SUBTYPE = { 26: "Helmet", 27: "Arms", 28: "Chest", 29: "Legs", 30: "Class Item" };
export const STATS = [ // Armor 3.0 names (same hashes as the old stats)
  [2996146975, "Weapons"], [392767087, "Health"], [1943323491, "Class"],
  [1735777505, "Grenade"], [144602215, "Super"], [4244567218, "Melee"],
];
const STAT_HASHES = new Set(STATS.map(([h]) => h));
export const ELEMENT = { 1: "Kinetic", 2: "Arc", 3: "Solar", 4: "Void", 6: "Stasis", 7: "Strand" };
export const AMMO = { 1: "Primary", 2: "Special", 3: "Heavy" };
export const WEAPON_SLOT = { 1498876634: "Kinetic", 2465295065: "Energy", 953998645: "Power" };
const SUBCLASS_BUCKET = 3284755031;
const SKIP_PLUG = ["shader", "skins", "tracker", "mementos", "masterworks", "crafting", "v400.weapon.mod_",
  "enhancements", "weapon.mod_", "armor_skins", "empty", "kill_tracker"];

function allItems(profile) {
  const chars = profile.characters?.data || {};
  const out = (profile.profileInventory?.data?.items || []).map((it) => ({ it, where: "Vault" }));
  for (const [key, prefix] of [["characterInventories", "on "], ["characterEquipment", "equipped on "]]) {
    for (const [cid, inv] of Object.entries(profile[key]?.data || {})) {
      const cls = CLASS_NAMES[chars[cid]?.classType] || "?";
      for (const it of inv.items) out.push({ it, where: prefix + cls, charId: cid, equipped: key === "characterEquipment" });
    }
  }
  return out;
}

// Compare the available tuning choices, not the currently selected one.
// Directed tuning hashes from DIM's src/app/search/d2-known-values.ts.
const tuningTargets = {
  309000506: "Grenade", 455024236: "Grenade", 1672416975: "Grenade", 1922571986: "Grenade", 4116389173: "Grenade",
  311164277: "Melee", 534630542: "Melee", 4020349587: "Melee", 4164883102: "Melee", 4210715468: "Melee",
  323635379: "Class", 957763733: "Class", 1510949672: "Class", 1879022254: "Class", 4030660414: "Class",
  388618952: "Health", 2125798995: "Health", 3310526732: "Health", 3681082702: "Health", 4088823605: "Health",
  673231129: "Super", 2244422610: "Super", 3554800389: "Super", 3946669007: "Super", 4026414261: "Super",
  691392383: "Weapons", 891771298: "Weapons", 1918710127: "Weapons", 3121760799: "Weapons", 3284443097: "Weapons",
};
const directedTuning = new Set(Object.keys(tuningTargets).map(Number));

export function rollInfo(a) {
  const top = [...STATS].sort(([x], [y]) => a.base[y] - a.base[x]);
  const third = a.tier ? top.find(([, n]) => !ARCH[a.archetype]?.includes(n)) : null;
  const targets = [...new Set((a.tuning || "").split("/").map(h => tuningTargets[h]).filter(Boolean))];
  const tune = targets.length === 6 ? "all stats" : targets.join(", ") || (a.tier === 5 ? "unknown" : "none");
  return { third: third?.[1], targets, label: third ? `${third[1]} +${a.base[third[0]]} · Tune ${tune}` : "Legacy" };
}

// Confidence applies to the whole inventory before any display filters. Keep a
// representative of each legendary archetype out of broad cleanup suggestions.
export function reviewArmor(armor, reasons, focusable = true, protectedIds = new Map()) {
  const picks = discardPicks(armor, reasons);
  const pending = new Set(picks.map(p => p.item.id));
  const groups = new Map();
  for (const a of armor) {
    if (!a.statsVerified || a.exotic) continue;
    const key = [a.cls, a.slot, a.setHash || a.hash, a.archetype].join("|");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  const representatives = new Set();
  const retained = a => !pending.has(a.id) || protectedIds.has(a.id);
  for (const g of groups.values()) {
    g.sort((a, b) => Number(retained(b)) - Number(retained(a)) || b.tier - a.tier || b.total - a.total);
    representatives.add(g[0].id);
  }
  for (const p of picks) {
    const a = p.item;
    const info = rollInfo(a);
    const wants = a.fit?.wants || [];
    const pvp = ["Weapons", "Health", "Class"].filter(n => ARCH[a.archetype]?.includes(n) || info.third === n);
    p.confidence = "manual";
    if (p.kind === "dupe") {
      p.confidence = "strong";
      p.why += " · Same stat distribution and tuning choices.";
      continue;
    }
    let refocus = false;
    if (a.exotic) {
      const target = a.name === "Armamentarium" ? "Grenadier" :
        Object.keys(ARCH).find(k => ARCH[k][0] === wants[0] && wants.includes(ARCH[k][1])) ||
        Object.keys(ARCH).find(k => ARCH[k][0] === wants[0]);
      refocus = focusable && !!target;
      if (refocus) p.why += ` If available, focus ${target} at Rahool. Third stat can vary.`;
    }
    if (a.tier === 5 && !info.targets.length) p.why += " Unknown tuning.";
    else if (wants.includes(info.third)) p.why += ` Third stat supports the perk (${info.third}).`;
    else if (info.targets.some(n => wants.includes(n)) && info.targets.length < 6) p.why += " Tuning can support the perk.";
    else if (pvp.length >= (a.exotic && refocus ? 3 : 2) || a.name === "Dunemarchers") p.why += " Possible PvP use.";
    else if (representatives.has(a.id)) p.why += " Preserve this archetype option.";
    else if (a.exotic && !focusable) p.why += " Focusing disabled.";
    else if (p.keep && p.kind === "misfit" && (!a.exotic || refocus)) {
      p.confidence = "likely";
      if (a.exotic && !ARCH[p.keep.archetype]?.includes(wants[0])) p.why += ` Owned fallback lacks ${wants[0]} in its first two stats.`;
    } else if (!a.exotic && p.kind === "lowtier" && a.archetype) {
      p.confidence = "likely";
    } else if (a.exotic) p.why += " Confirm a suitable replacement first.";
  }
  return picks;
}

const sumStats = stats => Object.values(stats).reduce((a, b) => a + b, 0);

// Bungie's instance totals include conditional bonuses missing from plug investmentStats.
// https://www.bungie.net/7/en/News/Article/twid_06_26_2025
function armorStats(total, sockets, reusable, instance, man) {
  const base = Object.fromEntries(STATS.map(([h]) => [h, total[h] ?? 0]));
  const tier = instance.gearTier || 0;
  const choices = new Set();
  let archetype = "", legacyBonus = false;
  let valid = sockets.length > 0 && STATS.every(([h]) => Number.isInteger(base[h]));
  const unknown = [];
  let statIssue = valid ? "" : "with incomplete stats or sockets";
  for (const options of Object.values(reusable?.plugs || {})) {
    for (const { plugItemHash } of options) if (directedTuning.has(plugItemHash)) choices.add(plugItemHash);
  }
  for (const socket of sockets) {
    if (!socket.plugHash) continue;
    const p = man.plugs[socket.plugHash] || man.unnamedPlugs?.[socket.plugHash];
    if (!p) {
      if (socket.isEnabled !== false && !man.statlessPlugs?.[socket.plugHash]) {
        valid = false;
        unknown.push(socket.plugHash);
        statIssue = "with unknown socket data";
      }
      continue;
    }
    const category = (p.c || "").toLowerCase();
    if (p.n && (category.includes("archetype") || p.tn?.includes("Archetype"))) archetype = p.n;
    if (directedTuning.has(socket.plugHash) && choices.size) choices.add(socket.plugHash);
    if (socket.isEnabled === false || socket.plugHash === 3122197216) continue;
    const mw = category.includes("masterwork");
    if (mw && tier) continue;
    const directed = directedTuning.has(socket.plugHash);
    if (directed && !p.s?.length) valid = false;
    if (directed || mw || category.startsWith("enhancements.") || category.includes("tuning")) {
      for (const [h, v] of p.s || []) if (STAT_HASHES.has(h)) {
        base[h] -= v;
        if (mw) legacyBonus = true;
      }
    }
  }
  const adjusted = STATS.map(([h]) => base[h]).join("/");
  let masterworkLevel = null;
  const tuning = [...choices].sort().join("/");
  if (tier) {
    // The three zero stats gain the same 0–5 masterwork points and possibly +1 Balanced.
    const order = [...STATS].sort(([a], [b]) => base[b] - base[a]);
    const values = order.map(([h]) => base[h]);
    // Balanced tuning adds one to each low stat without buying a masterwork level.
    const balanced = sockets.some(s => s.plugHash === 3122197216 && s.isEnabled !== false);
    const level = values[5] - Number(balanced);
    if (Number.isInteger(level) && level >= 0 && level <= 5) masterworkLevel = level;
    const [primary, secondary] = ARCH[archetype] || [];
    valid &&= values[2] > values[3] && values[3] <= 6 && values[5] >= 0 && values[3] === values[5] &&
      base[STATS.find(([, n]) => n === primary)?.[0]] === values[0] &&
      base[STATS.find(([, n]) => n === secondary)?.[0]] === values[1];
    for (const [h] of order.slice(3)) base[h] = 0;
    const min = [0, 52, 58, 64, 70, 75][tier];
    valid &&= sumStats(base) >= min && sumStats(base) <= Math.min(min + 5, 75) &&
      (tier !== 5 || values.slice(0, 3).join() === "30,25,20");
  } else {
    valid &&= STATS.every(([h]) => h in total);
    const energy = instance.energy?.energyCapacity;
    valid &&= !archetype && energy >= 1 && energy <= 10;
    if (energy === 10 && !legacyBonus) for (const [h] of STATS) base[h] -= 2;
  }
  if (!valid || Object.values(base).some(v => v < 0)) {
    statIssue ||= !tier ? "with unclear legacy stats" : !ARCH[archetype] ? "without a known archetype" : "outside expected stat ranges";
    const statDetail = `T${tier} ${archetype || "—"} · ${adjusted}` +
      (unknown.length ? " · unknown plug " + unknown.join(", ") : "");
    return { archetype, tuning, statIssue, statDetail, statsVerified: false, base: {}, total: null, full: {}, fullTotal: null };
  }
  const full = Object.fromEntries(STATS.map(([h]) => [h, tier ? base[h] || 5 : base[h] + 2]));
  return { archetype, tuning, masterworkLevel, statsVerified: true, energy: instance.energy?.energyCapacity || 0, base, total: sumStats(base), full, fullTotal: sumStats(full) };
}

export function parseProfile(profile, man) {
  const comps = profile.itemComponents || {};
  const inst = comps.instances?.data || {};
  const stats = comps.stats?.data || {};
  const sockets = comps.sockets?.data || {};
  const reusable = comps.reusablePlugs?.data || {};
  const armor = [], weapons = [], subclasses = {}, subclassItems = [];

  for (const { it, where, charId, equipped } of allItems(profile)) {
    const iid = it.itemInstanceId;
    const d = man.items[it.itemHash];
    if (!iid || !d) continue;
    const i = inst[iid] || {};
    const sk = sockets[iid]?.sockets || [];

    if (d.t === 16 && d.b === SUBCLASS_BUCKET) subclassItems.push({ id: iid, hash: it.itemHash, name: d.n, cls: CLASS_NAMES[d.c] });
    if (d.t === 16 && equipped && d.b === SUBCLASS_BUCKET) {
      const overrides = {};
      sk.forEach((s, idx) => { if (s.plugHash && s.isEnabled !== false) overrides[idx] = s.plugHash; });
      const cls = CLASS_NAMES[d.c];
      subclasses[cls] = { id: iid, hash: it.itemHash, name: d.n, socketOverrides: overrides,
        plugs: sk.map((s) => man.plugs[s.plugHash]?.n).filter(Boolean) };
      continue;
    }

    if (d.t === 2 && (d.r === 5 || d.r === 6)) {
      const total = {};
      for (const [h, v] of Object.entries(stats[iid]?.stats || {})) total[+h] = v.value;
      armor.push({
        id: iid, hash: it.itemHash, name: d.n, icon: d.i, exotic: d.r === 6,
        cls: CLASS_NAMES[d.c] || "?", slot: SLOT_BY_SUBTYPE[d.st] || "?",
        tier: i.gearTier || 0, power: i.primaryStat?.value || 0,
        locked: !!(it.state & 1), set: d.set ? man.sets[d.set]?.n || "" : "", setHash: d.set || null,
        masterworked: !!(it.state & 4),
        // Class perks can be inactive on the current subclass. Read installed plugs only.
        ...(d.r === 6 && d.st === 30 ? {
          spirits: sk.map(s => man.plugs[s.plugHash]?.n).filter(n => /^Spirit of /i.test(n)),
        } : {}),
        ...armorStats(total, sk, reusable[iid], i, man), where, equipped: !!equipped, charId,
      });
      armor[armor.length - 1].fit = fitOf(armor[armor.length - 1]);
    }

    if (d.t === 3) {
      let frame = "";
      const perks = [], alt = [];
      const traitSockets = [];
      sk.forEach((s, idx) => {
        const options = new Set();
        const hashes = [s.plugHash, ...(reusable[iid]?.plugs?.[idx] || []).map((r) => r.plugItemHash)];
        for (const h of hashes) {
          const p = man.plugs[h];
          if (p?.c === "frames") options.add(p.n);
        }
        if (options.size) traitSockets.push(options);
      });
      sk.forEach((s, idx) => {
        const p = man.plugs[s.plugHash];
        if (!p || SKIP_PLUG.some((x) => p.c.includes(x))) return;
        if (p.c === "intrinsics") { frame = p.n; return; }
        perks.push(p.n);
        if (p.c === "frames") {
          for (const r of reusable[iid]?.plugs?.[idx] || []) {
            const q = man.plugs[r.plugItemHash];
            if (q && q.n !== p.n && !alt.includes(q.n)) alt.push(q.n);
          }
        }
      });
      weapons.push({
        id: iid, hash: it.itemHash, name: d.n, icon: d.i, type: d.tn,
        rarity: d.r === 6 ? "Exotic" : d.r === 5 ? "Legendary" : "Other",
        slot: WEAPON_SLOT[d.b] || "?", element: ELEMENT[i.damageType || d.e] || "?", ammo: AMMO[d.a] || "?",
        tier: i.gearTier || 0, power: i.primaryStat?.value || 0, crafted: !!(it.state & 8), locked: !!(it.state & 1),
        masterworked: !!(it.state & 4), enhanced: !!(it.state & 32),
        traitHashes: sk.filter(s => man.plugs[s.plugHash]?.c === "frames").map(s => String(s.plugHash)),
        socketChoices: sk.map((s, idx) => [s.plugHash, ...(reusable[iid]?.plugs?.[idx] || []).map(r => r.plugItemHash)].filter(Boolean).map(String)),
        frame, perks, alt, traitSockets, where, equipped: !!equipped,
      });
    }
  }
  return { armor, weapons, subclasses, subclassItems, displayName: profile.displayName,
    characters: Object.values(profile.characters?.data || {}).map((c) => CLASS_NAMES[c.classType]) };
}

// ---- Discard picks ----------------------------------------------------------
const rollSig = (a) => STATS.map(([h]) => a.base[h]).join("/");

export function discardPicks(armor, reasons = new Set(["dupe", "lowtier", "oldexotic", "misfit"])) {
  armor = armor.filter((a) => a.statsVerified !== false && !(a.exotic && a.slot === "Class Item"));
  const picks = new Map();
  const same = new Map(), retained = new Set();
  for (const a of armor) {
    if (reasons.has("dupe") && a.tier >= 4 && (a.tier !== 5 || a.tuning) && a.total > 0 && STATS.every(([h]) => a.base[h] >= 0)) {
      const k = [a.cls, a.slot, a.hash, a.setHash, a.tier, a.archetype, a.tuning, rollSig(a)].join("|");
      if (!same.has(k)) same.set(k, []);
      same.get(k).push(a);
    }
  }
  for (const g of same.values()) {
    g.sort((x, y) => Number(y.equipped) - Number(x.equipped) || Number(y.locked) - Number(x.locked) ||
      (y.energy || 0) - (x.energy || 0) || (y.power || 0) - (x.power || 0));
    if (g.length > 1) retained.add(g[0]);
    for (const a of g.slice(1)) picks.set(a.id, { item: a, kind: "dupe", keep: g[0], why: `Same roll as a copy you keep (${g[0].total} total)` });
  }
  const bestTier = new Map();
  for (const a of armor) {
    const k = a.cls + "|" + a.name;
    bestTier.set(k, Math.max(bestTier.get(k) || 0, a.tier));
  }
  for (const a of armor) {
    if (a.equipped || a.locked) { picks.delete(a.id); continue; }
    if (reasons.has("oldexotic") && a.exotic && a.tier === 0 && bestTier.get(a.cls + "|" + a.name) >= 4)
      picks.set(a.id, { item: a, kind: "oldexotic", why: "Old exotic: you own a Tier 4/5 copy" });
    else if (reasons.has("lowtier") && !a.exotic && a.tier >= 1 && a.tier <= 3)
      picks.set(a.id, { item: a, kind: "lowtier", why: `Low-tier legendary (Tier ${a.tier})` });
  }
  if (!reasons.has("misfit")) return [...picks.values()];
  // Archetype misfits: the archetype's two stats aren't ones its set bonus or exotic perk uses. Picked only when
  // you keep a copy of the same set piece or exotic (same class and slot) that fits, at the same tier or better.
  for (const g of fitGroups(armor).values()) {
    const replacements = g.filter((o) => o.fit.level > 0 && !picks.has(o.id))
      .sort((x, y) => y.fit.level - x.fit.level || y.tier - x.tier || y.total - x.total);
    for (const a of g) {
      if (picks.has(a.id) || retained.has(a)) continue;
      if (a.fit.level !== 0 || a.locked || a.equipped || !a.tier || a.slot === "?" || a.cls === "?") continue;
      const keep = replacements.find((o) => o.tier >= a.tier);
      if (keep) picks.set(a.id, { item: a, kind: "misfit", keep,
        why: `${a.fit.group} favors ${a.fit.wants.join(", ")}. ${a.archetype} boosts ${ARCH[a.archetype].join(" + ")}.` });
    }
  }
  return [...picks.values()];
}

// Copies that could replace each other: same class, slot, and set (or the same exotic).
function fitGroups(armor) {
  const groups = new Map();
  for (const a of armor) {
    if (a.fit?.level == null) continue;
    const k = [a.cls, a.slot, a.exotic ? a.name : a.setHash, a.fit.group, a.exotic].join("|");
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  return groups;
}

// Set pieces and exotics where every copy you own has a misfit archetype: worth farming again.
export function refarmList(armor) {
  const out = [];
  for (const g of fitGroups(armor).values()) {
    if (g.some((a) => a.fit.level > 0)) continue;
    const a = g[0];
    out.push({ cls: a.cls, slot: a.slot, group: a.fit.group, exotic: a.exotic, wants: a.fit.wants,
      have: [...new Set(g.map((x) => x.archetype))] });
  }
  return out.sort((x, y) => x.cls.localeCompare(y.cls) || Number(y.exotic) - Number(x.exotic) || x.group.localeCompare(y.group));
}

// ---- Weapon grades (community "Voltron" roll list, trait perks only) ----------
// S: has both traits of a god roll. A: has both traits of a recommended roll.
// B: has some of a recommended roll's traits. F: none. "": the list doesn't cover this weapon.
export const GRADES = ["S", "A", "B", "F", ""];
const GOD = 1, PVE = 2, PVP = 4;

// Match each requested trait to a distinct socket. Reassign earlier matches when necessary.
export function missingTraits(w, names) {
  const assigned = new Map();
  function place(name, seen) {
    return w.traitSockets.some((options, i) => {
      if (seen.has(i) || !options.has(name)) return false;
      seen.add(i);
      if (assigned.has(i) && !place(assigned.get(i), seen)) return false;
      assigned.set(i, name);
      return true;
    });
  }
  return names.filter((name) => !place(name, new Set()));
}

function gradeFor(w, rolls, perkNames, mode) {
  let best = { grade: "", roll: null };
  for (const [flags, ...ix] of rolls) {
    if (!(flags & mode) || ix.length !== 2 || ix[0] === ix[1] || ix.some(i => !perkNames[i])) continue;
    const names = ix.map((i) => perkNames[i]);
    const have = names.length - missingTraits(w, names).length;
    const grade = have === names.length ? (flags & GOD ? "S" : "A") : have > 0 ? "B" : "F";
    if (GRADES.indexOf(grade) < GRADES.indexOf(best.grade)) best = { grade, roll: names, god: !!(flags & GOD) };
    if (best.grade === "S") break;
  }
  return best;
}

export function gradeWeapons(weapons, wl) {
  for (const w of weapons) {
    const rolls = wl?.byHash?.[w.hash];
    if (!rolls || w.traitSockets.length < 2) { Object.assign(w, { grade: "", pve: null, pvp: null }); continue; }
    w.pve = gradeFor(w, rolls, wl.p, PVE);
    w.pvp = gradeFor(w, rolls, wl.p, PVP);
    w.grade = GRADES[Math.min(GRADES.indexOf(w.pve.grade), GRADES.indexOf(w.pvp.grade))];
  }
}

const gradeRank = (w) => (w.grade ? GRADES.indexOf(w.grade) : 2.5);

// Only compare copies with identical visible rolls and switchable trait choices.
export function markDuplicates(weapons) {
  const groups = new Map();
  for (const w of weapons) {
    w.dupe = "";
    if (w.traitSockets.length < 2 || w.crafted) continue;
    const key = JSON.stringify([w.hash, w.tier, w.frame, w.perks, w.traitSockets.map((s) => [...s].sort())]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(w);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((x, y) => gradeRank(x) - gradeRank(y) || Number(y.crafted) - Number(x.crafted) || y.tier - x.tier ||
      Number(y.locked) - Number(x.locked) || Number(y.equipped) - Number(x.equipped) || y.power - x.power);
    const keep = g[0];
    for (const w of g.slice(1)) w.dupe = `Duplicate: matching visible roll${keep.grade ? ` (${keep.grade})` : ""}`;
  }
}

// Weapons to mark for deletion: grades ticked in `grades` ("S", "A", "B", "F" or "none"),
// plus duplicates when `dupes` is on. Equipped weapons are never marked.
export function weaponPicks(weapons, grades, dupes) {
  const picks = [];
  for (const w of weapons) {
    if (w.equipped || w.locked || w.crafted || w.rarity === "Exotic") continue;
    const why = [];
    if (grades.has(w.grade || "none")) why.push(w.grade ? `Grade ${w.grade}` : "Not graded");
    if (dupes && w.dupe && !["A","S"].includes(w.grade)) why.push(w.dupe);
    if (why.length) picks.push({ item: w, why: why.join(" · ") });
  }
  return picks;
}

export const armorSearch = ids => ids.length ? "is:unlocked -is:equipped -is:inloadout -is:masterwork " + dimSearch(ids) : "";
export const dimSearch = (ids) => (ids.length ? "(" + ids.map((i) => "id:" + i).join(" or ") + ")" : "");

// ---- DIM loadout link ---------------------------------------------------------
export function dimLoadoutLink({ name, classType, items, subclass }) {
  const equipped = items.map((x) => ({ id: x.id, hash: x.hash }));
  if (subclass) equipped.push({ id: subclass.id, hash: subclass.hash, socketOverrides: subclass.socketOverrides });
  const loadout = { id: "dat-" + Date.now().toString(36), name, classType, clearSpace: false, equipped, unequipped: [] };
  return "https://app.destinyitemmanager.com/loadouts?loadout=" + encodeURIComponent(JSON.stringify(loadout));
}

// ---- Cosmetics ---------------------------------------------------------------
export function cosmetics(profile, man) {
  const owned = new Set();
  const add = (colls) => { for (const [h, c] of Object.entries(colls || {})) if (!((c.state || 0) & 1)) owned.add(+h); };
  add(profile.profileCollectibles?.data?.collectibles);
  for (const c of Object.values(profile.characterCollectibles?.data || {})) add(c.collectibles);
  const out = [];
  for (const [h, d] of Object.entries(man.items)) {
    if (!d.col || !(d.tn === "Shader" || d.tn.includes("Ornament"))) continue;
    out.push({ hash: +h, name: d.n, icon: d.i, type: d.tn, owned: owned.has(d.col) });
  }
  out.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  return out;
}
