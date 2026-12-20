import { planBuild } from "./planner.js?v=dev";

// A video draft may specify only a subclass or weapon. Avoid reserving
// generic highest-tier fillers until the player has supplied armor goals.
export function wantedRows(build, plan) {
  return plan.rows.filter(({ part, use, raid, bonusAlternative, matchedSet }) => {
    if (part !== "armor" || !use) return false;
    if (raid || bonusAlternative || (matchedSet && matchedSet === use.setHash)) return true; // Include relocated matches and useful replacements.
    const original = build.options.sourceArmor?.[use.slot];
    if (original) return original.hash === use.hash ||
      (original.set && original.set === use.setHash) || (use.exotic && original.name === use.name);
    if (!build.guide || build.options.stats.length) return true;
    return build.exotics.some(e => e.name === use.name) ||
      build.sets.some(s => s.hashes.includes(use.setHash)) ||
      build.options.archetypes.includes(use.archetype);
  });
}

// Replan on inventory refresh. Keep the saved copies as well until the player
// explicitly updates the build, so a new drop cannot silently release an old roll.
export function wishlist(builds, data, man) {
  const byId = new Map(data.armor.map(a => [a.id, a]));
  const uses = new Map();
  const entries = builds.map(build => {
    const plan = planBuild({ exotics: build.exotics, sets: build.sets, weapons: build.weapons || [], abilities: [] },
      data, man, { ...build.options, subclass: null });
    const current = wantedRows(build, plan);
    const ids = new Set([...build.saved, ...current.map(r => r.use.id)]);
    const pieces = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (!item) continue;
      const row = current.find(r => r.use.id === id);
      pieces.push({ item, reason: row ? row.note || row.want : "Saved copy" });
      if (!uses.has(id)) uses.set(id, []);
      uses.get(id).push(build.name);
    }
    return { build, pieces, plan };
  });
  return { uses, entries };
}

export function unprotected(picks, uses) {
  return picks.filter(p => !uses.has(p.item.id));
}

export function readShare(loadout, man, cls) {
  if (loadout?.classType !== cls || !Array.isArray(loadout.equipped)) {
    throw new Error("Unexpected loadout or class.");
  }
  const slots = ["Helmet", "Arms", "Chest", "Legs", "Class Item"];
  const sourceArmor = {}, sets = [], exotics = [], names = [];
  let sourceSubclass;
  for (const { hash, socketOverrides } of loadout.equipped) {
    const d = man.items[hash];
    if (!d) continue;
    if (d.t === 16) {
      if (d.c !== cls || sourceSubclass || !Array.isArray(d.sk)) throw new Error("Check the DIM subclass and class.");
      sourceSubclass = { hash: Number(hash), socketOverrides: socketOverrides ?? {} };
    }
    if (d.t === 3 || d.t === 16) names.push(d.n);
    if (d.t !== 2) continue;
    const slot = slots[d.st - 26];
    if (!slot || sourceArmor[slot] || (d.c !== cls && d.c !== 3) || ![5,6].includes(d.r)) {
      throw new Error("Unexpected armor slot or class.");
    }
    if (d.r === 6 && slot === "Class Item") throw new Error("Random exotic class perks need manual review.");
    sourceArmor[slot] = { hash: Number(hash), name: d.n, set: d.set || null };
    names.push(d.n);
    if (d.r === 6) exotics.push({ name: d.n, hashes: [Number(hash)], key: d.n.toLowerCase() });
    else if (d.set && !sets.some(s => s.hashes[0] === d.set)) {
      const name = man.sets[d.set]?.n;
      if (!name) throw new Error("Unknown armor set.");
      sets.push({ name, hashes: [d.set], key: name.toLowerCase() });
    }
  }
  if (Object.keys(sourceArmor).length !== 5 || exotics.length > 1) {
    throw new Error("Could not verify all five armor slots.");
  }
  return { sourceArmor, sourceSubclass, exotics, sets, text: names.join("\n") };
}
