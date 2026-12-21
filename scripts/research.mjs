import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import { createHash } from "node:crypto";
import { guidesByExotic } from "../site/js/build-guides.js";
import { age, baseline, day, interest, safeURL, validDate, validGuide, validReport } from "../site/js/research.js";

const origin = "https://mobalytics.gg";
const indexes = ["warlock","titan"].map(c=>origin+"/destiny-2/builds/"+c);
const output = "site/data/research.json";
const published = "https://mfmcgovern-ship-it.github.io/destiny-armor-tool/data/research.json";
const clean = s => s.replace(/&(?:apos|#39|#x27);/gi,"'").replace(/&amp;/g,"&")
  .replace(/&quot;/g,'"').replace(/&nbsp;/g," ").replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
const plain = html => clean(html.replace(/<[^>]+>/g," "));
const strip = html => html.replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi," ");
const links = html => Array.from(html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi),m=>[m[1],plain(m[2])]);
export function discover(html) {
  const urls = new Set();
  for (const [attrs,label] of links(strip(html))) {
    const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (!href || !/PvE/i.test(label) || /PvP|Trials/i.test(label)) continue;
    const url = href.split(/[?#]/)[0].replace(/\/$/,"");
    const full = url.startsWith("/") ? origin+url : url;
    if (safeURL(full)) urls.add(full);
  }
  return [...urls].slice(0,12);
}

export function parseGuide(html,url,classes,now) {
  if (!safeURL(url)) return;
  const body = strip(html);
  const text = plain(body.replace(/<img\b[^>]*?\balt=["]([^"]+)["][^>]*>/gi," $1 ")
    .replace(/<img\b[^>]*?\balt='([^']+)'[^>]*>/gi," $1 "));
  const header = text.match(/Destiny 2 (Warlock|Titan) Build\s*(.{1,650}?) Updated on ([A-Z][a-z]{2} \d{1,2}, \d{4})/);
  if (!header || !/\bPvE\b/i.test(header[2]) || /\b(?:PvP|Trials|Crucible)\b/i.test(header[2])) return;
  const sub = [...header[2].matchAll(/\b(Prismatic|Solar|Arc|Void|Stasis|Strand)\b/g)].at(-1)?.[1];
  const creator = header[2].match(/\bBy (.{1,60})$/)?.[1];
  const date = Date.parse(header[3]+" UTC");
  if (!Number.isFinite(date)) return;
  const rest = text.slice(header.index+header[0].length);
  const favorites = rest.slice(0,250).match(/([\d,]+) Favorites?\b/i)?.[1];
  const superName = rest.match(/\bsubclass super (.{2,65}?) abilities\b/i)?.[1];
  if (!superName || /Rift|Barricade|Grenade/.test(superName)) return;
  const gear = body.split(/gear and mods/i).at(-1);
  if (gear===body) return;
  const equipment = links(gear).slice(0,40);
  const names = [...new Set(equipment.map(([,label])=>label.match(/^(?:Head|Hands|Chest|Legs)\s*(.+)$/i)?.[1])
    .filter(n=>n && classes.get(n)===header[1]))];
  if (names.length!==1) return;
  const weapons = [...new Set(equipment.slice(0,3).map(([,label])=>label.match(/^(.{2,80}?)\s*(?:Legendary|Exotic)/)?.[1])
    .filter(Boolean))].slice(0,3);
  const guide = {url,date:day(date),sub,superName,weapons,checked:now,
    ...(creator?{creator}:{}), ...(favorites?{favorites:Number(favorites.replaceAll(",",""))}:{})};
  if (validGuide(guide,now)) return {name:names[0],guide};
}

export function manifestData(man) {
  const classes = new Map(), byName = new Map();
  for (const item of Object.values(man.items)) {
    if (item.t!==2 || item.r!==6 || ![0,2].includes(item.c) || item.st===30) continue;
    classes.set(item.n,item.c===0?"Titan":"Warlock");
    for (const h of item.intrinsicSockets || []) {
      const p = man.plugs[h];
      if (p?.c!=="intrinsics" || !p.d) continue;
      if (!byName.has(item.n)) byName.set(item.n,new Set());
      byName.get(item.n).add(p.n+" "+p.d);
    }
  }
  const perks = Object.fromEntries([...byName].map(([n,values])=>[n,
    createHash("sha256").update(JSON.stringify([...values].sort())).digest("hex")]));
  return {classes,perks};
}

// Friday UTC boundary. A missed Friday run catches up on the next Pages build.
export function due(previous,now) {
  const elapsed = (new Date(now).getUTCDay()+2)%7;
  return !previous || age(previous.checked,now)>elapsed;
}

export async function refresh(previous,now,{classes,perks},get) {
  if (!due(previous,now)) return previous;
  const old = previous?.guides || guidesByExotic;
  const urls = new Set();
  let discovery=0;
  for (const url of indexes) {
    const found = discover(await get(url));
    if (found.length) discovery++;
    found.forEach(u=>urls.add(u));
  }
  for (const gs of Object.values(old)) for (const g of gs) if (safeURL(g.url)) urls.add(g.url);
  const byURL = new Map(Object.entries(old).flatMap(([name,gs])=>gs.map(guide=>[guide.url,{name,guide}])));
  let verified=0,attempted=0;
  for (const url of [...urls].slice(0,200)) {
    const parsed = parseGuide(await get(url),url,classes,now);
    attempted++;
    if (!parsed) continue;
    const prior = byURL.get(url);
    if (prior && (prior.name!==parsed.name || parsed.guide.date<prior.guide.date ||
        (prior.guide.weapons.length && !parsed.guide.weapons.length) ||
        (prior.guide.favorites && !parsed.guide.favorites))) continue;
    byURL.set(url,parsed);
    verified++;
  }
  if (verified<Math.ceil(attempted/2)) return previous;
  const groups = new Map();
  for (const {name,guide} of byURL.values()) {
    if (!groups.has(name)) groups.set(name,[]);
    groups.get(name).push(guide);
  }
  const guides={}, changes={}, points={};
  for (const [name,gs] of groups) {
    const sorted=gs.sort((a,b)=>interest(b,now)-interest(a,now)||b.date.localeCompare(a.date));
    const latest=[...gs].sort((a,b)=>b.date.localeCompare(a.date))[0];
    guides[name]=[...new Set([sorted[0],latest,...sorted])].slice(0,3);
    points[name]=Math.max(0,...(old[name]||[]).map(g=>interest(g,previous?.checked||baseline)));
    if (previous?.perks?.[name] && perks[name] && previous.perks[name]!==perks[name]) changes[name]=now;
    else if (validDate(previous?.changes?.[name]) && age(previous.changes[name],now)<28) changes[name]=previous.changes[name];
  }
  const result={version:1,checked:now,verified,attempted,discovery,guides,previous:points,
    perks:{...previous?.perks,...perks},changes};
  return validReport(result,now) ? result : previous;
}

async function run() {
  const now=day(Date.now()), start=Date.now();
  let blocked=false;
  async function get(url) {
    if (blocked || Date.now()-start>330000) return "";
    if (url!==published && !indexes.includes(url) && !safeURL(url)) return "";
    try {
      if (url!==published) await pause(1050);
      const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(12000),
        headers:{"User-Agent":"DestinyArmorTool/1.0 (+https://github.com/mfmcgovern-ship-it/destiny-armor-tool)"}});
      if (url!==published && [403,429].includes(response.status)) blocked=true;
      if (response.ok) return await response.text();
    } catch { /* Preserve previously verified data on network errors. */ }
    return "";
  }
  let previous;
  for (const load of [()=>readFile(output,"utf8"),()=>get(published),()=>readFile("scripts/initial-research.json","utf8")]) {
    try {
      const v=JSON.parse(await load());
      if (validReport(v,now)) {previous=v;break;}
    } catch { /* First publish or invalid cache. */ }
  }
  const man=JSON.parse(await readFile("site/data/manifest.json","utf8"));
  const info=manifestData(man);
  if (previous?.seed && !Object.keys(previous.perks || {}).length) previous.perks=info.perks;
  let result=previous;
  try {
    result=await refresh(previous,now,info,get);
  } catch (error) {
    console.warn("::warning::Could not parse guide sources. Preserving the prior snapshot.",error.message);
  }
  if (!result || (due(previous,now) && result===previous)) console.warn("::warning::Weekly guide verification incomplete. Using fallback.");
  if (result) {
    console.log(result.checked,result.verified,"of",result.attempted,"guide pages verified",Object.keys(result.changes).length,"perk text flags");
    await writeFile(output,JSON.stringify(result));
  } else await writeFile(output,"null");
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await run();
