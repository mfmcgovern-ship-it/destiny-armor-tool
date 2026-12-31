import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {farmWeek} from "../site/js/rotations.js";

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
vm.runInNewContext(week + "\nrenderWeek([])", {
  Date:{now:() => start}, farmWeek, esc:s => s, $:() => output
});
const html = output.innerHTML;
assert.equal(html.match(/aria-current="time"/g)?.length, 1);
assert.equal(html.match(/<span>Starts /g)?.length, 3);
assert.match(html, /Now · Throne World/);
assert.match(html, /<span>Until /);
assert.match(html, /Throne World.*Moon.*Europa.*Nessus/s);
console.log("Distortion rotation, target alignment, boundaries and empty wishlist passed.");
