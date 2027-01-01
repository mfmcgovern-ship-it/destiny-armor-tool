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
  const uses=new Map(), entries=[], chars=Object.keys(profile?.characters?.data || {});
  const data=profile?.characterLoadouts?.data;
  let complete=Boolean(chars.length && data && !profile.characterLoadouts.disabled);
  for(const cid of chars){
    const loadouts=data?.[cid]?.loadouts;
    if(!Array.isArray(loadouts)){complete=false;continue;}
    for(const [i,l] of loadouts.entries()){
      if(!Array.isArray(l?.items)){complete=false;continue;}
      const ids=new Set();
      for(const item of l.items){
        const raw=item?.itemInstanceId;
        if(typeof raw!=="string" && !Number.isSafeInteger(raw)){complete=false;continue;}
        const id=String(raw);
        if(id==="0")continue;
        if(!/^\d+$/.test(id)){complete=false;continue;}
        ids.add(id);
        const reason="In-game loadout "+(i+1);
        if(!uses.has(id))uses.set(id,[]);
        if(!uses.get(id).includes(reason))uses.get(id).push(reason);
      }
      if(ids.size)entries.push({key:"game:"+cid+":"+i+":"+(l.nameHash||0),
        name:"In-game loadout "+(i+1),cls:CLASS_NAMES[profile.characters.data[cid]?.classType]||"Unknown class",ids:[...ids],source:"In-game"});
    }
  }
  return {uses,complete,entries};
}

