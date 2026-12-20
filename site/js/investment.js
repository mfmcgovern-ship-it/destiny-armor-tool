import { STATS, rollInfo } from "./analysis.js?v=dev";
import { ARCH } from "./fit.js?v=dev";
import { guidesByExotic } from "./build-guides.js?v=dev";

// Editorial PvE recommendations: preferred stats, breadth (out of 15), use case.
// Separate from guide metadata so changing build advice doesn't rewrite sources.
const profiles = {
  "Rime-coat Raiment": ["Grenade Health Super",15,"Bleak Watcher crowd control"],
  "Starfire Protocol": ["Grenade Weapons Super",14,"Fusion Grenade damage"],
  "Speaker's Sight": ["Grenade Class Health",15,"Healing Grenade support"],
  "Fallen Sunstar": ["Class Grenade Melee",13,"Ionic Trace ability cycling"],
  "Nezarec's Sin": ["Grenade Class Melee",15,"Void weapon ability cycling"],
  "Synthoceps": ["Melee Health Super",15,"Close-range melee damage"],
  "Heart of Inmost Light": ["Grenade Class Melee",15,"Rotate all three abilities"],
  "Cuirass of the Falling Star": ["Super Melee Health",13,"Thundercrash burst damage"],
  "Dawn Chorus": ["Super Melee Health",11,"Scorch and Daybreak"],
  "Crown of Tempests": ["Super Grenade Melee",12,"Arc ability chains"],
  "Apotheosis Veil": ["Super Grenade Melee",8,"Post-Super burst window"],
  "Sanguine Alchemy": ["Class Weapons Health",9,"Stationary weapon damage"],
  "Icefall Mantle": ["Class Health Super",12,"Stasis survivability"],
  "Actium War Rig": ["Weapons Health Super",8,"Auto rifles and machine guns"],
  "Mataiodoxía": ["Melee Health Super",12,"Arcane Needle suspend"],
  "Karnstein Armlets": ["Melee Health Grenade",12,"Melee healing"],
  "Verity's Brow": ["Grenade Weapons Health",13,"Matching weapon kills for grenades"],
  "Cenotaph Mask": ["Weapons Class Health",8,"Trace rifle team support"],
  "Wishful Ignorance": ["Melee Health Super",11,"Frenzied Blade chains"],
  "Eye of Another World": ["Grenade Class Melee",12,"Passive ability uptime"],
};
const niche = new Set(["Ophidian Aspect","One-Eyed Mask","Dunemarchers","Astrocyte Verse","Wings of Sacred Dawn","Promethium Spur"]);
const raidExamples = new Set(["Vex Mythoclast","Hezen Vengeance","Acasia's Dejection","Imminence","Commemoration","Swordbreaker","Sacred Provenance","Conditional Finality"]);
export function evaluate(row, armor, weapons = []) {
  const a = row.item;
  const copies = armor.filter(b => b.exotic && b.name === a.name && b.cls === a.cls);
  const covered = copies.some(b => b.masterworked || b.masterworkLevel === 5);
  const guides = (guidesByExotic[a.name] || []).map(g => ({
    ...g, missing:g.weapons.filter(n => !weapons.some(w => w.name === n))
  }));
  const raid = guides.length > 0 && guides.every(g => g.missing.some(n => raidExamples.has(n)));
  const [focus, breadth, role] = profiles[a.name] || [a.fit.wants.join(" "), niche.has(a.name) ? 3 : 8, a.fit.group];
  const stats = [...new Set([...focus.split(" "), "Health", "Weapons"])].slice(0,3);
  const {third, targets} = rollInfo(a);
  const [primary, secondary] = ARCH[a.archetype];
  const active = row.builds.length > 0 || a.equipped;
  const fit = (primary === stats[0] ? 10 : stats.includes(primary) ? 7 : 4) +
    (stats.includes(secondary) ? 6 : 2) + (stats.includes(third) ? 6 : 0) +
    (targets.includes(stats[0]) ? 3 : targets.some(n => stats.includes(n)) ? 2 : 0);
  // Recency is fixed to the sample date. No inference of player usage percentages.
  const interest = Math.max(0,...guides.map(g => 5 + (g.date >= "2026-01-01" ? 6 : g.date >= "2025-01-01" ? 4 : 1) +
    Math.min(14,Math.round(2 * Math.log2(1 + (g.favorites || 0))))));
  const personal = (a.cls === "Warlock" ? 7 : a.cls === "Titan" ? 3 : 0) +
    (niche.has(a.name) ? 1 : 9) + (active ? 4 : 0);
  const factors = {Interest:interest, Roll:fit, Playstyle:personal, Versatility:breadth,
    Coverage:covered ? 0 : 10, Gain:Math.min(5, row.low.filter(n=>stats.includes(n)).length * 2 + 1 + a.masterworkLevel)};
  const score = Object.values(factors).reduce((s,n)=>s+n,0);
  const grade = a.cls === "Hunter" || (niche.has(a.name) && !active) ? "C" :
    fit < 12 || a.tier < 5 ? "Farm" : score < 60 ? "C" :
    covered || !guides.length || raid ? "B" : score >= 80 ? "S" : score >= 74 ? "A" : "B";
  return {copies, guides, covered, raid, stats, role, factors, score, grade};
}

