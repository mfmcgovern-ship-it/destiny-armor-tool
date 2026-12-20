// Exercise the real view and bookmarklet against small offline DOM fixtures.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";
import * as ranks from "../site/js/ranks.js";
import {armorSearch, GRADES, STATS} from "../site/js/analysis.js";
const read = path => readFileSync(new URL("../site/"+path,import.meta.url),"utf8");
const byId = new Map([...read("index.html").matchAll(/ id="([^"]+)"/g)].map(([,id]) =>
  ["#"+id,{value:"",querySelectorAll:()=>[],dataset:{}}]));
const el = id => byId.get("#"+id);
const data = new Map();
let copied;
const ctx = vm.createContext({...ranks,STATS,GRADES,armorSearch, setInterval(){},window:{addEventListener(){}},
  localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},
  navigator:{clipboard:{writeText:v=>{copied=v;}}}, document:{querySelector:s=>byId.get(s),querySelectorAll:()=>[]}});
const js = read("js/app.js").replace(/^import .*$/gm,"").replace(/^start\(\);/m,"");
vm.runInContext(js+"\nthis.init=(weapons)=>{state.data={weapons};state.man={plugs:{12:{n:'Rangefinder'},11:{n:'Outlaw'}}};wishKey='test';wireRanks();renderWeaponAudit();}",ctx);
const w={name:"Example",id:"6917530000000000001",hash:123,perks:["Outlaw"],alt:[],tier:5,where:"Vault",
  grade:"B",pve:{grade:"B"},pvp:{grade:"B"},socketChoices:[["11","12"]]};
ctx.init([w]);
assert.match(el("waudit-table").innerHTML,/Review/);
assert.equal(el("wcopy-search").disabled,true);

// Simulate a rendered inspector with distinct preview, revert and apply buttons.
let panelOpen=false, higher=false, saved, applied=false;
const link={getAttribute:()=>"/db/items/123",dataset:{perks:"11,12"}};
const card={id:"i"+w.id,isConnected:true,querySelector:s=>({
  ".item-icon a":link,"img.quality":{},"strong span":{click(){panelOpen=true;}}})[s]};
const panel={
  querySelector:s=>s==="a[data-perks]"?link:{innerText:higher?"Overall\nS":"Overall\nB+\nBest Available Rank\nS"},
  querySelectorAll:s=>s==="button"?(higher?[
    {textContent:"Revert",click(){higher=false;}},{textContent:"Apply",click(){applied=true;}}]:
    [{textContent:"Higher Rank",click(){higher=true;}}]):s==="span"?
    [{textContent:"Close",click(){panelOpen=false;}}]:[{dataset:{id:higher?"12":"11"}}]};
const bookmark=decodeURIComponent(el("rank-link").href.slice("javascript:".length));
// A mismatched copy must never inherit a grade. The next copy settles late.
let reads=0, notice="";
const original=panel.querySelector;
panel.querySelector=s=>s==="a[data-perks]" && ++reads<25
  ? {...link,dataset:{perks:"other"}} : original(s);
const mismatch={...card,id:"i6917530000000000002"};
await vm.runInNewContext(bookmark,{
  location:{origin:"https://www.light.gg",pathname:"/god-roll/roll-appraiser/"},
  document:{querySelector:s=>s.includes("strong") || s.includes(".roll")?{}:s.includes("perk-ranks")&&panelOpen?{closest:()=>panel}:null,
    querySelectorAll:s=>s.includes("h2")?[]:[mismatch,card],body:{append(){}},
    createElement:()=>({style:{},remove(){},click(){}})},
  Blob,URL:{createObjectURL:b=>{saved=b;},revokeObjectURL(){}},setTimeout:f=>f(),alert(s){notice=s;}});
assert.match(notice,/1 skipped due to preview mismatch/);
assert.deepEqual(JSON.parse(await saved.text()).rows.map(r=>r.id),[w.id]);
assert(!higher && !applied && !panelOpen);
const upload = text=>el("rank-file").onchange({target:{files:[{text:async()=>text}]}});
const file=await saved.text();
await upload(file);
assert.match(el("optimize-table").innerHTML,/Outlaw → Rangefinder/);
assert.doesNotMatch(el("waudit-table").innerHTML,/data-roll/);
const doc=JSON.parse(file);
Object.assign(doc.rows[0],{best:"B+",to:["11"]});
await upload(JSON.stringify(doc));
assert.match(el("waudit-table").innerHTML,/data-roll/);
assert.equal(el("wcopy-search").disabled,true);
el("waudit-table").onchange({target:{dataset:{roll:w.id},checked:true}});
await el("wcopy-search").onclick();
assert.match(copied,new RegExp(w.id));
copied=null;
w.locked=true;
await el("wcopy-search").onclick();
assert.equal(copied,null);
el("rank-clear").onclick();
assert.equal(data.size,0);
console.log("Bookmarklet preview, revert, import, optimization and DIM checks passed");

