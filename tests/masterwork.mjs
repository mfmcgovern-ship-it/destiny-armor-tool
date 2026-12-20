import assert from "node:assert/strict";
import { STATS, parseProfile } from "../site/js/analysis.js";
import { fitOf } from "../site/js/fit.js";
import { shortlist, renderMasterwork } from "../site/js/masterwork.js";

function roll(id, options = {}) {
  const a = {id, hash:1, name:"Starfire Protocol", cls:"Warlock", slot:"Chest", exotic:true,
    locked:false, equipped:false, where:"Vault", tier:5, masterworkLevel:0, statsVerified:true,
    archetype:"Grenadier", total:75, tuning:"309000506",
    base:Object.fromEntries(STATS.map(([h],i)=>[h,[20,0,0,30,25,0][i]])), ...options};
  return {...a, fit:fitOf(a)};
}
const exotic = roll("1",{locked:true,masterworkLevel:2});
const legendary = roll("2",{exotic:false,hash:2,name:"Robes",set:"Luminopotent",equipped:true});
const uses = new Map([["2",["Saved build"]]]);
const picks = shortlist([legendary,exotic],uses);
assert.deepEqual(picks.map(p=>p.item.id),["1","2"]);
assert.deepEqual(picks[0].low,["Health","Class","Melee"]);
for(const fields of [{tier:3},{masterworked:true},{masterworkLevel:5},{masterworkLevel:null},
  {slot:"Class Item"},{name:"Unknown"},{statsVerified:false},{archetype:"Bulwark"},
  {archetype:"Siegebreaker"}]) assert.equal(shortlist([roll("3",fields)],uses).length,0);
assert.equal(shortlist([roll("3",{tier:4})],uses,true).length,1);
const done = roll("4",{masterworkLevel:5});
assert.equal(shortlist([done,exotic],uses).length,0);
const saved = roll("5",{base:Object.fromEntries(STATS.map(([h],i)=>[h,[0,20,0,30,25,0][i]]))});
uses.set("5",["Other build"]);
assert.equal(shortlist([exotic,saved],uses)[0].item.id,"5");
assert.equal(shortlist([done,saved],uses)[0].otherFinished,true);

function parsed(low, balanced, state=0) {
  const man = {items:{1:{t:2,c:2,st:28,r:6,n:"Starfire Protocol"}},sets:{},
    plugs:{1:{n:"Grenadier",c:"armor.archetype"},3122197216:{c:"tuning"}}};
  return parseProfile({profileInventory:{data:{items:[{itemHash:1,itemInstanceId:"1",state}]}},
    itemComponents:{instances:{data:{1:{gearTier:5}}},
      stats:{data:{1:{stats:Object.fromEntries(STATS.map(([h],i)=>[h,{value:[20,low,low,30,25,low][i]}]))}}},
      sockets:{data:{1:{sockets:[{plugHash:1},{plugHash:3122197216,isEnabled:balanced}]}}}}},man).armor[0];
}
assert.equal(parsed(3,true).masterworkLevel,2);
assert.equal(parsed(3,false).masterworkLevel,3);
assert.equal(shortlist([parsed(6,true)],uses).length,0);
assert.equal(shortlist([parsed(3,false,4)],uses).length,0);

const fields = Object.fromEntries(["new","used","class","rarity","four","summary","results"]
  .map(k=>["mw-"+k,{value:"",querySelectorAll:()=>[]}]));
globalThis.document = {getElementById:id=>fields[id]};
let copied;
Object.defineProperty(globalThis,"navigator",{value:{clipboard:{writeText:s=>{copied=s;}}},configurable:true});
const draw = () => renderMasterwork([legendary,exotic],uses,{fresh:a=>a.id==="2"},s=>s,a=>a.name);
draw();
const results = fields["mw-results"];
assert.match(results.innerHTML,/Level 2 → 5.*\+9 total/);
assert.match(results.innerHTML,/Saved build/);
await results.onclick({target:{closest:()=>({dataset:{index:"0"}})}});
assert.equal(copied,"(id:1)");
fields["mw-new"].checked=true;
draw();
assert.doesNotMatch(results.innerHTML,/Starfire/);
assert.match(results.innerHTML,/Robes/);
console.log("Masterwork progress, priority, filters and DIM search passed");
