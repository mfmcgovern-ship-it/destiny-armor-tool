import assert from "node:assert/strict";
import {moveItems,inventory,destinations,verifyChanges,transferJournal,snapshotGuard,profileMint,readFreshProfile,assertUnchangedSelection,inventorySignature,itemLocation,benchmarkReads,inventoryRefreshInterval,nextInventoryPoll,inventoryPollFailure,VAULT,VAULT_BUCKET} from "../site/js/transfers.js";
const warlock="1111111111111111111",titan="2222222222222222222", id="6917530000000000001", id2="6917530000000000002", gun=123, armor=234, slot=1498876634, head=3448274439;
const raw=(id,hash,bucketHash,more={})=>({itemInstanceId:id,itemHash:hash,bucketHash,quantity:1,location:1,transferStatus:0,...more});
const item={id,hash:gun,name:"Weapon"}, second={id:id2,hash:gun,name:"Other"};
const defs={[gun]:{t:3,b:slot},[armor]:{t:2,b:head,c:2}};
const profile=(vault=[],w=[],t=[],wEq=[],tEq=[])=>({destinyMembershipType:3,profileInventory:{data:{items:vault}},characters:{data:{[warlock]:{classType:2},[titan]:{classType:0}}},
characterInventories:{data:{[warlock]:{items:w},[titan]:{items:t}}},characterEquipment:{data:{[warlock]:{items:wEq},[titan]:{items:tEq}}}});
let calls=[];
const run=(p,items,dest,more={})=>{calls=[];return moveItems({profile:p,items,dest,defs,capacity:async()=>10,transfer:async x=>calls.push(x),...more});};
assert.equal(destinations(profile()).length,3);
let result=await run(profile([raw(id,gun,VAULT_BUCKET)]),[item],warlock);
assert.equal(result[0].status,"moved");assert.deepEqual(calls,[{itemReferenceHash:gun,itemId:id,stackSize:1,characterId:warlock,transferToVault:false,membershipType:3}]);
result=await run(profile([], [raw(id,gun,slot)]),[item],VAULT);
assert.equal(result[0].status,"moved");assert.equal(calls[0].transferToVault,true);
result=await run(profile([], [raw(id,gun,slot)]),[item],titan);
assert.deepEqual(calls.map(c=>[c.characterId,c.transferToVault]),[[warlock,true],[titan,false]]);
assert.equal(result[0].where,titan);
result=await run(profile([raw(id,gun,VAULT_BUCKET)]),[item],VAULT);
assert.equal(calls.length,0);assert.equal(result[0].status,"already there");
result=await run(profile([],[],[],[raw(id,gun,slot)]),[item],titan);
assert.match(result[0].error,/Equipped/);assert.equal(calls.length,0);
result=await run(profile([raw(id,armor,VAULT_BUCKET)]),[{...item,hash:armor}],titan);
assert.match(result[0].error,/another class/);assert.equal(calls.length,0);
result=await run(profile([], [raw(id,gun,slot)], [raw("3",gun,slot)]),[item],titan,{capacity:async h=>h===slot?1:10});
assert.match(result[0].error,/slot is full/);assert.equal(calls.length,0);
result=await run(profile([raw("3",gun,VAULT_BUCKET)], [raw(id,gun,slot)]),[item],titan,{capacity:async h=>h===VAULT_BUCKET?1:10});
assert.match(result[0].error,/Vault is full/);assert.equal(calls.length,0);
result=await run(profile([raw(id,gun,VAULT_BUCKET),raw(id2,gun,VAULT_BUCKET)]),[item,second],warlock,{capacity:async()=>1});
assert.equal(result[0].status,"moved");assert.equal(result[1].status,"failed");assert.equal(calls.length,1);
result=await run(profile([], [raw(id,gun,slot),raw(id2,gun,slot)]),[item,second],titan,{transfer:async x=>{calls.push(x);if(!x.transferToVault)throw Error("second leg failed");}});
assert.equal(result[0].status,"partial");assert.equal(result[0].where,VAULT);assert.equal(result[1].status,"skipped");assert.equal(calls.length,2);
result=await run(profile([], [raw(id,gun,slot,{location:4})]),[item],VAULT);
assert.match(result[0].error,/no longer/);assert.equal(calls.length,0);
result=await run(profile([raw(id,gun,VAULT_BUCKET,{transferStatus:2})]),[item],warlock);
assert.match(result[0].error,/non-transferable/);assert.equal(calls.length,0);
result=await run(profile([raw(id,gun,VAULT_BUCKET)]),[item,item],warlock);
assert.equal(result.length,1);assert.equal(calls.length,1);
result=await run(profile([raw(id,gun,VAULT_BUCKET)]),[item],warlock,{capacity:async()=>undefined});
assert.equal(result[0].status,"failed");assert.equal(calls.length,0);
result=await run(profile([raw(id,gun,VAULT_BUCKET),raw(id2,gun,VAULT_BUCKET)]),[item,second],warlock,{transfer:async()=>{throw Object.assign(Error("network"),{uncertain:true});}});
assert.equal(result[1].status,"skipped");
assert.throws(()=>inventory({}),/Incomplete/);
assert.throws(()=>inventory(profile([raw(id,gun,VAULT_BUCKET)],[raw(id,gun,slot)])),/Duplicate instance/);
console.log("Transfers: exact IDs, vault routing, class and equipped checks, capacity, bulk, partial failures and verification passed");

