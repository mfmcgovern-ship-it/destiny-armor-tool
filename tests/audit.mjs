// Run with node --experimental-default-type=module tests/audit.mjs
import { fitOf } from "../site/js/fit.js";
import { reviewArmor, rollInfo, weaponPicks, armorSearch, STATS, discardPicks, gradeWeapons, markDuplicates, parseProfile } from "../site/js/analysis.js";
import { planBuild } from "../site/js/planner.js";

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function piece(id, archetype, extra = {}) {
  const a = { id, archetype, cls: "Titan", slot: "Arms", name: "Example", hash: 1,
    tier: 5, tuning: "309000506", set: "Techsec", setHash: 10, exotic: false, total: 75,
    base: Object.fromEntries(STATS.map(([h], i) => [h, [20,0,0,30,25,0][i]])), ...extra };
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
check(discardPicks([bad,{...bad,id:"copy"},good]).length===1,"exact duplicate keeper cannot also be an archetype candidate");

const man = { items: {1: {t:3, n:"One", r:6, b:1498876634}, 2: {t:3, n:"Two", r:6, b:2465295065}},
  plugs: {1:{n:"A",c:"frames"}, 2:{n:"B",c:"frames"}, 3:{n:"C",c:"frames"}} };
const data = parseProfile({profileInventory:{data:{items:[1,2].map(i => ({itemHash:i,itemInstanceId:String(i)}))}},
  itemComponents:{sockets:{data:{1:{sockets:[{plugHash:1},{plugHash:3}]},2:{sockets:[{plugHash:1},{plugHash:2}]}}},
  reusablePlugs:{data:{1:{plugs:{0:[{plugItemHash:2}]}}}}}}, man);
const [one,two] = data.weapons;
gradeWeapons(data.weapons, {p:["A","B"], byHash:{1:[[7,0,1]], 2:[[7,0,1]]}});
check(one.grade === "B" && two.grade === "S", "trait compatibility");
const other = {...two, hash:1, name:"One"};
markDuplicates([one, other]);
check(!one.dupe && !other.dupe, "different weapon rolls");
const weapons = data.weapons.map(w => ({name:w.name, hashes:[w.hash], perks:["A","B"]}));
const plan = planBuild({weapons, sets:[], exotics:[]}, data, man, {cls:0});
check(plan.items.length === 1 && plan.items[0] === one && plan.rows.find(r => r.use === one).status === "close", "planner constraints");

const armorMan = { items: {}, sets: {}, plugs: {
  1: {n:"Gunner", c:"armor.archetype"}, 2:{n:"Grenadier", c:"armor.archetype"},
  3: {n:"Paragon", c:"armor.archetype"}, 4:{c:"enhancements.general", s:[[392767087,10]]},
  3122197216: {c:"tuning"}, 309000506:{c:"tuning", s:[[1735777505,5],[2996146975,-5]]}
} };
function roll(values, arch, slot, mods=[], tier=5, energy=10) {
  armorMan.items[slot] = { t:2, c:2, st:slot, r:5, n:"Test" };
  return parseProfile({profileInventory:{data:{items:[{itemHash:slot, itemInstanceId:"a"+slot}]}},
    itemComponents:{
      instances:{data:{["a"+slot]:{gearTier:tier,energy:{energyCapacity:energy}}}},
      stats:{data:{["a"+slot]:{stats:Object.fromEntries(STATS.map(([h],i)=>[h,{value:values[i]}]))}}},
      sockets:{data:{["a"+slot]:{sockets:[{plugHash:arch}, ...mods]}}}
    }}, armorMan).armor[0];
}
const balanced = [{plugHash:3122197216}];
const worn = [
  roll([30,6,6,25,20,6],1,26,balanced), roll([20,5,5,30,25,5],2,27),
  roll([30,6,6,25,20,6],1,28,balanced), roll([20,6,6,30,25,6],2,29,balanced),
  roll([6,6,20,6,30,25],3,30,balanced)
];
const buddy = planBuild({weapons:[], sets:[], exotics:[]}, {armor:worn,weapons:[]}, armorMan, {cls:2});
check(buddy.statTotals.total === 375 && buddy.fullTotals.total === 450, "Buddy armor projection");
check(STATS.map(([h])=>buddy.fullTotals[h]).join() === "105,25,40,115,120,45", "each projected stat");
const tuned = roll([25,15,5,30,20,5],1,26,[{plugHash:309000506},{plugHash:4},{plugHash:4,isEnabled:false}]);
check(tuned.total === 75 && tuned.base[2996146975] === 30, "undo directed tuning and enabled mod once");
check(roll([29,2,2,24,18,2],1,26,[],4).fullTotal === 86, "partial masterwork");
check(roll([12,22,12,12,12,12],4,26,[],0).total === 60, "legacy masterwork plus health mod");
const uncertain = roll([30,5,5,25,12,5],1,26);
check(uncertain.total === null && !discardPicks([uncertain,good]).length, "unverified roll");
for (const tuning of ["", "311164277"]) {
  check(!discardPicks([bad,{...bad,id:"other",tuning}]).length, "unknown or different tuning");
}
check(!discardPicks([{...bad,locked:true},good],only).length, "locked misfit");
check(armorSearch([]) === "" && armorSearch(["1","2"]) === "is:unlocked -is:equipped -is:inloadout -is:masterwork (id:1 or id:2)", "DIM protections");

armorMan.statlessPlugs = { 77: true };
const tierFive = [30,6,6,25,20,6];
check(roll(tierFive,1,26,[{plugHash:77}]).total === 75, "known statless filler");
check(roll(tierFive,1,26,[{plugHash:78,isEnabled:false}]).total === 75, "disabled unknown socket");
check(roll(tierFive,1,26,[{plugHash:78}]).statIssue === "with unknown socket data", "active unknown socket blocks selection");

armorMan.unnamedPlugs = { 79:{n:"", c:"enhancements.general", s:[[392767087,10]]} };
const fixture = Array.from({length:784}, () =>
  roll([30,16,6,25,20,6],1,26,[{plugHash:79},{plugHash:77}]));
check(fixture.every(a => a.statsVerified && a.total === 75 && a.fullTotal === 90), "unnamed sockets do not exclude the entire inventory");

const titan = (id, arch, values) => piece(id, arch, {statsVerified:true, exotic:true, name:"Armamentarium",
  slot:"Chest", tuning:"311164277", base:Object.fromEntries(STATS.map(([h],i)=>[h,values[i]]))});
const chest = titan("first","Bulwark",[0,30,25,0,20,0]);
const fallback = titan("second","Specialist",[25,0,30,0,20,0]);
const [focus] = reviewArmor([chest,fallback], only);
check(focus.confidence === "likely" && focus.keep === fallback && focus.why.includes("Grenadier"), "focusable exotic and owned fallback");
check(reviewArmor([chest,fallback], only, false)[0].confidence === "manual", "unavailable focusing");
check(!reviewArmor([chest], only).length, "never rely on a hypothetical replacement alone");
const useful = titan("third","Bulwark",[0,30,25,20,0,0]);
check(rollInfo(useful).third === "Grenade" && reviewArmor([useful,fallback], only)[0].confidence === "manual", "third stat matters");
const distinct = {...bad, statsVerified:true, tuning:"311164277", base:{...bad.base, [STATS[0][0]]:0,[STATS[5][0]]:20}};
check(reviewArmor([distinct,good],only)[0].confidence === "manual", "retain legendary archetype");
check(reviewArmor([distinct,{...distinct,id:"dup"}],new Set(["dupe"]))[0].confidence === "strong", "strong exact copy");
const arms = [1,2,3,4].map(hash=>({...two,hash,name:"Same",rarity:"Legendary"}));
gradeWeapons(arms,{p:["A","B"],byHash:{1:[[3,0,1],[4,0,1]],2:[[7,0]],3:[[4,0,1]]}});
check(arms[0].pve.grade==="S" && arms[0].pvp.grade==="A", "mode flags stay separate");
check(!arms[1].grade && !arms[2].pve.grade && !arms[3].grade, "single perk, missing mode and reissue remain ungraded");
check(!weaponPicks([{...arms[0],dupe:"duplicate"},{...arms[0],grade:"F",crafted:true},{...arms[0],grade:"F",locked:true}],new Set(["F"]),true).length,"protect top grades and investments");
