// The bookmarklet runs in the user's Appraiser tab. Keep it self-contained.
// Only preview, revert and close. Never apply changes or transfer gear.
export async function exportRanks() {
  if (location.origin !== "https://www.light.gg" || !/^\/god-roll\/roll-appraiser\/?$/.test(location.pathname))
    return alert("Open the light.gg Roll Appraiser first.");
  const one = (s, root = document) => root.querySelector(s);
  const many = (s, root = document) => Array.from(root.querySelectorAll(s));
  const preview = () => one("#weapon-preview-wrapper .perk-ranks")?.closest("#weapon-preview-wrapper");
  if (one("#dat-progress") || preview() || !one('.roll[id^="i"] strong span'))
    return alert("Load your rolls, close any inspector or tips and try again.");
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async fn => {
    for (let n = 0; n < 32; n++) {
      const value = fn();
      if (value) return value;
      await wait(75);
    }
    throw Error("Inspector timed out");
  };
  const button = (root, label) => many("button", root).find(b => b.textContent.trim() === label);
  const selected = root => many(".perks li.equipped:not(.masterwork) img[data-id]", root).map(i => i.dataset.id);
  const rank = (root, label) => {
    const lines = one(".perk-ranks", root).innerText.split(/\s*\n\s*/);
    const i = lines.indexOf(label);
    return i >= 0 && /^[SABCDF][+-]?$/.test(lines[i+1]) ? lines[i+1] : null;
  };
  const rows = [], seen = new Set(), start = Date.now();
  const progress = document.createElement("button");
  progress.id = "dat-progress";
  progress.style.cssText = "position:fixed;top:4px;left:60px;z-index:2147483647;background:#13283d;color:white;padding:10px";
  let stop = false, issue = "", skipped = 0, missing = 0;
  async function dismiss(panel) {
    if (panel !== preview() || button(panel,"Apply") || button(panel,"Revert"))
      throw Error("Preview changed. Check the open roll");
    const close = many("span",panel).find(s => s.textContent.trim().toUpperCase() === "CLOSE");
    if (!close) throw Error("Close control missing");
    close.click();
    await until(() => !preview());
    await wait(250);
  }
  progress.onclick = () => { stop = true; };
  document.body.append(progress);
  const label = () => { progress.textContent = "Exported " + rows.length + " · Stop and save"; };
  label();
  async function read(card) {
    const id = card.id.slice(1);
    const link = one(".item-icon a", card);
    const hash = link?.getAttribute("href")?.match(/\/items\/(\d+)/)?.[1];
    if (!hash || !/^\d+$/.test(id) || seen.has(id)) return;
    seen.add(id);
    if (!one("img.quality", card)) return;
    if (preview()) throw Error("Close the open inspector first");
    // The preview wrapper can be replaced while light.gg renders. Verify the
    // same card, link and perks twice before reading or touching any preview.
    const href = link.getAttribute("href"), perks = link.dataset.perks;
    one("strong span", card).click();
    let panel, stable = false, pending = false;
    for (let n=0; n<40; n++) {
      await wait(100);
      const live = preview();
      pending = !!live && !!(button(live,"Apply") || button(live,"Revert"));
      const item = live && one("a[data-perks]",live);
      const matches = !pending && item && card.isConnected && card.id === "i"+id &&
        one(".item-icon a",card) === link && href === link.getAttribute("href") &&
        perks && perks === link.dataset.perks && item.getAttribute("href") === href &&
        item.dataset.perks === perks && rank(live,"Overall") && selected(live).length;
      if (matches && panel === live) { stable = true; break; }
      panel = matches ? live : null;
    }
    if (!stable) {
      if (pending) throw Error("Pending perk changes on roll …"+id.slice(-6)+". Check the preview and close it before retrying");
      const live = preview();
      if (live) await dismiss(live);
      skipped++;
      return;
    }
    const current = rank(panel, "Overall");
    const higher = button(panel, "Higher Rank");
    const best = rank(panel, "Best Available Rank") || (higher ? null : current);
    const from = selected(panel);
    if (one("i.fa-level-up-alt",card) && !higher) throw Error("Missing Higher Rank control");
    let to = from;
    if (higher && best && current) {
      higher.click();
      await until(() => button(panel,"Revert"));
      for (let n=0;n<12 && rank(panel,"Overall")!==best;n++) await wait(100);
      if (panel !== preview()) throw Error("Preview changed");
      const verified = rank(panel,"Overall") === best;
      to = selected(panel);
      button(panel,"Revert").click();
      await until(() => !button(panel,"Apply") && !button(panel,"Revert") &&
        rank(panel,"Overall") === current && selected(panel).join() === from.join());
      if (!verified) {
        await dismiss(panel);
        skipped++;
        return;
      }
    }

    await dismiss(panel);
    const valid = a => a.length > 0 && a.length <= 32 && new Set(a).size === a.length &&
      a.every(h => /^\d{1,20}$/.test(h));
    if (current && best && valid(from) && valid(to) && from.length === to.length &&
        (current === best || to.some(h => !from.includes(h))))
      rows.push({id,hash,current,best,from,to});
    label();
  }
  try {
    const groups = many(".weapon-type-container > h2");
    for (const heading of groups.length ? groups : [null]) {
      if (stop) break;
      heading?.scrollIntoView({block:"center"});
      const root = heading?.parentElement || document;
      // The lock-all control is a sibling. Only click the direct disclosure icon.
      const collapsed = heading?.classList.contains("collapsed");
      const arrow = collapsed && one(":scope > i.fa-caret-right", heading);
      if (collapsed && !arrow) { missing++; continue; }
      if (arrow) arrow.click();
      try {
        const expected = Number(heading?.textContent.match(/\((\d+)\)\s*$/)?.[1]) || 1;
        let cards = [];
        for (let i=0; i<35 && !stop; i++) {
          await wait(150);
          cards = many('.roll[id^="i"]', root);
          if (cards.length >= expected) break;
        }
        if (cards.length < expected) missing++;
        for (const card of cards) {
          if (stop) break;
          if (!card.isConnected) continue;
          await read(card);
        }
      } finally {
        if (arrow && !preview() && !heading.classList.contains("collapsed"))
          one(":scope > i.fa-caret-down",heading)?.click();
      }
    }
  } catch (e) { issue = e.message; }
  finally { progress.remove(); }
  if (rows.length) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify({version:1,start,rows})],{type:"application/json"}));
    a.download = "lightgg-ranks.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href),30000);
  }
  alert((issue ? "Stopped: " + issue + ". " : "") + rows.length + " ranked rolls saved. " +
    (missing ? missing + " groups incomplete. " : "") +
    (skipped ? skipped + " unverified previews skipped. " : "") +
    (rows.length ? (issue || stop || missing ? "Partial file. Importing replaces saved ranks. Retry before importing. " :
      "Import the JSON in Weapon audit. ") : "") + "Missing rolls stay unverified.");
}

