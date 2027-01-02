import assert from "node:assert/strict";
import {decision,readRanks,lifetime,exportRanks,rankOrder,auditRolls,reviewPairs} from "../site/js/ranks.js";
import {armorSearch} from "../site/js/analysis.js";

const id="6917530000000000001", start=Date.now();
const w={id,hash:123,tier:5,grade:"B",pve:{grade:"B"},pvp:{grade:"F"},socketChoices:[["11","12"],["21","22"]]};
const row={id,hash:"123",current:"B+",best:"S-",from:["11","21"],to:["12","22"]};
const parse=(rows=[row],time=start)=>readRanks(JSON.stringify({version:1,start:time,rows}),[w],start);
const ranks=parse();
assert.deepEqual(ranks.matches.get(id).changes,[["11","12"],["21","22"]]);
assert.equal(decision(w,ranks).status,"Optimize");
assert.equal(decision({...w,locked:true},ranks).optim,true);
assert.equal(decision(w,parse([{...row,best:"A-"}])).status,"Review");
assert.equal(decision(w,parse([{...row,current:"A-",best:"A-",to:row.from}])).status,"Review");
assert.equal(decision(w,parse([{...row,current:"A-",best:"A"}])).status,"Optimize");
for (const [i,min] of rankOrder.entries()) {
  for (const [j,g] of rankOrder.entries()) {
    const flat=parse([{...row,current:g,best:g,to:row.from}]);
    assert.equal(decision(w,flat,start,min).status,j<=i?"Keep":j===i+1?"Review":"Candidate");
  }
}
const plain=parse([{...row,best:"B+",to:row.from}]);
assert.equal(decision(w,plain).status,"Candidate");
assert.equal(decision(w,null).status,"Review");
assert.equal(decision(w,plain,start+lifetime).status,"Review");
assert.equal(decision({...w,pvp:null},plain).status,"Candidate");
assert.equal(decision({...w,pve:null,pvp:null,grade:""},plain).status,"Candidate");
assert.equal(decision(w,plain,start,"A-").status,"Review");
assert.equal(decision(w,plain,start,"B+").status,"Keep");
assert.equal(decision(w,plain,start,"invalid").status,"Candidate");
assert.equal(decision({...w,pve:{grade:"S"}},parse([{...row,best:"A-"}])).status,"Review");
for (const voltron of [{pvp:{grade:"A"}},{pve:{grade:"S"}},{grade:"A"}]) {
  assert.equal(decision({...w,...voltron},plain).status,"Candidate");
  assert.equal(decision({...w,...voltron},null).status,"Review");
  assert.equal(decision({...w,...voltron},plain,start+lifetime).status,"Review");
}
for(const change of [{locked:true},{crafted:true},{equipped:true},{rarity:"Exotic"}])
  assert.notEqual(decision({...w,dupe:"yes",...change},plain).status,"Candidate");
for(const delta of [{id:Number(id)},{id:"6917530000000000002"},{hash:"321"},{from:["12","21"]},
 {to:["22","21"]},{to:["99","21"]},{best:"F"},{best:"A<script>"},{current:""},{to:row.from}])
  assert.throws(()=>parse([{...row,...delta}]));
