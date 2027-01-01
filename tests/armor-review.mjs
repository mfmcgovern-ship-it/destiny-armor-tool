import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as analysis from "../site/js/analysis.js";
import { armorQueues, armorLoadoutProtection, selectedArmorLoadouts, legendaryDecisions, armorChoices, canArmorDecide } from "../site/js/armor-review.js";
import { ARCH, fitOf } from "../site/js/fit.js";
import { auditSnapshot, weeklyInventory, importDimLoadouts, readDimLoadouts } from "../site/js/ranks.js";

const piece = (id, archetype, extra={}) => {
  const stats=ARCH[archetype] || [];
  const third=extra.third || ["Grenade","Super","Weapons","Health","Class","Melee"].find(n=>!stats.includes(n));
  const a = {id, archetype, cls:"Warlock", slot:"Chest", set:"Techsec", setHash:23, hash:1,
    locked:false, equipped:false, tier:5, power:550, total:75, fullTotal:90, name:"Example", where:"Vault", statsVerified:true,
    base:Object.fromEntries(analysis.STATS.map(([h,n]) => [h,n===stats[0]?30:n===stats[1]?25:n===third?20:0])), tuning:"309000506", ...extra};
  return {...a,fit:fitOf(a)};
};
const armor = [piece("1","Grenadier",{locked:true}), piece("2","Grenadier"),
  piece("3","Gunner"),piece("4","Grenadier",{tier:3}),piece("5","Grenadier",{equipped:true}),
  piece("6","Grenadier"),piece("7","Grenadier",{statsVerified:false}),
  piece("8","Grenadier",{hash:2,exotic:true,slot:"Class Item"}),piece("9","Grenadier",{hash:2,exotic:true,slot:"Class Item"}),
  piece("10","Paragon"),piece("11","Gunner",{hash:2,exotic:true,tier:0}),piece("12","Gunner",{hash:2,exotic:true}),
  piece("13","Paragon",{locked:true,hash:13,setHash:13,set:"Other"})];
const protect = new Map([["6",["Build"]]]);
const all = () => true;
const q = armorQueues(armor,protect,true,all,all,all);
assert.deepEqual(q.dupe.map(p=>p.item.id),["2"]);
assert.equal(q.dupe[0].keep.id,"5");
assert.deepEqual(q.protected.map(p=>p.item.id),["1","5","6","13"]);
assert.deepEqual(q.lower.map(p=>p.item.id),["4","11"]);
assert.equal(q.lower[1].keep.id,"12");
assert.equal(q.candidate.find(p=>p.item.id==="10").keep.id,"3");
assert(!q.misfit.some(p=>p.item.id==="10"));
const fresh = a => a.id==="3";
assert.equal(armorQueues(armor,protect,true,a=>a.id==="10",fresh,fresh).candidate.length,1);
assert.equal(armorQueues(armor,protect,true,all,fresh,()=>false).candidate.length,0);

const read = p => readFileSync(new URL("../site/"+p,import.meta.url),"utf8");
const element = () => ({value:"",dataset:{},querySelectorAll:()=>[],setAttribute(){},
  addEventListener(k,f){this["on"+k]=f;}});
const html = read("index.html");
const elements = new Map([...html.matchAll(/ id="([^"]+)"/g)].map(([,id])=>["#"+id,element()]));
const steps = [...html.matchAll(/ data-queue="([^"]+)"/g)].map(([,queue])=>({
  ...element(),dataset:{queue},querySelector:()=>({})}));
const el = id => elements.get("#"+id);
let copied,opened;
const store = new Map();
const ctx = vm.createContext({B:{},ARCH,...analysis,armorQueues,armorLoadoutProtection,selectedArmorLoadouts,armorChoices,canArmorDecide,auditSnapshot,weeklyInventory,readDimLoadouts,
  document:{addEventListener(){},querySelector:s=>elements.get(s) || (s.includes("waudit")?{click(){opened=true;}}:null),
    querySelectorAll:s=>s==="[data-queue]"?steps:[]},
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},confirm:()=>true,
  navigator:{clipboard:{writeText:s=>{copied=s;}}},setInterval(){},window:{addEventListener(){}},console});
