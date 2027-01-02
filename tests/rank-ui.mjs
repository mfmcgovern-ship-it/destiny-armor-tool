// Exercise the real view and bookmarklet against small offline DOM fixtures.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";
import * as ranks from "../site/js/ranks.js";
import {armorSearch, dimSearch, GRADES, STATS} from "../site/js/analysis.js";
import {armorLoadoutProtection} from "../site/js/armor-review.js";
const read = path => readFileSync(new URL("../site/"+path,import.meta.url),"utf8");
const byId = new Map([...read("index.html").matchAll(/ id="([^"]+)"/g)].map(([,id]) =>
  ["#"+id,{value:"",querySelectorAll:()=>[],dataset:{}}]));
const el = id => byId.get("#"+id);
const data = new Map();
let copied;
const ctx = vm.createContext({...ranks,STATS,GRADES,armorSearch,dimSearch,armorLoadoutProtection, setInterval(){},window:{addEventListener(){}},
  localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},
  navigator:{clipboard:{writeText:v=>{copied=v;}}}, document:{querySelector:s=>byId.get(s),querySelectorAll:()=>[]}});
const js = read("js/app.js").replace(/^import .*$/gm,"").replace(/^start\(\);/m,"");
vm.runInContext(js+"\nthis.init=(weapons)=>{state.data={weapons};state.man={plugs:{12:{n:'Rangefinder'},11:{n:'Outlaw'}}};wishKey='test';wireRanks();renderWeaponAudit();}",ctx);
const w={name:"Example",id:"6917530000000000001",hash:123,perks:["Outlaw"],alt:[],tier:5,where:"Vault",
  grade:"B",pve:{grade:"B"},pvp:{grade:"B"},socketChoices:[["11","12"]]};
ctx.init([w]);
assert.match(el("rank-coverage").textContent,/0\/1 verified .*1 unverified \(1 unprotected\)/);
el("rank-filter").value="Unverified ranks";
el("rank-filter").oninput();
assert.match(el("waudit-table").innerHTML,/Example/);
el("rank-filter").value="";
el("rank-filter").oninput();
assert.match(el("waudit-table").innerHTML,/Review/);
assert.equal(el("wcopy-search").disabled,true);

// Simulate a rendered inspector with distinct preview, revert and apply buttons.
let panelOpen=false, higher=false, saved, applied=false, previews=0, reverts=0;
const link={getAttribute:()=>"/db/items/123",dataset:{perks:"11,12"}};
const card={id:"i"+w.id,isConnected:true,querySelector:s=>({
  ".item-icon a":link,"img.quality":{},"strong span":{click(){panelOpen=true;}}})[s]};
const panel={
  querySelector:s=>s==="a[data-perks]"?link:{innerText:higher && previews>1?"Overall\nS":"Overall\nB+\nBest Available Rank\nS"},
  querySelectorAll:s=>s==="button"?(higher?[
    {textContent:"Revert",click(){higher=false;reverts++;}},{textContent:"Apply",click(){applied=true;}}]:
    [{textContent:"Higher Rank",click(){higher=true;previews++;}}]):s==="span"?
    [{textContent:"Close",click(){panelOpen=false;}}]:[{dataset:{id:higher?"12":"11"}}]};
const bookmark=decodeURIComponent(el("rank-link").href.slice("javascript:".length));
// A mismatched copy must never inherit a grade. The next copy settles late.
let reads=0, notice="";
const original=panel.querySelector;
// Mismatch through all 40 polls of the first card and four of the second.
panel.querySelector=s=>s==="a[data-perks]" && ++reads<45
  ? {...link,dataset:{perks:"other"}} : original(s);
