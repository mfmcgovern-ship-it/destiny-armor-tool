// node --experimental-default-type=module tests/wishlist.mjs
import { wishlist, unprotected } from "../site/js/wishlist.js";
import { dimSearch, discardPicks } from "../site/js/analysis.js";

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