const js = read("js/app.js").replace(/^import .*$/gm,"").replace(/^start\(\);/m,"");
vm.runInContext(js+'\nthis.setup=(armor,uses)=>{wireWishes=()=>{};wire();state.data={armor,weapons:[]};state.profile={characters:{data:{warlock:{}}},characterLoadouts:{data:{warlock:{loadouts:[]}}}};wishKey="test";wishRaw=null;wishReady=true;protectedBy=uses;renderAudit();}',ctx);
ctx.setup(armor,protect);
assert.match(el("audit-table").innerHTML,/Keep this copy/);
assert.equal(el("copy-search").disabled,true);
el("asel-all").onclick();
await el("copy-search").onclick();
assert.equal(copied,analysis.armorSearch(["2"]));
steps[2].onclick();
assert.equal(el("copy-search").disabled,true);
assert.match(el("audit-table").innerHTML,/Keep this copy/);
assert.equal(el("asel-all").hidden,false);
el("audit-table").onchange({target:{closest:()=>({checked:true,dataset:{id:"10"}})}});
await el("copy-search").onclick();
assert.equal(copied,analysis.armorSearch(["10"]));
el("audit-class").value="Titan";
el("audit-filters").onchange();
assert.equal(el("audit-table").innerHTML,"");
assert.equal(el("copy-search").disabled,true);
el("audit-reset").onclick();
steps.find(s=>s.dataset.queue==="protected").onclick();
assert.equal(el("audit-actions").hidden,true);
assert.doesNotMatch(el("audit-table").innerHTML,/checkbox/);
store.set("inventory_v1:test",JSON.stringify(auditSnapshot({armor:armor.filter(a=>!fresh(a)),weapons:[]})));
vm.runInContext("renderWeaponAudit=renderArmor=renderWeapons=()=>{};wireWeekly()",ctx);
el("weekly-start").onclick();
assert.equal(opened,true);
assert.equal(el("audit-scope").value,"weekly");
assert.equal(el("audit-table").innerHTML,"");
steps[2].onclick();
assert.match(el("audit-table").innerHTML,/Older/);
assert.match(el("audit-table").innerHTML,/New/);
console.log("Armor steps, keepers, weekly scope, selection and DIM checks passed");