const mismatch={...card,id:"i6917530000000000002"};
// First Higher Rank preview stays at B+ despite an advertised S.
const stale={...card,id:"i6917530000000000003"};
let collapsed=true, toggles=0, polls=0;
const group={
  classList:{contains:name=>name==="collapsed" && collapsed},
  textContent:"ALL Combat Bow (3)",scrollIntoView(){},
  querySelector(selector){
    assert.equal(selector,":scope > i.fa-caret-"+(collapsed?"right":"down"));
    return {click(){collapsed=!collapsed;toggles++;}};
  },
  parentElement:{querySelectorAll(){
    assert(!collapsed);
    return ++polls===1 ? [] : [mismatch,stale,card];
  }}
};
await vm.runInNewContext(bookmark,{
  location:{origin:"https://www.light.gg",pathname:"/god-roll/roll-appraiser/"},
  document:{querySelector:s=>s.includes("strong") || s.includes(".roll")?{}:s.includes("perk-ranks")&&panelOpen?{closest:()=>panel}:null,
    querySelectorAll:s=>s.includes("h2")?[group]:[],body:{append(){}},
    createElement:()=>({style:{},remove(){},click(){}})},
  Blob,URL:{createObjectURL:b=>{saved=b;},revokeObjectURL(){}},setTimeout:f=>f(),alert(s){notice=s;}});
