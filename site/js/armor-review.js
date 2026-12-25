import { reviewArmor, rollInfo, STATS, CLASS_NAMES } from "./analysis.js?v=dev";
import { ARCH } from "./fit.js?v=dev";

const invested = a => a.masterworked || a.masterworkLevel === 5;
const held = (a, protection) => a.locked || a.equipped || invested(a) || protection.has(a.id);
const completeRoll = a => a.statsVerified && ARCH[a.archetype] && STATS.every(([h])=>Number.isFinite(a.base?.[h])) &&
  (a.tier!==5 || rollInfo(a).targets.length>0);
const base = (a,name) => a.base?.[STATS.find(([,n])=>n===name)?.[0]] || 0;
const pvp = a => ARCH[a.archetype]?.filter(n=>["Weapons","Health","Class"].includes(n)).length>=2;

// Bungie loadouts are separate from DIM's own saved loadouts. DIM's final search still
// excludes its own loadout items, including ones we cannot see through Bungie.
export function armorLoadoutProtection(profile) {
  const uses=new Map(), chars=Object.keys(profile?.characters?.data || {});
  const data=profile?.characterLoadouts?.data;
  let complete=Boolean(chars.length && data && !profile.characterLoadouts.disabled);
  for(const cid of chars){
    const loadouts=data?.[cid]?.loadouts;
    if(!Array.isArray(loadouts)){complete=false;continue;}
    for(const [i,l] of loadouts.entries()){
      if(!Array.isArray(l?.items)){complete=false;continue;}
      for(const item of l.items){
        const raw=item?.itemInstanceId;
        if(typeof raw!=="string" && !Number.isSafeInteger(raw)){complete=false;continue;}
        const id=String(raw);
        if(id==="0")continue;
        if(!/^\d+$/.test(id)){complete=false;continue;}
        const reason="In-game loadout "+(i+1);
        if(!uses.has(id))uses.set(id,[]);
        if(!uses.get(id).includes(reason))uses.get(id).push(reason);
      }
    }
  }
  return {uses,complete};
}

function namedBuild(a, builds) {
  for(const b of builds){
    const o=b.options || {};
    if(CLASS_NAMES[o.cls]!==a.cls)continue;
    const original=o.sourceArmor?.[a.slot];
    const isNamed=original ? Number(original.set)===Number(a.setHash) :
      (b.sets || []).some(s=>(s.hashes || []).some(h=>Number(h)===Number(a.setHash)));
    if(!isNamed || !a.setHash)continue;
    const wants=ARCH[a.archetype] || [], stats=o.stats || [];
    if((o.archetypes || []).includes(a.archetype) ||
      (stats.length>=2 && stats[0] && stats[1] && wants.every(n=>stats.slice(0,2).some(h=>Number(h)===STATS.find(([,k])=>k===n)?.[0]))))
      return b.name || "saved build";
  }
  return null;
}
function tuningCovers(a,b){
  const x=rollInfo(a).targets, y=rollInfo(b).targets;
  return a.tier!==5 || (x.length>0 && x.every(n=>y.includes(n)));
}
// A same-archetype replacement must preserve every base stat and every tuning
// option on the candidate. This also allows better tiers or equivalent set editions.
const dominates=(a,b)=>a.archetype===b.archetype && completeRoll(b) && b.tier>=a.tier &&
  STATS.every(([h])=>b.base[h]>=a.base[h]) && tuningCovers(a,b);
const groupKey=a=>[a.cls,a.slot,a.setHash||"unknown:"+a.id].join("|");
const groupValid=a=>["Warlock","Titan","Hunter"].includes(a.cls) && ["Helmet","Arms","Chest","Legs","Class Item"].includes(a.slot);