export const rankOrder = ["S+","S","S-","A+","A","A-","B+","B","B-","C+","C","C-","D+","D","D-","F+","F","F-"];
export const lifetime = 7 * 86400000;
export function readRanks(raw, weapons, now = Date.now()) {
  const data = JSON.parse(raw);
  if (data?.version !== 1 || !Number.isSafeInteger(data.start) || data.start > now ||
      !Array.isArray(data.rows) || !data.rows.length || data.rows.length > 5000)
    throw Error("Expected a lightgg-ranks.json export.");
  if (now - data.start >= lifetime) throw Error("Ranks expired. Export again.");
  const inventory = new Map(weapons.map(w => [w.id,w]));
  const seen = new Set(), matches = new Map();
  const validId = x => typeof x === "string" && /^\d{1,20}$/.test(x);
  const validSet = a => Array.isArray(a) && a.length && a.length <= 32 && a.every(validId) && new Set(a).size === a.length;
  for (const r of data.rows) {
    if (!r || !validId(r.id) || !validId(r.hash) || seen.has(r.id) ||
        !rankOrder.includes(r.current) || !rankOrder.includes(r.best) ||
        rankOrder.indexOf(r.best) > rankOrder.indexOf(r.current) ||
        !validSet(r.from) || !validSet(r.to) || r.from.length !== r.to.length)
      throw Error("Invalid or repeated roll. Export again.");
    seen.add(r.id);
    const w = inventory.get(r.id);
    if (!w || String(w.hash) !== r.hash) continue;
    if (w.traitHashes?.some(h => !r.from.includes(h))) continue;
    if (!r.from.every(h => w.socketChoices.some(s => s[0] === h))) continue;
    const changes = [], used = new Set();
    for (const h of r.from) {
      const socket = w.socketChoices.find(s => s[0] === h);
      const target = r.to.find(t => socket.includes(t));
      if (!target || used.has(target)) break;
      used.add(target);
      if (target !== h) changes.push([h,target]);
    }
    if (used.size !== r.to.length || (r.best !== r.current && !changes.length)) continue;
    matches.set(w.id,{current:r.current,best:r.best,changes});
  }
  if (!matches.size) throw Error("No matching current rolls. Refresh your gear and export again.");
  return {matches,start:data.start,total:data.rows.length,...replacementIndexes(matches,inventory)};
}