assert.match(notice,/2 unverified previews skipped/);
assert.equal(reverts,2);
assert(collapsed && toggles===2 && polls===2);
assert.deepEqual(JSON.parse(await saved.text()).rows.map(r=>r.id),[w.id]);
assert(!higher && !applied && !panelOpen);
const upload = text=>el("rank-file").onchange({target:{files:[{text:async()=>text}]}});
const file=await saved.text();
await upload(file);
assert.match(el("rank-coverage").textContent,/1\/1 verified .*0 unverified/);
el("rank-filter").value="Unverified ranks";
el("rank-filter").oninput();
assert.doesNotMatch(el("waudit-table").innerHTML,/Example/);
el("rank-filter").value="";
el("rank-filter").oninput();
assert.match(el("optimize-table").innerHTML,/Outlaw → Rangefinder/);
assert.doesNotMatch(el("waudit-table").innerHTML,/data-roll/);
const doc=JSON.parse(file);
Object.assign(doc.rows[0],{best:"B+",to:["11"]});
await upload(JSON.stringify(doc));
assert.match(el("waudit-table").innerHTML,/data-roll/);
assert.equal(el("wcopy-search").disabled,true);
el("waudit-table").onchange({target:{dataset:{roll:w.id},checked:true}});
const threshold=el("rank-minimum");
assert.equal(threshold.value,"A");
assert.match(el("rank-policy").textContent,/Review A- .*B\+/);
threshold.value="A-";
threshold.onchange();
assert.equal(el("wcopy-search").disabled,true);
assert.match(el("waudit-table").innerHTML,/Review/);
assert.doesNotMatch(el("waudit-table").innerHTML,/data-roll/);
ctx.init([w]);
assert.equal(threshold.value,"A-");
threshold.value="B+";
threshold.onchange();
assert.match(el("waudit-table").innerHTML,/Keep/);
threshold.value="A";
threshold.onchange();
assert.match(el("waudit-table").innerHTML,/data-roll/);
el("waudit-table").onchange({target:{dataset:{roll:w.id},checked:true}});
await el("wcopy-search").onclick();
assert.match(copied,new RegExp(w.id));
copied=null;
w.locked=true;
await el("wcopy-search").onclick();
assert.equal(copied,null);
el("rank-clear").onclick();
assert.equal(data.size,0);
const better={...w,id:"6917530000000000004",locked:true};
w.locked=false;
w.pve={grade:"S"};
ctx.init([w,better]);
await upload(JSON.stringify({...doc,rows:[
  {...doc.rows[0],best:"A",to:["12"]},
  {...doc.rows[0],id:better.id,current:"S+",best:"S+"}
]}));
assert.match(el("waudit-table").innerHTML,/Keep S\+ copy …00004/);
assert.match(el("waudit-table").innerHTML,new RegExp('data-roll="'+w.id+'"'));
assert.doesNotMatch(el("waudit-table").innerHTML,new RegExp('data-roll="'+better.id+'"'));
assert.equal(el("wcopy-search").disabled,true);
assert.doesNotMatch(el("optimize-table").innerHTML,/Example/);
el("waudit-table").onchange({target:{dataset:{roll:w.id},checked:true}});
await el("wcopy-search").onclick();
assert.match(copied,new RegExp(w.id));
assert.doesNotMatch(copied,new RegExp(better.id));
w.traitSockets=[new Set(["Demolitionist"]),new Set(["Hatchling"])];
copied=null;
await el("wcopy-search").onclick();
assert.equal(copied,null);
assert.match(el("waudit-table").innerHTML,/Preserve Demolitionist \+ Hatchling/);
assert.doesNotMatch(el("waudit-table").innerHTML,/data-roll/);
const guard=el("pair-guard");
guard.checked=false;
guard.onchange({target:guard});
assert.match(el("waudit-table").innerHTML,/data-roll/);
ctx.init([w,better]);
assert.equal(guard.checked,false);
el("waudit-table").onchange({target:{dataset:{roll:w.id},checked:true}});
guard.checked=true;
guard.onchange({target:guard});
assert.equal(el("wcopy-search").disabled,true);
el("rank-filter").value="Perk review";
el("rank-filter").oninput();
assert.match(el("waudit-table").innerHTML,/Preserve/);
assert.doesNotMatch(el("waudit-table").innerHTML,/Protected/);
el("pair-options").onchange({target:{dataset:{pair:"Demolitionist + Hatchling"},checked:false}});
el("rank-filter").value="";
ctx.init([w,better]);
assert.match(el("waudit-table").innerHTML,/data-roll/);
el("waudit-table").onchange({target:{dataset:{roll:w.id},checked:true}});
data.delete("pairs:lightgg_v1:test");
await el("wcopy-search").onclick();
assert.equal(copied,null);
assert.match(el("waudit-table").innerHTML,/Preserve/);
// Exercise weekly controls without the unrelated armor and collection views.
vm.runInContext(`
  renderAudit = renderArmor = renderWeapons = () => {};
  this.weekly = (weapons,armor,account) => {
    state.data={weapons,armor}; wishKey=account; wireWeekly(); wireRanks(); renderWeaponAudit();
  };
`,ctx);
const run = async name => { copied = null; await el(name).onclick(); return copied; };
const view = (id,v) => {
  const field = el(id); field.value=v;
  if (id==="audit-scope") field.onchange(); else field.oninput();
};
const old={...w,traitSockets:[],name:"Older"};
const drop={...better,name:"New",locked:false};
const keep={...old,id:"6917530000000000008",hash:456,name:"Keeper"};
const extra={...old,id:"6917530000000000009",hash:789,name:"Extra",pve:null};
const upgrade={...drop,id:"6917530000000000010",hash:777,locked:true};
const gear=[old,drop,keep,extra,upgrade];
const suit=[{id:"6917530000000000088"}];
ctx.weekly([old],suit,"one");
assert.equal(el("audit-scope").disabled,true);
ctx.confirm=()=>false;
await run("audit-complete");
assert.equal(data.has("inventory_v1:one"),false);
ctx.confirm=()=>true;
await run("audit-complete");
assert.equal(el("audit-scope").disabled,false);
ctx.weekly(gear,[...suit,{id:"6917530000000000089"}],"one");
assert.match(el("audit-since").textContent,/4 new weapons · 1 new armor/);
const grades=["A","S","A","B","A"];
await upload(JSON.stringify({...doc,rows:gear.map(({id,hash},i)=>({
  id,hash:String(hash),current:i===4?"B":grades[i],best:grades[i],from:["11"],to:[i===4?"12":"11"]
}))}));
view("audit-scope","new");
assert.doesNotMatch(el("waudit-table").innerHTML,/Older/);
view("audit-scope","weekly");
assert.match(el("waudit-table").innerHTML,/Older copy/);
await run("wsel-all");
assert.equal(await run("wcopy-search"),armorSearch([old.id,extra.id]));
assert.equal(await run("wcopy-lock"),"is:unlocked "+dimSearch([drop.id,keep.id]));
assert.equal(await run("wcopy-optimize"),dimSearch([upgrade.id]));
view("rank-query","older");
assert.equal(el("wcopy-search").disabled,true);
await run("wsel-all");
assert.equal(await run("wcopy-search"),armorSearch([old.id]));
assert.equal(await run("opt-copy"),dimSearch([upgrade.id]));
view("rank-query","");
await run("wsel-all");
data.delete("inventory_v1:one");
assert.equal(await run("wcopy-search"),null);
ctx.weekly(gear,suit,"two");
assert.equal(el("audit-scope").disabled,true);
await run("audit-complete");
assert.match(el("audit-since").textContent,/0 new weapons · 0 new armor/);
view("audit-scope","weekly");
assert.match(el("waudit-table").innerHTML,/0 items/);
assert.equal(el("wsel-all").disabled,true);
console.log("Bookmarklet, weekly audit, optimization and DIM checks passed");

 // Manual decision workflow on exact instances, including the existing safeguards.
