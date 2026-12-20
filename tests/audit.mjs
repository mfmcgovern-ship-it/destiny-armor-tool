// Run with node --experimental-default-type=module tests/audit.mjs
import { fitOf } from "../site/js/fit.js";
import { STATS, discardPicks, gradeWeapons, markDuplicates, parseProfile } from "../site/js/analysis.js";
import { planBuild } from "../site/js/planner.js";

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function piece(id, archetype, extra = {}) {
  const a = { id, archetype, cls: "Titan", slot: "Arms", name: "Example", hash: 1,
    tier: 5, set: "Techsec", setHash: 10, exotic: false, total: 75,
    base: Object.fromEntries(STATS.map(([h], i) => [h, [5,5,5,30,25,5][i]])), ...extra };
  return { ...a, fit: fitOf(a) };
}
const bad = piece("a", "Grenadier");
const good = piece("b", "Gunner");
const only = new Set(["misfit"]);
for (const extra of [{tier: 4}, {setHash: 20}, {cls: "Hunter"}, {slot: "Helmet"}, {archetype: "Unknown"}]) {
  check(!discardPicks([bad, piece("c", "Gunner", extra)], only).length, "invalid replacement");
}
const batch = Array.from({length: 799}, (_, i) => ({...bad, id: String(i)}));
const picks = discardPicks([...batch, good], only);
check(picks.length === 799 && picks.every(p => p.keep === good && p.item !== good), "misfit-only selection");
check(!discardPicks([{...bad, equipped: true}, good]).length, "equipped armor");
check(!discardPicks([0,4].map(tier => piece(String(tier), "Gunner", {exotic: true, slot: "Class Item", tier}))).length, "exotic class items");
const different = {...bad, id: "d", base: {...bad.base, [STATS[3][0]]: 25, [STATS[4][0]]: 30}};
check(!discardPicks([bad, different]).length, "different stat distributions");
check(discardPicks([bad, {...bad, id: "copy"}]).length === 1, "identical armor");

const man = { items: {1: {t:3, n:"One", r:6, b:1498876634}, 2: {t:3, n:"Two", r:6, b:2465295065}},
  plugs: {1:{n:"A",c:"frames"}, 2:{n:"B",c:"frames"}, 3:{n:"C",c:"frames"}} };
const data = parseProfile({profileInventory:{data:{items:[1,2].map(i => ({itemHash:i,itemInstanceId:String(i)}))}},
  itemComponents:{sockets:{data:{1:{sockets:[{plugHash:1},{plugHash:3}]},2:{sockets:[{plugHash:1},{plugHash:2}]}}},
  reusablePlugs:{data:{1:{plugs:{0:[{plugItemHash:2}]}}}}}}, man);
const [one,two] = data.weapons;
gradeWeapons(data.weapons, {p:["A","B"], w:{one:[[7,0,1]], two:[[7,0,1]]}});
check(one.grade === "B" && two.grade === "S", "trait compatibility");
const other = {...two, hash:1, name:"One"};
markDuplicates([one, other]);
check(!one.dupe && !other.dupe, "different weapon rolls");
const weapons = data.weapons.map(w => ({name:w.name, hashes:[w.hash], perks:["A","B"]}));
const plan = planBuild({weapons, sets:[], exotics:[]}, data, man, {cls:0});
check(plan.items.length === 1 && plan.items[0] === one && plan.rows.find(r => r.use === one).status === "close", "planner constraints");
