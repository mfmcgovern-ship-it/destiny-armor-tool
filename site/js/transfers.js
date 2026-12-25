// Plan and execute transfers using exact Bungie instance IDs; never equip or swap automatically.
export const VAULT = "vault";
export const VAULT_BUCKET = 138197802;
const classNames = ["Titan","Hunter","Warlock"];
export function destinations(profile) {
  return [{id:VAULT,name:"Vault"}, ...Object.entries(profile.characters?.data || {}).map(([id,c]) =>
    ({id,name:(classNames[c.classType] || "Character") + " · " + id.slice(-4),classType:c.classType}))];
}
export function inventory(profile) {
  const vault = profile.profileInventory?.data?.items;
  const chars = profile.characters?.data;
  const carried = profile.characterInventories?.data, equipped = profile.characterEquipment?.data;
  if (!Array.isArray(vault) || !chars || !carried || !equipped ||
      Object.keys(chars).some(id => !Array.isArray(carried[id]?.items) || !Array.isArray(equipped[id]?.items)))
    throw Error("Incomplete inventory. Refresh before moving items.");
  const rows = vault.filter(it => Number(it.bucketHash) === VAULT_BUCKET).map(it=>({it,where:VAULT,equipped:false}));
  for (const id of Object.keys(chars)) {
    for (const it of carried[id].items) if (it.location === 1) rows.push({it,where:id,equipped:false});
    for (const it of equipped[id].items) rows.push({it,where:id,equipped:true});
  }
  const indexed = new Map();
  for (const row of rows) if (row.it.itemInstanceId) {
    const id=String(row.it.itemInstanceId);
    if (indexed.has(id)) throw Error("Duplicate instance in Bungie inventory. Refresh before moving items.");
    indexed.set(id,row);
  }
  return {rows,indexed,chars,membershipType:profile.destinyMembershipType};
}
function plan(snapshot, item, dest, defs) {
  const id=String(item.id), row=snapshot.indexed.get(id), def=defs[item.hash];
  if (!row || Number(row.it.itemHash)!==Number(item.hash) || !def || ![2,3].includes(def.t))
    throw Error("Item no longer in transferable inventory.");
  if (dest!==VAULT && !snapshot.chars[dest]) throw Error("Destination character no longer exists.");
  if (dest!==VAULT && def.t===2 && Number(def.c)!==Number(snapshot.chars[dest].classType))
    throw Error("Armor belongs to another class.");
  if (row.where===dest) return {row,steps:[]};
  if (row.equipped || row.it.transferStatus & 1) throw Error("Equipped items must be unequipped manually.");
  if (row.it.transferStatus & 2) throw Error("Bungie marks this item non-transferable.");
  if (!Number.isInteger(Number(snapshot.membershipType)) || Number(snapshot.membershipType)<=0 || !def.b)
    throw Error("Missing membership or bucket information.");
  return {row,steps:[...(row.where!==VAULT ? [{from:row.where,to:VAULT,bucket:VAULT_BUCKET}] : []),
    ...(dest!==VAULT ? [{from:VAULT,to:dest,bucket:Number(def.b)}] : [])]};
}
export async function moveItems({profile, items, dest, defs, capacity, transfer, delay=async()=>{}, beforeWrite=()=>()=>{}}) {
  const snapshot=inventory(profile), results=[];
  for (const item of [...new Map(items.map(i=>[String(i.id),i])).values()]) {
    let where, accepted=false;
    try {
      const {row,steps}=plan(snapshot,item,dest,defs);
      where=row.where;
      // Preflight BOTH legs before touching gear. Equipped items count against the slot limit.
      for (const step of steps) {
        const max=await capacity(step.bucket);
        if (!Number.isInteger(max) || max<=0) throw Error("Could not verify destination capacity.");
        const used=snapshot.rows.filter(r=>r.where===step.to && Number(r.it.bucketHash)===step.bucket).length;
        if (used>=max) throw Error(step.to===VAULT ? "Vault is full." : "Destination slot is full.");
      }
      for (const step of steps) {
        const rollback=beforeWrite({id:item.id,name:item.name,where:step.to});
        try { await transfer({itemReferenceHash:Number(item.hash),itemId:String(item.id),stackSize:1,
          characterId:step.to===VAULT ? step.from : step.to,transferToVault:step.to===VAULT,
          membershipType:Number(snapshot.membershipType)}); }
        catch(error) { if (!error.uncertain) rollback(); throw error; }
        accepted=true;
        where=row.where=step.to;
        row.it={...row.it,bucketHash:step.bucket};
        await delay();
      }
      results.push({id:item.id,name:item.name,where,status:steps.length?"moved":"already there"});
    } catch (error) {
      results.push({id:item.id,name:item.name,where,status:accepted?"partial":error.uncertain?"unconfirmed":"failed",error:error.message});
      // A failed write may be ambiguous (connection loss after acceptance). Never retry or
      // execute subsequent writes against possibly stale counts; refresh before another batch.
      if (error.uncertain || error.stopBatch || accepted) {
        for (const remaining of items.filter(x=>!results.some(r=>r.id===x.id)))
          results.push({id:remaining.id,name:remaining.name,status:"skipped",error:"Refresh before retrying."});
        break;
      }
    }
  }
  return results;
}