const review1={...old,id:"6917530000000000101",hash:101,name:"Review one",pve:null,grade:"B",traitSockets:[]};
const review2={...review1,id:"6917530000000000102",hash:102,name:"Review two"};
const review3={...review1,id:"6917530000000000103",hash:103,name:"Review three"};
const noRank={...review1,id:"6917530000000000104",hash:104,name:"Missing ranks"};
const held={...review1,id:"6917530000000000105",hash:105,name:"Locked review",locked:true};
const manualGear=[review1,review2,review3,noRank,held];
const manualFile=JSON.stringify({...doc, rows:[review1,review2,review3,held].map(({id,hash})=>({
  id,hash:String(hash),current:"A-",best:"A-",from:["11"],to:["11"]
}))});
const manualKey="decisions_v1:lightgg_v1:manual";
const decide=(w,value)=>el("waudit-table").onchange({target:{dataset:{decision:w.id},value}});
ctx.weekly(manualGear,suit,"manual");
await upload(manualFile);
view("rank-filter","Review");
assert.match(el("waudit-table").innerHTML,/Review one/);
decide(review1,"Keep");
assert.doesNotMatch(el("waudit-table").innerHTML,/Review one/);
decide(review2,"Discard");
assert.doesNotMatch(el("waudit-table").innerHTML,/Review two/);
view("rank-filter","Candidate");
assert.match(el("waudit-table").innerHTML,/Manual Discard/);
await run("wsel-all");
assert.equal(await run("wcopy-search"),armorSearch([review2.id]));
view("rank-filter","Review");
await run("wsel-visible");
assert.equal(el("wdecision-discard").disabled,false);
assert.equal(el("wdecision-discard").textContent,"Discard (1 of 2)");
assert.equal(el("wcopy-search").disabled,true);
await run("wdecision-keep");
assert.doesNotMatch(el("waudit-table").innerHTML,/Review three/);
view("rank-filter","Keep");
assert.match(el("waudit-table").innerHTML,/Review one/);
assert.match(el("waudit-table").innerHTML,/Review three/);
assert.match(el("waudit-table").innerHTML,/Missing ranks/);
assert.equal(data.has(manualKey),true);
ctx.weekly(manualGear,suit,"manual");
view("rank-filter","Candidate");
assert.match(el("waudit-table").innerHTML,/Review two/);
await upload(manualFile);
assert.match(el("waudit-table").innerHTML,/Review two/);
await run("wsel-visible");
await run("wdecision-review");
assert.doesNotMatch(el("waudit-table").innerHTML,/Review two/);
view("rank-filter","Review");
assert.match(el("waudit-table").innerHTML,/Manual Review/);
decide(review2,"Discard");
view("rank-filter","Candidate");
await run("wsel-all");
review2.locked=true;
assert.equal(await run("wcopy-search"),null);
view("rank-filter","Protected");
assert.match(el("waudit-table").innerHTML,/Manual Discard suspended/);
review2.locked=false;
view("rank-filter","Candidate");
await run("wsel-all");
data.set(manualKey,JSON.stringify({version:1,entries:[]}));
assert.equal(await run("wcopy-search"),null);
view("rank-filter","Review");
assert.match(el("waudit-table").innerHTML,/Review two/);
// Mixed-rank bulk discard must work without discarding the unverified row.
await run("wsel-visible");
assert.equal(el("wdecision-discard").disabled,false);
assert.equal(el("wdecision-discard").textContent,"Discard (3 of 4)");
await run("wdecision-discard");
assert.match(el("wcopy-msg").textContent,/3 weapon decision\(s\) saved.*1 skipped/);
assert.match(el("waudit-table").innerHTML,/Missing ranks/);
assert.doesNotMatch(el("waudit-table").innerHTML,/Review one|Review two|Review three/);
await run("wsel-visible");
assert.equal(el("wdecision-discard").disabled,true);
assert.equal(el("wcopy-search").disabled,true);
decide(noRank,"Discard");
assert.match(el("rank-error").textContent,/cannot use this decision/);
assert.equal(JSON.parse(data.get(manualKey)).entries.length,3);
view("rank-filter","Candidate");
await run("wsel-all");
assert.equal(await run("wcopy-search"),armorSearch([review1.id,review2.id,review3.id]));
await run("wdecision-automatic");
assert.equal(el("wcopy-search").disabled,true);
assert.equal(data.has(manualKey),false);
view("rank-filter","Review");
assert.match(el("waudit-table").innerHTML,/Review one/);
decide(review1,"Discard");
el("rank-clear").onclick();
view("rank-filter","Candidate");
assert.doesNotMatch(el("waudit-table").innerHTML,/Review one/);
assert.equal(el("wcopy-search").disabled,true);
await upload(manualFile);
assert.match(el("waudit-table").innerHTML,/Review one/);
// No account leakage or corrupted-settings export.
ctx.weekly(manualGear,suit,"other-account");
view("rank-filter","Candidate");
assert.doesNotMatch(el("waudit-table").innerHTML,/Review one/);
data.set(manualKey,"invalid json");
ctx.weekly(manualGear,suit,"manual");
assert.equal(el("wsel-all").disabled,true);
assert.equal(el("wcopy-search").disabled,true);
assert.match(el("rank-error").textContent,/Dismantle export paused/);
console.log("Manual row decisions, bulk overrides, resets, persistence, and protected DIM exports passed");