const good=piece("good","Gunner",{third:"Health"});
const bad=piece("bad","Paragon",{third:"Grenade"});
const pairDecisions=(b,extra={},opt={})=>legendaryDecisions([good,{...b,...extra}],new Map(),new Set(),new Set(),opt);
const byId=(rows,id)=>rows.find(r=>r.item.id===id);
assert.equal(byId(pairDecisions(bad),"bad").kind,"candidate");
assert.equal(byId(pairDecisions(bad),"bad").keep.id,"good");
assert.equal(byId(pairDecisions(bad,{setHash:999}),"bad").kind,"keep");
assert.equal(byId(pairDecisions(bad,{cls:"Titan"}),"bad").kind,"keep");
assert.equal(byId(pairDecisions(bad,{slot:"Arms"}),"bad").kind,"keep");
assert.equal(byId(pairDecisions(bad,{}, {raid:()=>true}),"bad").kind,"keep");
assert.equal(byId(pairDecisions(bad,{tuning:""}),"bad").kind,"misfit");
assert.equal(byId(pairDecisions(bad,{}, {loadoutsVerified:false}),"bad").kind,"misfit");
assert.equal(byId(pairDecisions(bad,{}, {builds:[{name:"Saved build",sets:[{hashes:[23]}],options:{cls:2,archetypes:["Paragon"]}}]}),"bad").kind,"keep");
const health=piece("pvp","Bulwark",{third:"Grenade"});
assert.equal(byId(pairDecisions(health),"pvp").kind,"keep");
const third=piece("third","Paragon",{third:"Weapons"});
assert.equal(byId(pairDecisions(third),"third").kind,"candidate"); // Gunner has at least as much Weapons.
const flex=piece("flex","Paragon",{third:"Weapons",tuning:"309000506/691392383"});
assert.equal(byId(pairDecisions(flex),"flex").kind,"keep"); // Unique relevant tuning.
assert.equal(byId(pairDecisions(bad,{masterworked:true}),"bad"),undefined);
assert.equal(byId(pairDecisions(bad,{masterworkLevel:5}),"bad"),undefined);
assert.equal(byId(pairDecisions(bad,{locked:true}),"bad"),undefined);
assert.equal(byId(pairDecisions(bad,{equipped:true}),"bad"),undefined);
const protectedQueue=armorQueues([good,bad,{...bad,id:"mw",masterworked:true}],new Map([["bad",["In-game loadout 1"]]]),true,all,all,all);
assert.deepEqual(protectedQueue.protected.map(p=>p.item.id),["bad","mw"]);
assert.equal(protectedQueue.candidate.length,0);
const data={characters:{data:{one:{},two:{}}},characterLoadouts:{data:{one:{loadouts:[{items:[{itemInstanceId:"0"},{itemInstanceId:"6917530000000000001"}]}]},two:{loadouts:[]}}}};
let loadouts=armorLoadoutProtection(data);assert(loadouts.complete);assert.deepEqual(loadouts.uses.get("6917530000000000001"),["In-game loadout 1"]);
assert.equal(armorLoadoutProtection({...data,characterLoadouts:{data:{one:data.characterLoadouts.data.one}}}).complete,false);
assert.equal(armorLoadoutProtection({}).complete,false);
const same=piece("same","Gunner",{hash:99,third:"Health",tuning:"309000506/691392383"});
const equivalent=legendaryDecisions([good,same],new Map());
assert.equal(byId(equivalent,"good").kind,"candidate");
assert.equal(byId(equivalent,"good").keep.id,"same");
const many=legendaryDecisions([good,same,bad,health,flex,third],new Map());
const candidateIds=new Set(many.filter(r=>r.kind==="candidate").map(r=>r.item.id));
assert(many.filter(r=>r.kind==="candidate").every(r=>!candidateIds.has(r.keep.id)));
console.log("Legendary same-set comparisons, stat/tuning coverage, build/PvP/raid protections, loadout fail-safe and stable replacements passed");


// PR 29 — coverage is evaluated before display filters, including retained items
// in other sets. A manual discard can never count as a keeper.
const roleRoll=piece("101","Grenadier",{name:"Swordmaster's Cover",slot:"Helmet",set:"Swordmaster",setHash:101,third:"Health"});
const roleAlt=piece("102","Brawler",{name:roleRoll.name,slot:"Helmet",set:roleRoll.set,setHash:101,third:"Weapons"});
const profileAlt=piece("103","Grenadier",{name:"Other Cover",slot:"Helmet",set:"Techsec",setHash:102,third:"Health",locked:true});
const queueFor=(list,opt={},protect=new Map())=>armorQueues(list,protect,true,all,all,all,opt);
assert(queueFor([roleRoll,roleAlt]).keep.some(r=>r.item.id==="101"&&r.why.includes("PvE stat coverage")));
assert(queueFor([roleRoll,roleAlt,profileAlt]).candidate.some(r=>r.item.id==="101"));
const eutech=piece("104","Siegebreaker",{name:"Eutechnology Cover",slot:"Helmet",set:"Eutechnology",setHash:104,third:"Class"});
const eutechAlt=piece("105","Powerhouse",{name:eutech.name,slot:"Helmet",set:eutech.set,setHash:104,third:"Class"});
assert(queueFor([eutech,eutechAlt]).keep.some(r=>r.item.id==="104"&&r.why.includes("Eutechnology")));
assert(queueFor([eutech,eutechAlt],{playstyle:"balanced"}).misfit.some(r=>r.item.id==="104"&&r.uniqueStats));
assert(queueFor([eutech,eutechAlt],{playstyle:"balanced",builds:[{name:"Saved build",sets:[{hashes:[104]}],options:{cls:2,stats:[392767087,1943323491]}}]}).keep.some(r=>r.item.id==="104"));
const manual=(entries)=>({overrides:new Map(entries)});
// Tier 5 coverage ignores order and set, but requires the same class and slot.
const uniqueList=armor.filter(a=>a.id!=="13");
const flagged=list=>queueFor(list).misfit.filter(r=>r.uniqueStats).map(r=>r.item.id);
assert.deepEqual(flagged(uniqueList),["10"]);
const reordered=piece("14","Grenadier",{third:"Melee",locked:true,hash:14,setHash:14,tuning:"311164277"});
assert.deepEqual(flagged([...uniqueList,reordered]),[]);
for(const change of [{tier:4},{cls:"Titan"},{slot:"Helmet"},{statsVerified:false},{exotic:true},{tuning:""}])
  assert.deepEqual(flagged([...uniqueList,{...reordered,...change}]),["10"]);
