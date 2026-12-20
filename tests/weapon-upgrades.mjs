import assert from "node:assert/strict";
import {parseProfile} from "../site/js/analysis.js";
import {readRanks, lifetime} from "../site/js/ranks.js";
import {weaponShortlist, renderWeaponUpgrades} from "../site/js/weapon-upgrades.js";

const start = Date.now();
const items = [1,4,0,32,8,0,0,0].map((state,i) => ({
  state, itemInstanceId:String(100+i), itemHash:i < 2 ? 1 : i+1
}));
const man = {items:Object.fromEntries(items.map(({itemHash:h}) =>
  [h,{n:"Example",r:h===6?6:5,t:3,tn:"Scout Rifle",b:1498876634}])),
  plugs:{11:{n:"A",c:"frames"},12:{n:"B",c:"frames"}}};
const byId = value => ({data:Object.fromEntries(items.map(it => [it.itemInstanceId,value]))});
const {weapons} = parseProfile({profileInventory:{data:{items}},itemComponents:{
  sockets:byId({sockets:[{plugHash:11}]}),
  reusablePlugs:byId({plugs:{0:[{plugItemHash:12}]}})
}},man);
const rows = weapons.slice(0,-1).map(({id,hash},i) => ({
  id,hash:String(hash),current:i===2?"B":i===6?"S":"S+",best:i===6?"S":"S+",
  from:["11"],to:[i===2?"12":"11"]
}));
const ranks=readRanks(JSON.stringify({version:1,start,rows}),weapons,start);
assert.equal(weaponShortlist(weapons,null),null);
assert.equal(weaponShortlist(weapons,ranks,start+lifetime),null);
const list=weaponShortlist(weapons,ranks);
assert.deepEqual(list.map(r=>r.group),[0,1,2,2,2,3]);
assert.equal(list[0].item.locked,true);
assert.equal(list[0].alternative.item.id,"101");
assert.equal(list[1].alternative,undefined);
assert.deepEqual(list[1].r.changes,[["11","12"]]);
assert.deepEqual(list.slice(2,5).map(r=>r.special),["Enhanced","Crafted","Exotic"]);

const fields=Object.fromEntries(["new","slot","rank","finished","coverage","results","summary"]
  .map(k=>[k,{value:"",querySelectorAll:()=>[]}]));
globalThis.document={getElementById:id=>fields[id.slice(3)]};
let copied;
Object.defineProperty(globalThis,"navigator",{value:{clipboard:{writeText:text=>{copied=text;}}},configurable:true});
const draw = data => renderWeaponUpgrades(weapons,data,{fresh:w=>w.id==="102"},s=>s,w=>w.name,
  row=>row.r.changes.map(([a,b])=>man.plugs[a].n+" → "+man.plugs[b].n).join(", "),man.plugs);
draw(ranks);
const result=fields.results;
assert.match(result.innerHTML,/B → S\+/);
assert.match(result.innerHTML,/A → B/);
assert.doesNotMatch(result.innerHTML,/Already masterworked/);
fields.finished.checked=true;
draw(ranks);
assert.match(result.innerHTML,/Already masterworked/);
fields.rank.value="switch";
draw(ranks);
assert.equal((result.innerHTML.match(/<article>/g)||[]).length,1);
await result.onclick({target:{closest:()=>({dataset:{index:"0"}})}});
assert.equal(copied,"(id:102)");
fields.rank.value="";
fields.new.checked=true;
draw(ranks);
assert.equal((result.innerHTML.match(/<article>/g)||[]).length,1);
fields.slot.value="Energy";
draw(ranks);
assert.equal(result.innerHTML,"");
draw(null);
assert.match(fields.summary.textContent,/Import a fresh/);
assert.equal(result.onclick,null);
console.log("S+ weapon shortlist, state, switches, duplicate warnings, filters and DIM passed");
