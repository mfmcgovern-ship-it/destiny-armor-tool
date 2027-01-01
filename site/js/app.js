import { mountWeapons } from "./farm-weapons.js?v=dev";
import { armorQueues, armorLoadoutProtection, selectedArmorLoadouts, canArmorDecide, armorChoices } from "./armor-review.js?v=dev";
import { renderMasterwork } from "./masterwork.js?v=dev";
import { readMaterials } from "./investment.js?v=dev";
import { loadResearch, researchFor } from "./research.js?v=dev";
import { renderWeaponUpgrades } from "./weapon-upgrades.js?v=dev";
import { mountCollection } from "./collection.js?v=dev";
import { exportRanks, readRanks, decision, rankOrder, rankPolicy, lifetime, auditRolls, reviewPairs, auditSnapshot, weeklyInventory, readOverrides, canOverride, manualDecisions, importDimLoadouts, readDimLoadouts } from "./ranks.js?v=dev";
import { farmWeek } from "./rotations.js?v=dev";
import { wishlist, wantedRows, readShare } from "./wishlist.js?v=dev";
// The v=dev markers are replaced with the build number on publish, so browsers never mix old and new files.
import * as B from "./bungie.js?v=dev";
import { VAULT, destinations, inventory, moveItems, transferJournal, profileMint, snapshotGuard, readFreshProfile, assertUnchangedSelection, itemLocation, benchmarkReads, inventoryRefreshChoices, inventoryRefreshInterval, nextInventoryPoll, inventoryPollFailure } from "./transfers.js?v=dev";
import { armorSearch, dimSearch, parseProfile, rollInfo, dimLoadoutLink, cosmetics, STATS, GRADES, gradeWeapons, markDuplicates, refarmList } from "./analysis.js?v=dev";
import { ARCH, FIT_LABEL, EXOTIC_FIT } from "./fit.js?v=dev";
import { distortionAdvice, farmItems, buildIndex, readBuild, guessClass, guessSubclass, subclassDefs, planBuild, norm, KIND_LABEL, ELEMENT_NAME, archetypeNames, isRaidArmor } from "./planner.js?v=dev";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (p) => (p ? `<img class="icon" loading="lazy" src="${esc(B.iconUrl(p))}" alt="">` : "");
const status = (msg, cls = "muted") => { $("#status").className = cls; $("#status").textContent = msg; };

const AUDIT_KEY = "armor_audit_settings";
const ASKIP_KEY = "armor_audit_keep"; // ids of armor unticked in the Armor audit list
const loadSkip = (key) => { try { return new Set(JSON.parse(localStorage.getItem(key)) || []); } catch { return new Set(); } };

const state = { data: null, man: null, idx: null, plan: null, planIgnore: new Set(), planUrl: "", apicks: [], cos: [], loadout: {}, sort: {} };

// ---- Generic sortable table ---------------------------------------------------
function table(el, cols, rows, id) {
  // The replacement column disappears when a filter has no keepers.
  if (state.sort[id] && !cols.some(c => c.key === state.sort[id].key)) delete state.sort[id];
  const s = state.sort[id] || {};
  if (s.key) {
    const col = cols.find((c) => c.key === s.key);
    const val = col.sort || ((r) => r[s.key]);
    rows = [...rows].sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * s.dir;
    });
  }
  const head = cols.map((c) => `<th data-k="${c.key}" class="${c.num ? "num" : ""}">${esc(c.label)}${s.key === c.key ? (s.dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("");
  // Batch actions must never include a truncated row.
  const visible = ["waudit","optimize","audit"].includes(id) ? rows : rows.slice(0,1500);
  const body = visible.map((r) => `<tr>${cols.map((c) => `<td${id === "audit" ? ` data-label="${esc(c.label)}"` : ""} class="${c.num ? "num" : ""}">${c.html ? c.html(r) : esc(r[c.key])}</td>`).join("")}</tr>`).join("");
  el.innerHTML = `<p class="muted">${rows.length} item${rows.length === 1 ? "" : "s"}${rows.length > visible.length ? " (first 1500 shown)" : ""}</p><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  el.querySelectorAll("th").forEach((th) => th.addEventListener("click", () => {
    const k = th.dataset.k;
    state.sort[id] = { key: k, dir: s.key === k ? -s.dir : (cols.find((c) => c.key === k).num ? -1 : 1) };
    ({ audit: renderAudit, waudit: renderWeaponAudit, optimize: renderWeaponAudit, armor: renderArmor, weapons: renderWeapons, cosmetics: renderCosmetics })[id]();
  }));
}

const filters = (name) => Object.fromEntries([...document.querySelectorAll(`.filters[data-for=${name}] [data-f]`)]
  .map((e) => [e.dataset.f, e.type === "checkbox" ? e.checked : e.value.trim().toLowerCase()]));

const pair = (base, full) => base == null || full == null ? "—" : `${base} → ${full}`;
const statCols = STATS.map(([h, n]) => ({ key: "s" + h, label: n.slice(0, 3), num: true, html: (r) => pair(r.base[h], r.full[h]), sort: (r) => r.base[h] ?? -1 }));
const nameCell = (r) => `<button type="button" class="item-link" data-item="${esc(r.id)}" title="View ${esc(r.name)}">${icon(r.icon)} <span class="${r.exotic || r.rarity === "Exotic" ? "exotic" : "legendary"}">${esc(r.name)}</span></button>${r.locked ? ' <span class="locked" title="Locked">🔒</span>' : ""}`;
const gradeBadge = (g) => (g ? `<span class="grade g-${g}">${g}</span>` : `<span class="muted" title="Not in the roll list">–</span>`);

const addBtn = (kind) => (r) => `<button class="add" data-add="${kind}" data-id="${esc(r.id)}" title="Add to loadout">+</button>`;

// ---- Tabs -----------------------------------------------------------------------
let queue = "dupe";
const confidenceText = { strong:"Exact match", candidate:"Dismantle candidate", likely:"Likely unnecessary", manual:"Review", keep:"Keep" };
const bulkArmorPick = p => ["strong","candidate"].includes(p.confidence);
const selectedKeys = new Set();
const reviewKey = p => [p.item.id, p.kind, p.confidence, p.keep?.id, p.why].join("|");
const selectedArmor = () => state.apicks.filter(p => selectedKeys.has(reviewKey(p)));
// Respect prior explicit skips when selecting cleanup candidates in bulk.
const skippedArmor = loadSkip(ASKIP_KEY);
let armorOverrideKey, armorOverrideRaw, armorOverrideReady=false, armorOverrides=new Map(), armorPlaystyle="warlock-titan";
let excludedArmorLoadouts=new Set();
const armorSelectable = p => !p.loadoutBlocked && (p.confidence !== "protected" || !!p.override);
const armorExportable = p => ["dupe","candidate","lower"].includes(queue) &&
  p.kind !== "misfit" && p.kind !== "keep" && p.confidence !== "protected" && !p.loadoutBlocked;
const armorBulkEligible = p => ["keep","misfit"].includes(queue) ||
  (armorExportable(p) && bulkArmorPick(p) && !skippedArmor.has(p.item.id));
function readArmorSettings(raw){
  const v=raw==null?{version:1,entries:[],playstyle:"warlock-titan"}:JSON.parse(raw);
  if(v?.version!==1||!Array.isArray(v.entries)||v.entries.length>5000||!["warlock-titan","balanced"].includes(v.playstyle))throw Error("Invalid armor decisions.");
  const entries=new Map();
  for(const e of v.entries){
    if(!Array.isArray(e)||e.length!==2||typeof e[0]!=="string"||!/^\d{1,20}$/.test(e[0])||!armorChoices.includes(e[1])||entries.has(e[0]))throw Error("Invalid armor decision.");
    entries.set(...e);
  }
  const excluded=v.excludedLoadouts??[];
  if(!Array.isArray(excluded)||excluded.length>5000||excluded.some(k=>typeof k!=="string"||! /^(game|dim):[a-zA-Z0-9_:-]{1,240}$/.test(k)))throw Error("Invalid armor loadout selection.");
  return {entries,playstyle:v.playstyle,excluded:new Set(excluded)};
}
function restoreArmorDecisions(){
  armorOverrideReady=false;armorOverrides=new Map();excludedArmorLoadouts=new Set();
  armorOverrideKey="armor_decisions_v1:"+wishKey;
  try{
    armorOverrideRaw=localStorage.getItem(armorOverrideKey);
    const settings=readArmorSettings(armorOverrideRaw);
    armorOverrides=settings.entries;armorPlaystyle=settings.playstyle;excludedArmorLoadouts=settings.excluded;armorOverrideReady=true;
    $("#armor-decision-error").textContent="";
  }catch(e){$("#armor-decision-error").textContent="Armor decisions unavailable; DIM export paused. "+e.message;}
  $("#armor-playstyle").value=armorPlaystyle;
}
function armorDecisionCurrent(){
  return armorOverrideReady && armorOverrideKey==="armor_decisions_v1:"+wishKey &&
    localStorage.getItem(armorOverrideKey)===armorOverrideRaw;
}
function armorEditable(row,choice){
  return choice==="Automatic" ? (row.confidence!=="protected"||!!row.override) : canArmorDecide(row.item,choice,state.armorProtection.all,state.armorProtection.complete);
}
function updateArmorDecisionButtons(marked){
  for(const c of ["Keep","Review","Discard","Automatic"])$("#armor-decision-"+c.toLowerCase()).disabled=
    !armorOverrideReady||!marked.length||!marked.every(r=>armorEditable(r,c));
}
function saveArmorDecisions(ids,choice,playstyle=armorPlaystyle){
  try{
    if(!armorDecisionCurrent()||!armorLoadoutCurrent()||!snapshotCurrent()||!wishReady||localStorage.getItem(wishKey)!==wishRaw){
      restoreArmorDecisions();throw Error("Inventory or decisions changed; review again.");
    }
    const rows=(state.armorRows||[]).filter(r=>ids.includes(r.item.id));
    if(ids.length!==rows.length||!rows.every(r=>armorEditable(r,choice)))throw Error("Some selections cannot use this decision.");
    const next=new Map(armorOverrides);
    for(const id of ids)choice==="Automatic"?next.delete(id):next.set(id,choice);
    const raw=JSON.stringify({version:1,entries:[...next],playstyle,excludedLoadouts:[...excludedArmorLoadouts]});
    readArmorSettings(raw);localStorage.setItem(armorOverrideKey,raw);
    armorOverrides=next;armorOverrideRaw=raw;armorPlaystyle=playstyle;
    selectedKeys.clear();
    const discarding = choice==="Discard" && ids.length;
    if (discarding) queue="candidate";
    renderAudit();
    if (discarding) {
      // Follow only the requested IDs that survived reclassification and filters.
      for (const p of state.apicks) {
        if (ids.includes(p.item.id) && armorBulkEligible(p)) selectedKeys.add(reviewKey(p));
      }
      if (selectedKeys.size) renderAudit();
    }
    $("#armor-decision-error").textContent=ids.length?choice+" — "+ids.length+" decision(s) saved.":"Armor playstyle saved.";
  }catch(e){selectedKeys.clear();renderAudit();$("#armor-decision-error").textContent=e.message;}
}

function saveArmorLoadoutSelection(next){
  try{
    if(!armorDecisionCurrent()||!armorLoadoutCurrent()) {restoreArmorDecisions();throw Error("Loadout settings changed; review again.");}
    const raw=JSON.stringify({version:1,entries:[...armorOverrides],playstyle:armorPlaystyle,excludedLoadouts:[...next]});
    readArmorSettings(raw);localStorage.setItem(armorOverrideKey,raw);
    armorOverrideRaw=raw;excludedArmorLoadouts=next;
    $("#armor-decision-error").textContent="Loadout selection saved.";
  }catch(e){$("#armor-decision-error").textContent=e.message;}
  selectedKeys.clear();renderAudit();
}


// Sets and exotics where no copy you own has a suitable archetype.
function renderRefarm() {
  const list = refarmList(state.data.armor);
  $("#audit-refarm").innerHTML = !list.length ? "" :
    `<details><summary>Full inventory · Possible farming targets — ${list.length} set piece${list.length === 1 ? "" : "s"} or exotic${list.length === 1 ? "" : "s"} ` +
    `where none of your copies has a suitable archetype</summary><table><thead><tr><th>Class</th><th>Item</th><th>Slot</th>` +
    `<th>Its perks use</th><th>Your copies are</th></tr></thead><tbody>${list.map((r) =>
      `<tr><td>${esc(r.cls)}</td><td class="${r.exotic ? "exotic" : "legendary"}">${esc(r.group)}</td><td>${esc(r.slot)}</td>` +
      `<td>${esc(r.wants.join(", "))}</td><td>${esc(r.have.join(", "))}</td></tr>`).join("")}</tbody></table></details>`;
}

function renderAuditSummary() {
  $("#copy-msg").textContent = "";
  const marked = selectedArmor(), count = marked.length;
  const eligible = count && marked.every(armorExportable);
  updateArmorDecisionButtons(marked);
  $("#copy-search").disabled = !wishReady || !armorOverrideReady || !armorLoadoutCurrent() || !eligible;
  $("#move-armor-audit").disabled = !eligible;
  $("#asel-none").disabled = !count;
  $("#asel-all").disabled = !state.apicks.some(p => armorBulkEligible(p) && !selectedKeys.has(reviewKey(p)));
  const skipped = state.apicks.filter(p => armorExportable(p) && bulkArmorPick(p) && skippedArmor.has(p.item.id)).length;
  const blocked=(state.armorRows||[]).filter(p=>p.loadoutBlocked).length;
  $("#audit-summary").textContent = count + " selected" + (blocked?" · "+blocked+" still in loadouts (not exportable)":"") +
    (skipped ? " · " + skipped + " previously skipped, select individually" : "");
}

// Future builds are local to this browser and separate from the demo.
let wishReady = false, wishKey, wishes = [], wishRaw, protectedBy = new Map();
const reserved = a => (protectedBy.get(a.id) || []).join(", ");

let farmEntries = [];
function renderWeek(targets, advice, scope) {
  const guidance = zone => {
    const {set, rows} = advice[zone];
    const details = rows.flatMap(({cls, matches}) => matches.map(g =>
      `<p><b>${esc(cls)} · ${esc(g.slot)}</b> · ${esc(g.status)}<br>${esc(g.build)}${g.want.length ? " · " + esc(g.want.join(" / ")) : ""}</p>`));
    return `<b class="drop-set">${esc(set)}</b>
      ${rows.map(({cls, status}) => `<span class="drop-class">${esc(cls)} <b class="${status === "Farm" ? "bonus-on" : ""}">${esc(status)}</b></span>`).join("")}
      ${details.length ? `<details><summary>Builds &amp; slots</summary>${details.join("")}</details>` : ""}`;
  };
  const now = Date.now();
  const w = farmWeek(targets, now);
  const fmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const local = time => esc(fmt.format(time));
  const cards = w.matches.map(({place, start, hourly, targets: items}) => {
    const active = start <= now;
    const timing = active ? "Available now · until " + local(hourly ? w.hourEnd : w.nextReset)
      : (start < w.nextReset ? "This week · " : "Upcoming · ") + local(start);
    const repeat = hourly ? " · Next window " + local(start + 7 * 3600000) : "";
    return `<article><b>${esc(place)}</b>
      <p class="${active ? "bonus-on" : "muted"}">${timing}${repeat}</p>
      <p>${hourly ? "Run Heroic public events during the one-hour Distortion." : "Run Standard while featured for Tier 5 rewards."}</p>
      <ul>${items.map(t => `<li>${esc(t.name)} · ${esc(t.cls)}<br><span class="muted">${esc(t.builds.join(" · "))}</span></li>`).join("")}</ul></article>`;
  }).join("");
  $("#farm-week").innerHTML = `<h2>Farm This Week</h2>
    <p><b>${esc(w.featured.join(" + "))}</b> · Featured until ${local(w.nextReset)}<br>
    Next reset · ${esc(w.upcoming.join(" + "))}</p>
    <h3>Distortion</h3>
    <ol class="distortion-schedule" aria-label="Current and next three distortions">
      ${w.distortions.map(({zone, start, end}, i) =>
        `<li${i === 0 ? ' aria-current="time"' : ''}>
          <strong>${i === 0 ? "Now · " : ""}${esc(zone)}</strong>
          <span>${i === 0 ? "Until " + local(end) : "Starts " + local(start)}</span>
          ${guidance(zone)}
        </li>`).join("")}
    </ol>
    <p class="muted">${esc(scope)} Farm means a missing piece or archetype. Upgrade means an optional Tier 5 replacement. Covered means a matching Tier 5 piece is owned. No match applies only to the builds checked.</p>
    ${cards ? `<div class="farm-list">${cards}</div>` : "<p>No rotation matches for the selected wishlist or preview targets.</p>"}
    <p class="muted">Projected from community rotations in local time. Equilibrium is always featured. Confirm in the Director or
    <a href="https://d2communityhub.com/tools/rotations" target="_blank" rel="noopener">check rotations</a>.</p>
    <h2>Build targets</h2>`;
}