assert.deepEqual(flagged([...uniqueList,piece("15","Paragon",{tuning:"311164277/309000506"})]),["15"]);
assert(queueFor(uniqueList,manual([["10","Discard"]])).candidate.some(r=>r.item.id==="10"));
assert(armorQueues(uniqueList,protect,true,a=>a.id==="10",fresh,fresh).misfit.some(r=>r.uniqueStats));
assert(armorQueues(armor,protect,true,a=>a.id==="10",fresh,fresh).candidate.some(r=>r.item.id==="10"));
assert(queueFor([roleRoll,roleAlt],manual([["101","Discard"]])).candidate.some(r=>r.item.id==="101"&&r.override==="Discard"));
assert(queueFor([roleRoll,roleAlt],manual([["102","Discard"]])).keep.some(r=>r.item.id==="101"));
assert(queueFor([roleRoll,roleAlt],manual([["101","Review"]])).misfit.some(r=>r.item.id==="101"&&r.override==="Review"));
assert(queueFor([roleRoll,roleAlt],manual([["101","Keep"]])).keep.some(r=>r.item.id==="101"&&r.override==="Keep"));
assert(queueFor([roleRoll,roleAlt],manual([["101","Discard"]]),new Map([["101",["Loadout"]]])).protected.some(r=>r.item.id==="101"));
assert(!queueFor([roleRoll,roleAlt],{...manual([["101","Discard"]]),loadoutsVerified:false}).candidate.some(r=>r.item.id==="101"));
assert(!queueFor([{...roleRoll,statsVerified:false},roleAlt],manual([["101","Discard"]])).candidate.some(r=>r.item.id==="101"));
assert(queueFor([roleRoll,roleAlt,{...profileAlt,locked:false}],manual([["103","Discard"]])).keep.some(r=>r.item.id==="101"));
// Exercise individual and bulk overrides, persistent settings, and the existing
// exact DIM search protection in the app's UI harness.
el("audit-reset").onclick();
steps.find(s=>s.dataset.queue==="candidate").onclick();
el("audit-table").onchange({target:{dataset:{armorDecision:"10"},value:"Keep"}});
assert.match(store.get("armor_decisions_v1:test"),/"10","Keep"/);
assert.doesNotMatch(el("audit-table").innerHTML,/data-armor-decision="10"/);
steps.find(s=>s.dataset.queue==="keep").onclick();
assert.match(el("audit-table").innerHTML,/data-armor-decision="10"/);
const checkArmor=(id,checked)=>el("audit-table").onchange({target:{closest:()=>({checked,dataset:{id}})}});
assert.doesNotMatch(el("audit-table").innerHTML,/data-armor-mark/);
checkArmor("10",true);
assert.match(el("audit-summary").textContent,/^1 selected/);
assert.equal(el("copy-search").disabled,true);
assert.equal(el("move-armor-audit").disabled,true);
el("armor-decision-review").onclick();
steps.find(s=>s.dataset.queue==="misfit").onclick();
assert.match(el("audit-table").innerHTML,/data-armor-decision="10"/);
assert.equal(el("copy-search").disabled,true);
checkArmor("10",true);
assert.equal(el("copy-search").disabled,true);
copied="";
await el("copy-search").onclick();
assert.equal(copied,"");
assert.equal(el("armor-decision-discard").disabled,false);
el("armor-decision-discard").onclick();
assert.match(el("audit-summary").textContent,/^1 selected/);
assert.equal(el("copy-search").disabled,false);
assert.match(el("audit-table").innerHTML,/class="asel" data-id="10"[^>]* checked/);
await el("copy-search").onclick();
assert.equal(copied,analysis.armorSearch(["10"]));
checkArmor("10",false);
el("asel-all").onclick();
assert.equal(el("copy-search").disabled,true);
checkArmor("10",true);
await el("copy-search").onclick();
assert.equal(copied,analysis.armorSearch(["10"]));
vm.runInContext("restoreArmorDecisions();renderAudit()",ctx);
assert.match(el("audit-table").innerHTML,/Manual Discard/);
el("audit-table").onchange({target:{dataset:{armorDecision:"10"},value:"Automatic"}});
assert.doesNotMatch(store.get("armor_decisions_v1:test"),/"10","Discard"/);
// Bulk decisions and DIM use exactly the same visible IDs.
el("audit-scope").value="";
vm.runInContext('saveArmorDecisions(["10"],"Review")',ctx);
steps.find(s=>s.dataset.queue==="dupe").onclick();
el("asel-all").onclick();
el("armor-decision-review").onclick();
steps.find(s=>s.dataset.queue==="misfit").onclick();
checkArmor("2",true);
checkArmor("10",true);
assert.match(el("audit-summary").textContent,/^2 selected/);
el("armor-decision-discard").onclick();
assert.match(el("audit-summary").textContent,/^2 selected/);
await el("copy-search").onclick();
assert.equal(copied,analysis.armorSearch(["2","10"]));
el("armor-decision-automatic").onclick();
assert.match(el("audit-summary").textContent,/^0 selected/);
assert.equal(el("copy-search").disabled,true);
console.log("Stat coverage, build goals, playstyle, individual/bulk decisions, persistence and protected DIM export passed");