// Classify legendary armor against actual owned, retained alternatives. Fit is
// heuristic, not a claim that every set wants every listed stat; preserve actual
// build matches, unusual useful rolls and scarce/raid archetypes.
export function legendaryDecisions(armor, protection, pending=new Set(), pledged=new Set(), options={}) {
  const {builds=[],raid=()=>false,guideScore=()=>0,loadoutsVerified=true}=options;
  const groups=new Map(), decisions=[];
  for(const a of armor){
    if(a.exotic || !a.statsVerified || ![4,5].includes(a.tier) || pending.has(a.id))continue;
    const key=groupKey(a);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(a);
  }
  const add=(a,status,why,keep)=>decisions.push({item:a,kind:status==="candidate"?"candidate":status==="review"?"misfit":"keep",
    confidence:status==="candidate"?"candidate":status==="review"?"manual":"keep",why,...(keep?{keep}:{})});
  for(const group of groups.values()){
    const retained=[];
    const fit=a=>a.fit?.level ?? -1;
    const rank=(a,b)=>Number(held(b,protection)||pledged.has(b.id))-Number(held(a,protection)||pledged.has(a.id)) ||
      fit(b)-fit(a) || b.tier-a.tier || b.total-a.total || rollInfo(b).targets.length-rollInfo(a).targets.length ||
      guideScore(b)-guideScore(a) || String(a.id).localeCompare(String(b.id));
    for(const a of group.slice().sort(rank)){
      if(held(a,protection)){retained.push(a);continue;}
      const info=rollInfo(a), wants=a.fit?.wants || [];
      const keep=(why)=>{retained.push(a);add(a,"keep",why);};
      const review=(why,alt)=>{retained.push(a);add(a,"review",why,alt);};
      const candidate=(why,alt)=>{
        if(!loadoutsVerified)review("In-game loadouts unavailable; "+why,alt);
        else add(a,"candidate",why,alt);
      };
      if(pledged.has(a.id)){keep("Retained as the keeper for another cleanup row.");continue;}
      if(!groupValid(a)||!a.setHash||fit(a)<0){keep("No verified set-fit comparison; preserve the option.");continue;}
      const compatible=retained.filter(b=>completeRoll(b)&&b.tier>=a.tier);
      const better=compatible.filter(b=>fit(b)>0).sort(rank);
      const equivalent=compatible.find(b=>dominates(a,b));
      if(completeRoll(a)&&equivalent){
        candidate("Same archetype; retained roll preserves all base stats and tuning options.",equivalent);continue;
      }
      const build=namedBuild(a,builds);
      if(build){keep("Matches explicit armor priorities for "+build+".");continue;}
      if(fit(a)>0){keep((fit(a)===2?"Primary":"Secondary")+" archetype stat supports "+a.fit.group+" ("+wants.join(", ")+").");continue;}
      if(!better.length){keep("No suitable retained copy of this set, class and slot at the same tier or higher.");continue;}
      const alt=better[0];
      if(!completeRoll(a)){review("Cannot verify the full stat or tuning options; compare only if needed.",alt);continue;}
      if(raid(a)){keep("Raid-source armor; preserve a unique archetype because replacement farming is limited.");continue;}
      if(pvp(a)){keep("Two main stats support occasional Iron Banner / PvP.");continue;}
      // A third stat or unusually flexible tuning is not automatically inferior.
      const relevantThird=wants.includes(info.third);
      const relevantTune=info.targets.filter(n=>wants.includes(n));
      const preserves=b=>(!relevantThird||base(b,info.third)>=base(a,info.third)) &&
        relevantTune.every(n=>rollInfo(b).targets.includes(n)) &&
        (info.targets.length!==6 || rollInfo(b).targets.length===6);
      const suitable=better.find(preserves);
      if(!suitable){
        keep("Third stat or tuning provides a useful option not covered by the fitting retained copy.");continue;
      }
      candidate(a.fit.group+" favors "+wants.join(", ")+". "+a.archetype+" boosts "+ARCH[a.archetype].join(" + ")+
        "; a fitting same-set, same-slot roll is retained.",suitable);
    }
  }
  return decisions;
}

// Decide against the full inventory before filtering or narrowing to the weekly view.
export function armorQueues(armor, protection, focus, visible, inScope, newKeeper, options={}) {
  const queues = { dupe: [], lower: [], candidate: [], misfit: [], keep: [], protected: [] };
  const original=reviewArmor(armor, undefined, focus, protection);
  const picks=original.filter(p=>(p.kind!=="misfit"||p.item.exotic)&&!held(p.item,protection));
  const pending=new Set(picks.map(p=>p.item.id));
  const retained=armor.filter(a=>a.statsVerified && !pending.has(a.id)).sort((a,b)=>b.tier-a.tier||b.total-a.total);
  const pledged=new Set();
  for(const p of picks){
    const a=p.item;
    if(p.kind==="oldexotic")p.keep=retained.find(b=>b.exotic&&b.name===a.name&&b.cls===a.cls&&b.slot===a.slot&&b.tier>=4);
    if(p.keep)pledged.add(p.keep.id);
  }
  picks.push(...legendaryDecisions(armor,protection,pending,pledged,options));
  for(const p of picks){
    const a=p.item;
    if(!visible(a)||held(a,protection))continue;
    if(!inScope(a)&&!(p.keep&&newKeeper(p.keep)))continue;
    queues[["lowtier","oldexotic"].includes(p.kind)?"lower":p.kind].push(p);
  }
  for(const item of armor){
    if(!visible(item)||!inScope(item))continue;
    const why=[item.locked&&"Locked",item.equipped&&"Equipped",invested(item)&&"Masterworked",
      ...(protection.get(item.id)||[])].filter(Boolean).join(" · ");
    if(why)queues.protected.push({item,confidence:"protected",why});
  }
  return queues;
}