let showFarmWeapons;
function renderFarmWeapons() {
  try {
    showFarmWeapons?.(state.data.weapons, wishReady ? wishes : []);
  } catch {
    $("#roll-message").textContent = "Weapon targets unavailable. Check browser storage and reload.";
  }
}

function renderFarm() {
  renderFarmWeapons();
  $("#farm-week").replaceChildren();
  const output = $("#farm-items");
  if (!wishReady) { output.textContent = "Wishlist unavailable. Reload before checking targets."; return; }
  const entries = farmEntries.map(entry => {
    const { build } = entry;
    if (build.weapons || !build.text) return entry;
    state.idx ||= buildIndex(state.man);
    const { weapons } = readBuild(build.text, state.idx, state.man, new Set(build.ignore || []));
    return wishlist([{ ...build, weapons }], state.data, state.man).entries[0];
  });
  const name = $("#plan-name")?.value.trim() || "Current plan";
  if (state.plan && $("#plan-name") && !entries.some(e => e.build.name === name &&

      e.build.text === $("#plan-text").value && JSON.stringify(e.build.options.stats) === JSON.stringify(state.plan.pri) &&
      JSON.stringify(e.build.options.archetypes) === JSON.stringify(state.plan.want) && e.plan.cls === state.plan.cls)) {
    entries.push({ build: { name: name + " (preview)" }, plan: state.plan });
  }
  const select = $("#farm-build"), previous = select.value;
  select.innerHTML = '<option value="">All builds</option>' + entries.map(({build}) =>
    `<option>${esc(build.name)}</option>`).join("");
  if (entries.some(e => e.build.name === previous)) select.value = previous;
  const selected = entries.filter(e => !select.value || e.build.name === select.value);
  const goals = [];
  const targets = farmItems(selected, state.data, state.man, goals)
    .filter(t => !$("#farm-armor").checked || t.cls !== "Weapon");
  const protection = auditProtection();
  const loadouts = select.value || !armorOverrideReady ? [] : protection.entries;
  const advice = distortionAdvice(goals, state.data.armor, loadouts, excludedArmorLoadouts,
    selected.filter(e => e.plan.rows.some(r => r.part === "armor" &&
      (r.matchedSet || r.targetHash || r.originalGoal || r.exoticGoal))).map(e => e.plan.clsName));
  const scope = select.value ? "Checking only the selected build." :
    "Checking wishlist, preview and owned armor in selected loadouts." +
    (!armorOverrideReady ? " Loadout selection unavailable." :
      (!protection.complete ? " Some loadout data is unavailable." : "") +
      (!protection.dim?.loadouts ? " Import a named DIM backup in Armor audit to include DIM builds." :
        " DIM backup from " + new Date(protection.dim.saved).toLocaleDateString() + "."));
  renderWeek(targets, advice, scope);
  if (!targets.length) {
    output.textContent = entries.length ? "No outstanding targets identified. Check incomplete guide drafts for missing requirements." :
      "Plan a build to preview targets. Save it to the wishlist to keep tracking it.";
    return;
  }
  const groups = new Map();
  for (const t of targets) {
    if (!groups.has(t.place)) groups.set(t.place, []);
    groups.get(t.place).push(t);
  }
  output.innerHTML = `<p>${targets.length} targets · ${groups.size} source groups</p>` +
    [...groups].map(([place, items]) => `<h3>${esc(place)}</h3><div class="farm-list">${items.map(t =>
      `<article><b>${esc(t.name)}</b> <span class="tag">${esc(t.why)}</span>
      <p>${esc(t.cls)} · ${esc(t.builds.join(" · "))}</p>
      ${t.want.length ? "<p>" + esc(t.want.join(t.cls === "Weapon" ? " + " : " or ")) + "</p>" : ""}
      <p class="muted">${esc(t.method)}</p></article>`).join("")}</div>`).join("");
}

function refreshWishes(next) {
  try {
    const raw = localStorage.getItem(wishKey);
    if (next && (!wishReady || raw !== wishRaw)) throw new Error("Wishlist changed in another tab. Reload first.");
    const list = next || JSON.parse(raw ?? "[]");
    const { uses, entries } = wishlist(list, state.data, state.man);
    const markup = entries.map(({build, pieces, plan}, i) =>
      `<details><summary>${esc(build.name)} · ${plan.clsName} · ${pieces.length} protected · ${build.guide ? "Guide draft" : plan.rows.filter(r => r.part === "armor" && r.status === "exact").length + "/5 armor matches"}</summary>
        ${plan.notes.filter(n => n.startsWith("Owned alternatives")).map(n => `<p>${esc(n)}</p>`).join("")}
        <p>${esc(plan.toGet.map(t => t.name + (t.src ? " · " + t.src : "")).join(", ") || "No specific farming targets listed.")}</p>
        <ul>${pieces.map(({item, reason}) => `<li>${esc(item.slot)} · ${nameCell(item)} · T${item.tier} ${esc(item.archetype)} · ${esc(item.where)} · ${esc(reason)}</li>`).join("")}</ul>
        <button data-open-wish="${i}">Open in planner</button>
        <button data-remove-wish="${i}">Remove from wishlist</button>
      </details>`).join("");
    if (next) localStorage.setItem(wishKey, JSON.stringify(list));
    wishRaw = next ? JSON.stringify(list) : raw;
    wishes = list;
    protectedBy = uses;
    $("#wish-list").innerHTML = markup || "<p>No saved builds yet.</p>";
    $("#wish-error").textContent = "";
    farmEntries = entries;
    wishReady = true;
    return true;
  } catch (err) {
    wishReady = false;
    $("#wish-error").textContent = "Could not verify wishlist. Armor export paused. " + err.message;
    $("#copy-search").disabled = true;
    return false;
  }
}

function saveWish() {
  const name = $("#plan-name").value.trim();
  if (!name || !state.plan) { $("#plan-msg").textContent = "Enter a build name."; return; }
  const existing = wishes.find(w => w.name.toLowerCase() === name.toLowerCase());
  if (existing && !confirm("Replace " + existing.name + " and refresh its protected copies?")) return;
  const { cls, pri, want, sub } = state.plan;
  const entry = { name, guide: state.guide, text: $("#plan-text").value, ignore: [...state.planIgnore],
    weapons: state.parsed.weapons, sets: state.parsed.sets, exotics: state.parsed.exotics,
    options: { cls, preferredId: preferredExotic(), sourceSubclass: state.source?.sourceSubclass, sourceArmor: state.source?.sourceArmor, stats: pri, archetypes: want }, subclass: sub.def?.hash,
    saved: [] };
  entry.saved = wantedRows(entry, state.plan).map(r => r.use.id);
  if (refreshWishes([...wishes.filter(w => w !== existing), entry])) {
    renderAudit();
    renderArmor();
    $("#plan-msg").textContent = `Saved. ${entry.saved.length} armor pieces protected for this build.`;
  }
}

const guides = [
  { name: "Buddy Warlock", id: "ZOsuo5HRaLc", share: "qdtp34q/Prismatic", cls: 2,
    text: "Prismatic Warlock\nGetaway Artist\nCODA\nCrystocrene\nNeedlestorm\nFeed the Void\nBleak Watcher\nStorm Grenade",
    note: "Community draft. Check CODA and Crystocrene against the video before saving." },
  ...["Prismatic Titan", "Berserker"].map((sub, i) => ({
    name: "Praxic Blade Titan · " + (i ? "Strand" : "Prismatic"), id: "qnErjJHa63U", share: i ? "c5wxs2i/Strand" : "emsh23i/Prismatic", cls: 0,
    text: sub + "\nPraxic Blade", note: "Weapon and subclass only. Add the armor from this version of the guide." })),
  { name: "Solar Warlock · Hard content", id: "G7YTmIWV7C4", share: "pjcx4hy/Dawn-Chorus-Skyburner", cls: 2,
    text: "Dawnblade\nDawn Chorus\nSkyburner's Oath", note: "Dawn Chorus and Skyburner’s Oath. Import to check armor sets." },
  ...["Neutral", "Neutral (Prometheus)", "Stack Prep", "DPS", "Merciless Swap", "Euphony Swap"].map((phase, i) => ({
    share: ["dvyhzcq/Dungeon", "qei5jma/Dungeon", "33hk2zy/Dungeon", "fxitzna/Dungeon"][i],
    name: "Solar Warlock · Solo dungeon · " + phase, id: "mWdC7gY2X4E", cls: 2,
    text: "Dawnblade" + (phase === "DPS" ? "\nWinter's Guile" : ""),
    note: "Dungeon links assigned in description order. Verify the phase before saving. Save phases under distinct names to preserve their gear." })),
];

function wireWishes() {
  $("#wish-list").addEventListener("click", e => {
    const { openWish, removeWish } = e.target.dataset;
    if (removeWish != null) {
      const w = wishes[removeWish];
      if (confirm("Remove " + w.name + " and release its protection?") &&
          refreshWishes(wishes.filter(x => x !== w))) {
        renderAudit();
        renderArmor();
      }
    }
    if (openWish == null) return;
    const w = wishes[openWish];
    if ($("#plan-text").value && $("#plan-text").value !== w.text && !confirm("Replace the current planner text with this saved build?")) return;
    clearPlanner();
    if (w.options.sourceArmor) state.source = { sourceSubclass: w.options.sourceSubclass, sourceArmor: w.options.sourceArmor, sets: w.sets, exotics: w.exotics };
    state.guide = w.guide;
    state.guideName = w.name;
    $("#plan-text").value = w.text;
    state.planIgnore = new Set(w.ignore);
    $("#plan-class").value = w.options.cls;
    planSelects().forEach((s, i) => s.value = w.options.stats[i] || "");
    archBoxes().forEach(b => b.checked = w.options.archetypes.includes(b.dataset.arch));
    runPlanner(false);
    if (w.subclass) {
      $("#plan-subclass").value = w.subclass;
      runPlanner(false);
    }
    setPlanName(w.name);
  });
  const select = $("#guide");
  select.innerHTML = guides.map((g, i) => `<option value="${i}">${esc(g.name)}</option>`).join("");
  function showGuide() {
    const g = guides[select.value];
    $("#guide-video").href = "https://www.youtube.com/watch?v=" + g.id;
    $("#guide-note").textContent = g.note;
    $("#share-link").hidden = $("#import-dim").hidden = !g.share;
    if (g.share) $("#share-link").href = "https://dim.gg/" + g.share;
    else $("#share-link").removeAttribute("href");
  }
  select.addEventListener("change", showGuide);
  showGuide();
  $("#import-dim").addEventListener("click", async () => {
    const g = guides[select.value];
    if (!g.share) return;
    const msg = $("#import-msg");
    msg.textContent = "Reading public DIM share…";
    $("#import-dim").disabled = select.disabled = true;
    try {
      const url = "https://api.destinyitemmanager.com/loadout_share?shareId=" + g.share.split("/")[0];
      const res = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error("DIM returned " + res.status);
      const source = readShare((await res.json()).loadout, state.man, g.cls);
      if ($("#plan-text").value && !confirm("Replace the planner text with " + g.name + "?")) {
        msg.textContent = "Import cancelled.";
        return;
      }
      clearPlanner();
      state.guide = g.id;
      state.guideName = "Llama — " + g.name;
      state.source = source;
      $("#plan-text").value = source.text;
      $("#plan-class").value = g.cls;
      runPlanner(false);
      msg.textContent = "Imported " + g.share + ". Check the five armor slots, then save to protect matches.";
    } catch (err) {
      msg.textContent = "Import failed. " + err.message + " Open the DIM share to check the gear.";
    } finally {
      $("#import-dim").disabled = select.disabled = false;
    }
  });
  $("#load-guide").addEventListener("click", () => {
    if ($("#plan-text").value && !confirm("Replace the current planner text with this draft?")) return;
    const g = guides[select.value];
    clearPlanner();
    state.guide = g.id;
    state.guideName = "Llama — " + g.name;
    $("#plan-text").value = g.text;
    $("#plan-class").value = g.cls;
    runPlanner(false);
    setPlanName("Llama — " + g.name);
  });
  function unlink() {
    if (state.source) $("#import-msg").textContent = "Manual matching active. Reimport to restore DIM slot matching.";
    state.source = null;
  }
  $("#plan-class").addEventListener("change", unlink);
  $("#plan-text").addEventListener("input", () => {
    unlink();
    state.guideName = $("#plan-name")?.value || state.guideName;
    state.plan = null;
    $("#plan-result").replaceChildren();

    $("#plan-found").replaceChildren();
  });
  window.addEventListener("storage", e => {
    if (state.data && (e.key === wishKey || e.key === null) && refreshWishes()) {
      renderAudit();
      renderArmor();
      if (!$("#tab-farm").hidden) renderFarm();
    }
    if (state.data && (e.key === wishKey || e.key === null) && !$("#tab-masterwork").hidden) showUpgrades();
  });
}

