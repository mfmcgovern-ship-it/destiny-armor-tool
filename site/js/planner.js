// Build planner: reads a pasted build (Mobalytics page text, or item names one per line), matches it
// against the player's gear and returns the closest loadout plus a To Get list.
import { missingTraits, CLASS_NAMES, ELEMENT, GRADES, STATS, WEAPON_SLOT } from "./analysis.js?v=dev";

export const ARMOR_SLOTS = ["Helmet", "Arms", "Chest", "Legs", "Class Item"];
const SUBTYPE_BY_SLOT = { Helmet: 26, Arms: 27, Chest: 28, Legs: 29, "Class Item": 30 };
const CLASS_KEY = { 0: "titan", 1: "hunter", 2: "warlock" };
export const ELEMENT_NAME = { arc: "Arc", solar: "Solar", void: "Void", stasis: "Stasis", strand: "Strand", prism: "Prismatic" };

export const norm = (s) => String(s).toLowerCase().replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"')
  .replace(/\s+/g, " ").trim();

// What a subclass plug is, from its category, e.g. "titan.stasis.totems" -> aspect.
const KIND_BY_TAIL = { aspects: "aspect", totems: "aspect", fragments: "fragment", trinkets: "fragment", supers: "super",
  grenades: "grenade", melee: "melee", class_abilities: "classAbility", movement: "movement" };
export const plugKind = (c) => KIND_BY_TAIL[String(c).split(".").pop()] || null;
const plugElement = (c) => { const p = String(c).split("."); return p.length >= 3 ? p[1] : "shared"; };
const plugClass = (c) => String(c).split(".")[0];
export const KIND_LABEL = { subclass: "Subclass", super: "Super", aspect: "Aspect", fragment: "Fragment", grenade: "Grenade",
  melee: "Melee", classAbility: "Class ability", movement: "Jump", exotic: "Exotic armor", weapon: "Weapon",
  set: "Armor set", trait: "Weapon perk" };
// When one name means several things, the first kind in this list wins.
const KIND_ORDER = ["subclass", "aspect", "fragment", "super", "grenade", "melee", "classAbility", "movement",
  "exotic", "weapon", "set", "archetype", "trait"];

// Armor archetypes, from the item data (Brawler, Grenadier, Paragon...).
export const archetypeNames = (man) =>
  [...new Set(Object.values(man.plugs).filter((p) => p.c === "armor_archetypes").map((p) => p.n))].sort();
const ABILITY_KINDS = ["super", "classAbility", "movement", "melee", "grenade", "aspect", "fragment"];

// ---- Name index ----------------------------------------------------------------
export function buildIndex(man) {
  const idx = new Map();
  const add = (name, e) => {
    const k = norm(name);
    if (k.length < 3) return;
    if (!idx.has(k)) idx.set(k, { name, entries: [] });
    idx.get(k).entries.push(e);
  };
  for (const [h, d] of Object.entries(man.items)) {
    if (d.t === 3 && (d.r === 5 || d.r === 6)) add(d.n, { kind: "weapon", hash: +h });
    else if (d.t === 2 && d.r === 6) add(d.n, { kind: "exotic", hash: +h });
    else if (d.t === 2 && d.r === 5 && d.set) add(d.n, { kind: "set", hash: d.set }); // a named legendary piece means its set
    else if (d.t === 16 && d.sk && !d.n.startsWith("Unfocused")) add(d.n, { kind: "subclass", hash: +h });
  }
  for (const [h, s] of Object.entries(man.sets)) add(s.n, { kind: "set", hash: +h });
  for (const [h, p] of Object.entries(man.plugs)) {
    if (p.c === "armor_archetypes") add(p.n, { kind: "archetype", hash: +h });
    else if (p.c === "frames") add(p.n, { kind: "trait", hash: +h });
    else if (plugKind(p.c) && p.c.split(".").length >= 3) add(p.n, { kind: plugKind(p.c), hash: +h });
  }
  return idx;
}

const STAT_WORDS = Object.fromEntries(STATS.map(([h, n]) => [n.toLowerCase(), h]));
const STAT_ALT = "weapons|health|class|grenade|super|melee";
const STAT_LINE = new RegExp(`^(${STAT_ALT})(\\s*(>|,|/|\\u2192|-|then)\\s*(${STAT_ALT}))+$`);
const STAT_ONLY = new RegExp(`^(${STAT_ALT})(\\s*(stat)?\\s*[:\\-]?\\s*\\d{0,3}\\+?)?$`);
const isWord = (ch) => !!ch && /[a-z0-9]/.test(ch);