const game={characters:{data:{one:{classType:2}}},characterLoadouts:{data:{one:{loadouts:[
  {nameHash:11,items:[{itemInstanceId:"10"},{itemInstanceId:"5"}]},
  {nameHash:12,items:[{itemInstanceId:"10"}]}
]}}}};
const backup=importDimLoadouts(JSON.stringify({loadouts:[{platformMembershipId:"123",destinyVersion:2,
  loadout:{id:"raid",name:"Saved Raid Build",classType:2,equipped:[{id:"10"},{id:"2"}]}}]}),"123");
const imported=readDimLoadouts(JSON.stringify(backup),"123");
const game1="game:one:0:11",game2="game:one:1:12",dim1="dim:raid";
assert.equal(selectedArmorLoadouts(game,imported).entries.length,3);
assert(selectedArmorLoadouts(game,imported,new Set([game1,game2])).uses.has("10"));
const deselected=selectedArmorLoadouts(game,imported,new Set([game1,game2,dim1]));
assert(!deselected.uses.has("10") && deselected.allUses.has("10"));
assert(!deselected.uses.has("2") && deselected.allUses.has("2"));
assert(selectedArmorLoadouts(game,{...imported,loadouts:undefined},new Set([game1,game2,dim1])).uses.has("10"));
assert.throws(()=>readDimLoadouts(JSON.stringify({...backup,loadouts:[{...backup.loadouts[0],ids:["2"]}]}),"123"));
// The UI allows deselection to reclassify, but still blocks exporting armor
// assigned to any known loadout and preserves the independent hard protections.
el("audit-scope").value="";
vm.runInContext(`state.profile=${JSON.stringify(game)};renderAudit()`,ctx);
assert.match(el("armor-loadout-summary").textContent,/2 of 2/);
steps.find(s=>s.dataset.queue==="protected").onclick();
assert.match(el("audit-table").innerHTML,/In-game loadout 1/);
el("armor-loadout-list").onchange({target:{dataset:{auditLoadout:game1},checked:false}});
assert.match(el("armor-loadout-summary").textContent,/1 of 2/);
assert.match(el("audit-table").innerHTML,/In-game loadout 2/);
el("armor-loadout-none").onclick();
assert.match(el("armor-loadout-summary").textContent,/0 of 2/);
assert.match(el("audit-table").innerHTML,/Equipped/);
steps.find(s=>s.dataset.queue==="candidate").onclick();
assert.match(el("audit-table").innerHTML,/Still assigned to/);
assert.doesNotMatch(el("audit-table").innerHTML,/class="asel" data-id="10"/);
el("asel-all").onclick();
assert.equal(el("copy-search").disabled,true);
vm.runInContext("restoreArmorDecisions();renderAudit()",ctx);
assert.match(el("armor-loadout-summary").textContent,/0 of 2/);
el("armor-loadout-all").onclick();
assert.match(el("armor-loadout-summary").textContent,/2 of 2/);
assert.doesNotMatch(el("audit-table").innerHTML,/Still assigned to/);
console.log("Named loadout selection, shared memberships, persistent choices, legacy migration and export safety passed");