function setPlanName(name) {
  const field = $("#plan-name");
  if (!field) return;
  field.value = name;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function renderAudit() {
  const feedback = $("#audit-feedback");
  state.apicks = [];
  $("#copy-search").disabled = true;
  $("#copy-msg").textContent = "";
  try {
    drawAudit(feedback);
  } catch (err) {
    state.apicks = [];
    state.armorRows = [];
    selectedKeys.clear();
    $("#audit-actions").hidden = true;
    $("#copy-search").disabled = true;
    $("#audit-table").innerHTML = $("#audit-summary").innerHTML = "";
    feedback.textContent = "Audit paused. " + err.message;
    console.error(err);
  }
}

let week = null, snapshotKey, snapshotRaw;
const scope = () => week && $("#audit-scope").value;
const inScope = item => !scope() || week.fresh(item);
const snapshotCurrent = () => !snapshotKey || localStorage.getItem(snapshotKey) === snapshotRaw;

function preferredExotic() {
  return /^upgrade:([0-9]+)$/.exec(state.guide)?.[1];
}

function planUpgrade({item, rating}, guide) {
  if ($("#plan-text").value && !confirm("Replace the current planner text with this draft?")) return;
  $('[data-tab="planner"]').click();
  clearPlanner();
  const cls = {Warlock:2, Titan:0, Hunter:1}[item.cls];
  state.guide = "upgrade:" + item.id;
  state.guideName = item.name + " · " + guide.sub;
  $("#plan-text").value = [item.name, guide.superName, ...guide.weapons].join("\n");
  $("#plan-class").value = cls;
  planSelects().forEach((s,i) => s.value = STATS.find(([,n])=>n===rating.stats[i])?.[0] || "");
  runPlanner(false);
  const sub = subclassDefs(state.man, cls).find(d => ELEMENT_NAME[d.el] === guide.sub);
  if (sub) {
    $("#plan-subclass").value = sub.hash;
    runPlanner(false);
  }
  setPlanName(state.guideName);
}

function showUpgrades() {
  if ($("#weapon-upgrades").hidden) {
    renderMasterwork(state.data.armor, wishReady ? protectedBy : null, week, esc, nameCell, state.upgrades);
  } else {
    renderWeaponUpgrades(state.data.weapons, ranks, week, esc, nameCell, switches, state.man.plugs);
  }
}

function wireWeekly() {
  snapshotKey = "inventory_v1:" + wishKey;
  const select = $("#audit-scope"), error = $("#weekly-error");
  function restore() {
    week = null;
    error.textContent = "";
    try {
      snapshotRaw = localStorage.getItem(snapshotKey);
      week = weeklyInventory(state.data,JSON.parse(snapshotRaw));
    } catch (e) { error.textContent = e.message; }
    select.disabled = !week;
    $("#weekly-start").hidden = !week;
    if (!week) select.value = "";
    $("#audit-since").textContent = week
      ? `Since ${new Date(week.saved).toLocaleString()} · ${week.weapons} new weapons · ${week.armor} new armor`
      : "Complete your first audit to start tracking new gear.";
  }
  function redraw() {
    selectedKeys.clear();
    checkedRolls.clear();
    if ($("#tab-masterwork").hidden === false) showUpgrades();
    renderAudit(); renderWeaponAudit(); renderArmor(); renderWeapons();
  }
  select.onchange = redraw;
  $("#weekly-start").onclick = () => {
    if (!week) return;
    if ((selectedKeys.size || checkedRolls.size) && !confirm("Clear your current selections and open the weekly weapon review?")) return;
    select.value = "weekly";
    $("#rank-query").value = $("#rank-filter").value = "";
    queue = "dupe";
    for (const id of ["class","rarity","set","level"]) $("#audit-" + id).value = "";
    $("#audit-vault").checked = false;
    redraw();
    $('[data-tab="waudit"]').click();
  };
  $("#audit-complete").onclick = () => {
    try {
      const {armor,weapons} = state.data;
      if (!confirm(`Mark all ${weapons.length} weapons and ${armor.length} armor pieces loaded here as seen, including hidden items? This replaces the previous audit in this browser. No gear changes.`)) return;
      if (!snapshotCurrent()) {
        restore(); redraw();
        throw Error("Another tab saved an audit. Refresh your inventory before replacing it.");
      }
      localStorage.setItem(snapshotKey,JSON.stringify(auditSnapshot(state.data)));
      restore(); redraw();
    } catch (e) { error.textContent = e.message; }
  };
  window.addEventListener("storage", e => {
    if (!e.key || e.key === snapshotKey) { restore(); redraw(); }
  });
  restore();
  $("#weekly").hidden = false;
}

function armorDetail(a) {
  const badge = week?.fresh(a) ? " · New" : scope() === "weekly" ? " · Older" : "";
  const roll = !a.statsVerified ? "Unverified stats" : a.tier ? rollInfo(a).label : "";
  const stats = ARCH[a.archetype]?.join(" + ");
  return nameCell(a) + '<div>' + esc([a.tier ? "T"+a.tier : "Legacy", a.archetype, stats].filter(Boolean).join(" · ")) +
    (roll ? "<br>" + esc(roll) : "") +
    '</div><small>' + esc(a.where + badge + " · Power " + a.power + " · ID …" + a.id.slice(-6)) +
    '</small>' + (a.statsVerified ? '<details><summary>Base stats · ' + a.total + '</summary>' +
    esc(STATS.map(([h,n]) => n + " " + a.base[h]).join(" · ")) + '<br>Fully masterworked · ' +
    a.fullTotal + '</details>' : "");
}

// A loadout selection changes recommendations, not the final export safety net.
// The bookmark runs on DIM only. Read the open results, never DIM credentials or storage.
async function copyDimArmor() {
  try {
    const account=location.pathname.match(/^\/(\d{1,20})\/d2\/inventory\/?$/)?.[1];
    const search=document.querySelector('input[name="filter"]')?.value.trim().toLowerCase();
    const panel=document.querySelector('[role="dialog"].item-picker');
    const count=Number(panel?.querySelector("h1")?.textContent.trim().match(/^(\d+)\s+items?$/i)?.[1]);
    const ids=Array.from(panel?.querySelectorAll(".item[id]")||[],el=>el.id);
    if(location.origin!=="https://app.destinyitemmanager.com" || !account ||
       search!=="is:armor is:inloadout" || !count || count!==ids.length ||
       new Set(ids).size!==count || ids.some(id=>!/^[1-9]\d{0,19}$/.test(id)))
      throw Error("In DIM Inventory, search is:armor is:inloadout. Wait for results and open the item count, then try again.");
    const text=JSON.stringify({version:1,account,saved:Date.now(),count,ids});
    try { await navigator.clipboard.writeText(text); }
    catch { prompt("Copy this list and paste it into Sync DIM armor.",text);return; }
    alert("Copied "+count+" armor IDs. Paste into Sync DIM armor.");
  } catch(e) { alert(e.message); }
}

const dimArmorKey=()=>"dim_armor_matches_v1:"+wishKey;
function readDimArmor(raw) {
  if(raw==null)return null;
  const x=JSON.parse(raw);
  if(x?.version!==1 || x.account!==(state.profile?.destinyMembershipId||wishKey) ||
    !Number.isSafeInteger(x.saved)||x.saved<=0||x.saved>Date.now()+60000||
    !Array.isArray(x.ids)||!x.ids.length||x.ids.length>2000||x.ids.length!==x.count||
    new Set(x.ids).size!==x.count||x.ids.some(id=>typeof id!=="string"||!/^[1-9]\d{0,19}$/.test(id)))
    throw Error("Invalid or incomplete DIM armor list. Check your account and copy the full result again.");
  return {version:1,account:x.account,saved:x.saved,count:x.count,ids:x.ids};
}
function syncDimArmor() {
  const message=$("#dim-armor-message");
  try {
    const previous=state.armorProtection;
    if(state.demo || !previous || previous.matchRaw!==localStorage.getItem(dimArmorKey()))
      throw Error("Reload the inventory before syncing.");
    const next=readDimArmor($("#dim-armor-input").value);
    if(Date.now()-next.saved>15*60000 || next.saved<=(previous.matches?.saved||0))
      throw Error("Copy fresh results from DIM before syncing.");
    const owned=new Set(state.data.armor.map(a=>a.id));
    if(next.ids.some(id=>!owned.has(id)))throw Error("Unmatched armor. Refresh both inventories and copy again.");
    const removed=(previous.matches?.ids||[]).filter(id=>owned.has(id)&&!next.ids.includes(id));
    if(removed.length&&!confirm("Remove DIM search protection from "+removed.length+" pieces absent from these results? Other protections still apply."))return;
    localStorage.setItem(dimArmorKey(),JSON.stringify(next));
    selectedKeys.clear();
    $("#dim-armor-input").value="";
    renderAudit();
    message.textContent="Synced "+next.count+" DIM armor pieces. Review the updated counts.";
  } catch(e) { message.textContent=e.message+" Existing protections unchanged."; }
}

function armorRecommendation(p) {
  if(p.confidence==="protected" || p.loadoutBlocked)return "Keep this piece protected.";
  if(p.kind==="keep")return "Keep this roll.";
  if(p.override==="Discard" && p.kind==="candidate")return "Review before dismantling. Your manual decision bypassed replacement checks.";
  if(p.uniqueStats)return "Keep this roll for build flexibility until another Tier 5 piece covers all three stats.";
  if(p.kind==="misfit")return "Keep for now. Only discard if your builds cover this role.";
  if(p.keep && (p.kind==="candidate"||p.kind==="dupe"))return "Keep the listed replacement. Confirm this extra copy in DIM before dismantling.";
  if(p.kind==="oldexotic")return "Check your replacement or Rahool focusing options first.";
  return "Review before dismantling. Confirm you have a replacement for this slot.";
}

const armorDimKey=()=>"dim_loadouts_v1:"+wishKey;
const armorLoadoutCurrent=()=>!!state.armorProtection && state.armorProtection.dimReady &&
  localStorage.getItem(armorDimKey())===state.armorProtection.dimRaw &&
  localStorage.getItem(dimArmorKey())===state.armorProtection.matchRaw;
function auditProtection() {
  const dimRaw=localStorage.getItem(armorDimKey()), matchRaw=localStorage.getItem(dimArmorKey());
  let matches=null;
  let dim=null,dimReady=true;
  try{dim=readDimLoadouts(dimRaw,state.profile?.destinyMembershipId||wishKey);}catch{dimReady=false;}
  try{matches=readDimArmor(matchRaw);}catch{dimReady=false;}
  const {uses,allUses,complete,entries,legacy}=selectedArmorLoadouts(state.profile,dim,excludedArmorLoadouts);
  const all=new Map([...protectedBy].map(([id,reasons])=>[id,[...reasons]]));
  const add=(id,reasons)=>all.set(id,[...new Set([...(all.get(id)||[]),...reasons])]);
  for(const [id,reasons] of uses)add(id,reasons);
  for(const item of Object.values(state.loadout))if(item.cls)add(item.id,["Current tool loadout"]);
  // DIM's search includes both game and DIM-only builds. Named entries already
  // have their own selection rules and the full export safety index.
  for(const id of matches?.ids||[])if(!allUses.has(id)) {
    const reasons=["DIM loadout · confirmed by is:inloadout"];
    add(id,reasons);
    allUses.set(id,reasons);
  }
  return {all,complete:complete&&dimReady,allUses,entries,legacy,dim,dimRaw,dimReady,matches,matchRaw};
}
function renderArmorLoadouts(protection){
  const owned=new Map(state.data.armor.map(a=>[a.id,a]));
  const entries=protection.entries, active=entries.filter(l=>!excludedArmorLoadouts.has(l.key));
  $("#armor-loadout-summary").textContent=active.length+" of "+entries.length+" loadouts considered";
  $("#armor-loadout-list").innerHTML=entries.length?entries.map(l=>{
    const pieces=l.ids.map(id=>owned.get(id)).filter(Boolean), exotic=pieces.find(a=>a.exotic);
    const name=l.source==="In-game"&&exotic?l.name+" · "+exotic.name:l.name;
    return `<label class="armor-loadout-option"><input type="checkbox" data-audit-loadout="${esc(l.key)}" ${excludedArmorLoadouts.has(l.key)?"":"checked"} ${!armorOverrideReady||!protection.dimReady?"disabled":""}><span>${esc(name)}<small>${esc(l.source+" · "+l.cls+" · "+pieces.length+" owned armor")}</small></span></label>`;
  }).join(""):"No named loadouts available.";
  $("#armor-loadout-all").disabled=!armorOverrideReady||!protection.dimReady||active.length===entries.length;
  $("#armor-loadout-none").disabled=!armorOverrideReady||!protection.dimReady||!active.length;
  $("#armor-loadout-import").disabled=state.demo===true;
  $("#dim-armor-sync").disabled=state.demo===true;
  const snapshot=protection.matches;
  $("#dim-armor-status").textContent= !protection.dimReady ? "Loadout data unreadable. Refresh DIM protections before exporting." :
    snapshot ? "DIM armor · "+snapshot.count+" at last sync · "+new Date(snapshot.saved).toLocaleString()+
      (Date.now()-snapshot.saved>7*86400000?" · Over a week old. Refresh now.":" · Refresh after editing loadouts.") :
    "DIM armor search not synced. "+(protection.dim?"Using imported backup and in-game loadouts.":"Only in-game loadouts are available.");
  $("#audit-loadouts").textContent=(!protection.complete?"Loadout data incomplete; automatic archetype dismantle recommendations paused. ":"")+
    (protection.legacy?"Reimport DIM data backup to select named DIM loadouts; existing DIM armor stays protected.":protection.dim?"DIM backup imported "+new Date(protection.dim.saved).toLocaleString()+". Reimport after editing loadouts.":"Import a DIM data backup for individual DIM build names and selection.");
}
function weeklyGuideScore(armor) {
  const demand=new Map(), seen=new Set();
  if(state.man)for(const a of armor){
    const key=a.cls+"|"+a.name;
    if(!a.exotic||seen.has(key)||!["Warlock","Titan"].includes(a.cls)||!EXOTIC_FIT[a.name])continue;
    seen.add(key);
    const points=researchFor(a.name).points;
    if(points<15)continue;
    if(!demand.has(a.cls))demand.set(a.cls,new Map());
    for(const stat of EXOTIC_FIT[a.name]){
      const m=demand.get(a.cls);
      m.set(stat,Math.max(m.get(stat)||0,points));
    }
  }
  return a=>(ARCH[a.archetype]||[]).reduce((s,n,i)=>s+(demand.get(a.cls)?.get(n)||0)*(2-i),0);
}
function drawAudit(feedback) {
  const armor = state.data.armor;
  if(armorOverrideKey!=="armor_decisions_v1:"+wishKey)restoreArmorDecisions();
  const cls = $("#audit-class").value, rarity = $("#audit-rarity").value, set = $("#audit-set").value;
  const visible = a => (!cls || a.cls === cls) && (!set || a.set === set) &&
    (!$("#audit-vault").checked || a.where === "Vault") &&
    (!rarity || rarity === (a.exotic ? "Exotic" : "Legendary"));
  const protection=auditProtection();
  state.armorProtection=protection;
  const queues = armorQueues(armor, protection.all, $("#audit-focus").checked, visible, inScope,
    a => scope() === "weekly" && week.fresh(a), {builds:wishes,loadoutsVerified:protection.complete,
      raid:a=>Boolean(state.man&&isRaidArmor(a,state.man)),guideScore:weeklyGuideScore(armor),overrides:armorOverrides,playstyle:armorPlaystyle});
  renderArmorLoadouts(protection);
  for (const b of document.querySelectorAll("[data-queue]")) {
    b.setAttribute("aria-pressed", String(b.dataset.queue === queue));
    b.querySelector("b").textContent = wishReady ? queues[b.dataset.queue].length : "–";
  }
  const held = queue === "protected" || queue === "keep", exact = queue === "dupe", candidate = queue === "candidate";
  $("#audit-options").hidden = held || exact || candidate;
  $("#audit-rahool").hidden = !queues[queue].some(p => p.item.exotic);
  $("#asel-all").hidden = queue==="lower" || queue==="protected";
  $("#asel-all").textContent = candidate ? "Select visible candidates" : exact ? "Select exact duplicates" : "Select visible";
  $("#audit-refarm").hidden = queue !== "misfit";
  $("#audit-instructions").textContent = {
    dupe: "Compare each row with its own keeper. Tier, archetype, base stats and tuning match. Select the extra copies you want to check in DIM.",
    lower: "Review Tier 1–3 legendaries and legacy exotics individually. Keep unique build options. Confirm a replacement or check Rahool before giving up an exotic.",
    candidate: "Select candidates and copy to DIM. Manual discards may have no replacement. Check the DIM results before tagging Junk.",
    misfit: "Unique Stat Combination flags a Tier 5 roll whose three stats are missing from Keep and Protected for that class and slot, across all sets. Keep it for flexibility or choose Discard to override.",
    keep: "Retained rolls cover a useful stat profile, build, PvP role, hard-to-farm option or unique set slot. Manual decisions can override recommendations.",
    protected: "Read only. Locked, equipped, masterworked, saved-build and known loadout armor stays out of cleanup. DIM also excludes its own loadout items."
  }[queue];
  const level = $("#audit-options").hidden ? "" : $("#audit-level").value;
  const rows = wishReady ? queues[queue].filter(p => !level || p.confidence === level) : [];
  rows.sort((a,b) => Number(a.confidence === "manual") - Number(b.confidence === "manual") ||
    a.item.cls.localeCompare(b.item.cls) || a.item.name.localeCompare(b.item.name));
  state.armorRows=rows;
  for(const p of rows)if(!held&&protection.allUses.has(p.item.id)&&!protection.all.has(p.item.id)){
    p.loadoutBlocked=true;p.why+=" Still assigned to "+protection.allUses.get(p.item.id).join(", ")+"; remove from that loadout before exporting to DIM.";
  }
  state.apicks = armorOverrideReady ? rows.filter(armorSelectable) : [];
  $("#audit-actions").hidden = !state.apicks.length;
  const keys = new Set(state.apicks.map(reviewKey));
  for (const key of selectedKeys) if (!keys.has(key)) selectedKeys.delete(key);
  const verified = armor.filter(a => a.statsVerified).length;

  const missing = armor.filter(a => a.statsVerified && a.tier === 5 && !a.tuning).length;
  feedback.textContent = !wishReady ? "Audit paused until wishlist protection is verified." :
    !verified && armor.length && !held ? "Audit paused. No verified stats." :
    rows.length ? rows.length + " shown" + (level ? " of " + queues[queue].length : "") +
      (held ? "" : " · Refresh DIM before pasting. Locked, equipped, masterworked and loadout items are excluded from the search.") :
    level && queues[queue].length ? "No matches for this decision. Choose All decisions." :
    exact && !queues.lower.length && !queues.candidate.length && !cls && !set && !rarity && !$("#audit-vault").checked ?
    "No routine cleanup candidates found in this scope. You can stop here." :
    "No matches in this view. " + (scope() ? "Switch to All gear for a full vault review." :
      cls || set || rarity || $("#audit-vault").checked ? "Reset filters to see more." :
      exact ? "Next, check lower tiers and legendary dismantle candidates." : "You can stop here.");
  const issues = new Map();
  for (const a of armor) if (a.statIssue) issues.set(a.statIssue, (issues.get(a.statIssue) || 0) + 1);
  $("#wish-held").innerHTML = '<p>Full inventory · ' + verified + ' of ' + armor.length +
    ' rolls verified · ' + missing + ' Tier 5 pieces without tuning data · ' + protectedBy.size +
    ' wishlist pieces protected. <button id="review-wishes">Check saved builds</button></p>' +
    [...issues].map(([reason,n]) => '<details><summary>' + n + ' skipped · ' + esc(reason) + '</summary>' +
      armor.filter(a => a.statIssue === reason).slice(0,2).map(a => '<p>' + esc(a.name) + ' · ' +
        esc(a.statDetail) + '</p>').join("") + '</details>').join("");
  if (queue === "misfit") renderRefarm();
  renderAuditSummary();
  if (!rows.length) { $("#audit-table").innerHTML = ""; return; }
  table($("#audit-table"), [
    ...(!state.apicks.length ? [] : [{ key:"sel", label:"Select", sort:p => Number(selectedKeys.has(reviewKey(p))),
      html:p => !armorSelectable(p) ? (p.loadoutBlocked ? '<small>In loadout</small>' : "—") : '<input type="checkbox" class="asel" data-id="' + esc(p.item.id) +
        '" aria-label="Select ' + esc(p.item.name) + ' ' + esc(p.item.id.slice(-6)) + '"' +
        (selectedKeys.has(reviewKey(p)) ? " checked" : "") + '>' }]),
    {key:"cls", label:"Class / slot", sort:p => p.item.cls + p.item.slot,
      html:p => esc(p.item.cls) + "<br>" + esc(p.item.slot)},
    {key:"name", label:queue === "protected" ? "Protected item" : queue === "keep" ? "Keep this roll" : candidate ? "Dismantle candidate" : "Review this copy", sort:p => p.item.name, html:p => armorDetail(p.item)},
    ...(rows.some(p => p.keep) ? [{key:"replacement",label:exact || candidate ? "Keep this copy" : "Compare with",
      sort:p => p.keep?.name || "", html:p => p.keep ? armorDetail(p.keep) : p.override==="Discard" ? "Manual discard. No replacement compared." : "No specific replacement identified."}] : []),
    {key:"decision",label:"Decision",sort:p=>p.override||"Automatic",html:p=>{
      if(!armorOverrideReady||p.confidence==="protected"&&!p.override)return "—";
      return '<div class="armor-decision-cell"><select data-armor-decision="'+esc(p.item.id)+'" aria-label="Decision for '+esc(p.item.name)+'">'+
        ["Automatic",...armorChoices].map(c=>'<option '+(c===(p.override||"Automatic")?"selected ":"")+(c!=="Automatic"&&!armorEditable(p,c)?"disabled ":"")+'>'+c+'</option>').join("")+'</select></div>';
    }},
    {key:"why", label:queue === "protected" ? "Protected by" : "Why it's here", sort:p => p.confidence + p.why,
      html:p => (queue === "protected" ? esc(p.why) : '<strong class="' + p.confidence + '">' +
        esc(confidenceText[p.confidence]) + '</strong><br>' + esc(p.why)) +
        '<br><strong>Recommendation</strong> · ' + esc(armorRecommendation(p))}
  ], rows, "audit");
}

let ranks = null, rankKey, rankRaw = null;
let minimum = "A";
let overrides = new Map(), overrideRaw = null, overrideReady = false;
let dimLoadouts = null, dimLoadoutRaw = null;
function weaponLoadoutProtection() {
  const {uses,complete} = armorLoadoutProtection(state.profile);
  const add = (id,label) => uses.set(id,[...new Set([...(uses.get(id)||[]),label])]);
  for (const id of dimLoadouts?.ids || []) add(id,"DIM saved loadout");
  for (const item of Object.values(state.loadout)) if (!item.cls) add(item.id,"Current tool loadout");
  return {uses,complete};
}
let guardEnabled = true, disabledPairs = new Set();
const pairName = pair => pair.join(" + ");
const currentAudit = () => auditRolls(state.data.weapons, ranks, minimum,
  guardEnabled ? reviewPairs.filter(p => !disabledPairs.has(pairName(p))) : [], Date.now(), overrides, weaponLoadoutProtection().uses);
const auditDecision = w => decision(w,ranks,Date.now(),minimum,weaponLoadoutProtection().uses);
const checkedRolls = new Set();
const rankBadge = g => g ? `<span class="grade g-${g[0]}">${esc(g)}</span>` : "–";
const rankColumns = (get = row => row) => [
  ...["current","best"].map(key => ({
    key, label: key === "current" ? "light.gg current" : "light.gg best",
    html: row => rankBadge(get(row).r?.[key]),
    sort: row => rankOrder.indexOf(get(row).r?.[key]) < 0 ? 99 : rankOrder.indexOf(get(row).r[key])
  })),
  ...["pve","pvp"].map(key => ({
    key, label: key === "pve" ? "Voltron PvE" : "Voltron PvP",
    sort: row => GRADES.indexOf(get(row).item[key]?.grade || ""),
    html: row => {
      const m = get(row).item[key];
      return rankBadge(m?.grade) + (m?.roll && m.grade !== "F" ?
        `<div class="perks">Suggested pair · ${esc(m.roll.join(" + "))}</div>` : "");
    }
  }))
];
function switches(row) {
  const plug = id => state.man.plugs[id]?.n || "Perk #" + id;
  return (row.r?.changes || []).map(([a,b]) => esc(plug(a)) + " → " + esc(plug(b))).join("<br>") || "–";
}
function weaponView() {
  const all = currentAudit();
  const scoped = all.filter(row => inScope(row.item) || (scope() === "weekly" && (week.affected(row) || row.override === "Discard" || row.override === "Review")));
  const status = $("#rank-filter").value, query = $("#rank-query").value.trim().toLowerCase();
  const rows = scoped.filter(({item:w,status:s,pairReview,tierReview,r}) =>
    (!status || status === s || (status === "Perk review" && pairReview) || (status === "Tier 5 review" && tierReview) || (status === "Voltron B/F" && ["B","F"].includes(w.grade)) ||
     (status === "Unverified ranks" && !r) || (status === "Duplicates" && w.dupe)) &&
    [w.name,w.id,w.type,...w.perks,...w.alt].join(" ").toLowerCase().includes(query));
  return {all,scoped,rows,optim:scoped.filter(x => x.optim)};
}
function renderWeaponAudit() {
  const policy = rankPolicy(minimum);
  $("#rank-policy").textContent = [
    "Keep " + policy.keep + " or higher",
    policy.review && "Review " + policy.review,
    policy.candidate ? "Dismantle candidates " + policy.candidate + " or lower" : "No grade-based dismantle candidates",
    "S/S+ copy supersedes lower ranks across inventory (Tier 5 safeguard applies)"
  ].filter(Boolean).join(" · ");
  $("#optimize-minimum").textContent = minimum;
  const {all,scoped,rows,optim} = weaponView();
  const protection = weaponLoadoutProtection();
  const loadoutCount = all.filter(x=>protection.uses.has(x.item.id)).length;
  $("#weapon-loadouts").textContent = (protection.complete ? "In-game loadouts checked" : "In-game loadouts unavailable") +
    " · " + loadoutCount + " owned weapons in known loadouts. " +
    (dimLoadouts ? dimLoadouts.count + " DIM loadouts imported " + new Date(dimLoadouts.saved).toLocaleString() + ". Reimport after editing DIM loadouts." :
      "No DIM backup imported. DIM-only loadouts are still excluded by the final DIM search.");
  $("#pair-count").textContent = guardEnabled ? "· " + scoped.filter(x => x.pairReview).length + " moved to Review" : "";
  $("#tier-review-count").textContent = scoped.filter(x => x.tierReview).length + " moved to Review by Tier 5 safeguard";
  const count = key => scoped.filter(x => x.status === key).length;
  $("#waudit-summary").innerHTML = ["Candidate","Review","Optimize","Keep","Protected"].map(k =>
    `<div><b>${count(k)}</b>${k}</div>`).join("");
  const verified = all.filter(x => x.r).length;
  const unverified = all.length - verified;
  const unprotected = all.filter(x => !x.r && x.status !== "Protected").length;
  $("#rank-coverage").textContent = verified + "/" + all.length + " verified (" + (all.length ? Math.round(100 * verified / all.length) : 0) + "%) · " + unverified + " unverified (" + unprotected + " unprotected). Unverified rolls excluded from dismantle searches.";
  $("#rank-state").textContent = ranks ?
    ranks.total + " imported · " + new Date(ranks.start).toLocaleString() + " · " + Math.max(0,ranks.total - verified) + " imported rows not currently verified" :
    "No current ranks. Import a fresh export before cleanup.";
  $("#rank-clear").disabled = !rankRaw;
  const identity = {key:"name",label:"Weapon",sort:x => x.item.name,html:({item:w}) =>
    nameCell(w) + (week?.fresh(w) ? " · New" : scope() === "weekly" ? " · Older copy" : "") +
    `<div class="perks">Tier ${w.tier} · ${esc(w.where)} · …${esc(w.id.slice(-5))}</div>`};
  const action = {key:"status",label:"Decision",html:x =>
    `<b>${x.status}</b><div class="perks">${esc(x.reason)}${x.item.dupe ? " · Matching copy" : ""}</div>`};
  const editable = x => overrideReady && (x.status !== "Protected" || x.override);
  const manual = {...action,html:x => action.html(x) + (editable(x) ?
    `<select aria-label="Decision for ${esc(x.item.name)}" data-decision="${esc(x.item.id)}">
      ${["Automatic",...manualDecisions].map(choice =>
        `<option value="${choice}" ${(x.override || "Automatic") === choice ? "selected" : ""}
          ${choice !== (x.override || "Automatic") && choice !== "Automatic" && !canOverride(x,choice) ? "disabled" : ""}>${choice}</option>`).join("")}
    </select>` : "")};
  const change = {key:"changes",label:"Perk changes",html:switches,sort:switches};
  table($("#waudit-table"),[
    {key:"select",label:"DIM",sort:x => Number(checkedRolls.has(x.item.id)),html:x =>
      editable(x) ? `<input type="checkbox" aria-label="Select ${esc(x.item.name)}" ${x.status === "Candidate" ? "data-roll" : "data-override-roll"}="${esc(x.item.id)}" ${checkedRolls.has(x.item.id) ? "checked" : ""}>` : "–"},
    identity,manual,...rankColumns(),change,
    {key:"perks",label:"Equipped perks",html:x=>esc(x.item.perks.join(" · ")),sort:x=>x.item.perks.join()}
  ],rows,"waudit");
  $("#wsel-all").disabled = !overrideReady || !rows.some(x => x.status === "Candidate");
  $("#wsel-visible").disabled = !rows.some(editable);
  for (const [id,label,list] of [["wcopy-lock","Lock",rows.filter(x=>x.status==="Keep")],
    ["wcopy-optimize","Optimize",rows.filter(x=>x.optim)],["opt-copy","Optimize",optim]]) {
    $("#"+id).disabled = !list.length;
    $("#"+id).textContent = `Copy DIM · ${label} (${list.length})`;
  }
  $("#opt-msg").textContent = "";
  table($("#optimize-table"),[identity,...rankColumns().slice(0,2),change,action],optim,"optimize");
  if (!optim.length) $("#optimize-table").textContent = ranks ?
    "No matched rolls cross the minimum keep grade." : "Import light.gg ranks in Weapon audit to see recommended switches.";
  renderWeaponSummary(rows);
}
function renderWeaponSummary(rows = weaponView().rows) {
  const selected = rows.filter(x => checkedRolls.has(x.item.id));
  const candidates = selected.filter(x => x.status === "Candidate").length;
  $("#wcopy-search").disabled = !overrideReady || !candidates || candidates !== checkedRolls.size;
  $("#wcopy-msg").textContent = selected.length + " selected · " + candidates + " dismantle candidates";
  $("#wsel-none").disabled = !selected.length;
  $("#move-weapon-audit").disabled = !selected.length;
  for (const choice of ["Keep","Review","Discard","Automatic"]) {
    const button = $("#wdecision-" + choice.toLowerCase());
    const eligible = selected.filter(x => canOverride(x,choice) || (choice === "Automatic" && x.status !== "Protected")).length;
    button.disabled = !overrideReady || !selected.length || selected.length !== checkedRolls.size ||
      (choice === "Discard" ? !eligible : eligible !== selected.length);
    if (choice === "Discard") {
      button.textContent = selected.length && eligible !== selected.length ? "Discard (" + eligible + " of " + selected.length + ")" : "Discard";
      button.title = "Only verified, unprotected weapons can be discarded. Ineligible selections stay unchanged.";
    }
  }
}
function wireRanks() {
  rankKey = "lightgg_v1:" + wishKey;
  const minKey = "minimum:" + rankKey;
  const pairKey = "pairs:" + rankKey;
  const overrideKey = "decisions_v1:" + rankKey;
  const dimLoadoutKey = "dim_loadouts_v1:" + wishKey;
  const account = state.profile?.destinyMembershipId || wishKey;
  const guard = $("#pair-guard"), options = $("#pair-options");
  let pairRaw;
  function showPairs() {
    guard.checked = guardEnabled;
    options.innerHTML = reviewPairs.map(pair => {
      const name = pairName(pair);

      return `<label><input type="checkbox" data-pair="${esc(name)}" ${disabledPairs.has(name) ? "" : "checked"} ${guardEnabled ? "" : "disabled"}> ${esc(name)}</label>`;
    }).join("");
  }
  const select = $("#rank-minimum");
  select.innerHTML = rankOrder.map(g=>`<option value="${g}">${g}</option>`).join("");
  const savedMinimum = () => rankPolicy(localStorage.getItem(minKey)).keep;
  const err = $("#rank-error");
  function restore() {
    checkedRolls.clear();
    ranks = null;
    err.textContent = "";
    select.value = minimum = "A";
    guardEnabled = true;
    disabledPairs = new Set();
    try {
      pairRaw = localStorage.getItem(pairKey);
      const settings = JSON.parse(pairRaw || "{}");
      disabledPairs = new Set(settings.disabled || []);
      guardEnabled = settings.enabled !== false;
      select.value = minimum = savedMinimum();
      rankRaw = localStorage.getItem(rankKey);
      if (rankRaw) ranks = readRanks(rankRaw,state.data.weapons);
    } catch (e) { err.textContent = e.message; }
    overrides = new Map();
    overrideReady = false;
    dimLoadouts = null;
    try {
      dimLoadoutRaw = localStorage.getItem(dimLoadoutKey);
      dimLoadouts = readDimLoadouts(dimLoadoutRaw,account);
      overrideRaw = localStorage.getItem(overrideKey);
      overrides = readOverrides(overrideRaw);
      overrideReady = true;
    } catch (e) { err.textContent = "Saved decisions or loadout protections unavailable. Dismantle export paused. " + e.message; }
    $("#dim-loadout-file").disabled = state.demo === true;
    $("#dim-loadout-clear").disabled = dimLoadoutRaw == null;
    showPairs();
    $("#rank-help").open = !ranks;
  }
  restore();
  const refresh = () => {
    const previousDim=dimLoadoutRaw;
    restore(); renderWeaponAudit(); renderWeapons();
    if (previousDim!==dimLoadoutRaw && wishReady && state.data?.armor) {selectedKeys.clear();renderAudit();}
    if ($("#tab-masterwork").hidden === false) showUpgrades();
  };
  select.onchange = () => {
    const next = rankPolicy(select.value).keep;
    try {
      if (next === "A") localStorage.removeItem(minKey);
      else localStorage.setItem(minKey,next);
      refresh();
    } catch (e) {
      select.value = minimum;
      err.textContent = "Could not save minimum grade. " + e.message;
    }
  };
  guard.onchange = options.onchange = e => {
    const disabled = new Set(disabledPairs);
    const name = e.target.dataset.pair;
    if (name) e.target.checked ? disabled.delete(name) : disabled.add(name);
    try {
      if (localStorage.getItem(pairKey) !== pairRaw) {
        refresh();
        throw Error("Settings changed in another tab. Review again.");
      }
      if (guard.checked && !disabled.size) localStorage.removeItem(pairKey);
      else localStorage.setItem(pairKey,JSON.stringify({enabled:guard.checked,disabled:[...disabled]}));
      refresh();
    } catch (e) { showPairs(); err.textContent = e.message; }
  };
  window.addEventListener("storage", e => { if (!e.key || [rankKey,minKey,pairKey,overrideKey,dimLoadoutKey].includes(e.key)) refresh(); });
  $("#dim-loadout-file").onchange = $("#armor-loadout-import").onchange = async e => {
    const file = e.target.files[0];
    if (!file || state.demo === true) return;
    e.target.value = "";
    try {
      if (file.size > 10000000) throw Error("DIM backup too large.");
      const next = importDimLoadouts(await file.text(),account);
      readDimLoadouts(JSON.stringify(next),account);
      if (localStorage.getItem(dimLoadoutKey) !== dimLoadoutRaw) throw Error("Loadouts changed in another tab. Reload first.");
      localStorage.setItem(dimLoadoutKey,JSON.stringify(next));
      refresh();
      $("#armor-loadout-message").textContent="DIM loadouts imported.";
    } catch (ex) { err.textContent = ex.message + " Import skipped. Existing loadout protections unchanged."; $("#armor-loadout-message").textContent=err.textContent; }
  };
  $("#dim-loadout-clear").onclick = () => {
    if (!confirm("Remove the imported DIM loadout protections? DIM's final search will still exclude its saved loadouts.")) return;
    if (localStorage.getItem(dimLoadoutKey) !== dimLoadoutRaw) { refresh(); return; }
    localStorage.removeItem(dimLoadoutKey); refresh();
  };
  setInterval(() => { if (ranks && Date.now() - ranks.start >= lifetime) refresh(); },60000);
  const link = $("#rank-link");
  link.href = "javascript:" + encodeURIComponent("(" + exportRanks.toString() + ")()");
  link.onclick = e => { e.preventDefault(); err.textContent = "Drag this link to bookmarks, then use the bookmark on light.gg."; };
  $("#rank-file").onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = "";
    try {
      if (file.size > 4000000) throw Error("File too large.");
      const raw = await file.text();
      const parsed = readRanks(raw,state.data.weapons);
      if (ranks && parsed.start < ranks.start) throw Error("This file is older than your saved ranks.");
      if (localStorage.getItem(rankKey) !== rankRaw) throw Error("Ranks changed in another tab. Reload first.");
      localStorage.setItem(rankKey,raw);
      refresh();
    } catch (ex) { err.textContent = ex.message + " Import skipped. Existing ranks unchanged."; }
  };
  $("#rank-clear").onclick = () => { localStorage.removeItem(rankKey); refresh(); };
  $("#rank-back").onclick = () => $('[data-tab="waudit"]').click();
  for (const id of ["#rank-filter","#rank-query"]) $(id).oninput = () => {
    checkedRolls.clear();
    renderWeaponAudit();
  };
  function changeDecisions(ids, choice, all = false, bulk = false) {
    try {
      if (!overrideReady || localStorage.getItem(overrideKey) !== overrideRaw ||
          !snapshotCurrent() || localStorage.getItem(rankKey) !== rankRaw ||
          savedMinimum() !== minimum || localStorage.getItem(pairKey) !== pairRaw ||
          localStorage.getItem(dimLoadoutKey) !== dimLoadoutRaw) {
        refresh();
        throw Error("Decisions or inventory coverage changed. Review again.");
      }
      const rows = (all ? currentAudit() : weaponView().rows).filter(x => ids.includes(x.item.id));
      const eligible = rows.filter(x => canOverride(x,choice) || (choice === "Automatic" && x.status !== "Protected"));
      const partialDiscard = bulk && choice === "Discard";
      if (!ids.length || rows.length !== ids.length || !eligible.length ||
          (!partialDiscard && eligible.length !== rows.length))
        throw Error("Some selected weapons cannot use this decision. Review the protections and ranks.");
      const next = new Map(overrides);
      for (const {item:{id}} of eligible) choice === "Automatic" ? next.delete(id) : next.set(id,choice);
      const raw = JSON.stringify({version:1,entries:[...next]});
      readOverrides(raw);
      if (next.size) localStorage.setItem(overrideKey,raw);
      else localStorage.removeItem(overrideKey);
      overrideRaw = next.size ? raw : null;
      overrides = next;
      checkedRolls.clear();
      renderWeaponAudit(); renderWeapons();
      err.textContent = "";
      const skipped = rows.length - eligible.length;
      $("#wcopy-msg").textContent = choice + " · " + eligible.length + " weapon decision(s) saved." +
        (skipped ? " " + skipped + " skipped (unverified or protected)." : "");
      return true;
    } catch (e) {
      renderWeaponAudit();
      err.textContent = e.message;
      return false;
    }
  }
  state.changeDecisions = changeDecisions;
  $("#waudit-table").onchange = e => {
    if (e.target.dataset.decision) {
      changeDecisions([e.target.dataset.decision], e.target.value);
      return;
    }
    const id = e.target.dataset.roll || e.target.dataset.overrideRoll;
    if (!id) return;
    if (e.target.checked) checkedRolls.add(id);
    else checkedRolls.delete(id);
    renderWeaponSummary();
  };
  $("#wsel-visible").onclick = () => {
    checkedRolls.clear();
    for (const x of weaponView().rows) if (overrideReady && (x.status !== "Protected" || x.override)) checkedRolls.add(x.item.id);
    renderWeaponAudit();
  };
  for (const choice of ["Keep","Review","Discard","Automatic"])
    $("#wdecision-" + choice.toLowerCase()).onclick = () => changeDecisions([...checkedRolls],choice,false,true);
  $("#wsel-none").onclick = () => { checkedRolls.clear(); renderWeaponAudit(); };
  $("#wsel-all").onclick = () => {
    checkedRolls.clear();
    for (const x of weaponView().rows) if (x.status === "Candidate") checkedRolls.add(x.item.id);
    renderWeaponAudit();
  };
  const copyBatch = (action, optimizeTab = false) => async () => {
    const msg = $(optimizeTab ? "#opt-msg" : "#wcopy-msg");
    try {
      const {rows,optim} = weaponView();
      const dismantle = action === "Dismantle";
      const ids = (optimizeTab ? optim : rows).filter(x => dismantle ?
        checkedRolls.has(x.item.id) && x.status === "Candidate" :
        action === "Lock" ? x.status === "Keep" : x.optim).map(x => x.item.id);
      if (!ids.length || (dismantle && ids.length !== checkedRolls.size) ||
          !snapshotCurrent() || localStorage.getItem(rankKey) !== rankRaw ||
          savedMinimum() !== minimum || localStorage.getItem(pairKey) !== pairRaw ||
          !overrideReady || localStorage.getItem(overrideKey) !== overrideRaw ||
          localStorage.getItem(dimLoadoutKey) !== dimLoadoutRaw) {
        refresh();
        throw Error("Selection or coverage changed. Review again.");
      }
      const search = dismantle ? armorSearch(ids) : (action === "Lock" ? "is:unlocked " : "") + dimSearch(ids);
      await navigator.clipboard.writeText(search);
      msg.textContent = action + " · Copied " + ids.length + " IDs. Review in DIM.";
    } catch (e) { msg.textContent = err.textContent = e.message; }
  };
  $("#wcopy-search").onclick = copyBatch("Dismantle");
  $("#wcopy-lock").onclick = copyBatch("Lock");
  $("#wcopy-optimize").onclick = copyBatch("Optimize");
  $("#opt-copy").onclick = copyBatch("Optimize",true);
}