// Use the edition hash, never the display name or a truncated instance ID.
// Prefer S+ over S and an already active roll when best grades tie.
export function strongestCopies(matches,inventory,minTier=0) {
  const strongest = new Map();
  for (const [id,r] of matches) {
    if (r.best !== "S+" && r.best !== "S") continue;
    const item = inventory.get(id);
    const hash = item?.hash;
    if (!hash || (minTier && !(item.tier >= minTier))) continue;
    const prior = strongest.get(hash);
    if (!prior || (r.best === "S+" && prior.best === "S") ||
        (r.best === prior.best && r.current === r.best && prior.current !== prior.best))
      strongest.set(hash,{id,best:r.best,current:r.current,tier:item.tier});
  }
  return strongest;
}

function replacementIndexes(matches,inventory) {
  return {strongest:strongestCopies(matches,inventory),strongestTier5:strongestCopies(matches,inventory,5)};
}

export function rankPolicy(minimum) {
  const keep = rankOrder.includes(minimum) ? minimum : "A";
  const index = rankOrder.indexOf(keep);
  return {keep, index, review:rankOrder[index+1], candidate:rankOrder[index+2]};
}

// Match selectable traits on one instance, including inactive options.
export const reviewPairs = [
  ["Repulsor Brace", "Destabilizing Rounds"],
  ["Crystalline Corpsebloom", "Rimestealer"],
  ["Overflow", "Controlled Burst"],
  ["Subsistence", "Jolting Feedback"],
  ["Demolitionist", "Hatchling"],
  ["Zen Moment", "Headseeker"],
  ["Ambitious Assassin", "Reservoir Burst"],
  ["Demolitionist", "Adrenaline Junkie"],
  ["Fourth Time's the Charm", "Firing Line"],
  ["Subsistence", "Headstone"],
  ["Rimestealer", "Onslaught"],
  ["Rewind Rounds", "Bait and Switch"],
  ["Fourth Time's the Charm", "Target Lock"],
  ["Slideshot", "Closing Time"],
  ["Attrition Orbs", "Killing Tally"],
  ["Attrition Orbs", "Onslaught"],
  ["Jolting Feedback", "Trickle Charge"],
  ["Aggregate Charge", "Envious Arsenal"],
  ["Threat Detector", "Surrounded"]
];

export function auditSnapshot({armor,weapons}, saved = Date.now()) {
  const ids = [...armor,...weapons].map(x => x.id);
  if (!ids.length || !ids.every(id => typeof id === "string" && /^\d{1,20}$/.test(id)))
    throw Error("Missing inventory IDs. Refresh before saving an audit.");
  return {saved,ids:[...new Set(ids)]};
}

export function weeklyInventory(data, snapshot) {
  if (!snapshot) return null;
  const {saved,ids} = snapshot;
  if (!Number.isFinite(saved) || saved <= 0 || !Array.isArray(ids) || !ids.length ||
      !ids.every(id => typeof id === "string" && /^\d{1,20}$/.test(id)))
    throw Error("Unreadable audit snapshot. Showing all gear.");
  const seen = new Set(ids);
  const fresh = item => !seen.has(item.id);
  const weapons = data.weapons.filter(fresh);
  const editions = new Set(weapons.map(w => w.hash).filter(Boolean));
  return {saved, fresh, weapons:weapons.length, armor:data.armor.filter(fresh).length,
    affected: row => !fresh(row.item) && (row.status === "Candidate" || row.tierReview) && editions.has(row.item.hash)};
}

export const manualDecisions = ["Keep", "Review", "Discard"];

export function readOverrides(raw) {
  if (raw == null) return new Map();
  const data = JSON.parse(raw);
  if (data?.version !== 1 || !Array.isArray(data.entries) || data.entries.length > 5000)
    throw Error("Unreadable manual weapon decisions.");
  const result = new Map();
  for (const entry of data.entries) {
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string" ||
        !/^\d{1,20}$/.test(entry[0]) || !manualDecisions.includes(entry[1]) || result.has(entry[0]))
      throw Error("Invalid manual weapon decision.");
    result.set(...entry);
  }
  return result;
}

