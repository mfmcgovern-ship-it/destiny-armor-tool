import assert from "node:assert/strict";
import {decision,readRanks,lifetime,exportRanks,rankOrder} from "../site/js/ranks.js";
import {armorSearch} from "../site/js/analysis.js";

const id="6917530000000000001", start=Date.now();
const w={id,hash:123,grade:"B",pve:{grade:"B"},pvp:{grade:"F"},socketChoices:[["11","12"],["21","22"]]};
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
assert.equal(decision({...w,pve:{grade:"S"}},parse([{...row,best:"A-"}])).status,"Keep");
for(const change of [{pvp:{grade:"A"}},{pve:{grade:"S"}},{locked:true},{crafted:true},{equipped:true},{rarity:"Exotic"}])
  assert.notEqual(decision({...w,dupe:"yes",...change},plain).status,"Candidate");
for(const delta of [{id:Number(id)},{id:"6917530000000000002"},{hash:"321"},{from:["12","21"]},
 {to:["22","21"]},{to:["99","21"]},{best:"F"},{best:"A<script>"},{current:""},{to:row.from}])
  assert.throws(()=>parse([{...row,...delta}]));
assert.throws(()=>parse([row,row]));
assert.throws(()=>parse([row],start-lifetime));
assert.throws(()=>parse([row],start+1));
assert.match(armorSearch([id]),/is:unlocked -is:equipped -is:inloadout/);
assert(!exportRanks.toString().includes('button(panel,"Apply").click'));
console.log("Rank import, matching, protection and optimization checks passed");
