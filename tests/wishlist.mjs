import { farmWeek } from "../site/js/rotations.js";
import { planBuild, subclassDefs, farmItems } from "../site/js/planner.js";
// node --experimental-default-type=module tests/wishlist.mjs
import { readShare, wishlist, unprotected } from "../site/js/wishlist.js";
import { dimLoadoutLink, dimSearch, discardPicks } from "../site/js/analysis.js";

const man = { items: { 1: { n: "Getaway Artist", c: 2, st: 27 } }, sets: { 7: { n: "CODA", p: [] } } };
const goal = { name: "Buddy", saved: ["old"], exotics: [{ name: "Getaway Artist", hashes: [1] }],
  sets: [{name: "CODA", hashes: [7]}], options: { cls: 2, archetypes: ["Gunner"], stats: [] } };
const old = { id: "old", slot: "Helmet", cls: "Warlock", setHash: 7, tier: 2, total: 60, base: {} };
const upgrade = { ...old, id: "new", archetype: "Gunner", tier: 3 };
const spare = { ...old, id: "other", cls: "Hunter" };
const data = {armor: [old, upgrade, spare], weapons: []};
function check(condition, msg) { if (!condition) throw new Error(msg); }
const both = [goal, {...goal, name: "Second", saved: []}];
const { uses, entries } = wishlist(JSON.parse(JSON.stringify(both)), data, man);
check(entries[0].plan.toGet.some(t => t.name === "Getaway Artist"), "missing exotic");
check(uses.get("new").length === 2 && uses.get("old").length === 1, "new and saved copies");
const candidates = discardPicks(data.armor);
check(candidates.length === 3, "fixture must exercise the low tier deletion rule");
check(dimSearch(unprotected(candidates, uses).map(p => p.item.id)) === "(id:other)", "DIM exclusions");
check(wishlist(both.slice(1), data, man).uses.has("new"), "shared protection");
check(!wishlist([], data, man).uses.size, "released after removal");
data.armor.push({...old, slot:"Arms", id:"ex", exotic:true, name:"Getaway Artist"});
check(wishlist([goal], data, man).uses.has("ex"), "new exotic automatically protected");

const draft = { ...goal, guide: "video", exotics: [], sets: [], saved: [],
  options: {cls: 2, archetypes: [], stats: []} };
check(!wishlist([draft], data, man).uses.size, "subclass alone should not reserve fillers");
const exoticOnly = wishlist([{...draft, exotics:goal.exotics}], data, man);
check(exoticOnly.uses.size === 1 && exoticOnly.uses.has("ex"), "only named exotic");
const setOnly = wishlist([{...draft, sets:goal.sets}], data, man);
check(setOnly.uses.size === 1 && setOnly.uses.has("new"), "only matching set");

const sourceMan = { sets: {7:{n:"CODA"}, 8:{n:"Crystocrene"}}, items: {} };
const share = { classType: 2, equipped: [26,27,28,29,30].map(hash => ({hash})) };
for (const {hash} of share.equipped) {
  sourceMan.items[hash] = { t:2, c:2, st:hash, r:hash === 27 ? 6 : 5,
    n:hash === 27 ? "Getaway Artist" : "Piece " + hash, set:hash === 27 ? null : hash < 29 ? 7 : 8 };
}
for (const invalid of [{...share, classType:0}, {...share, equipped:share.equipped.slice(1)}]) {
  let rejected = false;
  try { readShare(invalid, sourceMan, 2); } catch { rejected = true; }
  check(rejected, "reject incomplete or wrong-class share");
}
const imported = readShare(share, sourceMan, 2);
const importedBuild = { ...draft, ...imported, options:{...draft.options, sourceArmor:imported.sourceArmor} };
const wrong = {...old, id:"wrong", setHash:8, tier:5};
const result = wishlist([JSON.parse(JSON.stringify(importedBuild))],
  {armor:[wrong,old,{...wrong, id:"filler", slot:"Chest"}], weapons:[]}, sourceMan);