// ---- Build planner ------------------------------------------------------------------
const PLAN_KEY = "planner_text";
const statusText = { exact: "Match", close: "Close", missing: "Missing", alt: "Alternative" };
const planSelects = () => [...document.querySelectorAll(".plan-stat")];

function fillPlanSelects() {
  const opts = `<option value="">—</option>` + STATS.map(([h, n]) => `<option value="${h}">${n}</option>`).join("");
  planSelects().forEach((s) => (s.innerHTML = opts));
}

const archBoxes = () => [...document.querySelectorAll("#plan-arch [data-arch]")];
function fillPlanArchetypes() { // needs the item data, so runs after it loads
  $("#plan-arch").insertAdjacentHTML("beforeend", archetypeNames(state.man).map((n) =>
    `<label><input type="checkbox" data-arch="${esc(n)}"> ${esc(n)}</label>`).join("") +
    ` <button id="plan-arch-none">Any archetype</button>`);
}

function clearPlanner() {
  state.source = null;
  $("#import-msg").textContent = "";
  state.guide = null;
  state.guideName = "";
  $("#plan-text").value = "";
  localStorage.removeItem(PLAN_KEY);
  state.planIgnore = new Set();
  state.plan = null;
  state.planUrl = "";
  $("#plan-class").value = "";
  $("#plan-subclass").innerHTML = `<option value="">Detect</option>`;
  planSelects().forEach((s) => (s.value = ""));
  archBoxes().forEach((b) => (b.checked = false));
  $("#plan-found").innerHTML = "";
  $("#plan-result").innerHTML = "";
  $("#plan-text").focus();
}