// ---- Reading a pasted build ---------------------------------------------------------
export function readBuild(text, idx, man, ignore = new Set()) {
  const lines = String(text).split(/\r?\n/).map(norm).filter(Boolean);
  const found = new Map(); // kind|name -> entry
  const weapons = [];
  let lastWeapon = null;
  const archetypes = new Set();
  const stats = [], looseStats = []; // "A > B > C" lines win over stat names standing alone (which may be headings)
  const take = (key) => {
    const hit = idx.get(key);
    if (!hit || ignore.has(key)) return;
    let kind = KIND_ORDER.find((k) => hit.entries.some((e) => e.kind === k));
    // "Demolitionist" is a weapon perk and an armor archetype: under a weapon it's the perk.
    if (kind === "archetype" && lastWeapon && hit.entries.some((e) => e.kind === "trait")) kind = "trait";
    const hashes = [...new Set(hit.entries.filter((e) => e.kind === kind).map((e) => e.hash))];
    if (kind === "archetype") { archetypes.add(hit.name); return; }
    if (kind === "trait") {
      if (lastWeapon && lastWeapon.perks.length < 4 && !lastWeapon.perks.includes(hit.name)) lastWeapon.perks.push(hit.name);
      return;
    }
    const id = kind + "|" + key;
    if (kind === "weapon") {
      if (!found.has(id)) { lastWeapon = { kind, key, name: hit.name, hashes, perks: [] }; found.set(id, lastWeapon); weapons.push(lastWeapon); }
      else lastWeapon = found.get(id);
      return;
    }
    lastWeapon = null;
    if (!found.has(id)) found.set(id, { kind, key, name: kind === "set" ? man.sets[hashes[0]]?.n || hit.name : hit.name, hashes });
  };
  for (const line of lines) {
    // Stat priority: "Grenade > Super > Weapons", or stat names on their own lines.
    if (STAT_LINE.test(line)) { for (const m of line.matchAll(new RegExp(STAT_ALT, "g"))) stats.push(STAT_WORDS[m[0]]); continue; }
    if (STAT_ONLY.test(line)) { looseStats.push(STAT_WORDS[line.match(new RegExp(STAT_ALT))[0]]); continue; }
    const bare = line.replace(/[\s:.,;!*•-]+$/, "").replace(/^[\s•*\-\d.)]+/, "");
    if (idx.has(bare)) { take(bare); continue; }
    if (line.length > 60) continue; // long lines are descriptions: only whole-line names count there
    const hits = [];
    for (const key of idx.keys()) {
      if (key.length < 5) continue;
      let at = line.indexOf(key);
      while (at >= 0) {
        if (!isWord(line[at - 1]) && !isWord(line[at + key.length])) { hits.push([at, key]); break; }
        at = line.indexOf(key, at + 1);
      }
    }
    hits.sort((a, b) => b[1].length - a[1].length);
    const used = [];
    const keep = hits.filter(([at, key]) => {
      if (used.some(([s, e]) => at < e && at + key.length > s)) return false;
      used.push([at, at + key.length]);
      return true;
    });
    keep.sort((a, b) => a[0] - b[0]).forEach(([, key]) => take(key));
  }
  const all = [...found.values()];
  const of = (k) => all.filter((e) => e.kind === k);
  return {
    weapons, exotics: of("exotic"), sets: of("set"), subclasses: of("subclass"),
    abilities: all.filter((e) => ABILITY_KINDS.includes(e.kind)),
    stats: [...new Set(stats.length ? stats : looseStats.length >= 2 ? looseStats : [])].slice(0, 3),
    archetypes: [...archetypes],
    found: all,
  };
}

