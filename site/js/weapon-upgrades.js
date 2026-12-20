import { dimSearch } from "./analysis.js?v=dev";
import { lifetime } from "./ranks.js?v=dev";

// Only readRanks matches qualify. Identify finished alternatives before display filters.
export function weaponShortlist(weapons, ranks, now = Date.now()) {
  if (!ranks || ranks.start > now || now - ranks.start >= lifetime) return null;
  const rows = [], finished = new Map();
  for (const item of weapons) {
    const r = ranks.matches.get(item.id);
    if (r?.best !== "S+") continue;
    const change = r.current !== "S+";
    if (change && !r.changes.length) continue;
    const special = item.crafted ? "Crafted" : item.enhanced ? "Enhanced" :
      item.rarity !== "Legendary" ? item.rarity : "";
    const group = item.masterworked ? 3 : special ? 2 : change ? 1 : 0;
    const row = { item, r, change, special, group };
    rows.push(row);
    if (item.masterworked && (!finished.has(item.hash) || !change)) finished.set(item.hash,row);
  }
  for (const row of rows) {
    if (!row.item.masterworked) row.alternative = finished.get(row.item.hash);
  }
  return rows.sort((a,b) => a.group - b.group ||
    Number(!!a.alternative) - Number(!!b.alternative) ||
    Number(b.item.equipped) - Number(a.item.equipped) ||
    Number(b.item.locked) - Number(a.item.locked) ||
    b.item.tier - a.item.tier || a.item.name.localeCompare(b.item.name) ||
    a.item.id.localeCompare(b.item.id));
}

export function renderWeaponUpgrades(weapons, ranks, week, esc, nameCell, switches, plugs) {
  const $ = id => document.getElementById("wm-" + id);
  const all = weaponShortlist(weapons,ranks);
  const results = $("results");
  results.innerHTML = "";
  results.onclick = null;
  $("new").disabled = !week;
  if (!week) $("new").checked = false;
  $("coverage").textContent = "";
  if (!all) {
    $("summary").textContent = "Import a fresh light.gg export in Weapon audit to see S+ weapons.";
    return;
  }
  const slot = $("slot").value, rank = $("rank").value;
  const matches = all.filter(({item:w,change}) => (!slot || w.slot === slot) &&
    (!rank || rank === (change ? "switch" : "now")) &&
    (!$("new").checked || week.fresh(w)));
  const rows = matches.filter(row => row.group !== 3 || $("finished").checked);
  $("coverage").textContent = ranks.matches.size + " of " + weapons.length +
    " weapons matched · Exported " + new Date(ranks.start).toLocaleString() +
    " · Missing or changed rolls need a fresh export.";
  const groups = [[],[],[],[]];
  rows.forEach((row,i) => {
    const {item:w,r,change,group,special,alternative} = row;
    const traits = w.traitHashes.map(h => plugs[h]?.n).filter(Boolean).join(" + ");
    const other = alternative ? '<br><span class="wm-other">Masterworked copy …' +
      esc(alternative.item.id.slice(-6)) + (alternative.change ? " can reach S+" : " is S+") + '</span>' : "";
    const details = [w.slot,w.element,w.type,w.tier ? "T"+w.tier : "",special].filter(Boolean);
    groups[group].push('<article><div><strong>' + nameCell(w) + '</strong><br>' +
      esc(details.join(" · ")) + '<br><small>' + esc(w.where + " · ID …" + w.id.slice(-6)) +
      '</small></div><div><b>' + (change ? esc(r.current) + " → S+" : "S+ now") + '</b><br>' +
      esc(traits || w.frame || "Current roll") + other + '</div><div>' +
      (change ? '<b>Switch perks</b><br>' + switches(row) : "No perk changes needed") +
      '</div><button data-index="' + i + '">Copy DIM search</button></article>');
  });
  const names = ["S+ now", "Reach S+ with perk changes", "Other upgrade paths", "Already masterworked"];
  $("summary").textContent = matches.length ? groups[0].length + " ready · " + groups[1].length +
    " need perk changes · " + groups[2].length + " other upgrade paths · " +
    matches.filter(r => r.group === 3).length + " masterworked" : "No matching S+ rolls in this view.";
  results.innerHTML = groups.map((cards,i) => {
    if (!cards.length) return "";
    const note = i === 2 ? "<p>Check crafting, enhancement or catalyst progress in game before investing.</p>" : "";
    return "<details" + (i < 2 || i === groups.findIndex(g => g.length) ? " open" : "") +
      "><summary>" + names[i] + " (" + cards.length + ")</summary>" + note + cards.join("") + "</details>";
  }).join("");
  results.onclick = async e => {
    const button = e.target.closest("button[data-index]");
    if (!button) return;
    const id = rows[Number(button.dataset.index)].item.id;
    try {
      await navigator.clipboard.writeText(dimSearch([id]));
      for (const other of results.querySelectorAll("button")) other.textContent = "Copy DIM search";
      button.textContent = "Copied";
    } catch { button.textContent = "Copy failed · Retry"; }
  };
}