export function canOverride(row, choice) {
  if (choice === "Automatic") return !!row.override;
  return row.status !== "Protected" && manualDecisions.includes(choice) &&
    (choice !== "Discard" || !!row.r);
}

export function weaponProtection(w, loadouts = new Map()) {
  return [w.locked && "Locked", w.equipped && "Equipped", w.crafted && "Crafted",
    w.rarity === "Exotic" && "Exotic", w.masterworked && "Masterworked",
    ...(loadouts.get(w.id) || [])].filter(Boolean);
}

// DIM backups contain separate account-scoped loadouts. Keep only the names,
// classes, stable identifiers and exact instance IDs needed for audit protection.
export function importDimLoadouts(raw, account, saved = Date.now()) {
  const data = JSON.parse(raw);
  if (!account || typeof account !== "string" || !/^\d{1,20}$/.test(account) ||
      !Array.isArray(data?.loadouts)) throw Error("Invalid DIM data backup.");
  const rows = data.loadouts.filter(x => x?.platformMembershipId === account && x.destinyVersion === 2);
  if (!rows.length) throw Error("No Destiny 2 loadouts for the signed-in Bungie account in this backup.");
  const ids = new Set(), loadouts = [], keys = new Set();
  for (const [index,row] of rows.entries()) {
    const l = row.loadout;
    if (!l || !Array.isArray(l.equipped) || (l.unequipped != null && !Array.isArray(l.unequipped)))
      throw Error("Unreadable DIM loadout.");
    const members = new Set();
    for (const item of [...l.equipped,...(l.unequipped || [])]) {
      if (typeof item?.id !== "string" || !/^\d{1,20}$/.test(item.id)) throw Error("Invalid DIM loadout instance ID.");
      if (item.id !== "0") { ids.add(item.id); members.add(item.id); }
    }
    const key=typeof l.id==="string" && /^[a-zA-Z0-9_-]{1,100}$/.test(l.id)?l.id:"unnamed-"+index;
    if(keys.has(key))throw Error("Duplicate DIM loadout ID.");
    keys.add(key);
    loadouts.push({key,name:typeof l.name==="string"?l.name.slice(0,250):"DIM loadout "+(index+1),
      classType:[0,1,2,3].includes(l.classType)?l.classType:null,ids:[...members]});
  }
  return {version:1,account,saved,count:rows.length,ids:[...ids],loadouts};
}

export function readDimLoadouts(raw, account) {
  if (raw == null) return null;
  const data = JSON.parse(raw);
  if (data?.version !== 1 || data.account !== account || !Number.isFinite(data.saved) || data.saved <= 0 ||
      !Number.isSafeInteger(data.count) || data.count < 1 || !Array.isArray(data.ids) ||
      data.ids.length > 20000 || data.ids.some(id => typeof id !== "string" || !/^\d{1,20}$/.test(id) || id === "0") ||
      new Set(data.ids).size !== data.ids.length) throw Error("Unreadable saved DIM loadouts.");
  if(data.loadouts!==undefined){
    if(!Array.isArray(data.loadouts)||data.loadouts.length!==data.count||data.count>1000)throw Error("Unreadable named DIM loadouts.");
    const keys=new Set(),union=new Set(),all=new Set(data.ids);
    for(const l of data.loadouts){
      if(typeof l?.key!=="string"||!/^[a-zA-Z0-9_-]{1,100}$/.test(l.key)||keys.has(l.key)||
        typeof l.name!=="string"||l.name.length>250||![0,1,2,3,null].includes(l.classType)||!Array.isArray(l.ids)||
        new Set(l.ids).size!==l.ids.length||l.ids.some(id=>!all.has(id)))throw Error("Unreadable named DIM loadout.");
      keys.add(l.key);for(const id of l.ids)union.add(id);
    }
    if(union.size!==all.size)throw Error("Incomplete DIM loadout memberships.");
  }
  return data;
}