// Read the text box, then plan. fromText: a new paste, so take the class, subclass and stats it names.
function runPlanner(fromText) {
  const text = $("#plan-text").value;
  if (!state.guide) localStorage.setItem(PLAN_KEY, text);
  if (!text.trim()) { $("#plan-found").innerHTML = ""; $("#plan-result").innerHTML = ""; return; }
  state.idx ||= buildIndex(state.man);
  if (fromText) state.planIgnore = new Set();
  const b = readBuild(text, state.idx, state.man, state.planIgnore);
  if (state.source) {
    b.sets = state.source.sets;
    b.exotics = state.source.exotics;
  }
  if (fromText) {

    if (!state.guide) {
      $("#plan-class").value = "";
      $("#plan-subclass").value = "";
    }
    planSelects().forEach((s, i) => (s.value = b.stats[i] || ""));
    archBoxes().forEach((x) => (x.checked = b.archetypes.includes(x.dataset.arch)));
  }
  const cls = $("#plan-class").value !== "" ? +$("#plan-class").value : guessClass(b, state.man);
  // Subclass list for the chosen class.
  const defs = cls == null ? [] : subclassDefs(state.man, cls);
  const keep = $("#plan-subclass").value;
  $("#plan-subclass").innerHTML = `<option value="">Detect</option>` +
    defs.map((d) => `<option value="${d.hash}">${esc(d.name)} (${ELEMENT_NAME[d.el] || d.el})</option>`).join("");
  $("#plan-subclass").value = defs.some((d) => String(d.hash) === keep) ? keep : "";
  renderFound(b);
  if (cls == null) {
    $("#plan-result").innerHTML = `<p class="error">Couldn't tell which class this build is for. Pick one above.</p>`;
    return;
  }
  const subclass = keep && defs.find((d) => String(d.hash) === keep) ||
    defs.find(d => d.hash === state.source?.sourceSubclass?.hash) || guessSubclass(b, state.man, cls);
  const stats = planSelects().map((s) => +s.value || null);
  const archetypes = archBoxes().filter((x) => x.checked).map((x) => x.dataset.arch);
  state.parsed = b;
  state.plan = planBuild(b, state.data, state.man, { cls, subclass, stats, archetypes, preferredId: preferredExotic(), sourceSubclass: state.source?.sourceSubclass, sourceArmor: state.source?.sourceArmor });
  renderPlan(state.plan);
}

function renderFound(b) {
  const chip = (kind, name, extra = "", key = norm(name)) => `<span class="chip"><i>${esc(KIND_LABEL[kind] || kind)}:</i> ${esc(name)}${extra}` +
    ` <button data-ignore="${esc(key)}" title="Ignore this">×</button></span>`;
  const parts = [
    ...b.subclasses.map((x) => chip("subclass", x.name)),
    ...b.abilities.map((x) => chip(x.kind, x.name)),
    ...b.exotics.map((x) => chip("exotic", x.name)),
    ...b.sets.map((x) => chip("set", x.name, "", x.key)),
    ...b.weapons.map((x) => chip("weapon", x.name, x.perks.length ? ` <i>(${esc(x.perks.join(" + "))})</i>` : "")),
  ];
  const ignored = state.planIgnore.size ? ` <button id="plan-unignore">Show ${state.planIgnore.size} ignored</button>` : "";
  $("#plan-found").innerHTML = parts.length
    ? `<p class="muted">Recognized in your paste (× to ignore a wrong match):${ignored}</p><div class="chips">${parts.join("")}</div>`
    : `<p class="error">Nothing in the text matched an item, weapon, perk or ability name.${ignored}</p>`;
}

function renderPlan(p) {
  const st = (s) => `<span class="st st-${s}">${statusText[s]}</span>`;
  const useCell = (r) => (r.use ? nameCell(r.use) + (r.part === "weapon" && r.use.grade ? " " + gradeBadge(r.use.grade) : "") +
    (r.use.where ? ` <span class="muted">· ${esc(r.use.where)}</span>` : "") : `<span class="muted">—</span>`);
  const statusCell = (r) => `<td>${st(r.status)}${r.note ? ` <span class="perks">${esc(r.note)}</span>` : ""}</td>`;
  // Armor: archetype and base stats per piece, the stat priority marked 1/2/3, and a totals row.
  const rank = (h) => p.pri.indexOf(h);
  const statHead = STATS.map(([h, n]) => `<th class="num${rank(h) >= 0 ? " pri" : ""}" title="${esc(n)}">${esc(n.slice(0, 3))}` +
    (rank(h) >= 0 ? `<sup>${rank(h) + 1}</sup>` : "") + `</th>`).join("");
  const statCells = (a) => STATS.map(([h]) => `<td class="num${rank(h) >= 0 ? " pri" : ""}">${a ? pair(a.base[h], a.full[h]) : ""}</td>`).join("");
  const archCell = (a) => !a ? "" : !a.archetype ? `<span class="muted">none</span>`
    : p.want.length && !p.want.includes(a.archetype) ? `<span class="arch-off">${esc(a.archetype)}</span>`
    : `<span class="${p.want.length ? "arch-on" : ""}">${esc(a.archetype)}</span>`;
  const slotOrder = ["Helmet", "Arms", "Chest", "Legs", "Class Item"];
  const armorRows = p.rows.filter((r) => r.part === "armor").sort((x, y) => slotOrder.indexOf(x.slot) - slotOrder.indexOf(y.slot)).map((r) => `<tr><td>${esc(r.slot)}</td><td>${esc(r.want)}</td>` +
    `<td>${useCell(r)}</td><td>${archCell(r.use)}</td>${statCells(r.use)}<td class="num">${r.use ? pair(r.use.total, r.use.fullTotal) : ""}</td>${statusCell(r)}</tr>`).join("");
  const t = p.statTotals;
  const totalRow = `<tr class="totals"><td colspan="4">Selected armor</td>` +
    STATS.map(([h]) => `<td class="num${rank(h) >= 0 ? " pri" : ""}">${pair(t[h], p.fullTotals[h])}</td>`).join("") + `<td class="num">${pair(t.total, p.fullTotals.total)}</td><td></td></tr>`;
  const weaponRows = p.rows.filter((r) => r.part === "weapon").map((r) => `<tr><td>${esc(r.slot)}</td><td>${esc(r.want)}</td>` +
    `<td>${useCell(r)}</td>${statusCell(r)}</tr>`).join("");
  const rows = `<h3>Armor</h3><p>Base → fully masterworked, without mods or tuning. A dash means stats could not be verified.</p>` + (p.want.length ? `<p class="perks">Wanted archetypes: ${esc(p.want.join(", "))}. ` +
    `<span class="arch-on">Green</span> pieces have one, <span class="arch-off">orange</span> ones don't.</p>` : "") + `<table><thead><tr><th>Slot</th><th>Build wants</th><th>You'd use</th><th>Archetype</th>${statHead}` +
    `<th class="num">Total</th><th>Status</th></tr></thead><tbody>${armorRows}${totalRow}</tbody></table>` +
    (weaponRows ? `<h3>Weapons</h3><table><thead><tr><th>Slot</th><th>Build wants</th><th>You'd use</th><th>Status</th></tr></thead><tbody>${weaponRows}</tbody></table>` : "");
  const s = p.sub;
  const subHtml = s.def ? `<p><b>${esc(s.def.name)}</b> (${ELEMENT_NAME[s.def.el] || s.def.el})` +
    (s.placed.length ? `: ${esc(s.placed.map((x) => x.name).join(", "))}` : ": no subclass choices supplied. Reimport older DIM builds to restore choices.") + `</p>` +
    (s.skipped.length ? `<p class="perks">Left out: ${esc(s.skipped.join("; "))}</p>` : "") : `<p class="muted">No subclass found for this build.</p>`;
  const sets = p.setSummary.map((x) => `<p>${esc(x.name)}: ${x.have} piece${x.have === 1 ? "" : "s"} — ` +
    x.bonuses.map((bn) => `<span class="${bn.on ? "bonus-on" : "bonus-off"}" title="${esc(bn.desc)}">${bn.n}-piece ${esc(bn.name)} ${bn.on ? "✔" : "✘"}</span>`).join(", ") + `</p>`).join("");
  const toGet = p.toGet.length
    ? `<table><thead><tr><th>Item</th><th>Why</th><th>Where to get it</th></tr></thead><tbody>${p.toGet.map((t) =>
      `<tr><td>${esc(t.name)}</td><td>${esc(t.why)}</td><td>${t.src ? esc(t.src.replace(/^Source:\s*/, "")) : `<span class="muted">Bungie doesn't list a source</span>`}</td></tr>`).join("")}</tbody></table>`
    : state.guide ? `<p>Only known requirements checked. Verify the draft against the guide.</p>` : `<p class="muted">Nothing to farm: you own everything this build needs.</p>`;
  const subForLink = s.def && s.inst ? { id: s.inst.id, hash: s.inst.hash, socketOverrides: s.overrides } : null;
  state.planUrl = p.items.length ? dimLoadoutLink({ name: $("#plan-name")?.value || state.guideName || "Planned build", classType: p.cls, items: p.items, subclass: subForLink }) : "";
  $("#plan-result").innerHTML =
    `<div class="summary"><div><b>${esc(p.clsName)}</b>class</div><div><b>${p.matched} of ${p.total}</b>slots match</div>` +
    `<div><b>${p.toGet.length}</b>to get</div></div>` +
    `<h2>Your closest version</h2>${rows}` +
    (sets ? `<h2>Set bonuses</h2>${sets}` : "") +
    `<h2>Subclass</h2>${subHtml}` +
    `<div class="row"><label>Name <input id="plan-name" value="${esc($("#plan-name")?.value || state.guideName || "Planned build")}"></label>` +
    `<a id="plan-link" class="button primary" target="_blank" rel="noopener" href="${esc(state.planUrl || "#")}">Open in DIM</a>` +
    (state.source ? "<span>DIM armor · Save to protect matching armor and substitutes that activate bonuses.</span>" : state.guide ? '<span>Draft · Matching exotics, sets, archetypes and bonus replacements are protected until you choose stat priorities. With priorities, all suggested armor is protected.</span>' : "") +
    `<button id="save-wish" class="primary">Save to wishlist</button><button id="plan-copy">Copy link</button><span id="plan-msg" class="muted"></span></div>` +
    (p.notes.length ? `<p class="perks">${esc(p.notes.join(" "))}</p>` : "") +
    `<p class="perks">Armor mods and artifact perks aren't included: add those in DIM or in game.</p>` +
    `<h2>To get</h2>${toGet}`;
}