import {readFileSync} from "node:fs";
import vm from "node:vm";
// Exercise the actual API adapter with a fake fetch. Never contact Bungie.
const apiSource=readFileSync(new URL("../site/js/bungie.js",import.meta.url),"utf8")
  .replace(/^import .*$/gm,"").replace(/^export /gm,"");
let request;
const context=vm.createContext({BUNGIE_API_KEY:"test",BUNGIE_CLIENT_ID:"test",AbortSignal,
  fetch:async (url,options)=>{request={url,options};return {ok:true,status:200,json:async()=>({ErrorCode:1,Response:1})};}});
vm.runInContext(apiSource+"\nthis.actions={transferItem,setItemLock,equipItem,loadItem};",context);
const payload={itemReferenceHash:gun,itemId:id,stackSize:1,characterId:warlock,transferToVault:false,membershipType:3};
await context.actions.transferItem("fake",payload);
assert.match(request.url,/\/TransferItem\/$/);
assert.equal(request.options.method,"POST");assert.equal(request.options.cache,"no-store");assert.equal(request.options.headers.Authorization,"Bearer fake");
assert.deepEqual(JSON.parse(request.options.body),payload);
await context.actions.setItemLock("fake",{itemId:id,characterId:warlock,membershipType:3,state:true});
assert.match(request.url,/\/SetLockState\/$/);assert.equal(JSON.parse(request.options.body).state,true);
await context.actions.equipItem("fake",{itemId:id,characterId:warlock,membershipType:3});
assert.match(request.url,/\/EquipItem\/$/);
await context.actions.loadItem("fake",{destinyMembershipType:3,destinyMembershipId:warlock},id);
assert.match(request.url,new RegExp("/Destiny2/3/Profile/"+warlock+"/Item/"+id+"/\\?components=307$"));
assert.equal(request.options.method,undefined);assert.equal(request.options.cache,"no-store");
console.log("Bungie read/write adapter request shape and authorization passed");

let loads=0, delays=[];
const member="known-account";
const initial={...profile([raw(id,gun,VAULT_BUCKET)]),destinyMembershipId:member};
const updated={...profile([], [raw(id,gun,slot)]),destinyMembershipId:member};
let verification=await verifyChanges({load:async()=>++loads<3?initial:updated,expected:[{id,where:warlock}],membershipId:member,attemptDelays:[0,1,2,3],delay:async ms=>delays.push(ms)});
assert.equal(loads,3);assert.deepEqual(delays,[1,2]);assert.equal(verification.pending.length,0);
loads=0;
verification=await verifyChanges({load:async()=>{loads++;return initial;},expected:[{id,where:warlock}],membershipId:member,attemptDelays:[0,0],delay:async()=>{}});
assert.equal(loads,2);assert.equal(verification.pending.length,1);
await assert.rejects(verifyChanges({load:async()=>({...updated,destinyMembershipId:"different-account"}),expected:[{id,where:warlock}],membershipId:member,attemptDelays:[0]}),/Account changed/);
console.log("Delayed profile confirmation, cache bypass and account validation passed");

