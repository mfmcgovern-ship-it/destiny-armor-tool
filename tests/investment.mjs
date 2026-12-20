import assert from "node:assert/strict";
import { STATS } from "../site/js/analysis.js";
import { fitOf } from "../site/js/fit.js";
import { shortlist, renderMasterwork } from "../site/js/masterwork.js";
import { cost, readMaterials, allocate } from "../site/js/investment.js";
import { buildIndex, readBuild, planBuild } from "../site/js/planner.js";
import { guidesByExotic } from "../site/js/build-guides.js";

function roll(id,name,third) {
  const a = { id,name,cls:"Warlock",exotic:true,slot:"Chest",archetype:"Grenadier",tier:5,
    total:75,masterworkLevel:0,statsVerified:true,equipped:false,where:"Vault",
    base:Object.fromEntries(STATS.map(([h,n])=>[h,({Grenade:30,Super:25,[third]:20})[n] || 0])) };
  return {...a, fit:fitOf(a)};
}
const armor = [roll("1","Rime-coat Raiment","Melee"),roll("2","Rime-coat Raiment","Health"),
  roll("3","Starfire Protocol","Class"),roll("4","Starfire Protocol","Weapons")];
const rows = shortlist(armor,new Map(),false,[{name:"Lost Signal"}]);
assert.deepEqual(rows.map(r=>r.item.id).sort(),["2","4"]);
const frost = rows.find(r=>r.item.id==="2");
assert.equal(frost.rating.grade,"S");
assert(!frost.rating.guides[0].missing.includes("Lost Signal"));
assert.equal(shortlist(armor,new Map([["1",["Active"]]]))[0].item.id,"1");
const completed = {...armor[0],masterworkLevel:5,archetype:"Brawler",fit:{level:0}};
assert.equal(shortlist([completed,armor[1]],new Map())[0].rating.grade,"B");
for(const guides of Object.values(guidesByExotic)) for(const g of guides) {
  assert.equal(new URL(g.url).origin,"https://mobalytics.gg");
  assert.ok(g.superName && g.sub && Date.parse(g.date));
}
assert.deepEqual(cost(0),[25000,15,4,3]);
assert.deepEqual(cost(3,true),[15500,9,4,3]);
assert.deepEqual(cost(4),[8500,5,2,2]);
const wallet = readMaterials({profileCurrencies:{data:{items:[{itemHash:3159615086,quantity:75000}]}},
  profileInventory:{data:{items:[{itemHash:3853748946,quantity:45},{itemHash:4257549984,quantity:14},
    {itemHash:4257549985,quantity:5},{itemHash:4257549985,quantity:4}]}}});
const reserve = [50000,30,10,6];
const plan = allocate(rows,wallet,reserve,[]);
assert.equal(plan.count,1);
assert.deepEqual(plan.left,[0,0,0,0]);
assert.equal(plan.ranked[0].item.id,"2");
assert.equal(allocate(rows,wallet,reserve,["2"]).ranked[0].item.id,"4");
assert.equal(allocate(rows,readMaterials({}),reserve,[]).ready,false);
assert.equal(allocate(rows,wallet,reserve,[],true).count,0);

const mix = [..."WWWWWWTTT"].map((c,i)=>({
  item:{id:String(i),exotic:true,cls:c==="T"?"Titan":"Warlock",masterworkLevel:0},
  rating:{score:85-i,grade:i<6?"S":i===8?"B":"A"}
}));
const queue = (deferred=[])=>allocate(mix,[150000,90,24,18],[0,0,0,0],deferred).ranked;
assert.deepEqual(queue().map(r=>r.item.id),[..."012637458"]);
assert.deepEqual(queue().slice(0,6).map(r=>[r.position,r.order]),[1,2,3,4,5,6].map(n=>[n,n]));
assert.deepEqual(queue(["6"]).slice(0,6).map(r=>r.item.id),[..."012734"]);
assert.equal(queue(["6","7"]).some(r=>r.item.cls==="Titan" && r.position),false);

const man = {items:{1:{t:2,r:6,n:armor[0].name,c:2,st:28}},sets:{},plugs:{}};
const draft = readBuild(armor[0].name,buildIndex(man),man);
const built = planBuild(draft,{armor,weapons:[]},man,{cls:2,preferredId:"2"});
assert.equal(built.rows.find(r=>r.exoticGoal).use.id,"2");
const fields = Object.fromEntries(["new","used","class","rarity","four","summary","results","personal"]
  .map(k=>["mw-"+k,{value:"",querySelector:()=>null}]));
globalThis.document = {getElementById:id=>fields[id]};
const storage = new Map();
globalThis.localStorage = {getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v)};
let selected;
const context = {wallet,key:"demo",plan:(r,g)=>selected=[r.item.id,g.sub]};
renderMasterwork(armor,new Map(),null,s=>s,a=>a.name,context);
const results = fields["mw-results"];
assert.match(results.innerHTML,/Budget #1/);
const click = dataset=>results.onclick({target:{closest:()=>({dataset})}});
await click({row:"0",plan:"0"});
assert.deepEqual(selected,["2","Prismatic"]);
await click({row:"0"});
assert.match(results.innerHTML,/Deferred \(1\)/);
assert.deepEqual(context.settings.deferred,["2"]);
assert(!storage.get("upgrades_v1:demo").includes("75000"));
console.log("Exotic scoring, drafts, coverage, reserves, ownership and deferrals passed");