// How well the archetype suits the piece's set bonus or exotic perk; hover for what those use.
const fitCell = (a) => {
  const f = a.fit;
  if (!f || f.level == null) return `<span class="muted">\u2013</span>`;
  const cls = f.level === 2 ? "arch-on" : f.level === 0 ? "arch-off" : "";
  return `<span class="${cls}" title="${esc(`${f.group} uses ${f.wants.join(", ")}`)}">${FIT_LABEL[f.level]}</span>`;
};

function renderArmor() {
  const f = filters("armor");
  const rows = state.data.armor.filter((a) =>
    inScope(a) && (!f.q || [a.name, a.set, a.archetype, reserved(a)].join(" ").toLowerCase().includes(f.q)) &&
    (!f.cls || a.cls.toLowerCase() === f.cls) && (!f.slot || a.slot.toLowerCase() === f.slot) &&
    (!f.rarity || (f.rarity === "exotic") === a.exotic));
  table($("#armor-table"), [
    { key: "transfer", label: "Move", html: moveCheckbox("armor"), sort: r => Number(moveSelection.armor.has(r.id)) },
    { key: "add", label: "", html: addBtn("armor"), sort: () => 0 },
    { key: "name", label: "Item", html: nameCell },
    { key: "cls", label: "Class" }, { key: "slot", label: "Slot" },
    { key: "tier", label: "Tier", num: true }, { key: "archetype", label: "Archetype" },
    { key: "wishlist", label: "Protected for", html: a => esc(reserved(a)), sort: reserved },
    { key: "fit", label: "Fit", html: fitCell, sort: (a) => a.fit?.level ?? 3 },
    { key: "set", label: "Set" }, ...statCols, { key: "total", label: "Base", num: true, html: r => r.total ?? "—" },
    { key: "fullTotal", label: "Masterworked", num: true, html: r => r.fullTotal ?? "—" },
    { key: "where", label: "Where" },
  ], rows, "armor");

  updateMoveSelection("armor",rows);
}

function renderWeapons() {
  const f = filters("weapons");
  const rows = state.data.weapons.filter((w) =>
    inScope(w) && (!f.q || [w.name, w.type, w.frame, ...w.perks, ...w.alt].join(" ").toLowerCase().includes(f.q)) &&
    (!f.slot || w.slot.toLowerCase() === f.slot) && (!f.element || w.element.toLowerCase() === f.element) &&
    (!f.ammo || w.ammo.toLowerCase() === f.ammo) &&
    (!f.grade || (f.grade === "none" ? !w.grade : (w.grade || "").toLowerCase() === f.grade)));
  table($("#weapons-table"), [
    { key: "transfer", label: "Move", html: moveCheckbox("weapons"), sort: r => Number(moveSelection.weapons.has(r.id)) },
    { key: "add", label: "", html: addBtn("weapon"), sort: () => 0 },
    { key: "name", label: "Weapon", html: nameCell },
    { key: "type", label: "Type" }, { key: "slot", label: "Slot" }, { key: "element", label: "Element" },
    { key: "ammo", label: "Ammo" }, { key: "tier", label: "Tier", num: true },
    ...rankColumns(auditDecision),
    { key: "perks", label: "Perks", html: (w) => `<span class="perks">${esc([w.frame, ...w.perks].filter(Boolean).join(" · "))}${w.alt.length ? `<br>also: ${esc(w.alt.join(", "))}` : ""}</span>`, sort: (w) => w.perks.join() },
    { key: "where", label: "Where" },
  ], rows, "weapons");
  updateMoveSelection("weapons",rows);
}

function renderCosmetics() {
  const f = filters("cosmetics");
  const rows = state.cos.filter((c) => (!f.owned || c.owned) && (!f.q || c.name.toLowerCase().includes(f.q)) &&
    (!f.type || c.type.toLowerCase().includes(f.type)));
  table($("#cosmetics-table"), [
    { key: "name", label: "Name", html: (c) => `${icon(c.icon)} ${esc(c.name)}` },
    { key: "type", label: "Type" },
    { key: "owned", label: "Owned", html: (c) => (c.owned ? "✔" : ""), sort: (c) => Number(c.owned) },
  ], rows, "cosmetics");
}

const loadoutSlot = (x, kind) => (kind === "armor" ? x.slot : x.slot + " weapon");

function renderLoadout() {
  const items = Object.values(state.loadout);
  $("#loadout-count").textContent = items.length ? `(${items.length})` : "";
  $("#loadout-items").innerHTML = items.length
    ? `<div class="slotgrid">${items.map((x) => `<div><span class="tag">${esc(x._slot)}</span><br>${nameCell(x)}
        <button class="add" data-remove="${esc(x._slot)}" title="Remove">×</button></div>`).join("")}</div>`
    : `<p class="muted">Nothing added yet.</p>`;
  const armorCls = items.find((x) => x.cls && x.cls !== "Any")?.cls;
  const sub = armorCls && state.data.subclasses[armorCls];
  $("#loadout-subclass-info").textContent = !armorCls ? "Add an armor piece so the loadout knows which class it's for."
    : sub ? `${armorCls} subclass: ${sub.name} — ${sub.plugs.join(", ")}` : `No equipped ${armorCls} subclass found.`;
  const link = items.length && armorCls ? dimLoadoutLink({
    name: $("#loadout-name").value || "My build",
    classType: { Titan: 0, Hunter: 1, Warlock: 2 }[armorCls],
    items, subclass: $("#loadout-subclass").checked ? sub : null,
  }) : "";
  $("#loadout-link").href = link || "#";
  $("#loadout-link").toggleAttribute("aria-disabled", !link);
  $("#loadout-link").style.opacity = link ? 1 : 0.4;
  state.loadoutUrl = link;
}

function renderAll() {
  if (!state.data) return;
  renderAudit(); renderWeaponAudit(); renderArmor(); renderWeapons(); renderCosmetics(); renderLoadout();
}

// ---- Events ----------------------------------------------------------------------
function wire() {
  $("#mw-filters").onchange = showUpgrades;
  $("#wm-filters").onchange = showUpgrades;
  $("#wm-import").onclick = () => {
    $('[data-tab="waudit"]').click();
    $("#rank-help").open = true;
    $("#rank-file").scrollIntoView({block:"center"});
  };
  for (const mode of ["armor","weapons"]) {
    $("#upgrade-" + mode).onclick = () => {
      $("#armor-upgrades").hidden = mode !== "armor";
      $("#weapon-upgrades").hidden = mode !== "weapons";
      $("#upgrade-armor").setAttribute("aria-pressed",String(mode === "armor"));
      $("#upgrade-weapons").setAttribute("aria-pressed",String(mode === "weapons"));
      showUpgrades();
    };
  }
  // Refresh when the hour changes, including after a suspended tab resumes.
  let lastHour = Math.floor(Date.now() / 3600000);
  const updateHour = () => {
    const hour = Math.floor(Date.now() / 3600000);
    if (hour !== lastHour && !document.hidden && !$("#tab-farm").hidden) {
      lastHour = hour;
      renderFarm();
    }
  };
  setInterval(updateHour, 15000);
  document.addEventListener("visibilitychange", updateHour);
  $("#farm-build").addEventListener("change", renderFarm);
  $("#farm-armor").addEventListener("change", renderFarm);
  $("#farm-back").addEventListener("click", () => $('[data-tab="planner"]').click());
  const switcher = $("#view-select");
  switcher.onchange = () => $('#tabs [data-tab="' + switcher.value + '"]').click();
  document.querySelectorAll("#tabs button").forEach((b) => b.addEventListener("click", () => {
    switcher.value = b.dataset.tab;
    document.querySelectorAll("#tabs button").forEach((x) => {
      x.classList.toggle("active", x === b);
      if (x === b) x.setAttribute("aria-current", "page");
      else x.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
    $("#weekly").hidden = !["audit","waudit","armor","weapons","optimize"].includes(b.dataset.tab);
    if (b.dataset.tab === "farm") renderFarm();
    if (b.dataset.tab === "masterwork") showUpgrades();
    document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + b.dataset.tab));
  }));
  try {
    $("#audit-focus").checked = JSON.parse(localStorage.getItem(AUDIT_KEY))?.focus !== false;
  } catch { /* use default */ }
  const views = { armor: renderArmor, weapons: renderWeapons, cosmetics: renderCosmetics };
  document.querySelectorAll(".filters").forEach((e) => e.addEventListener("input", views[e.dataset.for]));


  $("#wish-held").addEventListener("click", e => {
    if (e.target.id !== "review-wishes") return;
    $('[data-tab="planner"]').click();
    $("#guide").focus();
  });
  const resetSelection = () => { selectedKeys.clear();  renderAudit(); };
  $("#audit-weapons").onclick = () => $('[data-tab="waudit"]').click();
  $("#audit-filters").onchange = resetSelection;
  $("#audit-options").onchange = () => {
    resetSelection();
    try { localStorage.setItem(AUDIT_KEY, JSON.stringify({focus: $("#audit-focus").checked})); }
    catch { $("#audit-feedback").textContent += " Settings could not be saved."; }
  };
  $("#audit-reset").onclick = () => {
    for (const id of ["class","rarity","set","level"]) $("#audit-" + id).value = "";
    $("#audit-vault").checked = false;
    resetSelection();
  };
  for (const b of document.querySelectorAll("[data-queue]")) b.onclick = () => {
    if (queue === b.dataset.queue) return;
    queue = b.dataset.queue;
    $("#audit-level").value = "";
    delete state.sort.audit;
    resetSelection();
  };
  $("#loadout-name").addEventListener("input", renderLoadout);
  $("#loadout-subclass").addEventListener("input", renderLoadout);
  document.addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    if (add) {
      const list = add.dataset.add === "armor" ? state.data.armor : state.data.weapons;
      const x = list.find((i) => i.id === add.dataset.id);
      const slot = loadoutSlot(x, add.dataset.add);
      const armorCls = Object.values(state.loadout).find((i) => i.cls)?.cls;
      if (add.dataset.add === "armor" && armorCls && x.cls !== armorCls && x.cls !== "Any") {
        state.loadout = {}; // switching class: start over
      }
      state.loadout[slot] = { ...x, _slot: slot };
      add.textContent = "✓";
      renderLoadout(); renderAudit(); checkedRolls.clear(); renderWeaponAudit();
    }
    const rm = e.target.closest("[data-remove]");
    if (rm) { delete state.loadout[rm.dataset.remove]; renderLoadout(); renderAudit(); checkedRolls.clear(); renderWeaponAudit(); }
  });
  $("#copy-search").addEventListener("click", async () => {
    if (!armorLoadoutCurrent()) {resetSelection();$("#copy-msg").textContent="Loadout data changed or is unavailable. Review again before copying.";return;}
    if (!armorDecisionCurrent()) { restoreArmorDecisions(); resetSelection(); $("#copy-msg").textContent="Armor decisions changed. Review again."; return; }
    if (!snapshotCurrent()) {
      $("#copy-msg").textContent = "Audit changed. Refresh before copying.";
      return;
    }
    if (!wishReady || localStorage.getItem(wishKey) !== wishRaw) {
      refreshWishes();
      renderAudit();
      $("#copy-msg").textContent = "Wishlist changed. Review the updated list before copying.";
      return;
    }
    const marked = selectedArmor();
    if (!marked.length || !marked.every(armorExportable)) return;
    const ids = marked.map(p => p.item.id);
    if (!protectedBy.size && !confirm("No wishlist armor is protected. Copy this search anyway?")) return;
    try { await navigator.clipboard.writeText(armorSearch(ids)); }
    catch { $("#copy-msg").textContent = "Copy failed. Allow clipboard access and retry."; return; }
    $("#copy-msg").textContent = `Copied ${ids.length} IDs. Refresh DIM and paste. Locked, equipped, masterworked and loadout items are filtered out.`;
  });
  for(const c of ["Keep","Review","Discard","Automatic"])$("#armor-decision-"+c.toLowerCase()).onclick=()=>{
    const ids=selectedArmor().map(r=>r.item.id);
    if(ids.length) saveArmorDecisions(ids,c);
  };
  $("#armor-playstyle").onchange=()=>saveArmorDecisions([],"Automatic",$("#armor-playstyle").value);
  $("#armor-loadout-list").onchange=e=>{
    const key=e.target.dataset?.auditLoadout;
    if(!state.armorProtection?.entries.some(l=>l.key===key))return;
    const next=new Set(excludedArmorLoadouts);
    e.target.checked?next.delete(key):next.add(key);saveArmorLoadoutSelection(next);
  };
  $("#armor-loadout-all").onclick=()=>saveArmorLoadoutSelection(new Set());
  $("#armor-loadout-none").onclick=()=>saveArmorLoadoutSelection(new Set(state.armorProtection.entries.map(l=>l.key)));
  $("#dim-armor-link").href="javascript:"+encodeURIComponent("("+copyDimArmor.toString()+")();void 0");
  $("#dim-armor-link").onclick=e=>{e.preventDefault();$("#dim-armor-message").textContent="Drag the link to your bookmarks bar, then run it on the DIM results.";};
  $("#dim-armor-sync").onclick=syncDimArmor;
  window.addEventListener("storage",e=>{
    if(state.data && (!e.key||e.key===armorOverrideKey||e.key===dimArmorKey())){restoreArmorDecisions();resetSelection();}
  });
  $("#audit-table").onchange = e => {
    if(e.target.dataset?.armorDecision){saveArmorDecisions([e.target.dataset.armorDecision],e.target.value);return;}
    const box = e.target.closest(".asel");
    if (!box) return;
    const p = state.apicks.find(p => p.item.id === box.dataset.id);
    if (!p) return;
    if (box.checked) selectedKeys.add(reviewKey(p));
    else selectedKeys.delete(reviewKey(p));
    if (armorExportable(p) && bulkArmorPick(p)) {
      if (box.checked) skippedArmor.delete(p.item.id);
      else skippedArmor.add(p.item.id);
      renderAuditSummary();
      try { localStorage.setItem(ASKIP_KEY, JSON.stringify([...skippedArmor])); }
      catch { $("#copy-msg").textContent = "Could not save cleanup skips."; }
    } else renderAuditSummary();
  };
  $("#asel-all").onclick = () => {
    for (const p of state.apicks) {
      if (armorBulkEligible(p)) selectedKeys.add(reviewKey(p));
    }
    renderAudit();
  };
  $("#asel-none").onclick = resetSelection;
  // Build planner
  wireWishes();
  fillPlanSelects();
  $("#plan-text").value = localStorage.getItem(PLAN_KEY) || "";
  $("#plan-read").addEventListener("click", () => runPlanner(true));
  $("#plan-clear").addEventListener("click", clearPlanner);

  $("#plan-arch").addEventListener("change", () => { if (state.man) runPlanner(false); });
  $("#plan-arch").addEventListener("click", (e) => {
    if (e.target.id !== "plan-arch-none") return;
    archBoxes().forEach((b) => (b.checked = false));
    runPlanner(false);
  });
  $("#plan-class").addEventListener("change", () => { $("#plan-subclass").value = ""; runPlanner(false); });
  $("#plan-subclass").addEventListener("change", () => runPlanner(false));
  planSelects().forEach((s) => s.addEventListener("change", () => runPlanner(false)));
  $("#tab-planner").addEventListener("click", async (e) => {
    if (e.target.id === "save-wish") { saveWish(); return; }
    const ig = e.target.closest("[data-ignore]");
    if (ig) { state.source = null; $("#import-msg").textContent = ""; state.planIgnore.add(ig.dataset.ignore); runPlanner(false); }
    if (e.target.id === "plan-unignore") { state.planIgnore.clear(); runPlanner(false); }
    if (e.target.id === "plan-copy" && state.planUrl) {
      await navigator.clipboard.writeText(state.planUrl);
      $("#plan-msg").textContent = "Link copied.";
    }
    if (e.target.id === "plan-link" && !state.planUrl) e.preventDefault();
  });
  $("#tab-planner").addEventListener("input", (e) => {
    if (e.target.id === "plan-name" && state.plan) {
      const s = state.plan.sub;
      state.planUrl = dimLoadoutLink({ name: e.target.value || "Planned build", classType: state.plan.cls, items: state.plan.items,
        subclass: s.def && s.inst ? { id: s.inst.id, hash: s.inst.hash, socketOverrides: s.overrides } : null });
      $("#plan-link").href = state.planUrl;
    }
  });

  $("#loadout-copy").addEventListener("click", async () => {
    if (!state.loadoutUrl) return;
    await navigator.clipboard.writeText(state.loadoutUrl);
    $("#loadout-msg").textContent = "Link copied.";
  });
  $("#loadout-clear").addEventListener("click", () => { state.loadout = {}; renderLoadout(); renderAudit(); checkedRolls.clear(); renderWeaponAudit(); });
  $("#loadout-link").addEventListener("click", (e) => { if (!state.loadoutUrl) e.preventDefault(); });
  $("#signin").addEventListener("click", B.signIn);
}