// Clickable item details and batch action hooks are present in the real rendered audit.
view("rank-filter",""); view("rank-query","");
assert.match(el("waudit-table").innerHTML,/data-item=/);
const detail=vm.runInContext("itemDetails(state.data.weapons[0])",ctx);
assert.match(detail,/id="item-title"/);
assert.match(detail,/Best available/);
assert.match(detail,/Copy DIM item search/);
assert.match(read("index.html"),/id="item-panel"/);
assert.match(read("index.html"),/id="move-weapon-audit"/);

// Tier 5 review must be visible and excluded from the exact DIM dismantle batch.
const tierWeapon={...w,name:"Tier five",tier:5,traitSockets:[],locked:false};
const tierLower={...better,name:"Tier three S+",tier:3,locked:false,traitSockets:[]};
const tierThree={...w,id:"6917530000000000049",name:"Tier three A",tier:3,traitSockets:[],locked:false};
const tierRows=[tierWeapon,tierLower,tierThree];
ctx.weekly(tierRows,suit,"tier-test");
view("rank-filter",""); view("rank-query","");
await upload(JSON.stringify({...doc,rows:tierRows.map(({id,hash},i)=>({id,hash:String(hash),current:i===1?"S+":"A",best:i===1?"S+":"A",from:["11"],to:["11"]}))}));
assert.match(el("tier-review-count").textContent,/^1 moved to Review/);
view("rank-filter","Tier 5 review");
assert.match(el("waudit-table").innerHTML,/Tier five/);
assert.match(el("waudit-table").innerHTML,/Tier 5 safeguard/);
assert.doesNotMatch(el("waudit-table").innerHTML,/Tier three/);
await run("wsel-visible");
assert.equal(el("wcopy-search").disabled,true);
view("rank-filter","Candidate"); await run("wsel-all");
assert.equal(await run("wcopy-search"),armorSearch([tierThree.id]));
view("rank-filter","Tier 5 review"); decide(tierWeapon,"Discard");
view("rank-filter","Candidate"); await run("wsel-all");
assert.equal(await run("wcopy-search"),armorSearch([tierWeapon.id,tierThree.id]));
decide(tierWeapon,"Automatic");
view("rank-filter","Tier 5 review");
assert.match(el("waudit-table").innerHTML,/Tier five/);
console.log("Tier 5 review filter, manual override, reset and exact DIM search passed");