check(result.uses.size === 2 && result.uses.has("wrong") && result.uses.has("filler"), "complete one pair before splitting into two singletons");

const raidId = 673904900, dungeonId = 1490136267, worldId = 428813981;
const raidMan = {items:{}, sets:{
  [raidId]: {n:"Great Hunt",p:[[2,"Taken Barrier",""]]},
  [dungeonId]: {n:"CODA",p:[[2,"Between Poles",""]]},
  [worldId]: {n:"Reverie Dawn",p:[[2,"A Wish for Protection",""]]},
  8: {n:"Other",p:[]}
}};
const raidGoal = {...draft, sets:[{name:"Great Hunt", hashes:[raidId]}],
  options:{...draft.options, sourceArmor:{}}};
for (const [i,slot] of ["Helmet","Arms","Chest","Legs","Class Item"].entries()) {
  raidGoal.options.sourceArmor[slot] = {set:raidId,hash:i,name:"Raid"};
  raidMan.items[i+10] = {t:2,c:2,st:i+26,set:worldId};
}
const raidGear = [
  {...old,id:"raid",tier:5,setHash:raidId},
  {...old,id:"solo",tier:5,setHash:8},
  {...old,id:"pair1",set:"CODA",setHash:dungeonId},
  {...old,id:"pair2",set:"CODA",setHash:dungeonId,slot:"Arms"}
];
const alternative = wishlist([raidGoal], {armor:raidGear,weapons:[]}, raidMan);
const altPlan = alternative.entries[0].plan;
check(altPlan.items.length === 2 && alternative.uses.has("pair1") && alternative.uses.has("pair2"),
  "protect the dungeon pair over unrelated higher-tier gear");
check(altPlan.toGet.length === 3 && altPlan.toGet.every(t => t.src.includes("Dreaming City")), "farm destination, never raid");
check(altPlan.setSummary.some(s => s.name === "CODA" && s.bonuses[0].on), "show replacement bonus");
const mixed = {...raidGoal, options:{...raidGoal.options, sourceArmor:{
  ...raidGoal.options.sourceArmor, Arms:{set:dungeonId,hash:88,name:"CODA"}
}}};
const retained = wishlist([mixed], {armor:raidGear,weapons:[]}, raidMan);
check(retained.uses.has("pair1") && retained.uses.has("pair2"), "finish a dungeon pair in a mixed build");
const plain = wishlist([{...raidGoal,options:draft.options}], {armor:raidGear,weapons:[]}, raidMan);
check(plain.uses.has("pair1") && !plain.uses.has("raid"), "pasted raid set without DIM slot info");

const pieces = ["Helmet","Chest","Legs","Class Item"].map((slot,i) =>
  ({...old, slot, id:"slot"+i, setHash:i<2 ? 8 : 7}));
const exotic = {...old,id:"ga",slot:"Arms",exotic:true,name:"Getaway Artist",hash:27,setHash:null};
const swapped = wishlist([importedBuild], {armor:[exotic,...pieces], weapons:[]}, sourceMan);
check(swapped.uses.size === 5 && !swapped.entries[0].plan.toGet.length, "swapped 2+2 with exotic");
const alternatives = pieces.map((a,i) => ({...a,setHash:i<2 ? 91 : 92, set:i<2 ? "Alpha" : "Beta"}));
const otherMan = {...sourceMan, sets:{...sourceMan.sets,
  91:{n:"Alpha",p:[[2,"Protection",""]]},92:{n:"Beta",p:[[2,"Healing",""]]}}};