// ---- Item inspector and transfers --------------------------------------------
const moveSelection = {armor:new Set(),weapons:new Set()};
const owned = id => [...(state.data?.armor || []),...(state.data?.weapons || [])].find(i=>i.id===id);
const moveCheckbox = kind => r => `<input type="checkbox" data-move-kind="${kind}" data-move-id="${esc(r.id)}" aria-label="Select ${esc(r.name)} to move" ${moveSelection[kind].has(r.id)?"checked":""} ${r.equipped?"disabled":""}>`;
function updateMoveSelection(kind, rows) {
  const visible = new Set(rows.slice(0,1500).filter(r=>!r.equipped).map(r=>r.id));
  state.moveVisible ||= {};
  state.moveVisible[kind]=visible;
  for (const id of moveSelection[kind]) if (!visible.has(id)) moveSelection[kind].delete(id);
  const n=moveSelection[kind].size;
  $("#move-"+kind).disabled=!n;
  $("#move-"+kind).textContent="Move selected ("+n+")";
}
const weaponStatNames = {4043523819:"Impact",1240592695:"Range",155624089:"Stability",
  943549884:"Handling",4188031367:"Reload speed",1345609583:"Aim assistance",
  3555269338:"Zoom",2715839340:"Recoil direction",4284893193:"Rounds per minute",3871231066:"Magazine",
  1931675084:"Inventory size",2961396640:"Charge time",447667954:"Draw time",3614673599:"Blast radius",2523465841:"Velocity"};
