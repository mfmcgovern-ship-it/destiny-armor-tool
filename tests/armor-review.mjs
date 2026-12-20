import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as analysis from "../site/js/analysis.js";
import { armorQueues } from "../site/js/armor-review.js";
import { ARCH, fitOf } from "../site/js/fit.js";
import { auditSnapshot, weeklyInventory } from "../site/js/ranks.js";

const piece = (id, archetype, extra={}) => {
  const a = {id, archetype, cls:"Warlock", slot:"Chest", set:"Techsec", setHash:23, hash:1,
    locked:false, equipped:false, tier:5, power:550, total:75, fullTotal:90, name:"Example", where:"Vault", statsVerified:true,
    base:Object.fromEntries(analysis.STATS.map(([h],i) => [h,[20,0,0,30,25,0][i]])), tuning:"309000506", ...extra};
  return {...a,fit:fitOf(a)};
};
const armor = [piece("1","Grenadier",{locked:true}), piece("2","Grenadier"),
  piece("3","Gunner"),piece("4","Grenadier",{tier:3}),piece("5","Grenadier",{equipped:true}),
  piece("6","Grenadier"),piece("7","Grenadier",{statsVerified:false}),
  piece("8","Grenadier",{hash:2,exotic:true,slot:"Class Item"}),piece("9","Grenadier",{hash:2,exotic:true,slot:"Class Item"}),
  piece("10","Bulwark"),piece("11","Gunner",{hash:2,exotic:true,tier:0}),piece("12","Gunner",{hash:2,exotic:true})];
const protect = new Map([["6",["Build"]]]);
const all = () => true;
const q = armorQueues(armor,protect,true,all,all,all);
assert.deepEqual(q.dupe.map(p=>p.item.id),["2"]);
assert.equal(q.dupe[0].keep.id,"5");
assert.deepEqual(q.protected.map(p=>p.item.id),["1","5","6"]);
assert.deepEqual(q.lower.map(p=>p.item.id),["4","11"]);
assert.equal(q.lower[1].keep.id,"12");
assert.equal(q.misfit[0].keep.id,"3");
const fresh = a => a.id==="3";
assert.equal(armorQueues(armor,protect,true,a=>a.id==="10",fresh,fresh).misfit.length,1);
assert.equal(armorQueues(armor,protect,true,all,fresh,()=>false).misfit.length,0);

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
const ctx = vm.createContext({B:{},ARCH,...analysis,armorQueues,auditSnapshot,weeklyInventory,
  document:{addEventListener(){},querySelector:s=>elements.get(s) || (s.includes("waudit")?{click(){opened=true;}}:null),
    querySelectorAll:s=>s==="[data-queue]"?steps:[]},
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},confirm:()=>true,
  navigator:{clipboard:{writeText:s=>{copied=s;}}},setInterval(){},window:{addEventListener(){}},console});
const js = read("js/app.js").replace(/^import .*$/gm,"").replace(/^start\(\);/m,"");
vm.runInContext(js+'\nthis.setup=(armor,uses)=>{wireWishes=()=>{};wire();state.data={armor,weapons:[]};wishKey="test";wishRaw=null;wishReady=true;protectedBy=uses;renderAudit();}',ctx);
ctx.setup(armor,protect);
assert.match(el("audit-table").innerHTML,/Keep this copy/);
assert.equal(el("copy-search").disabled,true);
el("asel-all").onclick();
await el("copy-search").onclick();
assert.equal(copied,analysis.armorSearch(["2"]));
steps[2].onclick();
assert.equal(el("copy-search").disabled,true);
assert.match(el("audit-table").innerHTML,/Compare with/);
assert.equal(el("asel-all").hidden,true);
el("audit-table").onchange({target:{closest:()=>({checked:true,dataset:{id:"10"}})}});
await el("copy-search").onclick();
assert.equal(copied,analysis.armorSearch(["10"]));
el("audit-class").value="Titan";
el("audit-filters").onchange();
assert.equal(el("audit-table").innerHTML,"");
assert.equal(el("copy-search").disabled,true);
el("audit-reset").onclick();
steps[3].onclick();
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