assert.throws(()=>parse([row,row]));
assert.throws(()=>parse([row],start-lifetime));
assert.throws(()=>parse([row],start+1));
assert.match(armorSearch([id]),/is:unlocked -is:equipped -is:inloadout/);
assert(!exportRanks.toString().includes('button(panel,"Apply").click'));
// Only a verified S or S+ of this edition supersedes all strictly lower ranks.
const other={...w,id:"6917530000000000002",locked:true};
const plus={...other,id:"6917530000000000003"};
const recommended={...w,pve:{grade:"S"}};
function compare(best,top,copy=other,current=best){
  const rows=[
    {...row,current,best,to:current===best?row.from:row.to},
    {...row,id:copy.id,hash:String(copy.hash),current:top,best:top,to:row.from}
  ];
  return readRanks(JSON.stringify({version:1,start,rows}),[recommended,copy],start);
}
for(const top of ["S","S+"]) for(const best of rankOrder.slice(rankOrder.indexOf(top)+1)){
  const set=compare(best,top);
  assert.equal(decision(recommended,set).status,"Candidate");
  assert.match(decision(recommended,set).reason,/00002/);
  assert.equal(decision(other,set).status,"Protected");
  assert.equal(decision(w,set,start+lifetime).status,"Review");
  for (const held of [{locked:true},{equipped:true},{crafted:true},{rarity:"Exotic"}])
    assert.equal(decision({...recommended,...held},set).status,"Protected");
}
assert.equal(decision(w,compare("A","S-")).status,"Keep");
assert.equal(decision(w,compare("A-","S+")).status,"Candidate");
assert.equal(decision(w,compare("A+","S+",{...other,hash:456})).status,"Keep");
assert.equal(decision(w,compare("A","S",{...other,socketChoices:[]})).status,"Keep");
assert.equal(decision(w,compare("S","S+",other,"A")).status,"Candidate");
assert.equal(decision(w,compare("S","S+",other,"B")).status,"Candidate");
for(const top of ["S","S+"]){
  assert.equal(decision(w,compare(top,top)).status,"Keep");
  assert.equal(decision(w,compare(top,top,other,"B")).status,"Optimize");
  assert.notEqual(decision(w,compare("S+",top)).status,"Candidate");
}
// A missing rank cannot prove a roll is inferior. A different edition or
// invalid/stale S/S+ grade cannot justify a dismantle.
const missingRank=compare("A-","S+");
missingRank.matches.delete(w.id);
assert.equal(decision(w,missingRank).status,"Review");
const acrossLocations=compare("S-","S",{...other,where:"Vault"});
assert.equal(decision({...w,where:"on Titan"},acrossLocations).status,"Candidate");
assert.equal(auditRolls([{...recommended,where:"on Warlock"},{...other,where:"Vault"}],acrossLocations,"A",[],start,new Map([[w.id,"Keep"]]))[0].status,"Keep");
const superseded=decision(w,compare("A","S",other,"B"));
assert.equal(superseded.status,"Candidate");
assert.equal(superseded.optim,false);
const copies=readRanks(JSON.stringify({version:1,start,rows:[
  {...row,current:"A",best:"A",to:row.from},
  {...row,id:other.id,current:"S",best:"S",to:row.from},
  {...row,id:plus.id,current:"B+",best:"S+"}
]}),[w,other,plus],start);
assert.match(decision(w,copies).reason,/B\+ → S\+ copy …00003/);
assert.equal(decision(plus,copies).status,"Protected");
const [a,b] = reviewPairs[0], [c,d] = reviewPairs[1];
const sockets = (...sets) => sets.map(values => new Set(values));
const candidate = {...w, tier:5, traitSockets:sockets(["Other",a],[b])};
const protectedRoll = {...plus,traitSockets:sockets([a,b],["Other"])};
const audit = (items,pairs) => auditRolls(items,copies,"A",pairs,start);
assert.equal(audit([candidate,protectedRoll])[0].status,"Review");
assert.equal(audit([candidate,protectedRoll],[])[0].status,"Candidate");
for (const [a,b] of reviewPairs.slice(8)) {
  const unique={...candidate,traitSockets:sockets([a],[b])};
  assert.equal(audit([unique,protectedRoll])[0].status,"Review",a+" + "+b);
  assert.equal(audit([unique,{...protectedRoll,traitSockets:sockets([a],[b])}])[0].status,"Candidate");
}
assert.equal(audit([candidate,{...protectedRoll,traitSockets:sockets([b],[a])}])[0].status,"Candidate");
assert.equal(audit([candidate,{...protectedRoll,hash:456,traitSockets:sockets([b],[a])}])[0].status,"Review");
assert.equal(audit([{...candidate,traitSockets:sockets([a,b])}])[0].status,"Candidate");
const low={...candidate,id:"10",tier:3};
copies.matches.set(low.id,{current:"B",best:"B+"});
for (const items of [[low,candidate],[candidate,low]]) {
  assert.deepEqual(audit(items).filter(x=>x.pairReview).map(x=>x.item.id),[candidate.id]);
}
const versatile = {...low,traitSockets:sockets([a,c],[b,d])};
const grouped = audit([candidate,versatile]);
assert.equal(grouped[0].status,"Candidate");
assert.ok(grouped[1].reason.includes(c) && grouped[1].reason.includes(b));
assert.equal(auditRolls([candidate],copies,"A",reviewPairs,start+lifetime)[0].pairReview,undefined);
console.log("Rank import, matching, protection, stronger copies and optimization checks passed");

const manual = (items, map, time=start, ranked=copies) => auditRolls(items,ranked,"A",reviewPairs,time,new Map(map));
assert.equal(manual([candidate,protectedRoll],[[candidate.id,"Discard"]])[0].status,"Candidate");
assert.equal(manual([candidate,protectedRoll],[[candidate.id,"Keep"]])[0].status,"Keep");
assert.equal(manual([candidate,protectedRoll],[[candidate.id,"Review"]])[0].status,"Review");
assert.equal(manual([candidate,protectedRoll],[[candidate.id,"Discard"]],start+lifetime)[0].status,"Review");
for (const held of [{locked:true},{equipped:true},{crafted:true},{rarity:"Exotic"},{masterworked:true}])
  assert.equal(manual([{...candidate,...held}],[[candidate.id,"Discard"]])[0].status,"Protected");
