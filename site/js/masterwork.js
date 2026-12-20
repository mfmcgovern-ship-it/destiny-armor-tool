import { STATS, rollInfo, dimSearch, discardPicks } from "./analysis.js?v=dev";
import { ARCH } from "./fit.js?v=dev";

function priority(x, y) {
  const a = x.item, b = y.item;
  return Number(b.exotic) - Number(a.exotic) ||
    y.builds.length - x.builds.length || Number(b.equipped) - Number(a.equipped) ||
    b.tier - a.tier || y.matches.length - x.matches.length ||
    b.masterworkLevel - a.masterworkLevel || Number(b.locked) - Number(a.locked) ||
    b.total - a.total || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

export function shortlist(armor, uses, includeFour = false) {
  const groups = new Map();
  const extras = new Set(discardPicks(armor, new Set(["dupe"])).map(p => p.item.id));
  for (const a of armor) {
    if (!a.statsVerified || a.fit?.level !== 2 || !ARCH[a.archetype] ||
        a.cls === "?" || a.slot === "?" || (a.exotic && a.slot === "Class Item") ||
        !(a.tier === 5 || (includeFour && a.tier === 4))) continue;
    const key = [a.cls, a.slot, a.exotic ? "exotic" : "set", a.fit.group].join("|");
    if (!groups.has(key)) groups.set(key, []);
    const matches = STATS.filter(([h,n]) => a.base[h] > 0 && a.fit.wants.includes(n))
      .sort(([h],[k]) => a.base[k] - a.base[h]).map(([,n]) => n);
    const low = STATS.filter(([h]) => a.base[h] === 0).map(([,n]) => n);
    groups.get(key).push({item:a, matches, low, builds: uses.get(a.id) || [],
      done: a.masterworked || a.masterworkLevel === 5});
  }
  const result = [];
  for (const group of groups.values()) {
    const finished = group.filter(r => r.done);
    const pick = group.filter(({item:a, builds, done, low}) => {
      if (done || !Number.isInteger(a.masterworkLevel) || a.masterworkLevel < 0 ||
          a.masterworkLevel >= 5 || low.length !== 3 || extras.has(a.id)) return false;
      return !finished.some(({item:b}) => b.tier >= a.tier &&
        ((!builds.length && !a.equipped) ||
          (a.archetype === b.archetype && STATS.every(([h]) => a.base[h] === b.base[h]))));
    }).sort(priority)[0];
    if (pick) result.push({...pick, otherFinished: finished.length > 0});
  }
  return result.sort(priority);
}

export function renderMasterwork(armor, uses, week, esc, nameCell) {
  const $ = id => document.getElementById("mw-" + id);
  const results = $("results");
  const fresh = $("new");
  fresh.disabled = !week;
  if (!week) fresh.checked = false;
  const cls = $("class").value, rarity = $("rarity").value;
  const rows = shortlist(armor, uses || new Map(), $("four").checked).filter(({item:a, builds}) =>
    (!cls || cls === a.cls) && (!rarity || rarity === (a.exotic ? "Exotic" : "Legendary")) &&
    (!$("used").checked || builds.length || a.equipped) && (!fresh.checked || week.fresh(a)));
  const count = rows.filter(r => r.item.exotic).length;
  $("summary").textContent = (uses ? "" : "Saved builds unavailable. ") +
    (rows.length ? count + " exotic · " + (rows.length - count) + " legendary · " +
      rows.filter(r => r.builds.length || r.item.equipped).length + " saved or equipped" :
      "No upgrades match this view. Finished armor and uncertain rolls are excluded.");
  function card({item:a, builds, matches, low, otherFinished}, i) {
    const reason = [...builds, a.equipped && "Equipped"].filter(Boolean).join(" · ");
    const amount = 5 - a.masterworkLevel;
    return '<article><div><strong>' + nameCell(a) + '</strong><br>' +
      esc([a.cls, a.slot, "T" + a.tier, a.archetype].join(" · ")) +
      '<br><small>' + esc(a.where + " · ID …" + a.id.slice(-6)) + '</small></div>' +
      '<div><b>' + esc(reason || "Potential build") + '</b><br>' +
      esc(a.fit.group + " · " + matches.join(" + ") + " focus") +
      '<br><small>' + esc(ARCH[a.archetype].join(" + ") + " · " + rollInfo(a).label) + '</small>' +
      (otherFinished ? '<br>Compare with your finished copy first.' : '') + '</div>' +
      '<div><b>Level ' + a.masterworkLevel + ' → 5</b> · +' + amount * 3 + ' total<br>' +
      esc(low.map(n => "+" + amount + " " + n).join(" · ")) +
      '</div><button data-index="' + i + '">Copy DIM search</button></article>';
  }
  const groups = [[],[],[],[]];
  rows.forEach((r,i) => {
    const index = (r.item.exotic ? 0 : 2) + (r.builds.length || r.item.equipped ? 0 : 1);
    groups[index].push(card(r,i));
  });
  const names = ["Exotics · Saved or equipped", "Exotics · Potential builds",
    "Legendaries · Saved or equipped", "Legendaries · Potential builds"];
  results.innerHTML = groups.map((cards,i) => {
    if (!cards.length) return "";
    const open = i % 2 === 0 || i === groups.findIndex(g => g.length);
    return '<details' + (open ? ' open' : '') + '><summary>' + names[i] + ' (' +
      cards.length + ')</summary>' + cards.join("") + '</details>';
  }).join("");
  results.onclick = async e => {
    const button = e.target.closest("button[data-index]");
    if (!button) return;
    const id = rows[Number(button.dataset.index)].item.id;
    try {
      await navigator.clipboard.writeText(dimSearch([id]));
      for (const b of results.querySelectorAll("button")) b.textContent = "Copy DIM search";
      button.textContent = "Copied";
    } catch { button.textContent = "Copy failed · Retry"; }
  };
}
