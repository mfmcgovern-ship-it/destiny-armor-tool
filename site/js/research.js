import { guidesByExotic } from "./build-guides.js?v=dev";

export const baseline = "2026-12-20";
export const day = ms => new Date(ms).toISOString().slice(0,10);
export const age = (date,now) => (Date.parse(now)-Date.parse(date))/86400000;
export const safeURL = url => typeof url === "string" &&
  /^https:\/\/mobalytics\.gg\/destiny-2\/(?:builds\/(?:warlock|titan)\/[a-z]+|profile\/[\w-]+\/builds)\/[\w-]+$/i.test(url);
const line = x => typeof x === "string" && x.length > 0 && x.length <= 100 && !/[\n\r<>]/.test(x);
export const validDate = s => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && day(s) === s;
export function validGuide(g,now) {
  return g && safeURL(g.url) && validDate(g.date) && g.date <= now &&
    ["Arc","Solar","Void","Strand","Stasis","Prismatic"].includes(g.sub) &&
    line(g.superName) && Array.isArray(g.weapons) && g.weapons.length <= 3 && g.weapons.every(line) &&
    (g.creator === undefined || line(g.creator)) &&
    (g.favorites === undefined || (Number.isSafeInteger(g.favorites) && g.favorites>=0)) &&
    (g.checked === undefined || (validDate(g.checked) && g.checked<=now));
}
export function validReport(data, now) {
  if (data?.version !== 1 || !validDate(data.checked) || data.checked > now || !data.guides ||
      !Number.isInteger(data.verified) || data.verified<1 || !Number.isInteger(data.attempted) ||
      data.attempted<data.verified || data.attempted>200) return false;
  const rows = Object.entries(data.guides);
  return rows.length >= Object.keys(guidesByExotic).length && rows.length<=160 &&
    Object.keys(guidesByExotic).every(name=>Object.hasOwn(data.guides,name)) &&
    rows.every(([name,gs])=>line(name) && Array.isArray(gs) && gs.length>0 && gs.length<=3 &&
      gs.every(g=>validGuide(g,data.checked)));
}

// Estimate interest from guide age and favorites. A recheck never resets publication age.
export function interest(g, now) {
  const days = age(g.date,now);
  return 5 + (days<=365 ? 6 : days<=730 ? 4 : 1) +
    Math.min(14, Math.round(2*Math.log2(1+(g.favorites || 0))));
}
let report;
export function loadResearch(data, now=day(Date.now())) {
  report = validReport(data,now) ? data : null;
  return Boolean(report);
}
export function researchStatus() {
  if (!report) return "Using the built-in December 2026 guides. Weekly data unavailable.";
  const stale = age(report.checked,day(Date.now()))>8;
  return (stale ? "Overdue · " : "") + (report.seed ? "Initial research " : "Last research ") + report.checked + " · " +
    report.verified + " of " + report.attempted + " pages verified · " +
    (report.discovery === 2 ? "Both class indexes checked." : "Discovery incomplete.") +
    " Unverified guides retain their previous data.";
}
export function researchFor(name,now=day(Date.now())) {
  const guides = report?.guides?.[name] || guidesByExotic[name] || [];
  const before = report?.previous?.[name];
  const points = Math.max(0,...guides.map(g=>interest(g,now)));
  const changed = report?.changes?.[name];
  return {guides, points, delta:Number.isInteger(before) && before>=0 && before<=25 ? points-before : 0,
    changed:validDate(changed) ? changed : null};
}