const strong={...plus,locked:false,traitSockets:[]};
assert.equal(manual([w,strong],[[strong.id,"Discard"]])[0].status,"Keep");
assert.equal(manual([w,{...strong,masterworked:true}],[[strong.id,"Discard"]])[0].status,"Candidate");
assert.equal(manual([candidate,low],[[candidate.id,"Discard"]])[1].status,"Review");
console.log("Manual override rules and safeguards passed");
// A Tier 5 weapon must not be superseded solely by a higher ranked lower-tier copy.
const lower3={...other,tier:3}, lower4={...other,tier:4};
for (const copy of [lower3,lower4,{...other,tier:0}]) {
  for (const best of ["S","A+","A-","B+","D"]) {
    const ranked=compare(best,"S+",copy);
    const result=decision(w,ranked,start);
    assert.equal(result.status,"Review"); assert.equal(result.tierReview,true);
    assert.match(result.reason,/Tier 5 safeguard/);
    assert.equal(decision({...w,tier:4},ranked,start).status,"Candidate");
    assert.equal(decision({...w,locked:true},ranked,start).status,"Protected");
    assert.equal(decision(w,ranked,start+lifetime).tierReview,undefined);
    const manualRow=auditRolls([w,copy],ranked,"A",[],start,new Map([[w.id,"Discard"]]))[0];
    assert.equal(manualRow.status,"Candidate"); assert.equal(manualRow.tierReview,false);
  }
}
const t5={...plus,locked:false,where:"on Titan",tier:5};
const tierSet=(grade,top,t5Grade)=>readRanks(JSON.stringify({version:1,start,rows:[
  {...row,current:grade,best:grade,to:row.from},
  {...row,id:lower3.id,current:top,best:top,to:row.from},
  {...row,id:t5.id,current:t5Grade,best:t5Grade,to:row.from}
]}),[w,lower3,t5],start);
const mixed=tierSet("A","S+","S");
assert.equal(decision(w,mixed,start).status,"Candidate");
assert.match(decision(w,mixed,start).reason,/S copy .00003/);
assert.equal(decision(w,tierSet("S","S+","S"),start).tierReview,true);
assert.equal(decision(w,tierSet("A","S+","A+"),start).tierReview,true);
assert.equal(auditRolls([w,lower3,t5],mixed,"A",[],start,new Map([[t5.id,"Discard"]]))[0].tierReview,true);
assert.equal(auditRolls([w,lower3,{...t5,locked:true}],mixed,"A",[],start,new Map([[t5.id,"Discard"]]))[0].status,"Candidate");
assert.equal(decision(w,plain,start).status,"Candidate"); // No higher S/S+ copy: ordinary threshold remains.
console.log("Tier 5 safeguard: lower-tier, same-tier, mixed grades, overrides and stale ranks passed");

// Run the actual standalone bookmark with simulated light.gg re-renders.
import vm from "node:vm";
async function simulateInspector(mode) {
  let panel=null, tick=0, currentCard, saved, message;
  const clicks=[];
  const cards=["1","2"].map(id=>{
    const link={dataset:{perks:id},getAttribute:()=>"/items/"+id};
    const open=()=>{currentCard=id;tick=0;panel=makePanel(id);};
    return {id:"i"+id,isConnected:true,querySelector:s=>s===".item-icon a"?link:s==="img.quality"?{}:s==="strong span"?{click:open}:null};
  });
  function makePanel(id) {
    const item=cards[Number(id)-1].querySelector(".item-icon a");
    return {
      querySelector:s=>s===".perk-ranks"?{innerText:"Overall\nA"}:item,
      querySelectorAll:s=>s==="button"?(currentCard==="2" && (mode==="dirty" || mode==="transient" && tick<3)?
        ["Apply","Revert"].map(textContent=>({textContent,click:()=>clicks.push(textContent)})):[]):
        s==="span"?[{textContent:"Close",click:()=>{clicks.push("close");panel=null;}}]:[{dataset:{id}}]
    };
  }
  const document={
    body:{append(){}},
    querySelector:s=>s==="#dat-progress"?null:s.includes("preview")?panel&&{closest:()=>panel}:true,
    querySelectorAll:s=>s.includes(".roll")?cards:[],
    createElement:()=>({style:{},remove(){},click(){}})
  };
  await vm.runInNewContext("("+exportRanks.toString()+")()",{
    document,location:{origin:"https://www.light.gg",pathname:"/god-roll/roll-appraiser/"},
    alert:m=>{message=m;},Blob,URL:{createObjectURL:b=>{saved=b;return "blob:";},revokeObjectURL(){}},
    setTimeout(fn,ms){
      if(panel && currentCard==="2" && ms===100){
        tick++;
        if(mode==="replace" && tick===2)panel=makePanel("2");
        if(mode==="wrong")panel=makePanel("1");
      }
      fn();
    }
  });
  return {rows:JSON.parse(await saved.text()).rows,message,clicks};
}
for(const mode of ["replace","transient"]){
  const result=await simulateInspector(mode);
  assert.deepEqual(result.rows.map(r=>r.id),["1","2"]);
  assert.deepEqual(result.clicks,["close","close"]);
}
const dirtyResult=await simulateInspector("dirty");
assert.deepEqual(dirtyResult.clicks,["close"]);
assert.equal(dirtyResult.rows.length,1);
assert.match(dirtyResult.message,/Pending perk changes.*Partial file/);
const wrongResult=await simulateInspector("wrong");
assert.equal(wrongResult.rows.length,1);
assert.match(wrongResult.message,/1 unverified previews skipped/);