// A successful action response is not proof that GetProfile has caught up.
// Re-read only; never resend a write while waiting for inventory propagation.
export function pendingChanges(profile, expected) {
  const actual=inventory(profile);
  return expected.filter(x=>{
    const r=actual.indexed.get(String(x.id));
    return !r || (x.where!==undefined && r.where!==x.where) ||
      (x.locked!==undefined && Boolean(r.it.state&1)!==x.locked) ||
      (x.equipped!==undefined && r.equipped!==x.equipped);
  });
}
export async function verifyChanges({load,expected,membershipId,attemptDelays=[0,1500,4000,8000,12000],
  delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),progress=()=>{}}) {
  let last=null,error=null;
  for (const [i,ms] of attemptDelays.entries()) {
    if (ms) await delay(ms);
    progress(i+1,attemptDelays.length);
    try {
      const profile=await load();
      if (profile.destinyMembershipId!==membershipId) throw Object.assign(Error("Account changed. Reload first."),{stopVerification:true});
      const pending=pendingChanges(profile,expected);
      last={profile,pending};
      if (!pending.length) return last;
    } catch (err) {
      if(err.stopVerification) throw err;
      error=err;
    }
  }
  if(last) return last;
  throw error || Error("Inventory could not be verified.");
}

// Store expected changes before sending any write. An interrupted tab therefore
// cannot silently forget an accepted or ambiguous request.
export function transferJournal(storage, membershipId) {
  if (!membershipId) throw Error("Missing inventory account.");
  const key="gear_pending_v1:"+membershipId;
  function read() {
    const raw=storage.getItem(key);
    if (raw===null) return [];
    const rows=JSON.parse(raw);
    if (!Array.isArray(rows) || rows.some(r=>!r || typeof r.id!=="string" ||
      !Number.isFinite(r.started) || !("where" in r || "locked" in r || "equipped" in r)))
      throw Error("Pending gear record is invalid. Do not resend transfers.");
    return rows;
  }
  function save(rows) {
    if (rows.length) storage.setItem(key,JSON.stringify(rows)); else storage.removeItem(key);
  }
  return {key,read,save,record(change) {
    const previous=read();
    save([...previous.filter(r=>r.id!==change.id),{...change,started:Date.now()}]);
    return ()=>save(previous);
  }, reconcile(profile) {
    if (profile.destinyMembershipId!==membershipId) throw Error("Account changed. Sign in again.");
    const pending=pendingChanges(profile,read());
    // Require one complete snapshot confirming the entire operation. A partial
    // or oscillating cache snapshot must not erase previously accepted writes.
    if (!pending.length) save([]);
    return pending;
  }};
}