const memory=new Map(), storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
let journal=transferJournal(storage,member);
const rollback=journal.record({id,name:"Weapon",where:warlock});
assert.equal(transferJournal(storage,member).read().length,1); // survives reload
assert.equal(transferJournal(storage,"other").read().length,0);
assert.equal(journal.reconcile(initial).length,1);
journal.record({id:id2,name:"Second",where:warlock});
const oneConfirmed={...profile([raw(id2,gun,VAULT_BUCKET)],[raw(id,gun,slot)]),destinyMembershipId:member};
assert.equal(journal.reconcile(oneConfirmed).length,1);
assert.equal(journal.read().length,2); // no clearing based on inconsistent partial snapshots
const bothConfirmed={...profile([],[raw(id,gun,slot),raw(id2,gun,slot)]),destinyMembershipId:member};
assert.equal(journal.reconcile(bothConfirmed).length,0);
assert.equal(journal.read().length,0);
rollback();
assert.equal(journal.read().length,0);
await run(initial,[item],warlock,{beforeWrite:x=>journal.record(x),transfer:async()=>{assert.equal(journal.read()[0].where,warlock);throw Error("definitive failure");}});
assert.equal(journal.read().length,0);
await run(initial,[item],warlock,{beforeWrite:x=>journal.record(x),transfer:async()=>{throw Object.assign(Error("ambiguous"),{uncertain:true});}});
assert.equal(journal.read()[0].where,warlock);
assert.throws(()=>journal.reconcile({...updated,destinyMembershipId:"different"}),/Account changed/);
journal.save([]);
result=await run(profile([], [raw(id,gun,slot)]),[item],titan,{beforeWrite:x=>journal.record(x),transfer:async x=>{if(!x.transferToVault)throw Error("rejected");}});
assert.equal(result[0].status,"partial"); assert.equal(journal.read()[0].where,VAULT);
journal.save([]);
result=await run(profile([], [raw(id,gun,slot)]),[item],titan,{beforeWrite:x=>journal.record(x),transfer:async x=>{if(!x.transferToVault)throw Object.assign(Error("network"),{uncertain:true});}});
assert.equal(journal.read()[0].where,titan);
console.log("Persistent pending journal, full-snapshot reconciliation, uncertainty, and rollback passed");

const stamped=(p,n)=>({...p,responseMintedTimestamp:new Date(1760000000000+n*1000).toISOString()});
const oldVault=stamped(initial,1), newerWarlock=stamped(updated,2);
const guard=snapshotGuard(storage,member);
guard.accept(oldVault); guard.accept(newerWarlock);
assert.equal(guard.read().mint,profileMint(newerWarlock));
assert.throws(()=>snapshotGuard(storage,member).accept(oldVault),/older inventory snapshot/);
assert.throws(()=>guard.accept(stamped(initial,2)),/conflicting inventory data/);
assert.equal(guard.accept(newerWarlock),newerWarlock);
assert.throws(()=>guard.accept(updated),/valid inventory generation timestamp/);
assert.throws(()=>guard.accept({...newerWarlock,destinyMembershipId:"other"}),/Account changed/);
snapshotGuard(storage,"other").accept({...oldVault,destinyMembershipId:"other"});
assert.equal(guard.read().mint,profileMint(newerWarlock));
let reads=0, staleReads=0;
const next=await readFreshProfile({storage,membershipId:member,load:async()=>++reads<3?oldVault:newerWarlock,
  attemptDelays:[0,0,0],delay:async()=>{},onStale:()=>staleReads++});
assert.equal(next,newerWarlock); assert.equal(reads,3); assert.equal(staleReads,2);
await assert.rejects(readFreshProfile({storage,membershipId:member,load:async()=>oldVault,attemptDelays:[0,0],delay:async()=>{}}),/older inventory snapshot/);
const newestVault=stamped(initial,3);
guard.accept(newestVault); // valid later snapshot, e.g. external DIM move.
assert.throws(()=>assertUnchangedSelection(newerWarlock,newestVault,[item]),/No gear requests sent/);
assert.doesNotThrow(()=>assertUnchangedSelection(newestVault,newestVault,[item]));
const locked=stamped({...profile([raw(id,gun,VAULT_BUCKET,{state:1})]),destinyMembershipId:member},4);
assert.throws(()=>assertUnchangedSelection(newestVault,locked,[item]),/lock, or equipment state/);
const twoA=stamped({...profile([raw(id,gun,VAULT_BUCKET),raw(id2,gun,VAULT_BUCKET)]),destinyMembershipId:member},5);
const twoB=stamped({...profile([raw(id,gun,VAULT_BUCKET)],[raw(id2,gun,slot)]),destinyMembershipId:member},6);
assert.throws(()=>assertUnchangedSelection(twoA,twoB,[item,second]),/Other changed/);
const reversed=stamped({...profile([raw(id2,gun,VAULT_BUCKET),raw(id,gun,VAULT_BUCKET)]),destinyMembershipId:member},5);
assert.equal(inventorySignature(twoA),inventorySignature(reversed));
journal.save([]);
journal.record({id,where:VAULT,afterMint:profileMint(newestVault)});
assert.equal(journal.reconcile(oldVault).length,1);
assert.equal(journal.reconcile(newestVault).length,1);
assert.equal(journal.reconcile(stamped(initial,4)).length,0);
console.log("Minted-time freshness, persistent account watermark, same-time conflicts, stale retries, selection preflight, and post-write cutoffs passed");