// Exercise the bookmark and the import UI without access to DIM's private state.
ctx.setup(armor,protect);
el("audit-scope").value="";
steps.find(s=>s.dataset.queue==="candidate").onclick();
el("asel-all").onclick();
assert.equal(el("copy-search").disabled,false);
ctx.location={origin:"https://app.destinyitemmanager.com",pathname:"/123/d2/inventory"};
const query=ctx.document.querySelector;
ctx.document.querySelector=s=>s.includes('name="filter"')?{value:"is:armor is:inloadout"}:
  s.includes("item-picker")?{querySelector:()=>({textContent:"2 items"}),querySelectorAll:()=>[{id:"10"},{id:"2"}]}:query(s);
ctx.alert=()=>{};
await vm.runInContext("copyDimArmor()",ctx);
ctx.document.querySelector=query;
const captured=JSON.parse(copied);
assert.deepEqual(captured.ids,["10","2"]);
vm.runInContext('state.profile.destinyMembershipId="123"',ctx);
const sync=x=>{el("dim-armor-input").value=JSON.stringify(x);el("dim-armor-sync").onclick();};
sync(captured);
assert.match(el("dim-armor-message").textContent,/Synced 2/);
assert.equal(el("copy-search").disabled,true);
assert.doesNotMatch(el("audit-table").innerHTML,/data-id="10"/);
steps.find(s=>s.dataset.queue==="protected").onclick();
assert.match(el("audit-table").innerHTML,/confirmed by is:inloadout/);
assert.match(el("audit-table").innerHTML,/Recommendation/);
assert.doesNotMatch(el("audit-table").innerHTML,/Check your build first/);
const saved=store.get("dim_armor_matches_v1:test");
for(const bad of [{account:"456"},{count:3},{ids:["10","10"]},{ids:["10","99"]},{saved:1}]){
  sync({...captured,saved:captured.saved+1,...bad});
  assert.equal(store.get("dim_armor_matches_v1:test"),saved);
  assert.match(el("dim-armor-message").textContent,/unchanged/);
}
ctx.confirm=()=>false;
sync({...captured,count:1,ids:["2"],saved:captured.saved+2});
assert.equal(store.get("dim_armor_matches_v1:test"),saved);
vm.runInContext("renderAudit()",ctx);
assert.match(el("audit-table").innerHTML,/confirmed by is:inloadout/);
console.log("DIM result sync, account, stale list, incomplete matches, selection reset and recommendations passed");