// Selection is an armor-audit preference only. Keep a separate full index for
// export safety; a deselected loadout is not deleted or modified in Destiny/DIM.
export function selectedArmorLoadouts(profile,dim,excluded=new Set()) {
  const game=armorLoadoutProtection(profile);
  const entries=[...game.entries,...(dim?.loadouts||[]).map(l=>({...l,key:"dim:"+l.key,cls:CLASS_NAMES[l.classType]||"Unknown class",source:"DIM"}))];
  const uses=new Map(),allUses=new Map();
  const add=(map,id,reason)=>map.set(id,[...new Set([...(map.get(id)||[]),reason])]);
  for(const entry of entries)for(const id of entry.ids){
    const reason=entry.source==="DIM"?"DIM: "+entry.name:entry.cls+" "+entry.name;
    add(allUses,id,reason);
    if(!excluded.has(entry.key))add(uses,id,reason);
  }
  // PR34 stored only a union. Until a named backup is reimported, protect it all.
  if(dim && !dim.loadouts)for(const id of dim.ids){add(uses,id,"DIM saved loadout (reimport to select)");add(allUses,id,"DIM saved loadout");}
  return {entries,uses,allUses,complete:game.complete,legacy:Boolean(dim&&!dim.loadouts)};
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
function automaticQueues(armor, protection, focus, visible, inScope, newKeeper, options={}) {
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




export const armorChoices = ["Keep", "Review", "Discard"];
export function canArmorDecide(a, choice, protection, loadoutsVerified=true) {
  if (choice==="Automatic") return true;
  return armorChoices.includes(choice) && !held(a,protection) &&
    (choice!=="Discard" || (loadoutsVerified && a.statsVerified && !(a.exotic && a.slot==="Class Item") &&
      (a.tier!==5 || completeRoll(a))));
}

// Curated PvE roles, not a popularity claim about every individual legendary set.
// Each role requires all three base stats. Preserve one useful distribution per
// class/slot; unlike set fit, the comparison spans armor sets.
const roles = {
  Warlock: new Set(["Gunner|Class","Grenadier|Health","Demolitionist|Health"]),
  Titan: new Set(["Reaver|Health","Demolitionist|Melee","Siegebreaker|Weapons","Brawler|Grenade"])
};
const profileKey = a => a.archetype+"|"+rollInfo(a).third;
const coversProfile = (a,b) => !b.exotic && completeRoll(b) && b.cls===a.cls &&
  b.slot===a.slot && b.tier>=a.tier && STATS.every(([h])=>b.base[h]>=a.base[h]);
function buildCoverage(a, builds, profile) {
  const stats=STATS.filter(([h])=>a.base[h]>0).map(([h])=>h);
  for(const b of builds){
    const o=b.options||{};
    if(CLASS_NAMES[o.cls]!==a.cls || !a.setHash)continue;
    const required=Number(o.sourceArmor?.[a.slot]?.set)===Number(a.setHash) ||
      (b.sets||[]).some(s=>(s.hashes||[]).some(h=>Number(h)===Number(a.setHash)));
    const priority=(o.stats||[]).filter(Boolean).slice(0,2).map(Number);
    if(required && priority.length>=2 && priority.every(h=>stats.includes(h)))return b.name||"saved build";
  }
  // This explicitly configured four-piece goal is not a claim of universal
  // Eutechnology usage. Off-fit rolls can supply cooldowns or survivability.
  if(profile==="warlock-titan" && a.cls==="Warlock" && a.set==="Eutechnology" &&
     ["Siegebreaker|Class","Colossus|Weapons"].includes(profileKey(a)))return "Warlock four-piece Eutechnology build";
  return null;
}
function safeguardCoverage(queues, armor, options) {
  const {builds=[],playstyle="warlock-titan",guideScore=()=>0}=options;
  const outgoing=new Set([...queues.dupe,...queues.lower,...queues.candidate].map(r=>r.item.id));
  const retained=armor.filter(a=>!outgoing.has(a.id));
  const candidates=[...queues.candidate].sort((x,y)=> y.item.tier-x.item.tier ||
    y.item.total-x.item.total || guideScore(y.item)-guideScore(x.item) ||
    String(x.item.id).localeCompare(String(y.item.id)));
  const promoted=new Set();
  for(const row of candidates){
    const a=row.item;
    if(a.tier!==5 || a.exotic || !completeRoll(a))continue;
    const build=buildCoverage(a,builds,playstyle);
    const role=playstyle==="warlock-titan" ? roles[a.cls]?.has(profileKey(a)) :
      Object.values(roles).some(r=>r.has(profileKey(a)));
    const buildGap=build && !retained.some(b=>b.setHash===a.setHash && coversProfile(a,b));
    const roleGap=role && !retained.some(b=>coversProfile(a,b));
    if(!buildGap && !roleGap)continue;
    promoted.add(a.id);
    retained.push(a);
    queues.keep.push({...row,kind:"keep",confidence:"keep",keep:undefined,
      why:buildGap?"Build coverage: retain this set/slot stat distribution for "+build+".":
        "PvE stat coverage: no retained "+a.cls+" "+a.slot+" covers "+ARCH[a.archetype].join(" + ")+" + "+rollInfo(a).third+" at this tier."});
  }
  queues.candidate=queues.candidate.filter(r=>!promoted.has(r.item.id));
}

// Match across sets and stat order. A different tuning target alone doesn't
// make a new combination. Prefer broader tuning when saving one of several.
function safeguardUniqueStats(queues, guideScore=()=>0) {
  const combination = a => {
    if (a.exotic || a.tier!==5 || !completeRoll(a)) return null;
    const names=[...ARCH[a.archetype],rollInfo(a).third].sort();
    if(names.some(n=>!base(a,n)))return null;
    return [a.cls,a.slot,...names].join("|");
  };
  const covered=new Set([...queues.keep,...queues.protected].map(r=>combination(r.item)));
  const review=new Map();
  const rank=(a,b)=>rollInfo(b).targets.length-rollInfo(a).targets.length ||
    b.total-a.total || guideScore(b)-guideScore(a) || String(a.id).localeCompare(String(b.id));
  for(const row of queues.candidate){
    const key=combination(row.item);
    if(!key || covered.has(key))continue;
    if(!review.has(key)||rank(row.item,review.get(key).item)<0)review.set(key,row);
  }
  const reserved=new Set(review.values());
  queues.candidate=queues.candidate.filter(row=>!reserved.has(row));
  for(const row of reserved){
    const a=row.item, info=rollInfo(a);
    const stats=[...ARCH[a.archetype],info.third].join(" + ");
    queues.misfit.push({...row,kind:"misfit",confidence:"manual",uniqueStats:true,
      why:"Unique Stat Combination · No Tier 5 legendary in Keep or Protected covers "+
        stats+" for "+a.cls+" "+a.slot+". Tuning · "+info.targets.join(", ")+"."});
  }
}

// Overrides are applied before classification, so a deliberately discarded
// keeper can never be cited as somebody else's replacement. Manual Keep/Review
// are retained for coverage; hard protections always win.
export function armorQueues(armor, protection, focus, visible, inScope, newKeeper, options={}) {
  const {overrides=new Map(),loadoutsVerified=true}=options;
  const active=new Map(), retainedProtection=new Map(protection);
  for(const a of armor){
    const choice=overrides.get(a.id);
    if(choice && canArmorDecide(a,choice,protection,loadoutsVerified)){
      active.set(a.id,choice);
      if(choice!=="Discard")retainedProtection.set(a.id,["Manual "+choice]);
    }
  }
  const compared=armor.filter(a=>active.get(a.id)!=="Discard");
  const queues=automaticQueues(compared,retainedProtection,focus,()=>true,()=>true,()=>true,options);
  safeguardCoverage(queues,compared,options);
  safeguardUniqueStats(queues,options.guideScore);
  // An explicitly retained item belongs in its own decision bucket, not Protected.
  for(const key of Object.keys(queues))queues[key]=queues[key].filter(r=>!active.has(r.item.id));
  for(const a of armor){
    const choice=active.get(a.id);
    if(choice){
      const key=choice==="Discard"?"candidate":choice==="Review"?"misfit":"keep";
      queues[key].push({item:a,kind:key,confidence:choice==="Discard"?"candidate":choice==="Review"?"manual":"keep",
        override:choice,why:"Manual "+choice+" (reset to Automatic to use audit rules)."});
    }else if(overrides.has(a.id)){
      let row=Object.values(queues).flat().find(r=>r.item.id===a.id);
      if(!row){
        row={item:a,kind:"misfit",confidence:"manual",why:"Manual decision suspended; item data incomplete."};
        queues.misfit.push(row);
      }
      row.override=overrides.get(a.id);
      row.why+=" Manual "+row.override+" suspended by protection or incomplete data.";
      // A suspended discard must not remain in a cleanup queue.
      if(row.override==="Discard" && ["candidate","dupe","lowtier","oldexotic"].includes(row.kind)){
        for(const key of ["candidate","dupe","lower"])queues[key]=queues[key].filter(r=>r!==row);
        queues.misfit.push({...row,kind:"misfit",confidence:"manual"});
      }
    }
  }
  for(const key of Object.keys(queues))queues[key]=queues[key].filter(r=>visible(r.item) &&
    (inScope(r.item)||(r.keep&&newKeeper(r.keep))||r.override));
  return queues;
}