export const materials = ["Glimmer","Cores","Prisms","Shards"];
export function readMaterials(profile) {
  const inventory = profile.profileInventory?.data?.items || [];
  const currencies = profile.profileCurrencies?.data?.items || [];
  return [3159615086,3853748946,4257549984,4257549985].map((hash,i) => {
    const stacks = (i === 0 && currencies.some(x=>x.itemHash===hash) ? currencies : inventory)
      .filter(x=>x.itemHash===hash);
    return stacks.length ? stacks.reduce((s,x)=>s+x.quantity,0) : null;
  });
}

// Bungie TWID 2025-07-03, exotic armor, indexed by current level.
export function cost(level, extra = false) {
  const steps = [[1500,1,0,0],[3000,2,0,0],[5000,3,1,0],[7000,4,extra?2:1,1],[8500,5,2,2]];
  return materials.map((_,i)=>steps.slice(level).reduce((s,x)=>s+x[i],0));
}

export const grades = ["S","A","B","C","Farm","Deferred"];
// Class preferences apply to the first six eligible upgrades only.
// Preserve each class's score order and never promote a hold or a deferred roll.
function prioritize(ranked) {
  const remaining = ranked.filter(r=>r.band==="S" || r.band==="A");
  const first = [];
  for (const cls of ["Warlock","Warlock","Warlock","Titan","Warlock","Titan"]) {
    if (!remaining.length) break;
    const index = remaining.findIndex(r=>r.item.cls===cls);
    const [row] = remaining.splice(index < 0 ? 0 : index,1);
    row.position = first.length + 1;
    first.push(row);
  }
  return [...first, ...ranked.filter(r=>!r.position)];
}

export function allocate(rows, balances, reserve, deferred, extra) {
  const valid = x => Number.isSafeInteger(x) && x >= 0;
  const ready = materials.every((_,i)=>valid(balances[i]) && valid(reserve[i]));
  const left = reserve.map((n,i)=>Math.max(0,balances[i]-n));
  const sorted = rows.filter(r=>r.item.exotic).map(r=>({...r,
    band:deferred.includes(r.item.id) ? "Deferred" : r.rating.grade,
    cost:cost(r.item.masterworkLevel, extra)
  })).sort((a,b)=>grades.indexOf(a.band)-grades.indexOf(b.band) ||
    b.rating.score-a.rating.score || a.item.name.localeCompare(b.item.name));
  const ranked = prioritize(sorted);
  let count = 0;
  for (const r of ranked) {
    if (!["S","A"].includes(r.band) || !ready) continue;
    r.short = r.cost.map((n,i)=>Math.max(0,n-left[i]));
    if (!r.short.some(Boolean)) {
      r.order = ++count;
      r.cost.forEach((n,i)=>left[i]-=n);
    }
  }
  return {ranked,ready,left,count};
}