export function auditRolls(weapons, ranks, minimum, pairs = reviewPairs, now = Date.now(), overrides = new Map(), loadouts = new Map()) {
  // A manually discarded S/S+ copy cannot justify discarding another roll.
  const discarded = new Set(weapons.filter(w => overrides.get(w.id) === "Discard" &&
    !weaponProtection(w,loadouts).length).map(w => w.id));
  const ranked = ranks && discarded.size ? { ...ranks, ...replacementIndexes(
    new Map([...ranks.matches].filter(([id]) => !discarded.has(id))),
    new Map(weapons.map(w => [w.id,w]))) } : ranks;
  const rows = weapons.map(w => {
    const row = decision(w, ranked, now, minimum, loadouts);
    const override = overrides.get(w.id);
    if (!override) return row;
    row.override = override;
    if (!canOverride(row, override)) {
      row.reason += " · Manual " + override + " suspended";
      // A stale Discard must never bypass missing-rank protections.
      return row;
    }
    row.automatic = row.status;
    row.tierReview = false;
    row.status = override === "Discard" ? "Candidate" : override;
    row.reason = "Manual " + override + " · Rank rule: " + row.automatic + " · " + row.reason;
    if (override !== "Keep") row.optim = false;
    return row;
  });
  const groups = new Map();
  for (const row of rows) {
    const w = row.item, sockets = w.traitSockets || [];
    const hits = pairs.filter(([a,b]) => sockets.some((s,i) =>
      s.has(a) && sockets.some((t,j) => i !== j && t.has(b))));
    if (!hits.length) continue;
    const key = w.hash ? String(w.hash) : "unknown-" + w.id;
    if (!groups.has(key)) groups.set(key, {covered:new Set(), candidates:[]});
    const group = groups.get(key);
    if (row.status === "Candidate") {
      if (row.override !== "Discard") group.candidates.push({row,hits});
    } else hits.forEach(pair => group.covered.add(pair));
  }
  for (const {covered,candidates} of groups.values()) {
    // Prefer one versatile copy, then tier, best grade and a stable full-ID tie break.
    while (candidates.length) {
      for (const c of candidates) c.hits = c.hits.filter(pair => !covered.has(pair));
      candidates.sort((a,b) => b.hits.length - a.hits.length ||
        b.row.item.tier - a.row.item.tier ||
        rankOrder.indexOf(a.row.r.best) - rankOrder.indexOf(b.row.r.best) ||
        b.row.item.id.localeCompare(a.row.item.id));
      const {row,hits} = candidates.shift();
      if (!hits.length) break;
      hits.forEach(pair => covered.add(pair));
      row.status = "Review";
      row.pairReview = true;
      row.reason = "Preserve " + hits.map(pair => pair.join(" + ")).join(" · ");
    }
  }
  return rows;
}

export function decision(w, ranks, now = Date.now(), minimum = "A", loadouts = new Map()) {
  const r = ranks && now - ranks.start < lifetime ? ranks.matches.get(w.id) : null;
  const policy = rankPolicy(minimum);
  const meets = g => rankOrder.includes(g) && rankOrder.indexOf(g) <= policy.index;
  // A verified S/S+ anywhere in inventory supersedes every strictly lower
  // verified best-available grade of the same edition, not just A/A+.
  const stronger = top => r && top && top.id !== w.id && ["S","S+"].includes(top.best) &&
    rankOrder.indexOf(top.best) < rankOrder.indexOf(r.best) ? top : null;
  const anyBetter = stronger(ranks?.strongest?.get(w.hash));
  // A Tier 5 roll needs a strictly higher-ranked Tier 5 replacement. Check
  // the entire edition, not just the overall most popular copy.
  const tier5 = w.tier >= 5;
  const better = tier5 ? stronger(ranks?.strongestTier5?.get(w.hash)) : anyBetter;
  const tierReview = tier5 && anyBetter && !better;
  const optimize = !!r && !better && !tierReview && !meets(r.current) && meets(r.best);
  const result = (status,reason) => ({item:w,r,optim:optimize,status,reason});
  const held = weaponProtection(w,loadouts);
  if (held.length) return result("Protected",held.join(", "));
  if (tierReview) {
    const label = anyBetter.tier > 0 ? "Tier " + anyBetter.tier : "Unknown tier";
    return {...result("Review","Tier 5 safeguard · Best " + r.best + " · Higher " + anyBetter.best + " copy is " + label + " · No stronger verified Tier 5 copy"),tierReview:true};
  }
  if (better && better.id !== w.id) {
    const grade = better.current === better.best ? better.best : better.current + " → " + better.best;
    return result("Candidate", "Best " + r.best + " · Keep " + grade + " copy …" + better.id.slice(-5));
  }
  if (optimize) return result("Optimize","Higher Rank reaches " + r.best);
  if (meets(r?.best)) return result("Keep","Meets light.gg minimum");
  if (!rankOrder.includes(r?.best)) return result("Review","Missing or outdated light.gg rank");
  if (r.best === policy.review) return result("Review","One grade below " + policy.keep);
  return result("Candidate","Best " + r.best + " · Below keep/review threshold");
}
