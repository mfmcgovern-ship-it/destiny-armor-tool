import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { discover, parseGuide, manifestData, refresh, due } from "../scripts/research.mjs";
import { loadResearch, researchStatus, researchFor, validReport, interest } from "../site/js/research.js?v=dev";
import { guidesByExotic } from "../site/js/build-guides.js";
import { evaluate } from "../site/js/investment.js";
import { STATS } from "../site/js/analysis.js";
import { fitOf } from "../site/js/fit.js";

const seed = JSON.parse(await readFile(new URL("../scripts/initial-research.json",import.meta.url)));
const now="2026-12-25";
const url="https://mobalytics.gg/destiny-2/builds/warlock/void/example";
const name="Nezarec's Sin";
const example=`<h1>Destiny 2 Warlock Build Example</h1>
  <img alt="Void">Void <b>PvE</b> By <a>Creator</a> Updated on Dec 23, 2026
  1,234 Favorites <h2>subclass</h2>super <img alt="Nova Bomb: Cataclysm"> abilities
  gear and mods weapons <a>Test Weapon <span>Legendary</span> Sidearm</a>
  Armor <a><span>Head</span>Nezarec&#39;s Sin</a>`;
const classes=new Map([[name,"Warlock"],["Other","Warlock"]]);
assert.deepEqual(discover('<a href="'+url+'">PvE</a><a href="'+url+'">PvE</a><a href="'+url+'-2">PvP</a><a href="https://other.com/">PvE</a>'),[url]);
const g = parseGuide(example,url,classes,now);
assert.equal(g.name,name);
assert.equal(g.guide.creator,"Creator");
assert.equal(g.guide.favorites,1234);
assert.deepEqual(g.guide.weapons,["Test Weapon"]);
assert.equal(g.guide.superName,"Nova Bomb: Cataclysm");
for (const bad of [example.replace("PvE","PvP"),example.replace("Head","Class Item"),
    example+"<a>Chest Other</a>",example.replace("Warlock","Titan"),example.replace("2026","2029")]) {
  assert.equal(parseGuide(bad,url,classes,now),undefined);
}
assert(!parseGuide(example,"https://example.org/",classes,now));
assert(validReport(seed,now));
assert(!validReport({...seed,checked:"2030-01-01"},now));
const hostile=structuredClone(seed);
hostile.guides[name][0].url="javascript:bad";
assert(!loadResearch(hostile,now));
assert.match(researchStatus(),/unavailable/);
assert(!due(seed,"2026-12-24"));
assert(due(seed,now));
assert(due(seed,"2026-12-26"));
assert.equal(await refresh(seed,"2026-12-23",{classes},()=>assert.fail()),seed);
assert.equal(await refresh(seed,now,{classes},async()=>""),seed);
assert(interest(g.guide,now)>interest(g.guide,"2029-12-25"));
const man={items:{1:{n:name,t:2,r:6,c:2,st:26,intrinsicSockets:[9]}},plugs:{9:{c:"intrinsics",n:"Example",d:"Updated text"}}};
const info=manifestData(man);
assert.equal(info.classes.get(name),"Warlock");
assert(info.perks[name]);
const original={...seed,perks:{[name]:"old"}};
const owners=new Map();
for(const [owner,guides] of Object.entries(seed.guides)){
  info.classes.set(owner,"Warlock");
  for(const guide of guides) owners.set(guide.url,owner);
}
const mock = async u=>u.endsWith("/warlock") ? '<a href="'+url+'">PvE</a>' :
  u.endsWith("/titan") || u.includes("profane") ? "" :
  u===url ? example : example.replace("Nezarec&#39;s Sin",owners.get(u)).replace("1,234","4");
const fresh=await refresh(original,now,info,mock);
assert.equal(fresh.checked,now);
assert.equal(fresh.changes[name],now);
assert.equal(fresh.discovery,1);
assert(fresh.guides[name].some(x=>x.url===url));
assert(fresh.guides["Rime-coat Raiment"].some(x=>x.checked===seed.checked));
assert(loadResearch(fresh,now));
assert.equal(researchFor(name,now).changed,now);
assert(loadResearch(seed,now));
const item={id:"1",name,cls:"Warlock",slot:"Helmet",tier:5,archetype:"Grenadier",exotic:true,masterworkLevel:0,
  base:Object.fromEntries(STATS.map(([h],i)=>[h,[0,0,0,30,25,20][i]]))};
item.fit=fitOf(item);
const rating=evaluate({item,builds:[],low:["Health","Weapons","Class"]},[item]);
assert(rating.guides.some(x=>x.creator==="RestAssured"));
assert.equal(Object.keys(seed.guides).length>=Object.keys(guidesByExotic).length,true);
console.log("Weekly guide parsing, scheduling, fallbacks, perk changes and grade integration passed");