// Masterwork and game/DIM loadout protection outrank saved manual decisions.
const account="1234567890123456789";
const protectedGear=[{...review1,masterworked:true},review2,review3,{...noRank,name:"Eligible low roll"}];
ctx.weekly(protectedGear,suit,account);
vm.runInContext(`state.profile={destinyMembershipId:"${account}",characters:{data:{a:{}}},characterLoadouts:{data:{a:{loadouts:[{items:[{itemInstanceId:"${review2.id}"}]}]}}}}; wireRanks(); renderWeaponAudit();`,ctx);
await upload(JSON.stringify({...doc,rows:protectedGear.map(({id,hash})=>({id,hash:String(hash),current:"B",best:"B",from:["11"],to:["11"]}))}));
const dimKey="dim_loadouts_v1:"+account;
const rankDecisionKey="decisions_v1:lightgg_v1:"+account;
const backup=JSON.stringify({loadouts:[
  {platformMembershipId:account,destinyVersion:2,loadout:{equipped:[{id:review3.id}],unequipped:[{id:review3.id}]}},
  {platformMembershipId:"999",destinyVersion:2,loadout:{equipped:[{id:noRank.id}]}}
],tags:[{secret:"not stored"}]});
await el("dim-loadout-file").onchange({target:{files:[{text:async()=>backup}]}});
assert.deepEqual(JSON.parse(data.get(dimKey)).ids,[review3.id]);
assert.doesNotMatch(data.get(dimKey),/secret/);
data.set(rankDecisionKey,JSON.stringify({version:1,entries:protectedGear.map(w=>[w.id,"Discard"])}));
ctx.weekly(protectedGear,suit,account);
view("rank-filter","Protected");
assert.match(el("waudit-table").innerHTML,/Masterworked/);
assert.match(el("waudit-table").innerHTML,/In-game loadout 1/);
assert.match(el("waudit-table").innerHTML,/DIM saved loadout/);
assert.equal((el("waudit-table").innerHTML.match(/Manual Discard suspended/g)||[]).length,3);
await run("wsel-visible");
assert.equal(el("wdecision-discard").disabled,true);
assert.equal(await run("wcopy-search"),null);
view("rank-filter","Candidate");
await run("wsel-all");
assert.equal(await run("wcopy-search"),armorSearch([noRank.id]));
const stored=data.get(dimKey);
await el("dim-loadout-file").onchange({target:{files:[{text:async()=>JSON.stringify({loadouts:[]})}]}});
assert.equal(data.get(dimKey),stored);
assert.match(el("rank-error").textContent,/Import skipped/);
data.set(dimKey,"invalid");
assert.equal(await run("wcopy-search"),null);
assert.match(el("rank-error").textContent,/Selection or coverage changed/);
console.log("Masterwork, in-game and DIM loadout protections, persistence, account isolation and export passed");