// ---- Guessing class and subclass --------------------------------------------------------
export function subclassDefs(man, cls) {
  const out = [];
  for (const [h, d] of Object.entries(man.items)) {
    if (d.t !== 16 || d.c !== cls || !d.sk || d.n.startsWith("Unfocused")) continue;
    const sup = d.sk.map((x) => man.plugs[x]?.c).find((c) => c && plugKind(c) === "super");
    if (sup) out.push({ hash: +h, name: d.n, el: plugElement(sup), sk: d.sk });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function guessClass(b, man) {
  const votes = [0, 0, 0];
  for (const s of b.subclasses) for (const h of s.hashes) if (man.items[h]?.c in votes) votes[man.items[h].c] += 3;
  for (const e of b.exotics) { const c = man.items[e.hashes[0]]?.c; if (c in votes) votes[c] += 2; }
  for (const a of b.abilities) {
    const classes = new Set(a.hashes.map((h) => plugClass(man.plugs[h]?.c)));
    for (const [c, k] of Object.entries(CLASS_KEY)) if (classes.has(k) && classes.size === 1) votes[c] += 1;
  }
  const best = Math.max(...votes);
  return best > 0 ? votes.indexOf(best) : null;
}

export function guessSubclass(b, man, cls) {
  const defs = subclassDefs(man, cls);
  const named = defs.find((d) => b.subclasses.some((s) => s.hashes.includes(d.hash)));
  if (named) return named;
  let best = null, bestScore = 0;
  for (const d of defs) {
    let score = 0;
    for (const a of b.abilities) if (a.hashes.some((h) => plugElement(man.plugs[h]?.c) === d.el)) score += 1;
    if (d.el === "prism") score -= 0.5; // a tie goes to the plain element
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}

// ---- Planning ------------------------------------------------------------------------
const gradeRank = (w) => (w.grade ? GRADES.indexOf(w.grade) : 2.5);

const sourceOf = (man, pred) => Object.values(man.items).find((d) => d.src && pred(d))?.src || "";

// Set IDs from Bungie's EquipableItemSet definitions. Include Pantheon.
const raidSets = new Set([673904900, 640349758, 774717709, 741162535, 338646742,
  305091568, 2586994783, 2620550053, 2687807560, 1007956300, 2450108908, 2386215115]);
const raidSource = /\b(?:raids?|pantheon|last wish|garden of salvation|deep stone crypt|vault of glass|vow of the disciple|king['’]s fall|root of nightmares|crota['’]s end|salvation['’]s edge|desert perpetual)\b/i;
const accessCache = new WeakMap();
function excludedSets(man) {
  if (!accessCache.has(man)) {
    const ids = new Set(raidSets);
    for (const d of Object.values(man.items)) {
      if (d.t === 2 && d.set && raidSource.test(d.src || "")) ids.add(d.set);
    }
    accessCache.set(man, ids);
  }
  return accessCache.get(man);
}

export const isRaidArmor=(a,man)=>excludedSets(man).has(a.setHash) || raidSource.test(man.items[a.hash]?.src || "");

// Prioritize complete outfits and active set perks. Compare the player's stat
// and archetype priorities within those choices. At most 32 slot masks per set.
function replaceMissingSlots(rows, legs, man, score, cls, notes, toGet) {
  const gaps = rows.filter(r => r.raid || r.missingSet);
  if (!gaps.length) return;
  const owned = new Map();
  for (const a of legs) {
    const i = gaps.findIndex(r => r.slot === a.slot);
    if (i < 0) continue;
    const h = a.setHash || 0;
    if (!owned.has(h)) owned.set(h, []);
    const group = owned.get(h);
    if (!group[i] || score(a) > score(group[i])) group[i] = a;
  }
  const fixed = rows.filter(r => !gaps.includes(r) && r.use).map(r => r.use);
  const count = h => fixed.filter(a => a.setHash === h).length;
  const perks = (h, n) => (man.sets[h]?.p || []).filter(([need]) => count(h) < need && count(h) + n >= need);
  // Prefer bonuses that support the original perk's combat loop, and give
  // extra weight to healing and damage resistance for this fireteam.
  const themes = [/grenade/i, /melee/i, /heavy ammo/i, /special ammo/i, /orb(s)? of power/i,
    /super (damage|energy)/i, /finisher/i, /weapon damage/i, /sword/i, /ammo brick/i];
  const lostText = [...new Set(gaps.map(r => r.targetHash))].flatMap(h =>
    (man.sets[h]?.p || []).filter(([n]) => n <= gaps.filter(r => r.targetHash === h).length)
      .map(([, , desc]) => desc)).join(" ");
  const relevant = themes.filter(pattern => pattern.test(lostText));
  const benefit = ([, , desc = ""]) =>
    (relevant.some(pattern => pattern.test(desc)) ? 450 : 0) +
    (/heal|damage resistance|damage reduction|restoration|overshield/i.test(desc) ? 180 : 0);
  let plans = new Map([[0, { value: 0, picks: [] }]]);
  for (const [h, group] of owned) {
    const next = new Map(plans);
    const available = group.reduce((m, a, i) => m | (1 << i), 0);
    for (const [mask, plan] of plans) {
      const free = available & ~mask;
      for (let bits = free; bits; bits = (bits - 1) & free) {
        const add = group.filter((a, i) => bits & (1 << i));
        const activated = perks(h, add.length);
        const value = plan.value + 100000 * add.length + 10000 * activated.length +
          activated.reduce((sum, p) => sum + benefit(p), 0) +
          add.reduce((sum, a) => sum + score(a), 0);
        if (value > (next.get(mask | bits)?.value ?? -1)) {
          next.set(mask | bits, { value, picks: plan.picks.concat(add) });
        }
      }
    }
    plans = next;
  }
  const picks = [...plans.values()].sort((a, b) => b.value - a.value)[0].picks;
  const lost = [...new Set(gaps.map(r => r.raid || r.missingSet))];
  notes.push("Owned alternatives for " + lost.join(" and ") + ". Check active bonuses below. " +
    "Owned alternatives favor filled slots, then active bonuses. Similar perk effects, survivability and your stat preferences break ties.");
  for (const r of gaps) {
    const a = picks.find(x => x.slot === r.slot);
    r.use = a || null;
    r.status = a ? "close" : "missing";
    const active = a ? perks(a.setHash, picks.filter(x => x.setHash === a.setHash).length) : [];
    r.bonusAlternative = active.length > 0;
    r.note = a ? "Instead of " + (r.raid || r.missingSet) + " · " + (a.set || "no set") +
      (active.length ? " · " + active.map(([,name]) => name).join(", ") : " · stat stand-in")
      : "No non-raid armor owned for this slot";
  }

  // Only recommend known PvE sources for an unfilled slot or an unpaired
  // replacement. Never infer farmability from a missing source string.
  const routes = new Map([
    [428813981, "Dreaming City activities"], [3090557911, "Europa activities"],
    [2250480800, "Moon activities"], [3283637820, "Neomuna activities"],
    [2554324129, "EDZ activities"], [2481896422, "Throne World activities"],
    [1490136267, "Prophecy dungeon"], [1658353742, "Warlord’s Ruin dungeon"],
    [3639539903, "Vesper’s Host dungeon"], [1507061013, "Grasp of Avarice dungeon"],
  ]);
  const worn = fixed.concat(picks);
  const loose = gaps.filter(r => r.raid).filter(r => !r.use?.setHash || !perks(r.use.setHash,
    picks.filter(a => a.setHash === r.use.setHash).length).length);
  if (!loose.length) return;
  const options = [];
  for (const [h, src] of routes) {
    if (!man.sets[h] || excludedSets(man).has(h)) continue;
    const have = worn.filter(a => a.setHash === h).length;
    const need = man.sets[h].p?.find(([n]) => n > have);
    const slots = loose.filter(r => r.use?.setHash !== h && Object.values(man.items).some(d =>
      d.t === 2 && d.set === h && d.c === cls && d.st === SUBTYPE_BY_SLOT[r.slot]));
    if (slots.length) options.push({ h, src, slots, need, have,
      cost: need && need[0] - have <= slots.length ? need[0] - have : 99 });
  }
  const chosen = options.sort((a,b) => a.cost - b.cost ||
    Number(a.src.includes("dungeon")) - Number(b.src.includes("dungeon")) ||
    benefit(b.need || []) - benefit(a.need || []))[0];
  if (!chosen) return;
  const { h, src, slots, cost, need } = chosen;
  const targets = new Set(slots.filter(r => !r.use));
  if (cost < 99) for (const r of slots) if (targets.size < cost) targets.add(r);
  for (const r of targets) toGet.push({ replacementSlot: r.slot, replacementSet: h, name: man.sets[h].n + " " + r.slot, src,
    why: cost < 99 ? "Non-raid option for " + need[1] : "Fill the empty slot without raiding" });
}

export function planBuild(b, data, man, { cls, subclass, stats, archetypes, sourceArmor, sourceSubclass, preferredId }) {
  const clsName = CLASS_NAMES[cls];
  const rows = [], toGet = [], notes = [];
  const pri = (stats || []).filter(Boolean);
  const want = new Set(archetypes || []); // wanted armor archetypes; empty means any
  const archOk = (a) => !want.size || want.has(a.archetype);
  const archText = [...want].join(" or ");
  // A wanted archetype beats any stat roll; then the stat priority (3/2/1), then tier.
  const score = (a) => (want.size && want.has(a.archetype) ? 500 : 0) +
    pri.reduce((s, h, i) => s + (a.base[h] || 0) * (3 - i), 0) + a.tier * 4 + a.total * 0.1;
  const best = (list) => list.slice().sort((x, y) => score(y) - score(x))[0] || null;
  const mine = data.armor.filter((a) => a.cls === clsName || (a.cls === "Any" && a.slot !== "Class Item"));

  // Exotic armor: the build's one for this class.
  const ex = b.exotics.find((e) => e.hashes.some((h) => man.items[h]?.c === cls));
  let exSlot = null, exMissing = false;
  if (ex) {
    const def = man.items[ex.hashes.find((h) => man.items[h]?.c === cls)];
    exSlot = Object.keys(SUBTYPE_BY_SLOT).find((s) => SUBTYPE_BY_SLOT[s] === def.st) || null;
    const copies = mine.filter((a) => a.exotic && a.name === ex.name);
    const own = (preferredId && copies.find(a=>a.id===preferredId)) || best(copies);
    if (preferredId && own && own.id !== preferredId) notes.push("Original exotic roll unavailable. Check the replacement.");
    if (own) rows.push({ part: "armor", slot: exSlot, exoticGoal: ex.name, want: ex.name, use: own, status: archOk(own) ? "exact" : "close",
      note: archOk(own) ? "" : `No ${archText} copy yet` });
    else {
      exMissing = true;
      toGet.push({ name: ex.name, why: `Exotic armor (${exSlot})`, src: sourceOf(man, (d) => d.n === ex.name && d.c === cls) });
    }
  }
  if (b.exotics.length > 1) notes.push(`The build names more than one exotic armor piece: using ${ex ? ex.name : "none for this class"}.`);

  // Legendary slots, filled from the build's armor sets where possible.
  const excluded = excludedSets(man);
  const legs = mine.filter(a => !a.exotic && !excluded.has(a.setHash) &&
    !raidSource.test(man.items[a.hash]?.src || ""));
  const bestIn = (slot, setHash) => best(legs.filter((a) => a.slot === slot && (setHash == null || a.setHash === setHash)));
  const free = ARMOR_SLOTS.filter((s) => s !== exSlot);
  const distinctSets = [...new Map(b.sets.map((s) => [s.hashes[0], s])).values()];
  const sets = sourceArmor ? distinctSets : distinctSets.slice(0, 2);
  if (!sourceArmor && distinctSets.length > 2) notes.push(`The build names ${distinctSets.length} armor sets; planning for ${sets.map((s) => s.name).join(" and ")}.`);
  const target = {}; // slot -> set hash
  if (sets.length === 1) free.forEach((s) => (target[s] = sets[0].hashes[0]));
  // Two two-piece bonuses can move among the four non-exotic slots.
  const flexible = sourceArmor && free.length === 4 && sets.length === 2 &&
    sets.every(s => free.filter(slot => sourceArmor[slot]?.set === s.hashes[0]).length === 2);
  if ((!sourceArmor || flexible) && sets.length === 2) {
    const [A, B] = sets.map((s) => s.hashes[0]);
    let bestPlan = null, bestVal = -1;
    const pairs = [];
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) pairs.push([free[i], free[j]]);
    for (const pa of pairs) {
      const rest = free.filter((s) => !pa.includes(s));
      for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) {
        const pb = [rest[i], rest[j]];
        const picks = [...pa.map((s) => bestIn(s, A)), ...pb.map((s) => bestIn(s, B))];
        const pairsOn = Number(!!(picks[0] && picks[1])) + Number(!!(picks[2] && picks[3]));
        const unchanged = flexible ? pa.filter(slot => sourceArmor[slot].set === A).length : 0;
        const val = pairsOn * 100000 + picks.filter(Boolean).length * 10000 +
          picks.reduce((t, p) => t + (p ? score(p) : 0), 0) + unchanged * 0.01;
        if (val > bestVal) { bestVal = val; bestPlan = [pa, pb]; }
      }
    }
    if (bestPlan) { bestPlan[0].forEach((s) => (target[s] = A)); bestPlan[1].forEach((s) => (target[s] = B)); }
  }
  const setName = (h) => man.sets[h]?.n || "set";
  const setNeed = {};
  // What the row asks for, e.g. "Luminopotent piece" (wanted archetypes are shown above the table).
  const wantLabel = (what, suffix) => [what, suffix].filter(Boolean).join(" ");
  for (const slot of ARMOR_SLOTS) {
    if (slot === exSlot && !exMissing) continue;
    const original = sourceArmor?.[slot];
    const set = flexible ? target[slot] : original ? original.set : target[slot];
    if (slot !== exSlot && (excluded.has(set) || (original && raidSource.test(man.items[original.hash]?.src || "")))) {
      const raid = set ? setName(set) : original.name;
      rows.push({ part: "armor", slot, raid, targetHash: set, want: raid + " (raid)", use: null, status: "missing" });
      continue;
    }
    const pick = set ? bestIn(slot, set) : null;
    const any = bestIn(slot, null);
    if (slot === exSlot && exMissing) {
      rows.push({ part: "armor", slot, exoticGoal: ex.name, want: ex.name, use: any, status: "missing", note: any ? `Stand-in until you get ${ex.name}` : "" });
    } else if (original && !set) {
      const copy = best(legs.filter(a => a.slot === slot && a.hash === original.hash));
      rows.push({ part: "armor", slot, originalGoal: original, want: original.name, use: copy || any,
        status: copy ? (archOk(copy) ? "exact" : "close") : "missing", note: copy ? "" : "Original armor missing" });
      if (!copy) toGet.push({ name: original.name, why: "DIM armor", src: man.items[original.hash]?.src || "" });
    } else if (pick) {
      const ok = archOk(pick);
      rows.push({ part: "armor", slot, matchedSet: set, want: wantLabel(setName(set), "piece"), use: pick, status: ok ? "exact" : "close",
        note: ok ? "" : `No ${archText} one yet` });
      if (!ok) (setNeed[set] ||= []).push(slot);
    } else if (set) {
      rows.push({ part: "armor", slot, missingSet: setName(set), targetHash: set, want: wantLabel(setName(set), "piece"), use: any, status: any ? "close" : "missing",
        note: `No ${setName(set)} ${slot.toLowerCase()} yet` });
      (setNeed[set] ||= []).push(slot);
    } else {
      const ok = any && archOk(any);
      rows.push({ part: "armor", slot, want: wantLabel("Best stats", ""), use: any, status: !any ? "missing" : ok ? "exact" : "close",
        note: any && !ok ? `No ${archText} one yet` : "" });
    }
  }
  for (const [h, slots] of Object.entries(setNeed)) {
    for (const slot of slots) {
      toGet.push({ name: `${setName(h)} ${slot}` + (want.size ? ` (${archText})` : ""), why: `For the ${setName(h)} set bonus`,
        src: ({ "Crystocrene": "Europa activities", "CODA": "Prophecy dungeon" })[setName(h)] || sourceOf(man, (d) => d.set === +h && d.c === cls && d.st === SUBTYPE_BY_SLOT[slot]) ||
          sourceOf(man, (d) => d.set === +h) });
    }
  }
  replaceMissingSlots(rows, legs, man, score, cls, notes, toGet);
  const shown = new Map(sets.map(s => [s.hashes[0], s]));
  for (const r of rows) if ((r.raid || r.missingSet) && r.use?.setHash) {
    const h = r.use.setHash;
    shown.set(h, { name: setName(h), hashes: [h] });
  }
  const setSummary = [...shown.values()].map((s) => {
    const h = s.hashes[0];
    const have = rows.filter((r) => r.part === "armor" && r.use && r.use.setHash === h).length;
    return { name: s.name, have, bonuses: (man.sets[h]?.p || []).map(([n, name, desc]) => ({ n, name, desc, on: have >= n })) };
  });

  // Weapons: the first one per slot goes into the loadout, later ones are listed as alternatives.
  const usedSlots = new Set();
  let exoticUsed = false;
  for (const bw of b.weapons) {
    const def = man.items[bw.hashes[0]];
    if (!def) continue;
    const slot = WEAPON_SLOT[def.b] || "?";
    const element = ELEMENT[def.e] || "?";
    const conflict = exoticUsed && def.r === 6;
    const alt = usedSlots.has(slot) || conflict;
    const label = bw.name + (bw.perks.length ? ` (${bw.perks.join(" + ")})` : "");
    const src = sourceOf(man, (d) => d.n === bw.name && d.t === 3);
    const own = data.weapons.filter((w) => w.name === bw.name && w.slot === slot && (w.rarity === "Exotic") === (def.r === 6))
      .map((w) => ({ w, have: bw.perks.length - missingTraits(w, bw.perks).length }))
      .sort((x, y) => y.have - x.have || gradeRank(x.w) - gradeRank(y.w) || y.w.tier - x.w.tier || y.w.power - x.w.power)[0];
    let row;
    if (own) {
      const miss = missingTraits(own.w, bw.perks);
      row = { part: "weapon", slot, want: label, use: own.w, status: miss.length ? "close" : "exact",
        note: miss.length ? `Cannot equip together on this copy. Missing or conflicting traits: ${miss.join(", ")}` : "" };
      if (miss.length && !alt) toGet.push({ name: bw.name, why: `Better roll: ${bw.perks.join(" + ")}`, src });
    } else {
      const similar = data.weapons.filter((w) => w.type === def.tn && w.slot === slot && (def.r === 6 || w.rarity !== "Exotic"))
        .sort((x, y) => Number(y.element === element) - Number(x.element === element) || gradeRank(x) - gradeRank(y) ||
          y.tier - x.tier || y.power - x.power);
      const sub = similar[0] || null;
      row = { part: "weapon", slot, want: label, use: sub, status: sub ? "close" : "missing",
        note: sub ? `Stand-in: same type${sub.element === element ? " and element" : `, ${sub.element} instead of ${element}`}` : "You own nothing similar" };
      if (!alt) toGet.push({ name: bw.name, why: bw.perks.length ? `Wanted roll: ${bw.perks.join(" + ")}` : "Weapon in the build", src });
    }
    if (alt) { row.status = "alt"; row.note = "Alternative in the build (not in the link)" + (row.note ? ". " + row.note : ""); }
    else {
      usedSlots.add(slot);
      if (row.use?.rarity === "Exotic") exoticUsed = true;
    }
    if (conflict) row.note = "Only one exotic weapon can be equipped. Alternative excluded from link.";
    row.weaponGoal = { name: bw.name, perks: bw.perks, src, exotic: def.r === 6 };
    rows.push(row);
  }

  // Subclass: put each ability, aspect and fragment into the right socket.
  const sub = { def: subclass, inst: null, overrides: {}, placed: [], skipped: [] };
  if (subclass) {
    sub.inst = data.subclassItems.find((s) => s.hash === subclass.hash) || null;
    const kinds = subclass.sk.map((x) => plugKind(man.plugs[x]?.c || ""));
    const taken = new Set();
    // DIM indexes are authoritative. Name matching can move fragments or confuse Prismatic variants.
    if (sourceSubclass?.hash === subclass.hash) {
      for (const [key, hash] of Object.entries(sourceSubclass.socketOverrides || {})) {
        const idx = Number(key);
        const plug = man.plugs[hash];
        const kind = plugKind(plug?.c);
        if (!Number.isInteger(idx) || String(idx) !== key || idx < 0 || idx >= kinds.length ||
            !Number.isInteger(hash) || !kind || (kinds[idx] && kinds[idx] !== kind) ||
            !["shared", CLASS_KEY[cls]].includes(plugClass(plug.c))) {
          sub.skipped.push(plug?.n || `Unknown DIM plug in socket ${key}`);
          continue;
        }
        sub.overrides[idx] = hash;
        sub.placed.push({ kind, name: plug.n || KIND_LABEL[kind] });
      }
      if (!sub.placed.length) notes.push("No usable subclass choices in this share. Check the original in DIM.");
    } else for (const kind of ABILITY_KINDS) {
      for (const a of b.abilities.filter((x) => x.kind === kind)) {
        const h = a.hashes.find((x) => {
          const c = man.plugs[x]?.c || "";
          return plugElement(c) === subclass.el && ["shared", CLASS_KEY[cls]].includes(plugClass(c));
        });
        const idx = kinds.findIndex((k, i) => k === kind && !taken.has(i));
        if (!h) { sub.skipped.push(`${a.name} (not part of ${subclass.name})`); continue; }
        if (idx < 0) { sub.skipped.push(`${a.name} (no free ${KIND_LABEL[kind].toLowerCase()} slot)`); continue; }
        taken.add(idx);
        sub.overrides[idx] = h;
        sub.placed.push({ kind, name: a.name });
      }
    }
    if (!sub.inst) notes.push(`${subclass.name} wasn't found on your ${clsName}, so the link leaves the subclass out.`);
  }

  const items = rows.filter((r) => r.use && r.status !== "alt").map((r) => r.use);
  // Base stats of the five armor pieces added up (before mods, masterwork and tuning).
  const worn = rows.filter((r) => r.part === "armor" && r.use).map((r) => r.use);
  const totals = key => {
    if (!worn.length || worn.some(a => a.statsVerified === false || !a[key])) return {};
    const result = Object.fromEntries(STATS.map(([h]) => [h, worn.reduce((t, a) => t + (a[key][h] || 0), 0)]));
    result.total = Object.values(result).reduce((a, b) => a + b, 0);
    return result;
  };
  const statTotals = totals("base"), fullTotals = totals("full");
  return { cls, clsName, rows, toGet, notes, sub, setSummary, items, statTotals, fullTotals, pri, want: [...want],
    matched: rows.filter((r) => r.status === "exact").length, total: rows.filter((r) => r.status !== "alt").length };
}

// Gear tiers: Bungie Update 9.7.0. Source and encounter references linked in the UI.
const destinations = {
  "Reverie Dawn": "Dreaming City", Crystocrene: "Europa", Dreambane: "Moon",
  Wildwood: "EDZ", Veritas: "Throne World", "Exodus Down": "Nessus", "Seventh Seraph": "Cosmodrome",
};
const dungeons = {
  CODA: "Prophecy", "Techeun's Regalia": "Shattered Throne", "Apostate's Blade": "Pit of Heresy",
  "Yearning Echo": "Grasp of Avarice", "Deep Explorer": "Duality", "TM Custom": "Spire of the Watcher",
  "Taken King": "Ghosts of the Deep", "Dark Age": "Warlord’s Ruin", Spacewalk: "Vesper’s Host",
  Flain: "Sundered Doctrine", "Sage Protector": "Equilibrium"
};

function farmRoute(set, slot, src, exotic) {
  const key = set.replace(/’/g, "'");
  if (key === "Thunderhead") return ["Neomuna", "Run Heroic public events for a chance at Tier 5. Neomuna is outside the Distortion cycle."];
  const world = destinations[key];
  if (world) return [world, "Run Heroic public events during a Distortion for Tier 5 rewards. Outside it, Heroic has a chance at Tier 5."];
  const dungeon = dungeons[key];
  if (dungeon) {
    const encounter = key !== "CODA" ? "Repeat encounters that drop this slot."
      : slot === "Arms" ? "Repeat the Hexahedron (Cube)."
      : slot === "Legs" || slot === "Class Item" ? "Repeat Phalanx Echo, the first boss."
      : "Defeat Kell Echo and open the final Emissary chest for helmet or chest armor.";
    return [dungeon + " · Dungeon", "When featured, run Standard for Tier 5. " + encounter];
  }
  if (exotic && slot !== "Class Item") return ["Exotic armor",
    "Check Rahool’s focusing menu if unlocked. Look for an Armor 3.0 drop, not a Collections copy. " + src];
  return [src || "Source unknown", "Tier 5 route unverified. Check the Director before farming."];
}

// For two pairs, any placement works. Minimize the number of new rolls
// required, then prefer slots where the player already has the right set.
export function farmItems(entries, data, man, armorGoals = []) {
  const grouped = new Map();
  for (const { build, plan } of entries) {
    for (const row of plan.rows) {
      const w = row.weaponGoal;
      if (!w || row.status === "alt" || raidSource.test(w.src)) continue;
      const copies = data.weapons.filter(a => a.name === w.name && a.slot === row.slot);
      const tiered = !w.exotic && copies.some(a => a.tier > 0);
      if (copies.some(a => (!tiered || a.tier === 5) && !missingTraits(a, w.perks).length)) continue;
      const key = JSON.stringify(["weapon", w.name, w.perks]);
      if (!grouped.has(key)) grouped.set(key, { name:w.name, cls:"Weapon", want:w.perks,
        why: copies.length ? (tiered ? "Tier 5 roll" : "Missing perks") : "Missing",
        place:w.src || "Source unknown", method:w.name === "The Other Half" ? "Run Dares of Eternity and use Treasure Keys at Xûr’s chest. Craft if the pattern is unlocked. No verified Tier 5 route." : "Check the weapon reward pool. Tier 5 availability unverified.", builds:[] });
      grouped.get(key).builds.push(build.name);
    }
    const mine = data.armor.filter(a => a.cls === plan.clsName || a.cls === "Any");
    const matches = (goal, slot) => mine.filter(a => a.slot === slot &&
      (goal.set ? a.setHash === goal.set : goal.exotic ? a.exotic && a.name === goal.name : a.hash === goal.hash));
    const fits = a => !plan.want.length || plan.want.includes(a.archetype);
    const done = a => a.tier === 5 && fits(a);
    const goals = [];
    for (const row of plan.rows.filter(r => r.part === "armor")) {
      if (row.raid) {
        const fallback = plan.toGet.find(t => t.replacementSlot === row.slot);
        const set = fallback?.replacementSet || row.use?.setHash;
        if (set) goals.push({ slot: row.slot, set, alternative: true });
        continue;
      }
      const set = row.matchedSet || row.targetHash;
      if (set) goals.push({ slot: row.slot, set });
      else if (row.exoticGoal) goals.push({ slot: row.slot, exotic: true, name: row.exoticGoal });
      else if (row.originalGoal) goals.push({ slot: row.slot, ...row.originalGoal });
    }
    const parts = goals.filter(g => g.set && !g.alternative);
    const ids = [...new Set(parts.map(g => g.set))];
    if (parts.length === 4 && ids.length === 2 && parts.filter(g => g.set === ids[0]).length === 2) {
      let best = -1, choice;
      for (let mask = 1; mask < 16; mask++) {
        const sets = parts.map((_, i) => ids[(mask >> i) & 1]);
        if (sets.filter(h => h === ids[0]).length !== 2) continue;
        const value = parts.reduce((sum, g, i) => {
          const copies = matches({set:sets[i]}, g.slot);
          return sum + (copies.some(done) ? 100 : copies.length ? 10 : 0) + Number(g.set === sets[i]);
        }, 0);
        if (value > best) { best = value; choice = sets; }
      }
      parts.forEach((g, i) => g.set = choice[i]);
    }
    for (const g of goals) {
      const copies = matches(g, g.slot);
      const set = man.sets[g.set]?.n || "";
      const covered = copies.some(done);
      if (destinations[set]) armorGoals.push({
        set, cls:plan.clsName, slot:g.slot, build:build.name + (g.alternative ? " (raid substitute)" : ""),
        want:plan.want, status:covered ? "Covered" : !copies.length || !copies.some(fits) ? "Farm" : "Upgrade"
      });
      if (covered) continue;
      const name = g.set ? (set || "Unknown set") + " · " + g.slot : g.name;
      const key = JSON.stringify([plan.cls, g.set || name, g.slot, [...plan.want].sort()]);
      if (!grouped.has(key)) {
        const src = sourceOf(man, d => d.t === 2 && d.c === plan.cls &&
          (g.set ? d.set === g.set && d.st === SUBTYPE_BY_SLOT[g.slot] : d.n === name));
        if (raidSource.test(src) || excludedSets(man).has(g.set)) continue;
        const [place, method] = farmRoute(set, g.slot, src, g.exotic);
        const tier = Math.max(0, ...copies.filter(fits).map(a => a.tier));
        const why = !copies.length ? "Missing" : !copies.some(fits) ? "Different archetype" :
          tier ? "Upgrade from T" + tier : "Check tier in game";
        grouped.set(key, { name, cls:plan.clsName, want:plan.want, why, place, method, builds:[] });
      }
      grouped.get(key).builds.push(build.name + (g.alternative ? " (raid substitute)" : ""));
    }
  }
  return [...grouped.values()].sort((a,b) => a.place.localeCompare(b.place) || a.name.localeCompare(b.name));
}

// Planner goals include completed slots after flexible set placement. A saved
// loadout only proves use of identified pieces, never the identity of lost IDs.
export function distortionAdvice(goals, armor, loadouts, excluded, plannedClasses) {
  const byId = new Map(armor.map(a => [a.id, a]));
  const classes = new Set(plannedClasses);
  const needs = [...goals];
  for (const l of loadouts) {
    if (excluded.has(l.key)) continue;
    for (const id of l.ids) {
      const a = byId.get(id);
      if (!a || a.exotic || !["Warlock", "Titan"].includes(a.cls)) continue;
      classes.add(a.cls);
      if (!destinations[a.set]) continue;
      const covered = a.tier === 5 || (a.archetype && a.archetype !== "Unknown" &&
        armor.some(b => b.cls === a.cls && b.set === a.set && b.slot === a.slot &&
          b.archetype === a.archetype && b.tier === 5));
      needs.push({set:a.set, cls:a.cls, slot:a.slot, build:l.name,
        want:a.archetype ? [a.archetype] : [],
        status:covered ? "Covered" : a.tier ? "Upgrade" : "Check tier"});
    }
  }
  return Object.fromEntries(Object.entries(destinations).map(([set, zone]) => {
    const rows = ["Warlock", "Titan"].map(cls => {
      const matches = needs.filter(g => g.cls === cls && g.set === set);
      const status = ["Farm", "Upgrade", "Check tier", "Covered"].find(s => matches.some(g => g.status === s))
        || (classes.has(cls) ? "No match" : "No build data");
      return {cls, status, matches};
    });
    return [zone, {set, rows}];
  }));
}