const unrelated = pieces.map((a,i) => ({...a,id:"higher"+i,tier:5,setHash:100+i}));
const backup = wishlist([importedBuild], {armor:[exotic,...alternatives,...unrelated], weapons:[]}, otherMan);
const backupPlan = backup.entries[0].plan;
check(backupPlan.setSummary.filter(s=>s.bonuses.some(p=>p.on)).length === 2, "two substitute bonuses");
check(backup.uses.size === 5 && backup.uses.has("ga") && !backup.uses.has("higher0"), "reserve useful replacements");
check(backupPlan.toGet.length === 4 && backupPlan.toGet.some(t=>t.src.includes("Europa")), "retain original goals");

const farmData = {armor:[{...exotic, tier:5}], weapons:[]};
const needs = farmItems([backup.entries[0], {...backup.entries[0],build:{name:"Second"}}],farmData,otherMan);
check(needs.length === 4 && needs.every(t=>t.builds.length === 2), "combine farms across builds");
check(needs.filter(t=>t.method.includes("Emissary")).length === 2, "CODA final chest");
check(needs.filter(t=>t.place === "Europa").length === 2, "Europa farming");
farmData.armor.push(...pieces.map(a=>({...a,tier:5})));
check(!farmItems(backup.entries,farmData,otherMan).length, "swapped Tier 5 pairs complete");
farmData.armor[1].tier = 4;
const upgrades = farmItems(backup.entries,farmData,otherMan);
check(upgrades.length === 1 && upgrades[0].why === "Upgrade from T4", "single upgrade");
const raidTargets = farmItems(alternative.entries,{armor:raidGear,weapons:[]},raidMan);
check(raidTargets.length && raidTargets.every(t=>!t.name.includes("Great Hunt")), "no raid farms");

const resetTime = Date.UTC(2026,11,22,17);
const weekBefore = farmWeek(needs, resetTime - 1);
check(weekBefore.featured.includes("Pit of Heresy") && weekBefore.nextReset === resetTime, "before reset");
check(weekBefore.matches.find(m=>!m.hourly).start === resetTime, "Prophecy next week");
check(farmWeek(needs, resetTime).featured.includes("Prophecy"), "reset boundary");
const windowStart = Date.UTC(2026,11,20,13);
check(farmWeek(needs, windowStart - 1).zone === "Moon", "before Europa");
const during = farmWeek(needs, windowStart);
check(during.zone === "Europa" && during.matches.length === 2 &&
  during.matches.every(m=>m.targets.length === 2), "group by activity");
check(farmWeek(needs, windowStart + 3600000).matches.find(m=>m.hourly).start === windowStart + 7*3600000,
  "hourly cycle");
check(farmWeek([],resetTime+10*7*86400000).featured.includes("Prophecy"), "dungeon cycle");
check(!farmWeek([{place:"Neomuna"}],windowStart).matches.length, "no false Distortion");

sourceMan.items[100] = { t:16, c:2, n:"Prismatic Warlock", sk:[101,102,102] };
sourceMan.plugs = {101:{c:"warlock.prismatic.supers",n:"Nova Bomb"},
  102:{c:"shared.prismatic.fragments",n:"Facet of Hope"}};
const withSub = readShare({...share, equipped:[...share.equipped,
  {hash:100, socketOverrides:{0:101,1:999,2:102,7:102}}]}, sourceMan, 2);
const restored = JSON.parse(JSON.stringify(withSub));
const subclass = subclassDefs(sourceMan,2)[0];
const subPlan = planBuild({...restored, weapons:[], abilities:[]},
  {armor:[],weapons:[],subclassItems:[{id:"mine",hash:100}]}, sourceMan, {cls:2,subclass,...restored});
const {inst,overrides,placed,skipped} = subPlan.sub;
check(placed.length === 2 && skipped.length === 2, "validate DIM sockets");
const url = dimLoadoutLink({name:"Buddy", classType:2,items:[],subclass:{...inst,socketOverrides:overrides}});
const out = JSON.parse(decodeURIComponent(url.split("loadout=")[1])).equipped[0];
check(out.id === "mine" && out.socketOverrides[2] === 102 && !(1 in out.socketOverrides), "preserve sparse DIM sockets on own subclass");
