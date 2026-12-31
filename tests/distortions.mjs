import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {farmWeek} from "../site/js/rotations.js";
import {farmItems, distortionAdvice} from "../site/js/planner.js";

const hour = 3600000;
const start = Date.UTC(2026, 11, 31, 13);
const places = ["Throne World", "Moon", "Europa", "Nessus"];
const targets = places.map(place => ({place, cls:"Warlock"}));
const w = farmWeek(targets, start + hour - 1);
assert.deepEqual(w.distortions.map(d => d.zone), places);
assert.deepEqual(w.distortions.map(d => d.start), w.matches.map(m => m.start));
assert.equal(w.hourEnd, start + hour);
assert.equal(w.zone, places[0]);
for (const d of w.distortions) assert.equal(d.end - d.start, hour);
assert.deepEqual(farmWeek([], start + hour).distortions.slice(0,3), w.distortions.slice(1));
const midnight = Date.UTC(2027, 0, 1);
assert.deepEqual(farmWeek([], midnight - 1).distortions.slice(1), farmWeek([], midnight).distortions.slice(0,3));

// Exercise the production renderer even with no wishlist matches.
const src = readFileSync(new URL("../site/js/app.js", import.meta.url), "utf8");
const week = src.slice(src.indexOf("function renderWeek("), src.indexOf("let showFarmWeapons"));
const output = {};
const advice = distortionAdvice([], [], [], new Set(), []);
vm.runInNewContext(week + "\nrenderWeek([], advice, 'No wishlist.')", {
  Date:{now:() => start}, farmWeek, advice, esc:s => s, $:() => output
});
const html = output.innerHTML;
assert.equal(html.match(/aria-current="time"/g)?.length, 1);
assert.equal(html.match(/<span>Starts /g)?.length, 3);
assert.match(html, /Now · Throne World/);
assert.match(html, /<span>Until /);
assert.match(html, /Throne World.*Moon.*Europa.*Nessus/s);
assert.match(html, /Veritas.*Dreambane.*Crystocrene.*Exodus Down/s);
assert.equal(html.match(/No build data/g)?.length, 8);
assert.equal(advice.EDZ.set, "Wildwood");
assert.equal(advice["Dreaming City"].set, "Reverie Dawn");
assert.equal(advice.Cosmodrome.set, "Seventh Seraph");

const man = {sets:{1:{n:"Veritas"},2:{n:"Seventh Seraph"}},items:{}};
const plan = {cls:1, clsName:"Warlock", want:["Brawler"], rows:[
  {part:"armor", slot:"Arms", matchedSet:1}, {part:"armor", slot:"Chest", targetHash:2}
]};
const base = {cls:"Warlock",slot:"Arms",archetype:"Brawler",tier:5,set:"Veritas",setHash:1};
const armor = [{...base,id:"1",archetype:"Gunner"}, {...base,id:"2",cls:"Titan"},
  {...base,id:"3",cls:"Titan",tier:4}, {...base,id:"4",slot:"Legs"}];
const loads = [{key:"game:A",ids:["3"],name:"Titan melee"}, {key:"dim:B",ids:["4"],name:"Other"}];
function check() {
  const goals = [];
  const needs = farmItems([{plan,build:{name:"Solar"}}],{armor,weapons:[]},man,goals);
  assert.ok(needs.some(n => n.place === "Cosmodrome"));
  const report = distortionAdvice(goals,armor,loads,new Set(["dim:B"]),["Warlock"]);
  assert.equal(report.Cosmodrome.rows[0].status,"Farm");
  assert.equal(report.Cosmodrome.rows[1].status,"No match");
  const [warlock,titan] = report["Throne World"].rows;
  assert.equal(warlock.matches.length,1);
  assert.equal(warlock.matches[0].build,"Solar");
  return [warlock.status,titan.status];
}
assert.deepEqual(check(),["Farm","Covered"]);
armor[1].archetype = "Gunner";
armor.push({...base,id:"5",tier:4});
assert.deepEqual(check(),["Upgrade","Upgrade"]);
armor[4].tier = 5;
assert.deepEqual(check(),["Covered","Upgrade"]);
console.log("Distortion schedule, drops, loadout selection, class and Tier 5 checks passed.");