let panelIds=[], panelBusy=false, gearJournal=null, gearTimer=null, gearChecks=0, gearReport="", targetReport="", targetFirst=null, targetReading=false, syncBusy=false, lastChecked=0;
let syncTimer=null, syncRetries=0, syncInterval=30, lastSyncAttempt=0, syncBackoffUntil=0;
const syncSettingsKey=()=> "inventory_refresh_seconds_v1:"+state.profile?.destinyMembershipId;
const gearLockName=()=>gearJournal?.key+":write";
function pendingGear() { return gearJournal?.read() || []; }
function freshGearProfile(token, membershipId=state.profile?.destinyMembershipId, onStale=()=>{}, attemptDelays) {
  return readFreshProfile({load:()=>B.loadProfile(token),storage:localStorage,membershipId,onStale,attemptDelays});
}
function gearNotice(message="") {
  const el=$("#gear-pending-notice");
  if (!el) return;
  let pending;
  try { pending=pendingGear(); }
  catch(err) { el.hidden=false; el.textContent=err.message; state.gearRefreshRequired=true; return; }
  state.gearRefreshRequired=Boolean(pending.length || state.gearStale);
  if(state.gearStale && !pending.length && !message) message="Inventory refresh required. Reload before issuing gear actions.";
  el.hidden=!pending.length&&!message;
  el.replaceChildren();
  if (!pending.length && !message) return;
  const text=document.createElement("span");
  text.textContent=message || (pending.length+" gear change(s) pending Bungie confirmation. Transfers are paused; checking automatically."+ (targetReport?" "+targetReport:""));
  el.append(text);
  if(pending.length) {
    const check=document.createElement("button");
    check.type="button"; check.textContent="Check now"; check.disabled=panelBusy;
    check.onclick=()=>reconcileGear();
    el.append(" ",check);
    if (pending.every(p=>Date.now()-p.started>=300000)) {
      const review=document.createElement("button"); review.type="button"; review.textContent="Review unresolved changes"; review.disabled=panelBusy;
      review.onclick=()=>reviewUnresolvedGear(); el.append(" ",review);
    }
  }
}
function scheduleGearCheck() {
  clearTimeout(gearTimer);
  try { if (!pendingGear().length || !B.savedToken()) return; } catch { return; }
  gearTimer=setTimeout(()=>reconcileGear(),gearChecks===0?1000:Math.min(30000,2000*2**Math.min(gearChecks,4)));
}
async function reconcileGear() {
  if (!gearJournal || panelBusy) { if(gearJournal) scheduleGearCheck(); return; }
  clearTimeout(gearTimer);
  if (!navigator.locks) { gearNotice("Pending gear changes: automatic verification needs a browser with Web Locks. Check your inventory in DIM."); return; }
  try {
    await navigator.locks.request(gearLockName(),{ifAvailable:true},async lock=>{
      if(!lock) return;
      if(!pendingGear().length) {gearNotice(); return;}
      panelBusy=true;
      try {
        const token=B.savedToken();
        if(!token) {gearNotice("Pending gear changes. Sign in again to continue verification."); return;}
        gearChecks++;
        // Small batches get an early read-only location report. The full-profile journal
        // still requires a newer coherent snapshot before allowing additional writes.
        const expected=pendingGear();
        let active=true;
        if(!targetReading && expected.length<=3 && expected.every(p=>p.where!==undefined)) {
          targetReading=true;
          Promise.allSettled(expected.map(async p=>({
            p,where:itemLocation(await B.loadItem(token,state.profile,p.id),p.id,state.profile)
          }))).then(results=>{
            if(!active || !pendingGear().length)return;
            const matched=results.filter(r=>r.status==="fulfilled"&&r.value.where===r.value.p.where);
            targetReport=matched.length?matched.length+"/"+expected.length+" item endpoint(s) report the destination; waiting for full inventory.": "";
            if(targetReport) {
              if(matched.length===expected.length && targetFirst===null)targetFirst=Date.now()-Math.max(...expected.map(p=>p.started));
              gearNotice();
              if($("#item-panel").open)renderItemPanel(gearReport+"\n"+targetReport);
            }
          }).catch(()=>{}).finally(()=>{targetReading=false;});
        }
        const fresh=await freshGearProfile(token,state.profile.destinyMembershipId,err=>gearNotice(err.message));
        active=false;
        const pending=gearJournal.reconcile(fresh);
        if(!pending.length) {
          targetReport="";
          state.gearStale=true;
          await refreshAfterAction(fresh);
          state.gearStale=false;
          gearReport="All pending gear changes verified · Inventory refreshed from Bungie."+ (expected.every(p=>p.where!==undefined)?" Full inventory observed after "+((Date.now()-Math.max(...expected.map(p=>p.started)))/1000).toFixed(1)+"s"+(targetFirst!==null?"; item endpoint observed after "+(targetFirst/1000).toFixed(1)+"s":"; no earlier item confirmation")+".":"");
          gearNotice(gearReport);
        } else {
          gearReport=pending.map(p=>(p.name||"Item")+" · …"+p.id.slice(-6)+": pending confirmation").join("\n");
          gearNotice();
        }
      } finally {panelBusy=false; gearNotice(pendingGear().length?"":gearReport);}
      if($("#item-panel").open) renderItemPanel(gearReport);
    });
  } catch(err) {
    gearNotice("Gear verification pending: "+err.message+". No requests were resent.");
  } finally {scheduleGearCheck();}
}
async function reviewUnresolvedGear() {
  if(panelBusy || !navigator.locks) return;
  await navigator.locks.request(gearLockName(),{ifAvailable:true},async lock=>{
    if(!lock || !pendingGear().length || pendingGear().some(p=>Date.now()-p.started<300000)) return;
    panelBusy=true;
    try {
      const fresh=await freshGearProfile(B.savedToken());
      if(fresh.destinyMembershipId!==state.profile.destinyMembershipId) throw Error("Account changed.");
      const snapshot=inventory(fresh), places=destinations(fresh);
      const pending=gearJournal.reconcile(fresh);
      if(pending.length) {
        const report=pending.map(p=>{
          const row=snapshot.indexed.get(p.id);
          return (p.name||"Item")+" · …"+p.id.slice(-6)+": "+(row?
            (places.find(d=>d.id===row.where)?.name||row.where)+", "+(row.it.state&1?"locked":"unlocked")+", "+(row.equipped?"equipped":"not equipped"):"not found");
        }).join("\n");
        if(!confirm("Bungie still has not confirmed the requested changes. Latest observed inventory:\n"+report+
          "\n\nOnly dismiss this pending record if you have independently checked these items in DIM. Dismissing does not retry or undo a transfer. Continue?")) return;

        gearJournal.save([]);
      }
      state.gearStale=true;
      await refreshAfterAction(fresh);
      state.gearStale=false;
      gearNotice("Inventory reconciled. No requests were resent.");
      if($("#item-panel").open)renderItemPanel("Inventory reconciled. No requests were resent.");
    } catch(err) {gearNotice("Could not reconcile: "+err.message);}
    finally {panelBusy=false; if(pendingGear().length)gearNotice(); scheduleGearCheck();}
  });
}
function initGearJournal() {
  if(state.demo) return;
  gearJournal=transferJournal(localStorage,state.profile.destinyMembershipId);
  const el=document.createElement("div"); el.id="gear-pending-notice"; el.className="row"; el.setAttribute("role","status"); el.hidden=true;
  $("#status").after(el);
  gearNotice();
  window.addEventListener("storage",e=>{
    if(e.key===gearJournal.key) {
      gearNotice();
      if(pendingGear().length) scheduleGearCheck();
      else if(!panelBusy) { // A different tab confirmed the change. Refresh before enabling writes.
        state.gearStale=true; state.gearRefreshRequired=true;
        freshGearProfile(B.savedToken()).then(refreshAfterAction).then(()=>{state.gearStale=false; gearNotice(); if($("#item-panel").open)renderItemPanel();})
          .catch(()=>gearNotice("Inventory changed in another tab. Reload before relying on displayed locations."));
      }
    }
  });
  if(pendingGear().length) scheduleGearCheck();
  const sync=document.createElement("div"); sync.className="row";
  const button=document.createElement("button"); button.type="button"; button.id="sync-inventory";
  button.textContent="Refresh inventory"; button.onclick=()=>runInventorySync(true);
  const stamp=document.createElement("span"); stamp.id="inventory-sync-time"; stamp.className="muted"; stamp.setAttribute("role","status");
  try {syncInterval=inventoryRefreshInterval(localStorage.getItem(syncSettingsKey()));} catch {syncInterval=30;}
  const label=document.createElement("label"); label.textContent="Auto refresh ";
  const select=document.createElement("select"); select.id="inventory-refresh-interval";
  for(const seconds of inventoryRefreshChoices)select.add(new Option(seconds+" sec",String(seconds),false,seconds===syncInterval));
  select.onchange=()=>{
    syncInterval=inventoryRefreshInterval(select.value); syncRetries=0;
    try{localStorage.setItem(syncSettingsKey(),String(syncInterval));}
    catch{updateSyncTime("Refresh interval changed for this session; settings could not be saved.");}
    if(!syncBusy)scheduleInventorySync(Math.max(syncInterval*1000,syncBackoffUntil-Date.now()));
    select.blur(); // Do not confuse the refresh preference itself with editing gear.
  };
  label.append(select);
  sync.append(button,label,stamp); el.after(sync); lastChecked=Date.now(); updateSyncTime();
  scheduleInventorySync(syncInterval*1000);
  const onReturn=()=>{
    if(!document.hidden && Date.now()-Math.max(lastChecked,lastSyncAttempt)>15000 && Date.now()>=syncBackoffUntil)
      runInventorySync(false);
  };
  window.addEventListener("focus",onReturn);
  document.addEventListener("visibilitychange",onReturn);
}
function updateSyncTime(message="",suffix="") {
  const el=$("#inventory-sync-time");
  if(!el)return;
  const mint=profileMint(state.profile);
  el.textContent=message || ("Last checked "+new Date(lastChecked).toLocaleTimeString()+" · Bungie snapshot "+
    (Number.isFinite(mint)?new Date(mint).toLocaleTimeString():"unknown")+suffix);
}
function editingInventory() {
  return $("#item-panel").open || selectedKeys.size || checkedRolls.size ||
    Object.values(moveSelection).some(x=>x.size) || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) ||
    Boolean(document.querySelector("dialog[open]"));
}
function scheduleInventorySync(delay) {
  clearTimeout(syncTimer);
  syncTimer=setTimeout(()=>runInventorySync(false),delay);
}
async function runInventorySync(manual=false) {
  if(syncBusy)return; // existing request owns the single timer
  clearTimeout(syncTimer);
  let result="deferred";
  try {result=await syncInventory(manual);}
  catch(err){result="error";updateSyncTime("Refresh unavailable: "+err.message);}
  const next=nextInventoryPoll(result,syncRetries,syncInterval);
  syncRetries=next.retries;
  if(result==="error")syncBackoffUntil=Date.now()+next.delay;
  else if(result==="updated"||result==="unchanged"||result==="older")syncBackoffUntil=0;
  if(result==="unchanged"||result==="older") {
    const detail=result==="older"?"older snapshot rejected":"unchanged snapshot";
    updateSyncTime(""," · "+detail+(syncRetries?"; retry in 10s ("+syncRetries+"/2)":"; next check in "+syncInterval+"s"));
  }
  scheduleInventorySync(Math.max(next.delay,syncBackoffUntil-Date.now()));
}
async function syncInventory(manual) {
  if(syncBusy||panelBusy||!gearJournal||!navigator.locks||document.hidden||pendingGear().length)return "deferred";
  if(!manual&&Date.now()<syncBackoffUntil)return "deferred";
  const token=B.savedToken();
  if(!token){if(manual)updateSyncTime("Sign in again to refresh.");return "deferred";}
  if(!manual&&editingInventory())return "deferred";
  if(manual&&editingInventory()&&!confirm("Refreshing inventory can clear current selections. Continue?"))return "deferred";
  lastSyncAttempt=Date.now();
  syncBusy=true;
  const btn=$("#sync-inventory"); if(btn)btn.disabled=true;
  try {
    return await navigator.locks.request(gearLockName(),{ifAvailable:true},async lock=>{
      if(!lock||pendingGear().length||panelBusy)return "deferred";
      // Idle polling has a single retry budget, managed by runInventorySync.
      // Transfer preflights and pending-write reconciliation keep their existing retries.
      const fresh=await freshGearProfile(token,state.profile.destinyMembershipId,()=>{},[0]);
      lastChecked=Date.now();
      // If the user begins selecting during a background request, leave displayed state alone.
      if(!manual&&(document.hidden||editingInventory())){updateSyncTime("New inventory check deferred while editing; refresh when ready.");return "deferred";}
      const changed=profileMint(fresh)!==profileMint(state.profile)||state.gearStale;
      if(changed){
        await refreshAfterAction(fresh);
        state.gearStale=false; gearNotice();
      }
      updateSyncTime();
      return changed?"updated":"unchanged";
    });
  } catch(err){
    const result=inventoryPollFailure(err);
    if(result==="older") {lastChecked=Date.now();updateSyncTime(""," · older snapshot rejected; last confirmed inventory retained");}
    else updateSyncTime("Refresh unavailable: "+err.message);
    return result;
  }
  finally{syncBusy=false;if(btn)btn.disabled=false;}
}
async function runApiBenchmark(){
  if(panelBusy||syncBusy||panelIds.length!==1||!B.savedToken()||state.demo||pendingGear().length)return;
  const token=B.savedToken(),profile=state.profile,id=panelIds[0];
  panelBusy=true; const out=$("#item-panel-result");out.hidden=false;out.textContent="Comparing three read-only requests to each Bungie endpoint…";
  $("#item-panel-body").querySelectorAll("button,select").forEach(e=>e.disabled=true);
  try {
    const rows=await benchmarkReads({id,profile,loadItem:()=>B.loadItem(token,profile,id),loadProfile:()=>B.loadKnownProfile(token,profile)});
    const median=xs=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
    const i=median(rows.map(r=>r.itemMs)),f=median(rows.map(r=>r.profileMs));
    const detail=rows.map((r,n)=>"Trial "+(n+1)+": item "+r.itemMs+" ms; full "+r.profileMs+" ms; "+(r.agree?"location agrees":"location not confirmed")).join("\n");
    renderItemPanel("Read-only API benchmark (network + parsing, not propagation delay):\n"+detail+"\nMedian: item "+i+" ms; full "+f+" ms.");
  } catch(err){renderItemPanel("Benchmark unavailable: "+err.message);}
  finally{panelBusy=false;}
}
function itemDetails(item) {
  const isArmor=Boolean(item.cls), row=!isArmor && currentAudit().find(r=>r.item.id===item.id);
  const stats = isArmor ? STATS.map(([h,n])=>[n,pair(item.base?.[h],item.full?.[h])]) :
    Object.entries(state.profile?.itemComponents?.stats?.data?.[item.id]?.stats || {}).filter(([h])=>weaponStatNames[h]).map(([h,v])=>[weaponStatNames[h],v.value]);
  const same=(isArmor?state.data.armor:state.data.weapons).filter(i=>i.id!==item.id && i.hash===item.hash);
  const statsHtml=stats.length ? `<dl class="item-stat-grid">${stats.map(([n,v])=>`<dt>${esc(n)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : "<p class='muted'>No reported stats.</p>";
  const socketRows=!isArmor ? (item.socketChoices || []).map((ids,i)=>{
    const names=[...new Set(ids)].map((h,j)=>({name:state.man.plugs[h]?.n,selected:j===0})).filter(x=>x.name);
    return names.length ? `<div class="socket-list">${names.map(x=>`<span class="${x.selected?"selected-perk":""}">${esc(x.name)}</span>`).join("")}</div>` : "";
  }).join("") : "";
  const armorInfo=isArmor?`<h3>Armor roll</h3><p>${esc([item.cls,item.slot,item.archetype,item.set,item.tuning].filter(Boolean).join(" · "))}</p>
    ${item.statsVerified?"<p>"+esc(rollInfo(item).label)+" · Base → fully masterworked</p>":"<p class='muted'>Base stats unverified</p>"}
    ${(state.man.sets?.[item.setHash]?.p || []).map(p=>`<p class="muted">${esc(typeof p==="string"?p:Object.values(p).join(" · "))}</p>`).join("")}
    ${reserved(item)?"<p>Protected for: "+esc(reserved(item))+"</p>":""}`:
    `<h3>Weapon roll</h3><p>${esc([item.type,item.slot,item.element,item.frame].filter(Boolean).join(" · "))}</p>
    <p>light.gg current: <strong>${esc(row?.r?.current || "Unverified")}</strong> · Best available: <strong>${esc(row?.r?.best || "Unverified")}</strong></p>
    ${row?`<p><strong>${esc(row.status)}</strong> · ${esc(row.reason)}</p>`:""}
    <h3>Perks</h3><p class="muted">Selected perks highlighted; other available socket choices shown alongside.</p>${socketRows || esc(item.perks.join(" · "))}

    ${row && overrideReady && (row.status!=="Protected" || row.override)?`<label>Audit decision <select id="panel-decision">
      ${["Automatic",...manualDecisions].map(c=>`<option ${c===(row.override||"Automatic")?"selected":""} ${c!=="Automatic"&&!canOverride(row,c)?"disabled":""}>${c}</option>`).join("")}
    </select></label>`:""}`;
  return `<div class="item-heading">${icon(item.icon)}<div><h2 id="item-title">${esc(item.name)}</h2><p>${esc(item.where)} · Tier ${item.tier || "Legacy"} · ${item.power || "—"} Power</p><small>${item.locked?"Locked":"Unlocked"} · ${item.masterworked?"Masterworked":"Not masterworked"} · ID …${esc(item.id.slice(-6))}</small></div></div><!--item-actions-->
    ${armorInfo}<h3>Stats</h3>${statsHtml}
    <h3>Other copies (${same.length})</h3>${same.length?`<ul class="item-copies">${same.map(i=>`<li>${nameCell(i)} · ${esc(i.where)} · ${isArmor?esc(i.archetype+" · "+(i.total??"—")+" base"):esc(auditDecision(i).r?.best || "Unverified")}</li>`).join("")}</ul>`:"<p class='muted'>No other copies owned.</p>"}
    <div class="row"><a class="button" href="https://www.light.gg/db/items/${Number(item.hash)}/" target="_blank" rel="noopener noreferrer">light.gg database</a>
    <button data-panel-copy>Copy DIM item search</button></div>`;
}
function openItems(ids) {
  if (panelBusy) return;
  panelIds=[...new Set(ids)].filter(id=>owned(id));
  if (!panelIds.length) return;
  renderItemPanel();
  const dialog=$("#item-panel");
  if (!dialog.open) dialog.showModal();
}
function renderItemPanel(message="") {
  const items=panelIds.map(owned).filter(Boolean), one=items.length===1?items[0]:null;
  const disabled=state.demo || !B.savedToken() || state.gearRefreshRequired;
  const places=destinations(state.profile || {});
  const content=one?itemDetails(one):`<h2 id="item-title">Move ${items.length} selected items</h2><!--item-actions--><ul class="item-copies">${items.map(i=>`<li>${esc(i.name)} · ${esc(i.where)} · …${esc(i.id.slice(-6))}</li>`).join("")}</ul>`;
  const actions=`<section class="item-actions"><h3>Manage gear</h3>
    ${disabled?`<p class='muted'>${state.gearRefreshRequired?(state.gearStale?"Inventory refresh required. Reload before issuing gear actions.":"Gear changes pending confirmation. The tool will check automatically; no further gear actions until verified."):"Sign in with a transfer-enabled Bungie application to manage real gear. Demo is read-only."}</p>`:""}
    <div class="row"><label>Move to <select id="item-destination">${places.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label>
    <button class="primary" data-item-action="move" ${disabled?"disabled":""}>Transfer ${one?"item":items.length+" items"}</button></div>
    ${one?`<div class="row"><button data-item-action="lock" ${disabled?"disabled":""}>${one.locked?"Unlock":"Lock"}</button>
    <button data-item-action="equip" ${disabled || one.equipped || one.where==="Vault"?"disabled":""}>Equip on current character</button></div>`:""}
    ${one && !disabled?'<button data-api-benchmark type="button">Compare API speed</button>':""}
    <small class="muted">Transfers never auto-equip or change locks. Equipped items are skipped. Class-specific armor cannot move to another class.</small></section>`;
  $("#item-panel-body").innerHTML=content.replace("<!--item-actions-->",actions);
  $("#item-panel-result").textContent=message;
  $("#item-panel-result").hidden=!message;
  const change=$("#panel-decision");
  if (change) change.onchange=()=>{
    const success=state.changeDecisions([one.id],change.value,true);
    renderItemPanel(success?"Decision saved.":($("#rank-error").textContent || "Decision not saved."));
  };
}
async function refreshAfterAction(profile) {
  if (profile.destinyMembershipId!==state.profile.destinyMembershipId) throw Error("Account changed. Reload before continuing.");
  snapshotGuard(localStorage,profile.destinyMembershipId).accept(profile);
  state.profile=profile;
  lastChecked=Date.now(); updateSyncTime();
  state.data=parseProfile(profile,state.man);
  if (state.wl) { gradeWeapons(state.data.weapons,state.wl); markDuplicates(state.data.weapons); }
  if (rankRaw) try { ranks=readRanks(rankRaw,state.data.weapons); } catch { ranks=null; }
  if (snapshotKey) try { week=weeklyInventory(state.data,JSON.parse(snapshotRaw)); } catch { week=null; }
  refreshWishes();
  state.upgrades.wallet=readMaterials(profile);
  state.upgrades.weapons=state.data.weapons;
  for (const [slot,item] of Object.entries(state.loadout)) {
    const next=owned(item.id);
    if (next) state.loadout[slot]={...next,_slot:slot}; else delete state.loadout[slot];
  }
  selectedKeys.clear(); checkedRolls.clear();
  for (const selection of Object.values(moveSelection)) selection.clear();
  mountCollection($("#tab-collection"),state.data.armor,esc,nameCell);
  renderAll();
  if (!$("#tab-masterwork").hidden) showUpgrades();
  if (!$("#tab-farm").hidden) renderFarm();
  if (state.plan) runPlanner(false);
  status(`${state.data.armor.length} armor pieces and ${state.data.weapons.length} weapons loaded · Inventory refreshed.`);
}
async function manageItems(action) {
  if(syncBusy){renderItemPanel("Inventory refresh in progress. Try again in a moment.");return;}
  if (panelBusy || state.demo || !gearJournal) return;
  if (!navigator.locks) { gearNotice("This browser does not support safe concurrent gear management."); return; }
  await navigator.locks.request(gearLockName(),{ifAvailable:true},async lock=>{
  if(!lock || pendingGear().length || state.gearRefreshRequired) { gearNotice(); if(!panelBusy)renderItemPanel("Another gear operation is active or pending. No request sent."); return; }
  const token=B.savedToken();
  if (!token) { $("#item-panel-result").hidden=false; $("#item-panel-result").textContent="Sign in again before managing gear."; return; }
  const items=panelIds.map(owned).filter(Boolean), dest=$("#item-destination").value;
  if (!items.length || (action!=="move" && items.length!==1)) return;
  const label=action==="move"?"Transfer "+items.length+" item(s) to "+($("#item-destination").selectedOptions[0]?.textContent || dest):action==="lock"?(items[0].locked?"Unlock ":"Lock ")+items[0].name:"Equip "+items[0].name+" on its current character";
  if (!confirm(label+"?")) return;
  panelBusy=true;
  $("#item-panel-close").disabled=true;
  $("#item-panel-body").querySelectorAll("button,select").forEach(e=>e.disabled=true);
  $("#item-panel-result").hidden=false;
  $("#item-panel-result").textContent="Checking current inventory…";
  let report="", transferResults=null, preflight=null;
  try {
    const profile=await freshGearProfile(token,state.profile.destinyMembershipId,err=>{$("#item-panel-result").textContent=err.message;});
    preflight=profile;
    if (profile.destinyMembershipId!==state.profile.destinyMembershipId) throw Error("Account changed. Reload first.");
    assertUnchangedSelection(state.profile,profile,items);
    const afterMint=profileMint(profile);
    const recordChange=change=>{
      snapshotGuard(localStorage,profile.destinyMembershipId).accept(profile);
      return gearJournal.record({...change,afterMint});
    };
    if (action==="move") {
      const cache=new Map();
      const results=await moveItems({profile,items,dest,defs:state.man.items,
        capacity:async hash=>{if (!cache.has(hash)) cache.set(hash,await B.bucketCapacity(hash));return cache.get(hash);},
        transfer:body=>B.transferItem(token,body),beforeWrite:recordChange,delay:()=>new Promise(r=>setTimeout(r,150))});
      transferResults=results;
      report=results.map(r=>r.name+" · …"+r.id.slice(-6)+": "+(r.status==="moved"?"request accepted":r.status)+(r.error?" — "+r.error:"")).join("\n");

    } else {
      const snap=inventory(profile), item=items[0], row=snap.indexed.get(item.id);
      if (!row || Number(row.it.itemHash)!==Number(item.hash)) throw Error("Item changed or no longer exists.");
      const membershipType=Number(profile.destinyMembershipType);
      if (!Number.isInteger(membershipType)||membershipType<=0) throw Error("Unknown membership type.");
      const body={itemId:item.id,characterId:row.where===VAULT?Object.keys(snap.chars)[0]:row.where,membershipType};
      if (action==="lock") {
        if (!row.it.lockable || Boolean(row.it.state&1)!==item.locked) throw Error("Lock status changed or item is not lockable. Refresh first.");
        const rollback=recordChange({id:item.id,name:item.name,locked:!item.locked});
        try { await B.setItemLock(token,{...body,state:!item.locked}); }
        catch(err) { if(!err.uncertain)rollback(); throw err; }
      } else {
        if (row.where===VAULT || row.equipped || inventory(state.profile).indexed.get(item.id)?.where!==row.where) throw Error("Item location changed; move it to the intended character first.");
        const rollback=recordChange({id:item.id,name:item.name,equipped:true});
        try { await B.equipItem(token,body); }
        catch(err) { if(!err.uncertain)rollback(); throw err; }
      }
      report=label+" — request accepted.";
    }
  } catch (err) { report=err.message; }
  try {
    const pending=pendingGear();
    if (pending.length) {
      const waiting=new Set(pending.map(r=>r.id));
      if(transferResults) report=transferResults.map(r=>r.name+" · …"+r.id.slice(-6)+": "+
        (waiting.has(r.id)?"pending confirmation":r.status)+(r.error?" — "+r.error:"")).join("\n");
      report+="\nBungie confirmation pending. You may close this panel; verification continues automatically.";
      gearChecks=0; targetReport=""; targetFirst=null;
    } else {
      state.gearStale=true;
      await refreshAfterAction(preflight || await freshGearProfile(token));
      state.gearStale=false;
      report+="\nInventory refreshed from Bungie.";
    }
  } catch(err) { report+="\nInventory refresh: "+err.message; }
  finally {
    panelBusy=false;
    $("#item-panel-close").disabled=false;
    gearReport=report;
    gearNotice();

    renderItemPanel(report);
    scheduleGearCheck();
  }
  });
}

function wireItemPanel() {
  $("#item-panel-close").onclick=()=>{if(!panelBusy)$("#item-panel").close();};
  $("#item-panel").addEventListener("cancel",e=>{if(panelBusy)e.preventDefault();});
  $("#item-panel").addEventListener("click",e=>{
    const action=e.target.closest("[data-item-action]");
    if(action) manageItems(action.dataset.itemAction);
    if(e.target.closest("[data-api-benchmark]"))runApiBenchmark();
    if(e.target.closest("[data-panel-copy]")) navigator.clipboard.writeText(dimSearch(panelIds)).then(()=>{$("#item-panel-result").hidden=false;$("#item-panel-result").textContent="DIM search copied.";}).catch(()=>window.prompt("Copy DIM search",dimSearch(panelIds)));
  });
  document.addEventListener("click",e=>{
    const item=e.target.closest("[data-item]");
    if(item) openItems([item.dataset.item]);
  });
  document.addEventListener("change",e=>{
    const {moveKind,moveId}=e.target.dataset || {};
    if (!moveKind || !moveSelection[moveKind]) return;
    if (e.target.checked) moveSelection[moveKind].add(moveId); else moveSelection[moveKind].delete(moveId);
    $("#move-"+moveKind).disabled=!moveSelection[moveKind].size;
    $("#move-"+moveKind).textContent="Move selected ("+moveSelection[moveKind].size+")";
  });
  for (const kind of ["armor","weapons"]) {
    $("#move-"+kind).onclick=()=>openItems([...moveSelection[kind]]);
    $("#move-all-"+kind).onclick=()=>{
      moveSelection[kind]=new Set(state.moveVisible?.[kind] || []);
      (kind==="armor"?renderArmor:renderWeapons)();
    };
    $("#move-none-"+kind).onclick=()=>{
      moveSelection[kind].clear();
      (kind==="armor"?renderArmor:renderWeapons)();
    };
  }
  $("#move-weapon-audit").onclick=()=>openItems([...checkedRolls]);
  $("#move-armor-audit").onclick=()=>{
    const rows=selectedArmor();
    if(rows.length && rows.every(armorExportable)) openItems(rows.map(r=>r.item.id));
  };
}

// ---- Start -------------------------------------------------------------------------
async function start() {
  const demo = new URLSearchParams(location.search).has("demo");
  try {
    wire();
    wireItemPanel();
    if (!demo && !B.configured()) {
      status("This site isn't set up yet: add your Bungie API key and client ID to config.js.", "error");
      $("#welcome").hidden = false;
      $("#signin").disabled = true;
      return;
    }
    let token = null;
    if (!demo) {
      token = (await B.finishSignInIfReturning()) || B.savedToken();
      if (!token) { $("#welcome").hidden = false; return; }
    }
    status("Loading item data…");
    const manP = fetch("data/manifest.json?v=dev").then((r) => { if (!r.ok) throw new Error("Couldn't load item data."); return r.json(); });
    const researchP = fetch("data/research.json?v=dev", {signal:AbortSignal.timeout(5000)})
      .then(r=>r.ok ? r.json() : null).catch(()=>null);
    const wlP = fetch("data/wishlist.json?v=dev").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    status("Reading your gear from Bungie…");
    const profile = demo ? await fetch("data/demo-profile.json?v=dev").then((r) => r.json()) : await freshGearProfile(token,undefined,err=>status(err.message));
    const man = await manP;
    state.man = man;
    state.profile = profile;
    state.demo = demo;
    fillPlanArchetypes();
    state.data = parseProfile(profile, man);
    mountCollection($("#tab-collection"), state.data.armor, esc, nameCell);
    for (const set of [...new Set(state.data.armor.map(a => a.set).filter(Boolean))].sort()) {
      $("#audit-set").add(new Option(set, set));
    }
    wishKey = "armor_wishlist_v1:" + (demo ? "demo" : profile.destinyMembershipId);
    loadResearch(await researchP);
    state.upgrades = {key:wishKey, wallet:readMaterials(profile), weapons:state.data.weapons, plan:planUpgrade};
    refreshWishes();
    try {
      showFarmWeapons = mountWeapons(wishKey.split(":").at(-1), man, renderFarmWeapons, wish => {
        if (!wishes.includes(wish) || !refreshWishes(wishes.filter(w => w !== wish))) return false;
        renderAudit();
        renderArmor();
        renderFarm();
        return true;
      });
    } catch {
      $("#roll-form").hidden = $("#roll-connect").hidden = true;
      $("#roll-message").textContent = "Weapon targets unavailable. Check browser storage and reload.";
    }
    const wl = await wlP;
    state.wl = wl;
    if (wl) {
      gradeWeapons(state.data.weapons, wl);
      markDuplicates(state.data.weapons);
    }
    wireWeekly();
    wireRanks();
    state.cos = cosmetics(profile, man);
    $("#account").innerHTML = `${esc(state.data.displayName)}${demo ? " (demo)" : ""} · <a href="#" id="signout">${demo ? "Leave demo" : "Sign out"}</a>`;
    $("#signout").addEventListener("click", (e) => { e.preventDefault(); B.signOut(); location.href = location.pathname; });
    status(`${state.data.armor.length} armor pieces and ${state.data.weapons.length} weapons loaded.`);
    $("#tabs").hidden = false;
    $("#tab-audit").hidden = false;
    renderAll();
    initGearJournal();
  } catch (err) {
    console.error(err);
    status(err.message, "error");
    if (!demo && !B.savedToken()) $("#welcome").hidden = false;
  }
}

start();