const small=(item,characterId)=>({item:{data:item},characterId});
assert.equal(itemLocation(small(raw(id,gun,VAULT_BUCKET,{location:2})),id,initial),VAULT);
assert.equal(itemLocation(small(raw(id,gun,slot),warlock),id,initial),warlock);
assert.equal(itemLocation(small(raw(id,gun,slot),"unknown"),id,initial),null);
assert.equal(itemLocation(small(raw(id2,gun,slot),warlock),id,initial),null);
assert.equal(itemLocation(small(raw(id,gun,slot,{location:4}),warlock),id,initial),null);
assert.equal(itemLocation(small(raw(id,gun,VAULT_BUCKET,{location:2}),warlock),id,initial),null);
let clock=0, sequence=[];
const samples=await benchmarkReads({id,profile:initial,rounds:3,clock:()=>clock,
  loadItem:async()=>{sequence.push("item");clock+=10;return small(raw(id,gun,VAULT_BUCKET,{location:2}));},
  loadProfile:async()=>{sequence.push("profile");clock+=100;return initial;}});
assert.deepEqual(sequence,["item","profile","profile","item","item","profile"]);
assert(samples.every(r=>r.itemMs===10&&r.profileMs===100&&r.agree));
assert.equal(journal.read().length,0);
console.log("Item endpoint location validation and alternating read-only benchmark passed");

// A repeated generation triggers at most two fast retries. Deferral and newer
// data reset the retry budget, and network/API errors back off at least 60s.
assert.equal(inventoryRefreshInterval(null),30);
assert.equal(inventoryRefreshInterval("15"),15);
assert.equal(inventoryRefreshInterval("120"),120);
assert.equal(inventoryRefreshInterval("1"),30);
assert.equal(inventoryRefreshInterval("invalid"),30);
let poll=nextInventoryPoll("unchanged",0,30);
assert.deepEqual(poll,{delay:10000,retries:1});
poll=nextInventoryPoll("unchanged",poll.retries,30);
assert.deepEqual(poll,{delay:10000,retries:2});
poll=nextInventoryPoll("unchanged",poll.retries,30);
assert.deepEqual(poll,{delay:30000,retries:0});
assert.deepEqual(nextInventoryPoll("updated",1,45),{delay:45000,retries:0});
assert.deepEqual(nextInventoryPoll("deferred",2,15),{delay:15000,retries:0});
assert.deepEqual(nextInventoryPoll("error",1,30),{delay:60000,retries:0});
assert.deepEqual(nextInventoryPoll("error",2,120),{delay:120000,retries:0});
console.log("Configurable refresh interval, bounded unchanged-snapshot retries and error backoff passed");

// Old server generations are different from malformed data or endpoint errors.
const highWater=guard.read();
let olderError;try{guard.accept(oldVault);}catch(e){olderError=e;}
assert.equal(olderError.snapshotKind,"older");
assert.equal(inventoryPollFailure(olderError),"older");
assert.deepEqual(guard.read(),highWater); // rejected snapshot never changes accepted watermark
let invalidError;try{guard.accept(updated);}catch(e){invalidError=e;}
assert.equal(invalidError.snapshotKind,"invalid");
assert.equal(inventoryPollFailure(invalidError),"error");
let conflictError;
// Test a same-generation conflict against a separately seeded guard.
const conflictStorage=new Map();
const conflictGuard=snapshotGuard({getItem:k=>conflictStorage.get(k)??null,setItem:(k,v)=>conflictStorage.set(k,v)},member);
conflictGuard.accept(newerWarlock);
try{conflictGuard.accept(stamped(initial,2));}catch(e){conflictError=e;}
assert.equal(conflictError.snapshotKind,"conflicting");
assert.equal(inventoryPollFailure(conflictError),"error");
assert.equal(inventoryPollFailure(Error("HTTP 429 throttle")),"error");
assert.equal(inventoryPollFailure(Error("Network unavailable")),"error");
let oldLoads=0;
await assert.rejects(readFreshProfile({storage,membershipId:member,attemptDelays:[0],load:async()=>{oldLoads++;return oldVault;}}),e=>inventoryPollFailure(e)==="older");
assert.equal(oldLoads,1);
let mixed=nextInventoryPoll("older",0,30);
assert.deepEqual(mixed,{delay:10000,retries:1});
mixed=nextInventoryPoll("unchanged",mixed.retries,30);
assert.deepEqual(mixed,{delay:10000,retries:2});
mixed=nextInventoryPoll("older",mixed.retries,30);
assert.deepEqual(mixed,{delay:30000,retries:0});
assert.deepEqual(nextInventoryPoll("error",1,30),{delay:60000,retries:0});
console.log("Older snapshot classification, unchanged/older shared retry budget, and preserved freshness watermark passed");
